// song-demo.js — demolåten «Nattbuss», bygget med de samme popverktøyene som
// ligger i grensesnittet. Den er ment som et utgangspunkt: bytt instrumenter,
// skriv over melodien, endre akkordrekken.
//
// Kanalfordeling. Paula panorerer hardt, så kanalene fordeles slik at
// rytmeseksjonen ikke havner helt på én side:
//   kanal 0 (venstre)  trommer
//   kanal 1 (høyre)    akkorder
//   kanal 2 (høyre)    bass
//   kanal 3 (venstre)  melodi
//
// A-moll. Vers går i–VI–III–VII, refrenget VI–VII–i–i.

window.PAULA_DEMO = function () {
  var S = window.PaulaSong;
  var song = S.newSong();

  song.title = "Nattbuss";
  song.bpm = 128;
  song.speed = 6;
  song.key = 9;          // A
  song.scale = "moll";
  song.rowsPerBar = 16;

  // Instrumentnumre følger rekkefølgen i presets.js.
  var I = {
    chipbass: 1, bassgitar: 3, chiplead: 5, pwm: 6, saglead: 7,
    kor: 9, stryk: 10, orgel: 12, harpe: 16, hit: 17,
    kick: 18, snare: 19, clap: 20, hat: 21, openhat: 22, cymbal: 23
  };
  var DRUMS = { k: I.kick, s: I.snare, h: I.hat, o: I.openhat, c: I.clap };

  var VERS = [0, 5, 2, 6];      // i – VI – III – VII
  var REFRENG = [5, 6, 0, 0];   // VI – VII – i – i

  var CH_TROMMER = 0, CH_AKKORD = 1, CH_BASS = 2, CH_MELODI = 3;

  function pattern(name) {
    var p = S.newPattern(64, name);
    song.patterns.push(p);
    return p;
  }

  function melody(pat, notes, inst) {
    notes.forEach(function (n) {
      S.setCell(pat, n[0], CH_MELODI, { note: n[1], inst: inst, fx: n[2] || 0, param: n[3] || 0 });
    });
  }

  // Paula har ingen note-av. Vil man at en loopet tone skal slutte, må man
  // sette volumet til null med C00 — akkurat som i ProTracker.
  function stop(pat, row) {
    S.setCell(pat, row, CH_MELODI, { note: S.NOTE_NONE, inst: 0, fx: 12, param: 0 });
  }

  song.patterns.length = 0;

  // --- 0: Intro -----------------------------------------------------------
  var intro = pattern("Intro");
  // Oktav 1: i A-moll gir det A-2, C-3, E-3 — en stigende brutt akkord som får
  // plass innenfor de tre oktavene Paula rekker.
  S.writeArpeggio(intro, CH_AKKORD, {
    degrees: VERS, key: song.key, scale: song.scale, octave: 1,
    inst: I.harpe, barsPerChord: 1, rowsPerBar: 16, every: 2, direction: "oppned"
  });
  S.writeBass(intro, CH_BASS, {
    degrees: VERS, key: song.key, scale: song.scale, octave: 0,
    inst: I.chipbass, barsPerChord: 1, rowsPerBar: 16, style: "hel"
  });
  // Et enslig cymbalslag på siste slag, som opptakt til verset.
  S.setCell(intro, 60, CH_TROMMER, { note: 12, inst: I.cymbal, fx: 0, param: 0 });

  // --- 1: Vers ------------------------------------------------------------
  var vers = pattern("Vers");
  S.writeDrums(vers, CH_TROMMER, { style: "Rolig vers", rowsPerBar: 16, instruments: DRUMS });
  S.writeBass(vers, CH_BASS, {
    degrees: VERS, key: song.key, scale: song.scale, octave: 0,
    inst: I.chipbass, barsPerChord: 1, rowsPerBar: 16, style: "atter"
  });
  S.writeChordStabs(vers, CH_AKKORD, {
    degrees: VERS, key: song.key, scale: song.scale, octave: 1,
    inst: I.kor, barsPerChord: 1, rowsPerBar: 16, every: 8
  });
  // Versmelodi: A-2 = 21, C-3 = 24, D = 26, E = 28, G = 31, A-3 = 33.
  melody(vers, [
    [0, 28], [4, 26], [8, 24], [14, 26],
    [16, 28], [20, 28], [24, 31], [30, 28],
    [32, 26], [36, 24], [40, 21], [46, 24],
    [48, 26], [52, 28], [56, 26], [62, 24]
  ], I.chiplead);
  stop(vers, 63);

  // --- 2: Refreng ---------------------------------------------------------
  var refreng = pattern("Refreng");
  S.writeDrums(refreng, CH_TROMMER, { style: "Pop-backbeat", rowsPerBar: 16, instruments: DRUMS });
  S.writeBass(refreng, CH_BASS, {
    degrees: REFRENG, key: song.key, scale: song.scale, octave: 0,
    inst: I.chipbass, barsPerChord: 1, rowsPerBar: 16, style: "oktav"
  });
  S.writeChordStabs(refreng, CH_AKKORD, {
    degrees: REFRENG, key: song.key, scale: song.scale, octave: 1,
    inst: I.pwm, barsPerChord: 1, rowsPerBar: 16, every: 4
  });
  // Refrengkroken ligger høyere og har lengre toner enn verset.
  melody(refreng, [
    [0, 33], [6, 31], [8, 29], [12, 31],
    [16, 31], [22, 33], [24, 35], [28, 33],
    [32, 33], [38, 28], [40, 31], [44, 28],
    [48, 26], [52, 28], [56, 33], [60, 33]
  ], I.saglead);
  stop(refreng, 63);

  // --- 3: Bro -------------------------------------------------------------
  var bro = pattern("Bro");
  S.writeDrums(bro, CH_TROMMER, { style: "Halvtempo", rowsPerBar: 16, instruments: DRUMS });
  S.writeChordStabs(bro, CH_AKKORD, {
    degrees: [3, 4, 5, 6], key: song.key, scale: song.scale, octave: 1,
    inst: I.stryk, barsPerChord: 1, rowsPerBar: 16, every: 16
  });
  S.writeBass(bro, CH_BASS, {
    degrees: [3, 4, 5, 6], key: song.key, scale: song.scale, octave: 0,
    inst: I.bassgitar, barsPerChord: 1, rowsPerBar: 16, style: "hel"
  });
  // Orkesterslag på hver takts start — obligatorisk i denne sjangeren.
  [0, 16, 32, 48].forEach(function (r) {
    S.setCell(bro, r, CH_MELODI, { note: 24, inst: I.hit, fx: 0, param: 0 });
  });

  // --- sangens form -------------------------------------------------------
  song.orders = [
    { pat: 0, label: "Intro" },
    { pat: 1, label: "Vers 1" },
    { pat: 1, label: "Vers 1" },
    { pat: 2, label: "Refreng" },
    { pat: 2, label: "Refreng" },
    { pat: 1, label: "Vers 2" },
    { pat: 3, label: "Bro" },
    { pat: 2, label: "Refreng" },
    { pat: 2, label: "Refreng" }
  ];

  return song;
};
