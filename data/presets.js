// presets.js — «Amiga-spillpaletten»: ferdige instrumenter bygget på
// generatorene i instruments.js.
//
// Utvalget er satt sammen for å dekke det man trenger for popmusikk på fire
// kanaler: en bass som bærer, trommer som er korte nok til å dele kanal,
// akkordlyder som tåler arpeggio, og et par leads som skjærer gjennom.

window.PAULA_PRESETS = [
  // --- bass ---------------------------------------------------------------
  { name: "Chipbass", gen: "pulse", volume: 64, finetune: 1,
    params: { width: 0.25, cutoff: 0.45, drive: 0.2 } },
  { name: "Subbass", gen: "tri", volume: 64, finetune: 1,
    params: { shape: 0.2, drive: 0.15 } },
  { name: "Bassgitar", gen: "karplus", volume: 64, finetune: 1,
    params: { ms: 420, damp: 0.35, decay: 0.985, pick: 0.7 } },
  { name: "Sagbass", gen: "saw", volume: 60, finetune: 1,
    params: { cutoff: 0.3, drive: 0.35 } },

  // --- leads --------------------------------------------------------------
  { name: "Chiplead", gen: "pulse", volume: 58, finetune: 1,
    params: { width: 0.5, cutoff: 1, drive: 0 } },
  { name: "PWM-lead", gen: "pwm", volume: 56, finetune: 1,
    params: { cycles: 32, depth: 0.35, cutoff: 1 } },
  { name: "Saglead", gen: "saw", volume: 56, finetune: 1,
    params: { cutoff: 1, drive: 0.1 } },
  { name: "Hoover", gen: "stack", volume: 54, finetune: 1,
    params: { voices: 4, cycles: 64, shape: 0.15, cutoff: 0.7 } },

  // --- akkorder og flater -------------------------------------------------
  { name: "Kor aah", gen: "formant", volume: 52, finetune: 1,
    params: { f1: 700, f2: 1150, width: 0.8, tilt: 1.2 } },
  { name: "Stryk", gen: "attack", volume: 52, finetune: 1,
    params: { attackMs: 200, voices: 3, bright: 0.35, shape: 0, cycles: 32 } },
  { name: "Messing", gen: "attack", volume: 56, finetune: 1,
    params: { attackMs: 55, voices: 2, bright: 0.7, shape: 0.3, cycles: 32 } },
  { name: "Orgel", gen: "stack", volume: 52, finetune: 1,
    params: { voices: 2, cycles: 32, shape: 1, cutoff: 0.6 } },

  // --- anslag og klang ----------------------------------------------------
  { name: "E-piano", gen: "fm", volume: 58, finetune: 1,
    params: { ms: 600, ratio: 1, index: 3.5, mdecay: 4, decay: 3, loop: 0 } },
  { name: "Klokke", gen: "fm", volume: 54, finetune: 1,
    params: { ms: 900, ratio: 3.5, index: 6, mdecay: 2, decay: 1.8, loop: 0 } },
  { name: "FM-messing", gen: "fm", volume: 56, finetune: 1,
    params: { ms: 700, ratio: 1, index: 5, mdecay: 1.5, decay: 0.8, loop: 1 } },
  { name: "Harpe", gen: "karplus", volume: 54, finetune: 1,
    params: { ms: 900, damp: 0.12, decay: 0.995, pick: 0.35 } },
  { name: "Orkesterslag", gen: "orchhit", volume: 64, finetune: 1,
    params: { ms: 320, noise: 0.45, spread: 7, decay: 4 } },

  // --- trommer ------------------------------------------------------------
  { name: "Basstromme", gen: "kick", volume: 64, finetune: 0,
    params: { ms: 200, from: 180, to: 48, sweep: 8, click: 0.2, decay: 4 } },
  { name: "Skarptromme", gen: "snare", volume: 62, finetune: 0,
    params: { ms: 180, tone: 190, mix: 0.65, cutoff: 0.8, decay: 6 } },
  { name: "Klapp", gen: "clap", volume: 58, finetune: 0,
    params: { ms: 220, spread: 10, cutoff: 0.7, decay: 5 } },
  { name: "Hi-hat", gen: "hat", volume: 44, finetune: 0,
    params: { ms: 50, cutoff: 1, metal: 0.3, decay: 8 } },
  { name: "Åpen hi-hat", gen: "hat", volume: 42, finetune: 0,
    params: { ms: 260, cutoff: 1, metal: 0.35, decay: 3 } },
  { name: "Cymbal", gen: "hat", volume: 46, finetune: 0,
    params: { ms: 520, cutoff: 1, metal: 0.6, decay: 2.2 } },
  { name: "Tom", gen: "tom", volume: 58, finetune: 0,
    params: { ms: 220, from: 260, to: 150, noise: 0.15, decay: 4 } },

  // --- effekter -----------------------------------------------------------
  { name: "Støysveip", gen: "noise", volume: 48, finetune: 0,
    params: { ms: 600, cutoff: 0.5, decay: 3, loop: 0 } }
];
