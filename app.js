// app.js — navet: holder sangen, de rendrede instrumentene og forbindelsen til
// lydmotoren. Grensesnittfilene snakker bare med App, aldri med motoren direkte.

(function () {
  "use strict";

  var S = window.PaulaSong;
  var INS = window.PaulaInstruments;
  var STORAGE_KEY = "paulapop-song";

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
      this.setSong(saved || window.PAULA_DEMO());
    },

    startAudio: function () {
      var self = this;
      return window.PaulaEngine.init().then(function () {
        self.audioReady = true;
        self.syncAll();
      });
    },

    // --- sang ---------------------------------------------------------
    setSong: function (song) {
      this.song = song;
      this.curPattern = song.orders.length ? song.orders[0].pat : 0;
      this.selectedOrder = 0;
      this.cursor = { row: 0, ch: 0, field: 0 };
      this.renderInstruments();
      this.emit("song");
      this.emit("pattern");
      this.emit("instruments");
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

    // --- transport ----------------------------------------------------
    play: function () {
      this.syncSong();
      window.PaulaEngine.send("play", [this.selectedOrder, 0, true]);
      this.playing = true;
      this.emit("transport");
    },

    playPattern: function () {
      this.syncSong();
      window.PaulaEngine.send("playPattern", [this.curPattern, 0]);
      this.playing = true;
      this.emit("transport");
    },

    stop: function () {
      window.PaulaEngine.send("stop", []);
      this.playing = false;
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
      App.emit("pos", info);
    };

    document.getElementById("start-ok").addEventListener("click", function () {
      App.startAudio().then(function () {
        document.getElementById("startup").style.display = "none";
        document.getElementById("grid").focus();
      });
    });
  });
})();
