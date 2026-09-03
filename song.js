// song.js — datamodellen for sangen, og popverktøyene som skriver inn i den.
//
// Verktøyene genererer aldri lyd direkte. De skriver noter og effekter inn i
// mønsterrutenettet, akkurat som om du hadde tastet dem selv. Da forblir alt
// redigerbart, og alt havner uendret i en eksportert .MOD.

(function () {
  "use strict";

  var CHANNELS = 4;
  var FIELDS = 4;           // note, instrument, effekt, parameter
  var NOTE_NONE = -1;

  var NOTE_NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];

  // Paula rekker tre oktaver i ProTracker-formatet: C-1 til B-3.
  var MIN_NOTE = 0, MAX_NOTE = 35;

  var SCALES = {
    dur:            { label: "Dur", steps: [0, 2, 4, 5, 7, 9, 11] },
    moll:           { label: "Ren moll", steps: [0, 2, 3, 5, 7, 8, 10] },
    harmoniskMoll:  { label: "Harmonisk moll", steps: [0, 2, 3, 5, 7, 8, 11] },
    dorisk:         { label: "Dorisk", steps: [0, 2, 3, 5, 7, 9, 10] },
    miksolydisk:    { label: "Miksolydisk", steps: [0, 2, 4, 5, 7, 9, 10] },
    durPentaton:    { label: "Durpentaton", steps: [0, 2, 4, 7, 9] },
    mollPentaton:   { label: "Mollpentaton", steps: [0, 3, 5, 7, 10] }
  };

  // Akkordrekker som bærer det meste av popmusikken. Tallene er skalatrinn, ikke
  // faste akkorder: hvilke akkorder trinnene blir, avhenger av tonearten og
  // skalaen — trinn 6 er moll i dur, men dur i moll. Grensesnittet viser den
  // ferdige akkordrekken for valgt toneart ved siden av.
  var PROGRESSIONS = [
    { name: "1–5–6–4 (aksen)", degrees: [0, 4, 5, 3] },
    { name: "6–4–1–5", degrees: [5, 3, 0, 4] },
    { name: "1–6–4–5 (50-talls)", degrees: [0, 5, 3, 4] },
    { name: "1–4–5–4", degrees: [0, 3, 4, 3] },
    { name: "1–3–4–5", degrees: [0, 2, 3, 4] },
    { name: "2–5–1", degrees: [1, 4, 0, 0] },
    { name: "6–5–4–5", degrees: [5, 4, 3, 4] },
    { name: "1–5–4–5", degrees: [0, 4, 3, 4] },
    { name: "1–6–3–7 (moll-vers)", degrees: [0, 5, 2, 6] },
    { name: "6–7–1–1 (moll-refreng)", degrees: [5, 6, 0, 0] }
  ];

  // Trommemønstre over én takt (16 rader = 4 slag). k=basstromme, s=skarp, h=hi-hat,
  // o=åpen hi-hat, c=klapp. Punktum = ingenting.
  var DRUM_STYLES = [
    { name: "Four-on-the-floor", bar: "k.hhk.hhk.hhk.ho" },
    { name: "Pop-backbeat",      bar: "k.h.s.h.k.hkc.h." },
    { name: "Breakbeat",         bar: "k.hks.hkk.hks.ho" },
    { name: "Halvtempo",         bar: "k..h....s..h...o" },
    { name: "Diskett-disco",     bar: "khohkhohkhohkhoh" },
    { name: "Rolig vers",        bar: "k..h..h.s..h..h." }
  ];

  // ---------------------------------------------------------------------
  // Mønstre
  // ---------------------------------------------------------------------

  function newPattern(rows, name) {
    rows = rows || 64;
    var data = new Int16Array(rows * CHANNELS * FIELDS);
    for (var i = 0; i < data.length; i += FIELDS) data[i] = NOTE_NONE;
    return { name: name || "", rows: rows, data: data };
  }

  function cellIndex(pat, row, ch) { return (row * CHANNELS + ch) * FIELDS; }

  function getCell(pat, row, ch) {
    var i = cellIndex(pat, row, ch);
    return { note: pat.data[i], inst: pat.data[i + 1], fx: pat.data[i + 2], param: pat.data[i + 3] };
  }

  function setCell(pat, row, ch, c) {
    var i = cellIndex(pat, row, ch);
    if (c.note !== undefined) pat.data[i] = c.note;
    if (c.inst !== undefined) pat.data[i + 1] = c.inst;
    if (c.fx !== undefined) pat.data[i + 2] = c.fx;
    if (c.param !== undefined) pat.data[i + 3] = c.param;
  }

  function clearCell(pat, row, ch) {
    var i = cellIndex(pat, row, ch);
    pat.data[i] = NOTE_NONE; pat.data[i + 1] = 0; pat.data[i + 2] = 0; pat.data[i + 3] = 0;
  }

  function isEmpty(pat, row, ch) {
    var i = cellIndex(pat, row, ch);
    return pat.data[i] === NOTE_NONE && pat.data[i + 1] === 0 &&
           pat.data[i + 2] === 0 && pat.data[i + 3] === 0;
  }

  function clearChannel(pat, ch, from, to) {
    from = from || 0; to = to === undefined ? pat.rows : to;
    for (var r = from; r < to; r++) clearCell(pat, r, ch);
  }

  function clonePattern(pat, name) {
    return { name: name || pat.name, rows: pat.rows, data: new Int16Array(pat.data) };
  }

  // ---------------------------------------------------------------------
  // Noter og skalaer
  // ---------------------------------------------------------------------

  function noteName(n) {
    if (n === NOTE_NONE || n < 0) return "---";
    return NOTE_NAMES[n % 12] + (1 + Math.floor(n / 12));
  }

  function clampNote(n) {
    return n < MIN_NOTE ? MIN_NOTE : n > MAX_NOTE ? MAX_NOTE : n;
  }

  // Tre oktaver er ikke mye, og en treklang som starter høyt i registeret kan
  // fort peke over B-3. Da flytter vi tonen en oktav ned i stedet for å klemme
  // den mot taket — ellers ville akkorden kollapse til samme tone om og om igjen.
  function fitNote(n) {
    while (n > MAX_NOTE) n -= 12;
    while (n < MIN_NOTE) n += 12;
    return n;
  }

  // Nærmeste tone i skalaen — brukes av skalalåsen ved noteinnmating.
  function snapToScale(note, key, scaleKey) {
    var steps = SCALES[scaleKey].steps;
    var rel = ((note - key) % 12 + 12) % 12;
    var best = steps[0], bestD = 99;
    for (var i = 0; i < steps.length; i++) {
      var d = Math.abs(steps[i] - rel);
      var d2 = Math.abs(steps[i] - rel + 12);
      var dd = Math.min(d, d2);
      if (dd < bestD) { bestD = dd; best = steps[i]; }
    }
    var out = note - rel + best;
    if (out - note > 6) out -= 12;
    if (note - out > 6) out += 12;
    return clampNote(out);
  }

  // Skalaer med sju toner har diatoniske treklanger; pentatone skalaer får
  // akkordene fra sin dur-/mollvariant.
  function chordScale(scaleKey) {
    if (scaleKey === "durPentaton") return "dur";
    if (scaleKey === "mollPentaton") return "moll";
    return scaleKey;
  }

  // Treklang (eventuelt firklang) på et skalatrinn. Kvaliteten faller ut av
  // skalaen selv — i dur blir trinn vi automatisk moll.
  function chordNotes(degree, key, scaleKey, octave, seventh) {
    var steps = SCALES[chordScale(scaleKey)].steps;
    var n = steps.length;
    var base = key + (octave || 0) * 12;
    var idx = [0, 2, 4];
    if (seventh) idx.push(6);
    return idx.map(function (o) {
      var d = degree + o;
      return base + steps[d % n] + 12 * Math.floor(d / n);
    });
  }

  // Romertall med riktig kasus: store for dur, små for moll, ° for forminsket.
  function romanFor(degree, key, scaleKey) {
    var c = chordNotes(degree, key, scaleKey, 0, false);
    var third = c[1] - c[0], fifth = c[2] - c[0];
    var numerals = ["I", "II", "III", "IV", "V", "VI", "VII"];
    var r = numerals[degree % 7];
    if (third === 3) r = r.toLowerCase();
    if (fifth === 6) r = r.toLowerCase() + "°";
    else if (third === 4 && fifth === 8) r = r + "+";
    return r;
  }

  function chordLabel(degree, key, scaleKey) {
    var c = chordNotes(degree, key, scaleKey, 0, false);
    var root = NOTE_NAMES[c[0] % 12].replace("-", "");
    var third = c[1] - c[0], fifth = c[2] - c[0];
    var q = third === 3 ? (fifth === 6 ? "dim" : "m") : (fifth === 8 ? "aug" : "");
    return root + q;
  }

  // ---------------------------------------------------------------------
  // Popverktøy — skriver noter og effekter inn i et mønster
  // ---------------------------------------------------------------------

  // Fordeler akkordrekken utover radene i mønsteret.
  function chordSpans(pat, degrees, barsPerChord, rowsPerBar) {
    rowsPerBar = rowsPerBar || 16;
    var spanRows = Math.max(1, Math.round(barsPerChord * rowsPerBar));
    var spans = [];
    var i = 0;
    for (var r = 0; r < pat.rows; r += spanRows) {
      spans.push({ from: r, to: Math.min(pat.rows, r + spanRows), degree: degrees[i % degrees.length] });
      i++;
    }
    return spans;
  }

  // Akkordstøt der hele treklangen ligger i ÉN kanal via arpeggio-effekten 0xy.
  // Dette er hovedtrikset for å få akkorder på en maskin med fire kanaler:
  // Paula spiller egentlig bare grunntonen, men bytter tonehøyde hver tick.
  function writeChordStabs(pat, ch, opts) {
    var spans = chordSpans(pat, opts.degrees, opts.barsPerChord, opts.rowsPerBar);
    if (opts.replace !== false) clearChannel(pat, ch);
    spans.forEach(function (sp) {
      var c = chordNotes(sp.degree, opts.key, opts.scale, opts.octave, false);
      var root = fitNote(c[0]);
      var x = Math.min(15, c[1] - c[0]);
      var y = Math.min(15, c[2] - c[0]);
      var step = opts.every || (sp.to - sp.from);
      for (var r = sp.from; r < sp.to; r += step) {
        setCell(pat, r, ch, { note: root, inst: opts.inst, fx: 0, param: (x << 4) | y });
      }
    });
  }

  // Brutt akkord — én tone per rad. Den andre klassiske måten å få
  // akkordfølelse ut av én kanal.
  function writeArpeggio(pat, ch, opts) {
    var spans = chordSpans(pat, opts.degrees, opts.barsPerChord, opts.rowsPerBar);
    if (opts.replace !== false) clearChannel(pat, ch);
    var step = opts.every || 2;
    spans.forEach(function (sp) {
      var c = chordNotes(sp.degree, opts.key, opts.scale, opts.octave, opts.seventh);
      var order = [];
      for (var i = 0; i < c.length; i++) order.push(c[i]);
      if (opts.direction === "ned") order.reverse();
      else if (opts.direction === "oppned") {
        for (var j = c.length - 2; j > 0; j--) order.push(c[j]);
      }
      var k = 0;
      for (var r = sp.from; r < sp.to; r += step) {
        var n = order[k % order.length];
        if (opts.spread && k > 0 && k % order.length === 0) n += 12;
        setCell(pat, r, ch, { note: fitNote(n), inst: opts.inst, fx: 0, param: 0 });
        k++;
      }
    });
  }

  // Basslinje fra samme akkordrekke.
  function writeBass(pat, ch, opts) {
    var spans = chordSpans(pat, opts.degrees, opts.barsPerChord, opts.rowsPerBar);
    if (opts.replace !== false) clearChannel(pat, ch);
    var style = opts.style || "atter";
    spans.forEach(function (sp) {
      var c = chordNotes(sp.degree, opts.key, opts.scale, opts.octave === undefined ? 0 : opts.octave, false);
      var root = fitNote(c[0]);
      var fifth = fitNote(c[2]);
      var len = sp.to - sp.from;
      if (style === "hel") {
        setCell(pat, sp.from, ch, { note: root, inst: opts.inst, fx: 0, param: 0 });
      } else if (style === "atter") {
        for (var r = sp.from; r < sp.to; r += 2) {
          setCell(pat, r, ch, { note: root, inst: opts.inst, fx: 0, param: 0 });
        }
      } else if (style === "oktav") {
        var k = 0;
        for (var r2 = sp.from; r2 < sp.to; r2 += 2) {
          setCell(pat, r2, ch, { note: fitNote(k % 2 ? root + 12 : root), inst: opts.inst, fx: 0, param: 0 });
          k++;
        }
      } else if (style === "gaaende") {
        var tones = [root, fifth, fitNote(root + 12), fifth];
        var m = 0;
        for (var r3 = sp.from; r3 < sp.to; r3 += Math.max(2, Math.floor(len / 4))) {
          setCell(pat, r3, ch, { note: tones[m % tones.length], inst: opts.inst, fx: 0, param: 0 });
          m++;
        }
      }
    });
  }

  // Trommer. Alle trommene deler én kanal, så et slag kan bare ligge på en rad
  // som er ledig — nøyaktig den avveiningen Amiga-musikere måtte gjøre.
  // Basstromme og skarptromme har forkjørsrett foran hi-hat.
  function writeDrums(pat, ch, opts) {
    var style = DRUM_STYLES.find(function (s) { return s.name === opts.style; }) || DRUM_STYLES[0];
    var bar = style.bar;
    var rowsPerBar = opts.rowsPerBar || 16;
    if (opts.replace !== false) clearChannel(pat, ch);
    var map = opts.instruments || {};
    var priority = { k: 3, s: 3, c: 3, o: 1, h: 1 };
    var skipped = 0;

    for (var r = 0; r < pat.rows; r++) {
      var sym = bar[(r % rowsPerBar) % bar.length];
      if (!sym || sym === ".") continue;
      var inst = map[sym];
      if (!inst) continue;
      if (!isEmpty(pat, r, ch)) {
        if (priority[sym] <= 1) { skipped++; continue; }
      }
      setCell(pat, r, ch, { note: 12, inst: inst, fx: 0, param: 0 });  // trommer spilles på C-2
    }
    return { skipped: skipped };
  }

  // Shuffle/groove: EDx forsinker noten et par ticks. Legges på annenhver
  // sekstendel — det gamle trackertrikset for å få sving.
  function applyGroove(pat, ch, ticks) {
    for (var r = 1; r < pat.rows; r += 2) {
      var c = getCell(pat, r, ch);
      if (c.note === NOTE_NONE && c.inst === 0) continue;
      if (c.fx !== 0 || c.param !== 0) continue;   // ikke overskriv en effekt som allerede er der
      setCell(pat, r, ch, { fx: 14, param: 0xD0 | (ticks & 15) });
    }
  }

  function transposeChannel(pat, ch, semis) {
    for (var r = 0; r < pat.rows; r++) {
      var c = getCell(pat, r, ch);
      if (c.note === NOTE_NONE) continue;
      setCell(pat, r, ch, { note: clampNote(c.note + semis) });
    }
  }

  // ---------------------------------------------------------------------
  // Sang
  // ---------------------------------------------------------------------

  function newSong() {
    return {
      title: "Uten navn",
      bpm: 125,
      speed: 6,
      key: 0,
      scale: "dur",
      rowsPerBar: 16,
      instruments: (window.PAULA_PRESETS || []).map(function (p) {
        return { name: p.name, gen: p.gen, params: Object.assign({}, p.params), volume: p.volume, finetune: p.finetune };
      }),
      patterns: [newPattern(64, "Mønster 1")],
      orders: [{ pat: 0, label: "Intro" }]
    };
  }

  // Formen avspilleren vil ha: rene mønsterindekser og typede rutenett.
  function toEngineSong(song) {
    return {
      bpm: song.bpm,
      speed: song.speed,
      orders: song.orders.map(function (o) { return o.pat; }),
      patterns: song.patterns.map(function (p) { return { rows: p.rows, data: p.data }; })
    };
  }

  function serialize(song) {
    return JSON.stringify({
      format: "paulapop-1",
      title: song.title, bpm: song.bpm, speed: song.speed,
      key: song.key, scale: song.scale, rowsPerBar: song.rowsPerBar,
      instruments: song.instruments,
      patterns: song.patterns.map(function (p) {
        return { name: p.name, rows: p.rows, data: Array.prototype.slice.call(p.data) };
      }),
      orders: song.orders
    });
  }

  function deserialize(text) {
    var o = JSON.parse(text);
    if (!o || o.format !== "paulapop-1") throw new Error("Ukjent filformat");
    return {
      title: o.title || "Uten navn",
      bpm: o.bpm || 125, speed: o.speed || 6,
      key: o.key || 0, scale: o.scale || "dur",
      rowsPerBar: o.rowsPerBar || 16,
      instruments: o.instruments || [],
      patterns: (o.patterns || []).map(function (p) {
        return { name: p.name || "", rows: p.rows, data: Int16Array.from(p.data) };
      }),
      orders: o.orders || [{ pat: 0, label: "" }]
    };
  }

  window.PaulaSong = {
    CHANNELS: CHANNELS, FIELDS: FIELDS, NOTE_NONE: NOTE_NONE,
    MIN_NOTE: MIN_NOTE, MAX_NOTE: MAX_NOTE,
    NOTE_NAMES: NOTE_NAMES, SCALES: SCALES,
    PROGRESSIONS: PROGRESSIONS, DRUM_STYLES: DRUM_STYLES,

    newSong: newSong, newPattern: newPattern, clonePattern: clonePattern,
    getCell: getCell, setCell: setCell, clearCell: clearCell,
    clearChannel: clearChannel, isEmpty: isEmpty,
    noteName: noteName, clampNote: clampNote, fitNote: fitNote, snapToScale: snapToScale,
    chordNotes: chordNotes, romanFor: romanFor, chordLabel: chordLabel,

    writeChordStabs: writeChordStabs, writeArpeggio: writeArpeggio,
    writeBass: writeBass, writeDrums: writeDrums,
    applyGroove: applyGroove, transposeChannel: transposeChannel,

    toEngineSong: toEngineSong, serialize: serialize, deserialize: deserialize
  };
})();
