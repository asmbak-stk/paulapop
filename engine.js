// engine.js — lydmotoren på hovedtråden: starter AudioWorklet-en, sender
// kommandoer til Paula-kjernen, og rendrer offline til WAV.
//
// Worklet-modulen bygges av PAULA_DSP_SRC + wrapper-koden under, og lastes som
// en data-URL. Det er det som gjør at siden også fungerer når den åpnes rett
// fra file://, der Chrome nekter å laste worklet-moduler fra blob-URL.

(function () {
  "use strict";

  var WORKLET_WRAPPER = [
    "class PaulaProcessor extends AudioWorkletProcessor {",
    "  constructor() {",
    "    super();",
    "    this.paula = createPaula(sampleRate);",
    "    this.acc = 0;",
    "    this.port.onmessage = (e) => {",
    "      var m = e.data;",
    "      if (m.cmd === 'sample') {",
    "        this.paula.setSample(m.idx, new Int8Array(m.data), m.loopStart, m.loopLen, m.volume, m.finetune);",
    "      } else if (this.paula[m.cmd]) {",
    "        this.paula[m.cmd].apply(null, m.args || []);",
    "      }",
    "    };",
    "  }",
    "  process(inputs, outputs) {",
    "    var out = outputs[0];",
    "    this.paula.process(out[0], out[1], out[0].length);",
    "    this.acc += out[0].length;",
    "    if (this.acc >= sampleRate / 30) {",
    "      this.acc = 0;",
    "      this.port.postMessage({ type: 'info', info: this.paula.getInfo() });",
    "    }",
    "    return true;",
    "  }",
    "}",
    "registerProcessor('paula-processor', PaulaProcessor);"
  ].join("\n");

  // Kjøres i en Web Worker ved eksport. Samme kjerne, samme løkke som renderOffline.
  var RENDER_WORKER = [
    "self.onmessage = function (e) {",
    "  try {",
    "    var song = e.data.song, samples = e.data.samples, o = e.data.opts;",
    "    var p = createPaula(o.sampleRate);",
    "    samples.forEach(function (s, i) {",
    "      if (s) p.setSample(i + 1, new Int8Array(s.data), s.loopStart, s.loopLen, s.volume, s.finetune);",
    "    });",
    "    p.setSong(song); p.setMaster(o.master); p.setSeparation(o.separation);",
    "    p.setLed(o.led); p.setModel(o.model); p.play(0, 0, false);",
    "    var block = 4096, bl = new Float32Array(block), br = new Float32Array(block);",
    "    var chunksL = [], chunksR = [], total = 0, limit = Math.floor(o.sampleRate * o.maxSeconds), lastProg = 0;",
    "    while (total < limit) {",
    "      p.process(bl, br, block); chunksL.push(bl.slice(0)); chunksR.push(br.slice(0)); total += block;",
    "      if (total - lastProg >= o.sampleRate) { lastProg = total; self.postMessage({ type: 'progress', seconds: total / o.sampleRate }); }",
    "      if (p.isEnded()) break;",
    "    }",
    "    p.process(bl, br, block); chunksL.push(bl.slice(0)); chunksR.push(br.slice(0)); total += block;",
    "    var left = new Float32Array(total), right = new Float32Array(total), off = 0;",
    "    for (var i = 0; i < chunksL.length; i++) { left.set(chunksL[i], off); right.set(chunksR[i], off); off += chunksL[i].length; }",
    "    self.postMessage({ type: 'done', left: left.buffer, right: right.buffer, sampleRate: o.sampleRate }, [left.buffer, right.buffer]);",
    "  } catch (err) { self.postMessage({ type: 'error', message: String(err && err.message || err) }); }",
    "};"
  ].join("\n");

  var ctx = null;
  var node = null;
  var fallback = null;     // ScriptProcessor-variant om AudioWorklet mangler
  var fallbackPaula = null;
  var started = false;
  var initPromise = null;
  var pending = [];

  var engine = {
    onInfo: null,
    ready: false,

    // Må kalles fra en brukerhandling (klikk/tast) — nettlesere krever det.
    init: function () {
      if (initPromise) return initPromise;
      if (ctx) return ctx.resume();
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();

      var src = window.PAULA_DSP_SRC + "\n" + WORKLET_WRAPPER;

      if (!ctx.audioWorklet) {
        initFallback();
        initPromise = ctx.resume();
        return initPromise;
      }

      // Modulen lastes fra en data-URL. Chrome nekter å laste worklet-moduler
      // fra blob-URL når siden selv er åpnet fra file://, mens data-URL slipper
      // gjennom begge steder — og da fungerer siden uten webserver.
      var dataUrl = "data:application/javascript," + encodeURIComponent(src);
      var blobUrl = null;

      initPromise = ctx.audioWorklet.addModule(dataUrl).catch(function () {
        blobUrl = URL.createObjectURL(new Blob([src], { type: "application/javascript" }));
        return ctx.audioWorklet.addModule(blobUrl);
      }).then(function () {
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        node = new AudioWorkletNode(ctx, "paula-processor", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2]
        });
        node.port.onmessage = function (e) {
          if (e.data.type === "info" && engine.onInfo) engine.onInfo(e.data.info);
        };
        node.connect(ctx.destination);
        markReady();
        return ctx.resume();
      }).catch(function (err) {
        console.warn("AudioWorklet kunne ikke lastes, faller tilbake til ScriptProcessor:", err);
        initFallback();
        return ctx.resume();
      });
      return initPromise;
    },

    // Sender en kommando videre til Paula-kjernen.
    send: function (cmd, args) {
      post({ cmd: cmd, args: args || [] });
    },

    sendSample: function (idx, inst) {
      var copy = new Int8Array(inst.data);
      post({
        cmd: "sample", idx: idx, data: copy.buffer,
        loopStart: inst.loopStart, loopLen: inst.loopLen,
        volume: inst.volume, finetune: inst.finetune
      }, [copy.buffer]);
    },

    context: function () { return ctx; },

    // ----------------------------------------------------------------
    // Offline-render: samme kjerne, ingen worklet.
    // ----------------------------------------------------------------
    renderOffline: function (song, instruments, opts) {
      opts = opts || {};
      var sr = opts.sampleRate || 44100;
      var maxSec = opts.maxSeconds || 600;
      var make = new Function(window.PAULA_DSP_SRC + "\nreturn createPaula;")();
      var p = make(sr);
      instruments.forEach(function (inst, i) {
        if (inst && inst.data && inst.data.length) {
          p.setSample(i + 1, inst.data, inst.loopStart, inst.loopLen, inst.volume, inst.finetune);
        }
      });
      p.setSong(song);
      p.setMaster(opts.master === undefined ? 0.75 : opts.master);
      p.setSeparation(opts.separation === undefined ? 1 : opts.separation);
      p.setLed(!!opts.led);
      p.setModel(opts.model || "a500");
      p.play(0, 0, false);

      var block = 4096;
      var bl = new Float32Array(block), br = new Float32Array(block);
      var chunksL = [], chunksR = [], total = 0;
      var limit = Math.floor(sr * maxSec);
      while (total < limit) {
        p.process(bl, br, block);
        chunksL.push(bl.slice(0));
        chunksR.push(br.slice(0));
        total += block;
        if (p.isEnded()) break;
      }
      // La etterklangen fra filtrene få dø ut.
      p.process(bl, br, block);
      chunksL.push(bl.slice(0)); chunksR.push(br.slice(0)); total += block;

      var left = new Float32Array(total), right = new Float32Array(total), off = 0;
      for (var i = 0; i < chunksL.length; i++) {
        left.set(chunksL[i], off); right.set(chunksR[i], off); off += chunksL[i].length;
      }
      return { left: left, right: right, sampleRate: sr };
    },

    // Samme render, men i en Web Worker slik at siden ikke fryser mens lange
    // sanger rendres. onProgress får sekunder rendret så langt. Faller tilbake
    // til renderOffline om workere ikke kan startes (gamle nettlesere).
    renderOfflineAsync: function (song, instruments, opts, onProgress) {
      var self = this;
      opts = opts || {};
      return new Promise(function (resolve, reject) {
        var src = window.PAULA_DSP_SRC + "\n" + RENDER_WORKER;
        var worker = null, url = null;
        try {
          try { worker = new Worker("data:application/javascript," + encodeURIComponent(src)); }
          catch (e1) {
            url = URL.createObjectURL(new Blob([src], { type: "application/javascript" }));
            worker = new Worker(url);
          }
        } catch (e2) {
          try { resolve(self.renderOffline(song, instruments, opts)); } catch (e3) { reject(e3); }
          return;
        }
        var done = function () { worker.terminate(); if (url) URL.revokeObjectURL(url); };
        worker.onmessage = function (e) {
          var m = e.data;
          if (m.type === "progress") { if (onProgress) onProgress(m.seconds); return; }
          if (m.type === "done") {
            done();
            resolve({ left: new Float32Array(m.left), right: new Float32Array(m.right), sampleRate: m.sampleRate });
          } else if (m.type === "error") { done(); reject(new Error(m.message)); }
        };
        worker.onerror = function (e) {
          done();
          // Workeren nektet (typisk CSP): gjør det på hovedtråden i stedet.
          try { resolve(self.renderOffline(song, instruments, opts)); } catch (e3) { reject(e3); }
        };
        var samples = instruments.map(function (inst) {
          return inst && inst.data && inst.data.length ? {
            data: new Int8Array(inst.data).buffer, loopStart: inst.loopStart, loopLen: inst.loopLen,
            volume: inst.volume, finetune: inst.finetune
          } : null;
        });
        worker.postMessage({ song: song, samples: samples, opts: {
          sampleRate: opts.sampleRate || 44100, maxSeconds: opts.maxSeconds || 600,
          master: opts.master === undefined ? 0.75 : opts.master,
          separation: opts.separation === undefined ? 1 : opts.separation,
          led: !!opts.led, model: opts.model || "a500"
        } });
      });
    },

    // 16-bits stereo-WAV.
    wavBlob: function (rendered) {
      var n = rendered.left.length;
      var buf = new ArrayBuffer(44 + n * 4);
      var v = new DataView(buf);
      function str(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
      str(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); str(8, "WAVE");
      str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
      v.setUint16(22, 2, true); v.setUint32(24, rendered.sampleRate, true);
      v.setUint32(28, rendered.sampleRate * 4, true); v.setUint16(32, 4, true);
      v.setUint16(34, 16, true);
      str(36, "data"); v.setUint32(40, n * 4, true);
      var off = 44;
      for (var i = 0; i < n; i++) {
        var l = Math.max(-1, Math.min(1, rendered.left[i]));
        var r = Math.max(-1, Math.min(1, rendered.right[i]));
        v.setInt16(off, l * 32767, true); off += 2;
        v.setInt16(off, r * 32767, true); off += 2;
      }
      return new Blob([buf], { type: "audio/wav" });
    }
  };

  // Siste utvei: samme kjerne, men på hovedtråden. Fungerer overalt, men kan
  // hakke når grensesnittet jobber hardt.
  function initFallback() {
    var make = new Function(window.PAULA_DSP_SRC + "\nreturn createPaula;")();
    fallbackPaula = make(ctx.sampleRate);
    fallback = ctx.createScriptProcessor(1024, 0, 2);
    var acc = 0;
    fallback.onaudioprocess = function (e) {
      var l = e.outputBuffer.getChannelData(0);
      var r = e.outputBuffer.getChannelData(1);
      fallbackPaula.process(l, r, l.length);
      acc += l.length;
      if (acc >= ctx.sampleRate / 30) {
        acc = 0;
        if (engine.onInfo) engine.onInfo(fallbackPaula.getInfo());
      }
    };
    fallback.connect(ctx.destination);
    markReady();
  }

  function markReady() {
    started = true;
    engine.ready = true;
    pending.forEach(function (p) { post(p); });
    pending = [];
  }

  function post(msg, transfer) {
    if (!started) { pending.push(msg); return; }
    if (node) {
      node.port.postMessage(msg, transfer || []);
    } else if (fallbackPaula) {
      if (msg.cmd === "sample") {
        fallbackPaula.setSample(msg.idx, new Int8Array(msg.data), msg.loopStart, msg.loopLen, msg.volume, msg.finetune);
      } else if (fallbackPaula[msg.cmd]) {
        fallbackPaula[msg.cmd].apply(null, msg.args || []);
      }
    }
  }

  window.PaulaEngine = engine;
})();
