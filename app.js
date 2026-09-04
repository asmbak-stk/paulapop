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
    audioReady: false,

    // Innstillinger som ikke hører til sangen, men til brukeren: huskes mellom økter.
    prefs: { led: false, separation: 75, master: 75, octave: 1, step: 1, notepad: false },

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
        window.PaulaEngine.send("setLed", [!!self.prefs.led]);
        window.PaulaEngine.send("setSeparation", [self.prefs.separation / 100]);
        window.PaulaEngine.send("setMaster", [self.prefs.master / 100]);
      });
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
      this.instruments.forEach(function (inst, i) { window.PaulaEngine.sendSample(i + 1, inst); });
      this.syncSong();
    },

    // Kalles etter enhver endring i mønsteret.
    changed: function () {
      this.syncSong();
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
        // Vis mønsteret som ble endret, ellers ser man ikke hva som skjedde.
        var idx = -1;
        for (var i = 0; i < this.song.orders.length; i++) {
          if (this.song.orders[i].pat === s.pat) { idx = i; break; }
        }
        if (idx >= 0) this.selectedOrder = idx;
        this.curPattern = s.pat;
      }
      this.changed();
      this.emit("rebuild");
      this.emit("undo");
      this.status(verb + (s.label ? ": " + s.label : ""));
    },

    // --- transport ----------------------------------------------------
    play: function () {
      if (!this.audioReady) { this.status("Trykk «Start lyden» først.", true); return; }
      this.syncSong();
      window.PaulaEngine.send("play", [this.selectedOrder, 0, true]);
      this.playing = true;
      this.playingWhat = "song";
      this.emit("transport");
    },

    playPattern: function () {
      if (!this.audioReady) { this.status("Trykk «Start lyden» først.", true); return; }
      this.syncSong();
      window.PaulaEngine.send("playPattern", [this.curPattern, 0]);
      this.playing = true;
      this.playingWhat = "pattern";
      this.emit("transport");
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

    // Spiller en enkelt tone — brukes av tastaturet og instrumenteditoren.
    // Bruker kanal 4 når sangen går, ellers kanal 1, så jamming ikke stjeler
    // en kanal som spiller noe viktig.
    jam: function (note, instIdx) {
      if (!this.audioReady) return;
      window.PaulaEngine.send("jam", [this.playing ? 3 : 0, note, instIdx + 1]);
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
      this._statusTimer = setTimeout(function () { el.classList.remove("show"); }, isError ? 6000 : 3000);
    },

    // --- lagring ------------------------------------------------------
    save: function () {
      var self = this;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(function () {
        try { localStorage.setItem(STORAGE_KEY, S.serialize(self.song)); }
        catch (e) { /* full lagring eller privat modus — ikke kritisk */ }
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
      App.emit("pos", info);
    };

    var startBtn = document.getElementById("start-ok");
    var startup = document.getElementById("startup");
    startBtn.addEventListener("click", function () {
      startBtn.disabled = true;
      startBtn.textContent = "Starter …";
      App.startAudio().then(function () {
        startup.hidden = true;
        document.getElementById("grid").focus();
        App.status("Lyden er klar. Mellomrom spiller sangen.");
      }).catch(function (err) {
        startBtn.disabled = false;
        startBtn.textContent = "Prøv igjen";
        var e = document.getElementById("start-err");
        e.textContent = "Lyden kunne ikke startes: " + (err && err.message ? err.message : err);
        e.hidden = false;
      });
    });
    startBtn.focus();
  });
})();
