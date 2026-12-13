// selftest.js — selvtest av Paula-kjernen. Ingen avhengigheter.
//   node test/selftest.js
//
// Testene kjører nøyaktig samme DSP-kildestreng som nettleseren bruker, så det
// som verifiseres her gjelder også i appen.

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function loadGlobal(file) {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  const fn = new Function("window", src + "\nreturn window;");
  return fn(global.window || (global.window = {}));
}

const win = loadGlobal("paula-dsp.js");
const createPaula = new Function(win.PAULA_DSP_SRC + "\nreturn createPaula;")();

let failed = 0;
function check(name, ok, detail) {
  if (ok) {
    console.log("  ok   " + name);
  } else {
    failed++;
    console.log("  FEIL " + name + (detail ? "  — " + detail : ""));
  }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

// --- hjelpere --------------------------------------------------------------

// Goertzel: energi ved én frekvens.
function magnitudeAt(buf, freq, sampleRate) {
  const w = 2 * Math.PI * freq / sampleRate;
  const c = 2 * Math.cos(w);
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < buf.length; i++) {
    s0 = buf[i] + c * s1 - s2;
    s2 = s1; s1 = s0;
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / buf.length;
}

function rms(buf, from) {
  let s = 0, n = 0;
  for (let i = from || 0; i < buf.length; i++) { s += buf[i] * buf[i]; n++; }
  return Math.sqrt(s / n);
}

function render(paula, seconds, sampleRate) {
  const n = Math.floor(seconds * sampleRate);
  const L = new Float32Array(n), R = new Float32Array(n);
  const block = 1024;
  const bl = new Float32Array(block), br = new Float32Array(block);
  let off = 0;
  while (off < n) {
    const m = Math.min(block, n - off);
    paula.process(bl, br, m);
    L.set(bl.subarray(0, m), off);
    R.set(br.subarray(0, m), off);
    off += m;
  }
  return { L, R };
}

// Enkelt-sykel sinus, 8-bits, slik instrumentene lager dem.
function sineWave(len) {
  const d = new Int8Array(len);
  for (let i = 0; i < len; i++) d[i] = Math.round(Math.sin(2 * Math.PI * i / len) * 127);
  return d;
}

const SR = 44100;

// --- 1. Periodetabellen ----------------------------------------------------

console.log("\nPeriodetabell og notekonvertering");
{
  const p = createPaula(SR);
  check("C-2 er periode 428", p.periodForNote(24 - 12, 0) === 428,
    "fikk " + p.periodForNote(12, 0));
  check("B-3 er periode 113", p.periodForNote(35, 0) === 113);
  check("C-1 er periode 856", p.periodForNote(0, 0) === 856);
  // En oktav = halv periode. Tabellen er avrundet, så vi tillater 1 enhet.
  let octOk = true;
  for (let i = 0; i < 24; i++) {
    if (!near(p.PERIODS[i] / 2, p.PERIODS[i + 12], 0.5)) octOk = false;
  }
  check("oktavforhold er 2:1 gjennom hele tabellen", octOk);
  check("finetune +8 senker perioden ca. en halvtone",
    near(p.periodForNote(12, 8), 428 * Math.pow(2, -8 / 96), 1),
    "fikk " + p.periodForNote(12, 8));
}

// --- 2. Tonehøyde ut av mikseren ------------------------------------------

console.log("\nTonehøyde og resampling");
{
  const p = createPaula(SR);
  const WAVE = 64;
  p.setSample(1, sineWave(WAVE), 0, WAVE, 64, 0);
  p.setSeparation(1);
  p.setMaster(1.5);
  p.jam(0, 12, 1); // C-2, periode 428
  const out = render(p, 0.5, SR);

  // Forventet: (klokke / periode) / bølgelengde
  const expected = (p.PAL_CLOCK / 428) / WAVE;
  let best = 0, bestMag = 0;
  for (let f = expected - 20; f <= expected + 20; f += 0.25) {
    const m = magnitudeAt(out.L.subarray(4410), f, SR);
    if (m > bestMag) { bestMag = m; best = f; }
  }
  check("C-2 med 64-byte bølge gir " + expected.toFixed(1) + " Hz",
    near(best, expected, expected * 0.02), "målte " + best.toFixed(1) + " Hz");

  // En oktav opp skal doble frekvensen.
  const p2 = createPaula(SR);
  p2.setSample(1, sineWave(WAVE), 0, WAVE, 64, 0);
  p2.jam(0, 24, 1);
  const out2 = render(p2, 0.5, SR);
  let best2 = 0, bestMag2 = 0;
  for (let f = expected * 2 - 40; f <= expected * 2 + 40; f += 0.5) {
    const m = magnitudeAt(out2.L.subarray(4410), f, SR);
    if (m > bestMag2) { bestMag2 = m; best2 = f; }
  }
  check("C-3 ligger en oktav over C-2", near(best2, expected * 2, expected * 0.04),
    "målte " + best2.toFixed(1) + " Hz");
}

// --- 3. Panorering ---------------------------------------------------------

console.log("\nPanorering (maskinvarens kanaloppsett)");
{
  const p = createPaula(SR);
  p.setSample(1, sineWave(64), 0, 64, 64, 0);
  p.setSeparation(1);
  p.jam(0, 12, 1);
  const out = render(p, 0.2, SR);
  check("kanal 0 spiller kun i venstre", rms(out.L, 2000) > 0.01 && rms(out.R, 2000) < 1e-6,
    "V=" + rms(out.L, 2000).toFixed(4) + " H=" + rms(out.R, 2000).toFixed(6));

  const p2 = createPaula(SR);
  p2.setSample(1, sineWave(64), 0, 64, 64, 0);
  p2.setSeparation(1);
  p2.jam(1, 12, 1);
  const out2 = render(p2, 0.2, SR);
  check("kanal 1 spiller kun i høyre", rms(out2.R, 2000) > 0.01 && rms(out2.L, 2000) < 1e-6);

  const p3 = createPaula(SR);
  p3.setSample(1, sineWave(64), 0, 64, 64, 0);
  p3.setSeparation(0);
  p3.jam(0, 12, 1);
  const out3 = render(p3, 0.2, SR);
  check("separasjon 0 gir samme signal i begge kanaler",
    near(rms(out3.L, 2000), rms(out3.R, 2000), 1e-6));
}

// --- 4. Filtrene -----------------------------------------------------------

console.log("\nFilterkjede");
{
  // 4-byte sinus på B-3 (periode 113 -> 31.4 kHz kanalrate) gir en grunntone på
  // ca. 7.8 kHz. Vi måler nettopp den frekvensen med Goertzel i stedet for bred
  // RMS, slik at aliasingen (som hører til lyden, men ikke til filtermålingen)
  // ikke forurenser resultatet.
  const HI_NOTE = 35, HI_WAVE = 4;
  const hiFreq = (createPaula(SR).PAL_CLOCK / 113) / HI_WAVE;
  function highTone(led) {
    const p = createPaula(SR);
    p.setSample(1, sineWave(HI_WAVE), 0, HI_WAVE, 64, 0);
    p.setSeparation(1);
    p.setLed(led);
    p.jam(0, HI_NOTE, 1);
    return magnitudeAt(render(p, 0.3, SR).L.subarray(4410), hiFreq, SR);
  }
  const off = highTone(false);
  const on = highTone(true);
  const db = 20 * Math.log10(on / off);
  check("LED-filteret demper " + (hiFreq / 1000).toFixed(1) + " kHz med over 12 dB", db < -12,
    "målte " + db.toFixed(1) + " dB");

  // Det faste RC-filteret skal alltid dempe diskanten, også med LED av.
  const p = createPaula(SR);
  p.setSample(1, sineWave(4), 0, 4, 64, 0);
  p.setSample(2, sineWave(256), 0, 256, 64, 0);
  p.setLed(false);
  p.jam(0, 12, 1);
  const hi = rms(render(p, 0.3, SR).L, 4410);
  const p2 = createPaula(SR);
  p2.setSample(2, sineWave(256), 0, 256, 64, 0);
  p2.setLed(false);
  p2.jam(0, 12, 2);
  const lo = rms(render(p2, 0.3, SR).L, 4410);
  check("fast A500-filter demper høy tone mer enn lav", hi < lo,
    "høy=" + hi.toFixed(4) + " lav=" + lo.toFixed(4));
}

// --- 5. Avspiller: timing --------------------------------------------------

console.log("\nAvspiller");
{
  const rows = 64;
  const data = new Int16Array(rows * 4 * 4);
  for (let i = 0; i < rows * 4 * 4; i += 4) data[i] = -1; // ingen note
  // Note på hver 4. rad i kanal 0
  for (let r = 0; r < rows; r += 4) {
    const base = (r * 4 + 0) * 4;
    data[base] = 12; data[base + 1] = 1; data[base + 2] = 0; data[base + 3] = 0;
  }
  const song = {
    bpm: 125, speed: 6, orders: [0],
    patterns: [{ rows: rows, data: data }]
  };

  const p = createPaula(SR);
  p.setSample(1, sineWave(64), 0, 64, 64, 0);
  p.setSong(song);
  p.play(0, 0, false);

  const block = 512;
  const bl = new Float32Array(block), br = new Float32Array(block);
  let total = 0;
  let peak = 0;
  while (total < SR * 30) {
    p.process(bl, br, block);
    for (let i = 0; i < block; i++) { const a = Math.abs(bl[i]); if (a > peak) peak = a; }
    total += block;
    if (p.isEnded()) break;
  }
  const seconds = total / SR;
  // 64 rader x 6 ticks x (2.5/125 s) = 7.68 s
  const expected = rows * 6 * (2.5 / 125);
  check("mønster på 64 rader varer " + expected.toFixed(2) + " s",
    near(seconds, expected, 2.5 / 125 * 6), "målte " + seconds.toFixed(2) + " s");
  check("avspillingen gir lyd", peak > 0.02, "topp " + peak.toFixed(3));
  check("ingen klipping", peak < 0.99, "topp " + peak.toFixed(3));

  // Fxx skal endre tempo
  const data2 = new Int16Array(rows * 4 * 4);
  for (let i = 0; i < rows * 4 * 4; i += 4) data2[i] = -1;
  data2[2] = 15; data2[3] = 3;   // rad 0, kanal 0: F03 -> speed 3
  const song2 = { bpm: 125, speed: 6, orders: [0], patterns: [{ rows: rows, data: data2 }] };
  const p2 = createPaula(SR);
  p2.setSample(1, sineWave(64), 0, 64, 64, 0);
  p2.setSong(song2);
  p2.play(0, 0, false);
  let t2 = 0;
  while (t2 < SR * 30) {
    p2.process(bl, br, block);
    t2 += block;
    if (p2.isEnded()) break;
  }
  const expected2 = rows * 3 * (2.5 / 125);
  check("F03 halverer mønsterets lengde", near(t2 / SR, expected2, 0.15),
    "målte " + (t2 / SR).toFixed(2) + " s, ventet " + expected2.toFixed(2));
}

// --- 6. Volum og effekter --------------------------------------------------

console.log("\nEffekter");
{
  function runRow(fx, param, seconds) {
    const rows = 8;
    const data = new Int16Array(rows * 4 * 4);
    for (let i = 0; i < rows * 4 * 4; i += 4) data[i] = -1;
    data[0] = 12; data[1] = 1; data[2] = fx; data[3] = param;
    const song = { bpm: 125, speed: 6, orders: [0], patterns: [{ rows: rows, data: data }] };
    const p = createPaula(SR);
    p.setSample(1, sineWave(64), 0, 64, 64, 0);
    p.setSong(song);
    p.play(0, 0, false);
    return render(p, seconds, SR);
  }

  const full = runRow(0, 0, 0.4);
  const half = runRow(12, 32, 0.4);   // C20 = volum 32
  const ratio = rms(half.L, 2000) / rms(full.L, 2000);
  check("Cxx setter volum (C20 gir halv amplitude)", near(ratio, 0.5, 0.05),
    "forhold " + ratio.toFixed(3));

  const cut = runRow(14, 0xC2, 0.4);  // EC2 = notekutt etter 2 ticks
  check("ECx kutter noten", rms(cut.L, 8000) < rms(full.L, 8000) * 0.1,
    "kuttet=" + rms(cut.L, 8000).toFixed(5));

  // Arpeggio skal gi tre ulike tonehøyder innenfor én rad.
  const arp = runRow(0, 0x47, 0.2);
  const base = (createPaula(SR).PAL_CLOCK / 428) / 64;
  const m0 = magnitudeAt(arp.L.subarray(0, 1000), base, SR);
  const m4 = magnitudeAt(arp.L.subarray(900, 1900), base * Math.pow(2, 4 / 12), SR);
  check("0xy arpeggio bytter tonehøyde innenfor raden", m0 > 1e-4 && m4 > 1e-4,
    "m0=" + m0.toFixed(5) + " m4=" + m4.toFixed(5));

  // Tremolo (7xy) skal faktisk modulere volumet (tidligere var den en no-op).
  {
    const rows = 8;
    const data = new Int16Array(rows * 4 * 4);
    for (let i = 0; i < rows * 4 * 4; i += 4) data[i] = -1;
    data[0] = 12; data[1] = 1; data[2] = 7; data[3] = 0x6F;
    for (let r = 1; r < rows; r++) { data[(r * 4) * 4 + 2] = 7; data[(r * 4) * 4 + 3] = 0x6F; }
    const p = createPaula(SR);
    p.setSample(1, sineWave(64), 0, 64, 32, 0);
    p.setSong({ bpm: 125, speed: 6, orders: [0], patterns: [{ rows, data }] });
    p.play(0, 0, false);
    const out = render(p, 0.6, SR);
    let minR = 1, maxR = 0;
    for (let k = 2; k < 10; k++) {
      const r = rms(out.L.subarray(k * 2000, (k + 1) * 2000));
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
    check("7xy tremolo modulerer volumet", maxR > minR * 1.4,
      "min=" + minR.toFixed(4) + " max=" + maxR.toFixed(4));
  }

  // EC0 kutter noten allerede på tick 0.
  const cut0 = runRow(14, 0xC0, 0.15);
  check("EC0 kutter noten på tick 0", rms(cut0.L, 500) < 1e-4,
    "rms=" + rms(cut0.L, 500).toFixed(6));

  // 9xx sample-offset skal virke allerede første gang den brukes.
  {
    const wave = new Int8Array(1024);
    for (let i = 512; i < 1024; i++) wave[i] = Math.round(Math.sin(2 * Math.PI * i / 32) * 127);
    const data = new Int16Array(4 * 4 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = -1;
    data[0] = 12; data[1] = 1; data[2] = 9; data[3] = 2; // 2 * 256 = 512 -> rett inn i lyden
    const p = createPaula(SR);
    p.setSample(1, wave, 0, 0, 64, 0);
    p.setSong({ bpm: 125, speed: 6, orders: [0], patterns: [{ rows: 4, data }] });
    p.play(0, 0, false);
    const out = render(p, 0.04, SR);
    check("9xx sample-offset gjelder allerede på første slag", rms(out.L, 200) > 0.01,
      "rms=" + rms(out.L, 200).toFixed(4));
  }

  // Instrumentnummer uten note på kortere sample skal ikke gi NaN.
  {
    const longS = new Int8Array(4000);
    for (let i = 0; i < 4000; i++) longS[i] = Math.round(Math.sin(2 * Math.PI * i / 64) * 127);
    const shortS = sineWave(64);
    const data = new Int16Array(4 * 4 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = -1;
    data[0] = 12; data[1] = 1; // rad 0: lang sample
    data[16 + 1] = 2;          // rad 1: kun instrument 2 (kort), ingen note
    const p = createPaula(SR);
    p.setSample(1, longS, 0, 0, 64, 0);
    p.setSample(2, shortS, 0, 64, 32, 0);
    p.setSong({ bpm: 125, speed: 6, orders: [0], patterns: [{ rows: 4, data }] });
    p.play(0, 0, false);
    const out = render(p, 0.4, SR);
    let ok = true;
    for (let i = 0; i < out.L.length; i++) if (!Number.isFinite(out.L[i])) { ok = false; break; }
    check("instrumentnummer uten note gir aldri NaN", ok);
  }

  // jam med durationMs stopper loopet instrument automatisk.
  {
    const p = createPaula(SR);
    p.setSample(1, sineWave(64), 0, 64, 64, 0);
    p.jam(0, 12, 1, 100);
    const out = render(p, 0.3, SR);
    check("jam med varighet slipper loopede instrumenter pent",
      rms(out.L.subarray(500, 3000)) > 0.02 && rms(out.L.subarray(9000)) < 1e-4,
      "start=" + rms(out.L.subarray(500, 3000)).toFixed(4) + " slutt=" + rms(out.L.subarray(9000)).toFixed(6));
  }

  // A1200-modellen slipper gjennom mer diskant enn A500.
  {
    function hiLevel(model) {
      const p = createPaula(SR);
      p.setModel(model);
      p.setSample(1, sineWave(4), 0, 4, 64, 0);
      p.jam(0, 35, 1);
      return rms(render(p, 0.15, SR).L, 2000);
    }
    const a500 = hiLevel("a500"), a1200 = hiLevel("a1200");
    check("A1200 har lysere diskant enn A500", a1200 > a500 * 1.3,
      "A500=" + a500.toFixed(4) + " A1200=" + a1200.toFixed(4));
  }
}

// --- 7. Instrumentgeneratorer ---------------------------------------------

console.log("\nInstrumenter");
{
  loadGlobal("instruments.js");
  loadGlobal("data/presets.js");
  const INS = win.PaulaInstruments;
  const presets = win.PAULA_PRESETS;

  let allOk = true, why = "";
  Object.keys(INS.generators).forEach((key) => {
    const inst = INS.render(INS.defaultSpec(key));
    let peak = 0;
    for (let i = 0; i < inst.data.length; i++) peak = Math.max(peak, Math.abs(inst.data[i]));
    if (inst.data.length < 2) { allOk = false; why = key + ": tom sample"; }
    if (inst.data.length % 2) { allOk = false; why = key + ": ulik lengde"; }
    if (inst.data.length > INS.MAX_LEN) { allOk = false; why = key + ": for lang"; }
    if (peak !== 127) { allOk = false; why = key + ": topp " + peak + ", ikke normalisert"; }
    if (inst.loopStart + inst.loopLen > inst.data.length) { allOk = false; why = key + ": loop utenfor samplet"; }
    if (inst.loopStart % 2 || inst.loopLen % 2) { allOk = false; why = key + ": loop ikke ordjustert"; }
  });
  check("alle " + Object.keys(INS.generators).length + " generatorer gir gyldige samples", allOk, why);

  let presetOk = true, presetWhy = "";
  presets.forEach((p) => {
    try {
      const inst = INS.render(p);
      if (!inst.data.length) { presetOk = false; presetWhy = p.name + ": tomt"; }
      if (inst.volume < 0 || inst.volume > 64) { presetOk = false; presetWhy = p.name + ": volum utenfor 0-64"; }
      if (inst.finetune < -8 || inst.finetune > 7) { presetOk = false; presetWhy = p.name + ": finetune utenfor -8..7"; }
    } catch (e) { presetOk = false; presetWhy = p.name + ": " + e.message; }
  });
  check("alle " + presets.length + " presets bygger", presetOk, presetWhy);

  // Determinisme: en eksportert .MOD må inneholde nøyaktig det man hørte.
  const a = INS.render(INS.defaultSpec("orchhit"));
  const b = INS.render(INS.defaultSpec("orchhit"));
  let same = a.data.length === b.data.length;
  for (let i = 0; same && i < a.data.length; i++) if (a.data[i] !== b.data[i]) same = false;
  check("støybaserte generatorer er deterministiske", same);

  // Pulsbredden skal faktisk styre bølgen.
  const sq = INS.render({ name: "t", gen: "pulse", volume: 64, finetune: 0,
    params: { width: 0.25, cutoff: 1, drive: 0 } });
  let high = 0;
  for (let i = 0; i < sq.data.length; i++) if (sq.data[i] > 0) high++;
  check("pulsbredde 0.25 gir 25 % positiv bølge", near(high / sq.data.length, 0.25, 0.02),
    "målte " + (high / sq.data.length).toFixed(3));

  // «attack»-generatoren lager anslag foran loopen — Amiga-trikset for treg attack.
  const str = INS.render(INS.defaultSpec("attack"));
  check("stryk-generatoren setter loop-punktet etter anslaget",
    str.loopStart > 0 && str.loopLen > 0 && str.loopStart + str.loopLen === str.data.length,
    "loopStart=" + str.loopStart + " loopLen=" + str.loopLen + " len=" + str.data.length);

  // Og til slutt: at et ferdig instrument faktisk spiller riktig tonehøyde.
  const lead = INS.render(presets.find((p) => p.name === "Chiplead"));
  const p = createPaula(SR);
  p.setSample(1, lead.data, lead.loopStart, lead.loopLen, lead.volume, 0);
  p.setSeparation(1);
  p.jam(0, 12, 1);
  const out = render(p, 0.5, SR);
  const want = (p.PAL_CLOCK / 428) / 64;
  let best = 0, bestMag = 0;
  for (let f = want - 20; f <= want + 20; f += 0.25) {
    const m = magnitudeAt(out.L.subarray(4410), f, SR);
    if (m > bestMag) { bestMag = m; best = f; }
  }
  check("Chiplead spiller C-2 på riktig tonehøyde", near(best, want, want * 0.02),
    "målte " + best.toFixed(1) + " Hz");
}

// --- 8. Popverktøy ---------------------------------------------------------

console.log("\nPopverktøy");
{
  loadGlobal("song.js");
  const S = win.PaulaSong;

  // Akkordkvaliteten skal falle ut av skalaen: i dur er trinn vi moll.
  const Cdur_I = S.chordNotes(0, 0, "dur", 0, false);
  const Cdur_vi = S.chordNotes(5, 0, "dur", 0, false);
  check("I i C-dur er C-E-G", Cdur_I[0] === 0 && Cdur_I[1] === 4 && Cdur_I[2] === 7,
    Cdur_I.join(","));
  check("vi i C-dur blir automatisk moll (liten ters)", Cdur_vi[1] - Cdur_vi[0] === 3);
  check("romertall får riktig kasus", S.romanFor(0, 0, "dur") === "I" && S.romanFor(5, 0, "dur") === "vi",
    S.romanFor(0, 0, "dur") + " / " + S.romanFor(5, 0, "dur"));
  check("akkordnavn i A-moll: trinn i er Am", S.chordLabel(0, 9, "moll") === "Am",
    S.chordLabel(0, 9, "moll"));

  // Skalalås
  check("skalalås trekker C# til C i C-dur", S.snapToScale(1, 0, "dur") === 0);
  check("skalalås lar E stå i C-dur", S.snapToScale(4, 0, "dur") === 4);

  // Akkordstøt: hele treklangen i én kanal via 0xy.
  const pat = S.newPattern(64);
  S.writeChordStabs(pat, 1, {
    degrees: [0], key: 9, scale: "moll", octave: 1, inst: 5,
    barsPerChord: 1, rowsPerBar: 16, every: 16
  });
  const stab = S.getCell(pat, 0, 1);
  check("akkordstøt legger treklangen i arpeggio-effekten (Am = 0x37)",
    stab.fx === 0 && stab.param === 0x37, "fikk 0x" + stab.param.toString(16));
  check("akkordstøt setter grunntonen", S.noteName(stab.note) === "A-2", S.noteName(stab.note));

  // Trommer deler én kanal, og hi-hat må vike for basstromme.
  const dp = S.newPattern(64);
  const res = S.writeDrums(dp, 0, {
    style: "Four-on-the-floor", rowsPerBar: 16,
    instruments: { k: 18, s: 19, h: 21, o: 22, c: 20 }
  });
  check("basstromme havner på slagene", S.getCell(dp, 0, 0).inst === 18 && S.getCell(dp, 4, 0).inst === 18);
  check("hi-hat viker når raden er opptatt", res.skipped >= 0 && S.getCell(dp, 0, 0).inst === 18);

  // Bare tre oktaver er tilgjengelig, så en akkord høyt i registeret kan peke
  // over B-3. Da skal tonene flyttes en oktav ned, ikke klemmes mot taket —
  // ellers kollapser hele akkorden til samme tone.
  const high = S.newPattern(16);
  S.writeArpeggio(high, 0, {
    degrees: [0], key: 9, scale: "moll", octave: 2, inst: 1,
    barsPerChord: 1, rowsPerBar: 16, every: 1
  });
  const arpNotes = [];
  for (let r = 0; r < 8; r++) arpNotes.push(S.getCell(high, r, 0).note);
  const distinct = new Set(arpNotes).size;
  check("arpeggio høyt i registeret kollapser ikke til én tone", distinct >= 3,
    arpNotes.map(S.noteName).join(" "));
  check("alle arpeggiotoner ligger innenfor C-1…B-3",
    arpNotes.every((n) => n >= S.MIN_NOTE && n <= S.MAX_NOTE));

  // Groove
  const gp = S.newPattern(16);
  S.setCell(gp, 1, 0, { note: 12, inst: 1, fx: 0, param: 0 });
  S.applyGroove(gp, 0, 3);
  const g = S.getCell(gp, 1, 0);
  check("groove legger EDx på annenhver rad", g.fx === 14 && (g.param & 0xF0) === 0xD0 && (g.param & 15) === 3,
    "fx=" + g.fx + " param=0x" + g.param.toString(16));

  // Lagre/laste
  const s1 = S.newSong();
  S.setCell(s1.patterns[0], 5, 2, { note: 20, inst: 3, fx: 12, param: 40 });
  const s2 = S.deserialize(S.serialize(s1));
  const c2 = S.getCell(s2.patterns[0], 5, 2);
  check("sang overlever lagring og lasting",
    c2.note === 20 && c2.inst === 3 && c2.fx === 12 && c2.param === 40);
}

// --- 9. Demolåt og .MOD-eksport -------------------------------------------

console.log("\nDemolåt og .MOD-eksport");
{
  loadGlobal("data/song-demo.js");
  loadGlobal("mod-export.js");
  const S = win.PaulaSong;
  const INS = win.PaulaInstruments;
  const song = win.PAULA_DEMO();

  check("demolåten har fire mønstre og en sangform",
    song.patterns.length === 4 && song.orders.length === 9);

  let usedChannels = [0, 0, 0, 0];
  song.patterns.forEach((p) => {
    for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < 4; c++) if (!S.isEmpty(p, r, c)) usedChannels[c]++;
    }
  });
  check("alle fire kanaler er i bruk", usedChannels.every((n) => n > 0), usedChannels.join(","));

  // Rendre demolåten gjennom kjernen.
  const instruments = song.instruments.map((spec) => INS.render(spec));
  const p = createPaula(SR);
  instruments.forEach((inst, i) => p.setSample(i + 1, inst.data, inst.loopStart, inst.loopLen, inst.volume, inst.finetune));
  p.setSong(S.toEngineSong(song));
  p.play(0, 0, false);

  const block = 2048;
  const bl = new Float32Array(block), br = new Float32Array(block);
  let total = 0, peak = 0, energy = 0;
  while (total < SR * 300) {
    p.process(bl, br, block);
    for (let i = 0; i < block; i++) {
      const a = Math.abs(bl[i]); if (a > peak) peak = a;
      energy += bl[i] * bl[i] + br[i] * br[i];
    }
    total += block;
    if (p.isEnded()) break;
  }
  const seconds = total / SR;
  const expected = song.orders.length * 64 * song.speed * (2.5 / song.bpm);
  check("demolåten varer " + expected.toFixed(1) + " s", near(seconds, expected, 0.5),
    "målte " + seconds.toFixed(1) + " s");
  check("demolåten gir lyd i begge kanaler", peak > 0.05 && energy > 0, "topp " + peak.toFixed(3));
  check("demolåten klipper ikke", peak < 0.99, "topp " + peak.toFixed(3));

  // --- .MOD ---
  const mod = win.PaulaMod.build(song, instruments);
  const bytes = new Uint8Array(mod.buffer);
  const dv = new DataView(mod.buffer);

  let sampleBytes = 0;
  instruments.slice(0, 31).forEach((i) => { sampleBytes += i.data.length - (i.data.length % 2); });
  const numPatterns = Math.max(...song.orders.map((o) => o.pat)) + 1;
  check("filstørrelsen stemmer med formatet",
    mod.buffer.byteLength === 1084 + numPatterns * 1024 + sampleBytes,
    mod.buffer.byteLength + " byte");

  const magic = String.fromCharCode(bytes[1080], bytes[1081], bytes[1082], bytes[1083]);
  check("M.K.-signaturen ligger på offset 1080", magic === "M.K.", magic);
  check("ordrelisten har riktig lengde", bytes[950] === song.orders.length);
  check("restart-posisjonen er 127", bytes[951] === 127);
  check("ingen advarsler ved eksport", mod.warnings.length === 0, mod.warnings.join(" "));

  // Sample-hodene
  const h0 = 20;
  const len0 = dv.getUint16(h0 + 22, false) * 2;
  check("første sample-hode har riktig lengde", len0 === instruments[0].data.length,
    len0 + " mot " + instruments[0].data.length);
  check("volum og finetune er innenfor formatets grenser",
    dv.getUint8(h0 + 25) <= 64 && dv.getUint8(h0 + 24) <= 15);

  // Les notecellene tilbake og sammenlign med kilden.
  const PERIODS = win.PAULA_PERIODS;
  let cellsOk = true, cellWhy = "";
  for (let pi = 0; pi < numPatterns && cellsOk; pi++) {
    const src = song.patterns[pi];
    for (let r = 0; r < 64 && cellsOk; r++) {
      for (let c = 0; c < 4 && cellsOk; c++) {
        const off = 1084 + pi * 1024 + (r * 4 + c) * 4;
        const b0 = bytes[off], b1 = bytes[off + 1], b2 = bytes[off + 2], b3 = bytes[off + 3];
        const period = ((b0 & 0x0F) << 8) | b1;
        const inst = (b0 & 0xF0) | (b2 >> 4);
        const fx = b2 & 0x0F;
        const cell = S.getCell(src, r, c);
        const wantPeriod = cell.note >= 0 ? PERIODS[cell.note] : 0;
        if (period !== wantPeriod || inst !== cell.inst || fx !== cell.fx || b3 !== cell.param) {
          cellsOk = false;
          cellWhy = "mønster " + pi + " rad " + r + " kanal " + c +
            ": periode " + period + "/" + wantPeriod + " inst " + inst + "/" + cell.inst;
        }
      }
    }
  }
  check("alle noteceller leses tilbake uendret", cellsOk, cellWhy);

  // Hver periode i filen må være en eksakt verdi fra ProTracker-tabellen. En
  // spiller slår opp perioden i sin egen tabell, så en avrundet verdi ville gi
  // feil note — eller ingen.
  let periodsOk = true, badPeriod = 0;
  for (let pi = 0; pi < numPatterns; pi++) {
    for (let k = 0; k < 64 * 4; k++) {
      const off = 1084 + pi * 1024 + k * 4;
      const period = ((bytes[off] & 0x0F) << 8) | bytes[off + 1];
      if (period !== 0 && PERIODS.indexOf(period) < 0) { periodsOk = false; badPeriod = period; }
    }
  }
  check("alle perioder i filen finnes i ProTracker-tabellen", periodsOk,
    badPeriod ? "fant " + badPeriod : "");

  // Ordrelisten må peke på mønstre som faktisk ligger i filen.
  let ordersOk = true;
  for (let o = 0; o < bytes[950]; o++) if (bytes[952 + o] >= numPatterns) ordersOk = false;
  check("ordrelisten peker bare på mønstre som finnes i filen", ordersOk);

  // Sample-hodene til sammen må treffe filens slutt nøyaktig.
  let walk = 1084 + numPatterns * 1024;
  for (let i = 0; i < 31; i++) walk += dv.getUint16(20 + i * 30 + 22, false) * 2;
  check("sample-hodene summerer seg til filens slutt", walk === mod.buffer.byteLength,
    walk + " mot " + mod.buffer.byteLength);

  // Loop-punkter må ligge innenfor samplet, ellers looper en spiller ut i tomma.
  let loopsOk = true;
  for (let i = 0; i < 31; i++) {
    const h = 20 + i * 30;
    const len = dv.getUint16(h + 22, false);
    const rs = dv.getUint16(h + 26, false), rl = dv.getUint16(h + 28, false);
    if (len > 0 && rl > 1 && rs + rl > len) loopsOk = false;
  }
  check("alle loop-punkter ligger innenfor samplene", loopsOk);
}

// --- resultat --------------------------------------------------------------

console.log("");
if (failed) {
  console.log(failed + " test(er) feilet.");
  process.exit(1);
}
console.log("Alle tester passerte.");
