// app.js — navet: holder sangen, de rendrede instrumentene og forbindelsen til
// lydmotoren. Grensesnittfilene snakker bare med App, aldri med motoren direkte.

(function () {
  "use strict";

  var S = window.PaulaSong;
  var INS = window.PaulaInstruments;
  var STORAGE_KEY = "paulapop-song";
  var PREFS_KEY = "paulapop-prefs";
  var UNDO_MAX = 100;

  var listeners = {};

  var App = {
    song: null,
    instruments: [],          // rendrede samples, parallelt med song.instruments
    selectedInst: 0,
    selectedOrder: 0,
    curPattern: 0,
    cursor: { row: 0, ch: 0, field: 0 },   // field: 0 note, 1 instrument, 2 effekt
    octave: 1,
    step: 1,
    scaleLock: false,
    editMode: true,
    playing: false,
    playingWhat: null,
    audioReady: false,
    muted: [false, false, false, false],
    solo: [false, false, false, false],
    _lastJamCh: 0,

    // Innstillinger som ikke hører til sangen, men til brukeren: huskes mellom økter.
    prefs: {
      led: false,
      model: "a500",
      separation: 75,
      master: 75,
      octave: 1,
      step: 1,
      notepad: false
    },

    // --- hendelser ----------------------------------------------------
    on: function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
    emit: function (evt, data) { (listeners[evt] || []).forEach(function (f) { f(data); }); },

    // --- oppstart -----------------------------------------------------
    boot: function () {
      var saved = null;
      try {
        var t = localStorage.getItem(STORAGE_KEY);
        if (t) saved = S.deserialize(t);
      } catch (e) { /* skadet lagring skal ikke stoppe oppstarten */ }
      try {
        var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
        Object.keys(p).forEach(function (k) { if (k in App.prefs) App.prefs[k] = p[k]; });
      } catch (e) { /* som over */ }
      this.octave = this.prefs.octave;
      this.step = this.prefs.step;
      this.setSong(saved || window.PAULA_DEMO());
    },

    savePrefs: function () {
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)); } catch (e) { /* ikke kritisk */ }
    },

    startAudio: function () {
      var self = this;
      return window.PaulaEngine.init().then(function () {
        self.audioReady = true;
        self.syncAll();
        window.PaulaEngine.send("setModel", [self.prefs.model || "a500"]);
        window.PaulaEngine.send("setLed", [!!self.prefs.led]);
        window.PaulaEngine.send("setSeparation", [self.prefs.separation / 100]);
        window.PaulaEngine.send("setMaster", [self.prefs.master / 100]);
        self.syncMutes();
        var startup = document.getElementById("startup");
        if (startup && !startup.hidden) startup.hidden = true;
        self.emit("audioReady");
      });
    },

    // Starter lyd sømløst ved første brukerhandling om den ikke allerede er i gang.
    ensureAudio: function () {
      if (this.audioReady) return Promise.resolve();
      return this.startAudio();
    },

    // --- kanal-demp og solo -------------------------------------------
    isChannelMuted: function (ch) {
      var anySolo = this.solo[0] || this.solo[1] || this.solo[2] || this.solo[3];
      if (anySolo) return !this.solo[ch];
      return !!this.muted[ch];
    },

    toggleMute: function (ch) {
      this.muted[ch] = !this.muted[ch];
      if (this.muted[ch] && this.solo[ch]) this.solo[ch] = false;
      this.syncMutes();
      this.emit("channels");
    },

    toggleSolo: function (ch) {
      this.solo[ch] = !this.solo[ch];
      if (this.solo[ch]) this.muted[ch] = false;
      this.syncMutes();
      this.emit("channels");
    },

    syncMutes: function () {
      if (!this.audioReady) return;
      for (var c = 0; c < 4; c++) {
        window.PaulaEngine.send("setMute", [c, this.isChannelMuted(c)]);
      }
    },

    setModel: function (model) {
      this.prefs.model = model === "a1200" ? "a1200" : "a500";
      this.savePrefs();
      if (this.audioReady) window.PaulaEngine.send("setModel", [this.prefs.model]);
      this.emit("audioOpts");
    },

    setLed: function (on) {
      this.prefs.led = !!on;
      this.savePrefs();
      if (this.audioReady) window.PaulaEngine.send("setLed", [this.prefs.led]);
      this.emit("audioOpts");
    },

    // --- sang ---------------------------------------------------------
    setSong: function (song) {
      if (this.playing) this.stop();
      this.song = song;
      this.curPattern = song.orders.length ? song.orders[0].pat : 0;
      this.selectedOrder = 0;
      this.cursor = { row: 0, ch: 0, field: 0 };
      this.selectedInst = Math.min(this.selectedInst, Math.max(0, song.instruments.length - 1));
      this.undoStack = [];
      this.redoStack = [];
      this.renderInstruments();
      this.emit("song");
      this.emit("orders");
      this.emit("pattern");
      this.emit("instruments");
      this.emit("undo");
      if (this.audioReady) this.syncAll();
      this.save();
    },

    pattern: function () { return this.song.patterns[this.curPattern]; },

    // Bygger alle instrumentene på nytt og sender dem til lydtråden.
    renderInstruments: function () {
      this.instruments = this.song.instruments.map(function (spec) {
        try { return INS.render(spec); }
        catch (e) {
          console.warn("Kunne ikke bygge instrumentet «" + spec.name + "»:", e);
          return { name: spec.name, data: new Int8Array(2), loopStart: 0, loopLen: 0, volume: 0, finetune: 0 };
        }
      });
      if (this.audioReady) {
        window.PaulaEngine.send("clearSamples", []);
        this.instruments.forEach(function (inst, i) {
          window.PaulaEngine.sendSample(i + 1, inst);
        });
      }
    },

    rebuildInstrument: function (i) {
      var inst = INS.render(this.song.instruments[i]);
      this.instruments[i] = inst;
      if (this.audioReady) window.PaulaEngine.sendSample(i + 1, inst);
      this.emit("inst", i);
      this.save();
    },

    syncSong: function () {
      if (!this.audioReady) return;
      window.PaulaEngine.send("setSong", [S.toEngineSong(this.song)]);
    },

    syncAll: function () {
      window.PaulaEngine.send("clearSamples", []);
      this.instruments.forEach(function (inst, i) { window.PaulaEngine.sendSample(i + 1, inst); });
      this.syncSong();
    },

    // Kalles etter enhver endring i mønsteret.
    changed: function (ordersChanged) {
      this.syncSong();
      if (ordersChanged) this.emit("orders");
      this.emit("pattern");
      this.save();
    },

    // --- angre / gjør om ---------------------------------------------
    // Et mønster er 64 × 4 × 4 tall. Å kopiere hele mønsteret før hver
    // endring er billigere enn å være smart, og gjør angring feilfri.
    undoStack: [],
    redoStack: [],

    snapshot: function (label) {
      var pat = this.pattern();
      if (!pat) return;
      this.undoStack.push({ pat: this.curPattern, data: new Int16Array(pat.data), label: label || "" });
      if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
      this.redoStack = [];
      this.emit("undo");
    },

    undo: function () { this._swap(this.undoStack, this.redoStack, "Angret"); },
    redo: function () { this._swap(this.redoStack, this.undoStack, "Gjorde om"); },

    _swap: function (from, to, verb) {
      var s = from.pop();
      if (!s) return;
      var pat = this.song.patterns[s.pat];
      if (!pat) return;
      to.push({ pat: s.pat, data: new Int16Array(pat.data), label: s.label });
      pat.data.set(s.data);
      if (this.curPattern !== s.pat) {
        var idx = -1;
        for (var i = 0; i < this.song.orders.length; i++) {
          if (this.song.orders[i].pat === s.pat) { idx = i; break; }
        }
        if (idx >= 0) this.selectedOrder = idx;
        this.curPattern = s.pat;
      }
      this.changed(true);
      this.emit("rebuild");
      this.emit("undo");
      this.status(verb + (s.label ? ": " + s.label : ""));
    },

    // --- transport ----------------------------------------------------
    play: function () {
      var self = this;
      this.ensureAudio().then(function () {
        self.syncSong();
        window.PaulaEngine.send("play", [self.selectedOrder, 0, true]);
        self.playing = true;
        self.playingWhat = "song";
        self.emit("transport");
      }).catch(function (err) {
        self.status("Lyden kunne ikke startes: " + (err && err.message ? err.message : err), true);
      });
    },

    playPattern: function () {
      var self = this;
      this.ensureAudio().then(function () {
        self.syncSong();
        window.PaulaEngine.send("playPattern", [self.curPattern, 0]);
        self.playing = true;
        self.playingWhat = "pattern";
        self.emit("transport");
      }).catch(function (err) {
        self.status("Lyden kunne ikke startes: " + (err && err.message ? err.message : err), true);
      });
    },

    stop: function () {
      if (this.audioReady) window.PaulaEngine.send("stop", []);
      this.playing = false;
      this.playingWhat = null;
      this.emit("transport");
    },

    toggle: function () {
      if (this.playing) this.stop(); else this.play();
    },

    // Spiller en enkelt tone — brukes av tastaturet, pianoet og instrumenteditoren.
    // opts.hold: true = holdes til jamStop() kalles. Ellers slippes loopede
    // instrumenter pent etter durationMs (standard 450 ms) så de ikke henger igjen.
    jam: function (note, instIdx, opts) {
      var self = this;
      opts = opts || {};
      var idx = instIdx === undefined ? this.selectedInst : instIdx;
      if (idx < 0 || idx >= this.instruments.length) return;
      var ch = this.playing ? 3 : 0;
      this._lastJamCh = ch;
      var dur = opts.hold ? 0 : (opts.durationMs === undefined ? 450 : opts.durationMs);
      this.ensureAudio().then(function () {
        window.PaulaEngine.send("jam", [ch, note, idx + 1, dur]);
        self.emit("jam", { note: note, instIdx: idx, active: true });
      }).catch(function () { /* ignorer om nettleser blokkerer før gest */ });
    },

    jamStop: function () {
      if (!this.audioReady || this.playing) return;
      window.PaulaEngine.send("jamStop", [this._lastJamCh]);
      this.emit("jam", { active: false });
    },

    // --- tilbakemelding -----------------------------------------------
    // Én statuslinje nederst, lest opp av skjermlesere (aria-live).
    status: function (msg, isError) {
      var el = document.getElementById("status");
      if (!el) return;
      el.textContent = msg;
      el.classList.toggle("err", !!isError);
      el.classList.add("show");
      clearTimeout(this._statusTimer);
      this._statusTimer = setTimeout(function () { el.classList.remove("show"); }, isError ? 6000 : 3200);
    },

    // Tilgjengelig bekreftelsesdialog (erstatter nettleserens native confirm()).
    confirm: function (opts) {
      var dlg = document.getElementById("confirm-modal");
      if (!dlg) return Promise.resolve(window.confirm(opts.message || ""));
      var prevFocus = document.activeElement;
      document.getElementById("confirm-title").textContent = opts.title || "Bekreft";
      document.getElementById("confirm-body").textContent = opts.message || "";
      var okBtn = document.getElementById("confirm-ok");
      var cancelBtn = document.getElementById("confirm-cancel");
      var extraBtn = document.getElementById("confirm-extra");
      okBtn.textContent = opts.okText || "Bekreft";
      cancelBtn.textContent = opts.cancelText || "Avbryt";
      if (opts.extraText && opts.onExtra) {
        extraBtn.textContent = opts.extraText;
        extraBtn.hidden = false;
      } else {
        extraBtn.hidden = true;
      }
      dlg.hidden = false;
      cancelBtn.focus();

      return new Promise(function (resolve) {
        function close(result) {
          dlg.hidden = true;
          okBtn.removeEventListener("click", onOk);
          cancelBtn.removeEventListener("click", onCancel);
          extraBtn.removeEventListener("click", onExtra);
          dlg.removeEventListener("click", onBackdrop);
          document.removeEventListener("keydown", onKey, true);
          if (prevFocus && prevFocus.focus) prevFocus.focus();
          resolve(result);
        }
        function onOk() { close(true); }
        function onCancel() { close(false); }
        function onExtra() { if (opts.onExtra) opts.onExtra(); }
        function onBackdrop(e) { if (e.target === dlg) close(false); }
        function onKey(e) {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); }
        }
        okBtn.addEventListener("click", onOk);
        cancelBtn.addEventListener("click", onCancel);
        extraBtn.addEventListener("click", onExtra);
        dlg.addEventListener("click", onBackdrop);
        document.addEventListener("keydown", onKey, true);
      });
    },

    // --- lagring ------------------------------------------------------
    save: function () {
      var self = this;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(function () {
        try {
          localStorage.setItem(STORAGE_KEY, S.serialize(self.song));
          self.emit("saved");
        } catch (e) { /* full lagring eller privat modus — ikke kritisk */ }
      }, 400);
    },

    download: function (blob, filename) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    },

    // Filnavn ut fra sangtittelen.
    slug: function () {
      return (this.song.title || "sang").toLowerCase()
        .replace(/[æå]/g, "a").replace(/ø/g, "o")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sang";
    }
  };

  window.App = App;

  document.addEventListener("DOMContentLoaded", function () {
    App.boot();

    window.PaulaEngine.onInfo = function (info) {
      // Motoren er fasiten på om det spilles: sangen kan ha stoppet av seg
      // selv (Dxx uten loop, eller slutten av mønsteret).
      if (App.playing && !info.playing) {
        App.playing = false;
        App.playingWhat = null;
        App.emit("transport");
      }
      // Synk LED-knappen dersom en E0x-effekt i sangen slo filteret av/på.
      if (info.playing && !!info.led !== !!App.prefs.led) {
        App.prefs.led = !!info.led;
        App.emit("audioOpts");
      }
      App.emit("pos", info);
    };

    var startBtn = document.getElementById("start-ok");
    var startPlayBtn = document.getElementById("start-play");
    var startup = document.getElementById("startup");

    function bootFromModal(autoPlay) {
      startBtn.disabled = true;
      if (startPlayBtn) startPlayBtn.disabled = true;
      startBtn.textContent = "Starter …";
      App.startAudio().then(function () {
        startup.hidden = true;
        var g = document.getElementById("grid");
        if (g) g.focus({ preventScroll: true });
        if (autoPlay) {
          App.play();
          App.status("Spiller «" + App.song.title + "». Trykk mellomrom for å stoppe.");
        } else {
          App.status("Lyden er klar. Trykk mellomrom for å spille sangen.");
        }
      }).catch(function (err) {
        startBtn.disabled = false;
        if (startPlayBtn) startPlayBtn.disabled = false;
        startBtn.textContent = "Prøv igjen";
        var e = document.getElementById("start-err");
        e.textContent = "Lyden kunne ikke startes: " + (err && err.message ? err.message : err);
        e.hidden = false;
      });
    }

    startBtn.addEventListener("click", function () { bootFromModal(false); });
    if (startPlayBtn) startPlayBtn.addEventListener("click", function () { bootFromModal(true); });
    startBtn.focus();
  });
})();
