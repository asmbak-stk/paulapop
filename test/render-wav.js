// render-wav.js — rendrer demolåten (eller en lagret .json-sang) til WAV fra
// kommandolinjen, uten nettleser. Nyttig for å høre på resultatet raskt.
//
//   node test/render-wav.js                     -> nattbuss.wav
//   node test/render-wav.js ut.wav              -> ut.wav
//   node test/render-wav.js ut.wav minsang.json -> rendrer en lagret sang
//
// Bruker nøyaktig samme DSP-kjerne som nettleseren.

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const out = process.argv[2] || "nattbuss.wav";
const songFile = process.argv[3];

global.window = global.window || {};
function load(file) {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  new Function("window", src)(global.window);
}

load("paula-dsp.js");
load("instruments.js");
load("data/presets.js");
load("song.js");
load("data/song-demo.js");

const win = global.window;
const createPaula = new Function(win.PAULA_DSP_SRC + "\nreturn createPaula;")();

const song = songFile
  ? win.PaulaSong.deserialize(fs.readFileSync(songFile, "utf8"))
  : win.PAULA_DEMO();

const SR = 44100;
const paula = createPaula(SR);
song.instruments.forEach((spec, i) => {
  const inst = win.PaulaInstruments.render(spec);
  paula.setSample(i + 1, inst.data, inst.loopStart, inst.loopLen, inst.volume, inst.finetune);
});
paula.setSong(win.PaulaSong.toEngineSong(song));
paula.setMaster(0.75);
paula.setSeparation(0.75);   // 100 % er maskinvaren, men sliter i hodetelefoner
paula.setLed(false);
paula.play(0, 0, false);

const block = 4096;
const bl = new Float32Array(block), br = new Float32Array(block);
const chunks = [];
let frames = 0;
while (frames < SR * 600) {
  paula.process(bl, br, block);
  chunks.push([bl.slice(0), br.slice(0)]);
  frames += block;
  if (paula.isEnded()) break;
}

const n = frames;
const buf = Buffer.alloc(44 + n * 4);
buf.write("RIFF", 0, "ascii");
buf.writeUInt32LE(36 + n * 4, 4);
buf.write("WAVE", 8, "ascii");
buf.write("fmt ", 12, "ascii");
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36, "ascii");
buf.writeUInt32LE(n * 4, 40);

let off = 44, peak = 0;
chunks.forEach(([l, r]) => {
  for (let i = 0; i < l.length; i++) {
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l[i] * 32767))), off); off += 2;
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r[i] * 32767))), off); off += 2;
  }
});

fs.writeFileSync(out, buf);
console.log("Skrev " + out + " — " + (n / SR).toFixed(1) + " s, topp " +
  (20 * Math.log10(peak)).toFixed(1) + " dBFS");
