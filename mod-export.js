// mod-export.js — skriver sangen som en ekte ProTracker-modul (.MOD).
//
// Dette er hele poenget med å holde seg innenfor Paulas begrensninger: filen
// som kommer ut kan spilles i ProTracker på en ekte Amiga, i en emulator eller
// i en hvilken som helst modulspiller — ikke bare her.
//
// Filoppbygging (M.K., 4 kanaler, 31 samples):
//   0      20 byte   sangtittel
//   20     31 x 30   sample-hoder (navn, lengde, finetune, volum, loop)
//   950    1 byte    antall posisjoner i ordrelisten
//   951    1 byte    restart-posisjon (konvensjonelt 127)
//   952    128 byte  ordrelisten
//   1080   4 byte    "M.K."
//   1084   n x 1024  mønstre, 64 rader x 4 kanaler x 4 byte
//   ...              sample-data, 8-bits signert
//
// Notecelle (4 byte):
//   b0 = sample-hi-nibble | periodens øvre 4 bit
//   b1 = periodens nedre 8 bit
//   b2 = sample-lo-nibble << 4 | effekt
//   b3 = effektparameter

(function () {
  "use strict";

  var MOD_ROWS = 64;
  var MAX_SAMPLES = 31;
  var MAX_ORDERS = 128;
  var MAX_SAMPLE_BYTES = 131070;   // 65535 ord

  function writeAscii(view, off, str, len) {
    for (var i = 0; i < len; i++) {
      var c = i < str.length ? str.charCodeAt(i) : 0;
      view.setUint8(off + i, c > 127 ? 63 : c);   // MOD-hoder er ren ASCII
    }
  }

  // song: PaulaSong-modellen. instruments: ferdig rendrede instrumenter
  // (PaulaInstruments.render), i samme rekkefølge som song.instruments.
  function build(song, instruments) {
    var warnings = [];

    var insts = instruments.slice(0, MAX_SAMPLES);
    if (instruments.length > MAX_SAMPLES) {
      warnings.push("Modulformatet har plass til 31 instrumenter — " +
        (instruments.length - MAX_SAMPLES) + " ble utelatt.");
    }

    var orders = song.orders.slice(0, MAX_ORDERS);
    if (song.orders.length > MAX_ORDERS) {
      warnings.push("Ordrelisten er kuttet til 128 posisjoner.");
    }

    // Alle mønstre opp til høyeste brukte indeks må skrives.
    var maxPat = 0;
    orders.forEach(function (o) { if (o.pat > maxPat) maxPat = o.pat; });
    var numPatterns = maxPat + 1;

    var sampleBytes = 0;
    insts.forEach(function (inst) {
      var len = inst && inst.data ? inst.data.length : 0;
      if (len > MAX_SAMPLE_BYTES) {
        warnings.push("Instrumentet «" + inst.name + "» er lengre enn 128 KB og ble kuttet.");
        len = MAX_SAMPLE_BYTES;
      }
      sampleBytes += len - (len % 2);
    });

    var size = 1084 + numPatterns * 1024 + sampleBytes;
    var buf = new ArrayBuffer(size);
    var v = new DataView(buf);

    // --- tittel og sample-hoder ---
    writeAscii(v, 0, song.title || "", 20);

    for (var i = 0; i < MAX_SAMPLES; i++) {
      var off = 20 + i * 30;
      var inst = insts[i];
      if (!inst || !inst.data || !inst.data.length) {
        writeAscii(v, off, "", 22);
        v.setUint16(off + 22, 0, false);
        v.setUint8(off + 24, 0);
        v.setUint8(off + 25, 0);
        v.setUint16(off + 26, 0, false);
        v.setUint16(off + 28, 1, false);   // 1 ord = "ingen loop"
        continue;
      }
      var len = Math.min(inst.data.length, MAX_SAMPLE_BYTES);
      len -= len % 2;
      writeAscii(v, off, inst.name || "", 22);
      v.setUint16(off + 22, len / 2, false);
      v.setUint8(off + 24, inst.finetune < 0 ? inst.finetune + 16 : inst.finetune);
      v.setUint8(off + 25, Math.max(0, Math.min(64, inst.volume)));
      if (inst.loopLen > 1 && inst.loopStart + inst.loopLen <= len) {
        v.setUint16(off + 26, inst.loopStart / 2, false);
        v.setUint16(off + 28, inst.loopLen / 2, false);
      } else {
        v.setUint16(off + 26, 0, false);
        v.setUint16(off + 28, 1, false);
      }
    }

    // --- ordreliste ---
    v.setUint8(950, orders.length);
    v.setUint8(951, 127);
    for (var o = 0; o < MAX_ORDERS; o++) {
      v.setUint8(952 + o, o < orders.length ? (orders[o].pat & 0x7F) : 0);
    }
    writeAscii(v, 1080, "M.K.", 4);

    // --- mønstre ---
    var PERIODS = window.PAULA_PERIODS;
    for (var p = 0; p < numPatterns; p++) {
      var pat = song.patterns[p];
      var base = 1084 + p * 1024;
      if (!pat) continue;
      if (pat.rows > MOD_ROWS) {
        warnings.push("Mønster " + (p + 1) + " har " + pat.rows +
          " rader; modulformatet tar 64, resten ble kuttet.");
      }
      var rows = Math.min(pat.rows, MOD_ROWS);
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < 4; c++) {
          var idx = (r * 4 + c) * 4;
          var note = pat.data[idx];
          var inst2 = pat.data[idx + 1];
          var fx = pat.data[idx + 2];
          var param = pat.data[idx + 3];
          var period = note >= 0 ? PERIODS[note] : 0;
          var cell = base + (r * 4 + c) * 4;
          v.setUint8(cell, (inst2 & 0xF0) | ((period >> 8) & 0x0F));
          v.setUint8(cell + 1, period & 0xFF);
          v.setUint8(cell + 2, ((inst2 & 0x0F) << 4) | (fx & 0x0F));
          v.setUint8(cell + 3, param & 0xFF);
        }
      }
    }

    // --- sample-data ---
    var off2 = 1084 + numPatterns * 1024;
    insts.forEach(function (inst) {
      if (!inst || !inst.data) return;
      var len = Math.min(inst.data.length, MAX_SAMPLE_BYTES);
      len -= len % 2;
      for (var k = 0; k < len; k++) v.setInt8(off2 + k, inst.data[k]);
      off2 += len;
    });

    return { buffer: buf, warnings: warnings };
  }

  function blob(song, instruments) {
    var r = build(song, instruments);
    return { blob: new Blob([r.buffer], { type: "application/octet-stream" }), warnings: r.warnings };
  }

  window.PaulaMod = { build: build, blob: blob, MOD_ROWS: MOD_ROWS, MAX_SAMPLES: MAX_SAMPLES };
})();
