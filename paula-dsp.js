// paula-dsp.js — hele lyd- og avspillerkjernen for Paula-emuleringen.
//
// Koden ligger som en kildestreng fordi den skal kjøre tre steder med nøyaktig
// samme oppførsel:
//   1. i en AudioWorklet (lastes som data-URL, slik at siden også virker fra file://)
//   2. på hovedtråden ved offline-render til WAV
//   3. i Node, i test/selftest.js
//
// VIKTIG for vedlikehold: strengen er en String.raw-literal med backtick-hermetegn.
// DSP-koden under kan derfor ikke inneholde backtick, dollar-krøllparentes eller
// backslash-escapes.

(function (root) {
  "use strict";

  root.PAULA_DSP_SRC = String.raw`
"use strict";

// ---------------------------------------------------------------------------
// Konstanter fra maskinvaren
// ---------------------------------------------------------------------------

// Paula-klokken (PAL). Kanalens samplerate = PAL_CLOCK / period.
var PAL_CLOCK = 3546895;

// ProTracker 2.3D periodetabell: alle 16 finetune-rader (0..7, -8..-1), C-1 .. B-3.
// Rad 0 er standardtabellen (finetune 0), som også eksporteres til .MOD-skriveren.
var FT_PERIODS = [
  // Finetune 0
  [856,808,762,720,678,640,604,570,538,508,480,453,428,404,381,360,339,320,302,285,269,254,240,226,214,202,190,180,170,160,151,143,135,127,120,113],
  // Finetune +1
  [850,802,757,715,674,637,601,567,535,505,477,450,425,401,379,357,337,318,300,284,268,253,239,225,213,201,189,179,169,159,150,142,134,126,119,113],
  // Finetune +2
  [844,796,752,709,670,632,597,563,532,502,474,447,422,398,376,355,335,316,298,282,266,251,237,224,211,199,188,177,167,158,149,141,133,125,118,112],
  // Finetune +3
  [838,791,746,704,665,628,592,559,528,498,470,444,419,395,373,352,332,314,296,280,264,249,235,222,209,198,187,176,166,157,148,140,132,125,118,111],
  // Finetune +4
  [832,785,741,699,660,623,588,555,524,495,467,441,416,392,370,350,330,312,294,278,262,247,233,220,208,196,185,175,165,156,147,139,131,124,117,110],
  // Finetune +5
  [826,779,736,694,655,619,584,551,520,491,463,437,413,390,368,347,328,309,292,276,260,245,232,219,206,195,184,174,164,155,146,138,130,123,116,109],
  // Finetune +6
  [820,774,730,689,651,614,580,547,516,487,460,434,410,387,365,345,325,307,290,274,258,244,230,217,205,193,183,172,163,154,145,137,129,122,115,109],
  // Finetune +7
  [814,768,725,684,646,610,575,543,513,484,457,431,407,384,363,342,323,305,288,272,256,242,228,216,204,192,181,171,161,152,144,136,128,121,114,108],
  // Finetune -8
  [907,856,808,762,720,678,640,604,570,538,508,480,453,428,404,381,360,339,320,302,285,269,254,240,226,214,202,190,180,170,160,151,143,135,127,120],
  // Finetune -7
  [900,850,802,757,715,675,636,601,567,535,505,477,450,425,401,379,357,337,318,300,284,268,253,238,225,212,200,189,179,169,159,150,142,134,126,119],
  // Finetune -6
  [894,844,796,752,709,670,632,597,563,532,502,474,447,422,398,376,355,335,316,298,282,266,251,237,223,211,199,188,177,167,158,149,141,133,125,118],
  // Finetune -5
  [887,838,791,746,704,665,628,592,559,528,498,470,444,419,395,373,352,332,314,296,280,264,249,235,222,209,198,187,176,166,157,148,140,132,125,118],
  // Finetune -4
  [881,832,785,741,699,660,623,588,555,524,494,467,441,416,392,370,350,330,312,294,278,262,247,233,220,208,196,185,175,165,156,147,139,131,123,117],
  // Finetune -3
  [875,826,779,736,694,655,619,584,551,520,491,463,437,413,390,368,347,328,309,292,276,260,245,232,219,206,195,184,174,164,155,146,138,130,123,116],
  // Finetune -2
  [868,820,774,730,689,651,614,580,547,516,487,460,434,410,387,365,345,325,307,290,274,258,244,230,217,205,193,183,172,163,154,145,137,129,122,115],
  // Finetune -1
  [862,814,768,725,684,646,610,575,543,513,484,457,431,407,384,363,342,323,305,288,272,256,242,228,216,203,192,181,171,161,152,144,136,128,121,114]
];

var PERIODS = FT_PERIODS[0];

// Paula klarer ikke kortere periode enn ca. 124 uten å gå over maks DMA-rate,
// men ProTracker tillater 113 (og ned til 108 med finetune +7).
var MIN_PERIOD = 113;
var MAX_PERIOD = 856;
var ABS_MIN_PERIOD = 108;
var ABS_MAX_PERIOD = 907;

// ProTrackers vibrato-/tremolotabell: første halvperiode av en sinus, 32 steg.
var PT_SINE = [
  0, 24, 49, 74, 97, 120, 141, 161, 180, 197, 212, 224,
  235, 244, 250, 253, 255, 253, 250, 244, 235, 224, 212, 197,
  180, 161, 141, 120, 97, 74, 49, 24
];

// Analogfiltrene på Amiga-utgangen.
var FIXED_LP_A500 = 4420;   // fast RC-lavpass på A500, R=360 ohm / C=0.1 uF
var FIXED_LP_A1200 = 28867; // A1200 har praktisk talt ingen fast demping
var LED_LP = 3275;          // "LED"-filteret: 2-polet Butterworth Sallen-Key
var DC_HP = 5;              // analog utgangskondensator / DC-sperre

// Periode for note (0..35) med finetune (-8..7).
// Bruker ProTrackers ekte 16-raders tabell for -8..7, og faller tilbake til
// 1/8 halvtone per steg for verdier utenfor tabellen.
function periodForNote(note, finetune) {
  if (note < 0) note = 0;
  if (note > 35) note = 35;
  var ft = finetune || 0;
  var p;
  if (ft >= -8 && ft <= 7) {
    p = FT_PERIODS[ft < 0 ? ft + 16 : ft][note];
  } else {
    p = Math.round(PERIODS[note] * Math.pow(2, -ft / 96));
    if (p < MIN_PERIOD) p = MIN_PERIOD;
    if (p > MAX_PERIOD) p = MAX_PERIOD;
  }
  return p;
}

// Nærmeste note til en gitt periode — brukes av glissando (E3x).
function noteForPeriod(period, finetune) {
  var ft = finetune || 0;
  var row = (ft >= -8 && ft <= 7) ? FT_PERIODS[ft < 0 ? ft + 16 : ft] : PERIODS;
  var best = 0, bestD = 1e9;
  for (var i = 0; i < 36; i++) {
    var d = Math.abs(row[i] - period);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Filtre
// ---------------------------------------------------------------------------

function makeOnePole(fc, sampleRate) {
  var a = 1 - Math.exp(-2 * Math.PI * fc / sampleRate);
  return { a: a, zL: 0, zR: 0 };
}

function makeBiquadLP(fc, sampleRate) {
  var w0 = 2 * Math.PI * fc / sampleRate;
  var cw = Math.cos(w0);
  var alpha = Math.sin(w0) / (2 * 0.7071067811865476);
  var a0 = 1 + alpha;
  return {
    b0: ((1 - cw) / 2) / a0,
    b1: (1 - cw) / a0,
    b2: ((1 - cw) / 2) / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
    x1L: 0, x2L: 0, y1L: 0, y2L: 0,
    x1R: 0, x2R: 0, y1R: 0, y2R: 0
  };
}

// Myk analog op-amp-metning kun helt opp mot klippegrensen (> 0.92).
// Under 0.92 er signalet 100 % lineært.
function softLimit(x) {
  if (x > 0.92) return 0.92 + 0.08 * Math.tanh((x - 0.92) / 0.08);
  if (x < -0.92) return -0.92 - 0.08 * Math.tanh((-x - 0.92) / 0.08);
  return x;
}

// ---------------------------------------------------------------------------
// Paula
// ---------------------------------------------------------------------------

function createPaula(sampleRate) {
  // 2x intern oversampling for Paulas ZOH-trappetrinn og analoge filtre:
  // bevarer all autentisk Paula-aliasing (speilfrekvenser fra lav kanalrate),
  // samtidig som stygg digital foldback-jitter fra verts-Nyquist dempes og
  // RC-/Butterworth-filtrene treffer den analoge kurven langt mer nøyaktig.
  var OS = 2;
  var osRate = sampleRate * OS;
  var fadeLen = Math.max(32, Math.round(osRate * 0.006)); // 6 ms myk avrunding ved jamStop

  var chans = [];
  for (var i = 0; i < 4; i++) {
    chans.push({
      data: null, len: 0, loopStart: 0, loopLen: 0,
      pos: 0, inc: 0, playing: false, looped: false,
      period: 428, volume: 0, treOffset: 0, finetune: 0, instIdx: 0, note: 0,
      muted: false, vu: 0,
      jamRemain: -1, jamFade: -1,
      // effektminne
      fx: 0, param: 0,
      portaTarget: 0, portaSpeed: 0,
      vibPos: 0, vibSpeed: 0, vibDepth: 0, vibWave: 0, vibNoRetrig: false,
      trePos: 0, treSpeed: 0, treDepth: 0, treWave: 0, treNoRetrig: false,
      arpBase: 0, offsetMem: 0, glissando: false,
      loopRow: 0, loopCount: 0,
      delayNote: -1, delayInst: 0, delayTicks: -1,
      retrig: 0, volSlideMem: 0, portaMem: 0
    });
  }

  var samples = [];   // 1..31
  var song = null;

  var st = {
    playing: false, ended: false, loopSong: true,
    order: 0, row: 0, tick: 0, speed: 6, bpm: 125,
    patDelay: 0, tickAcc: 0, samplesPerTick: 0,
    jumpOrder: -1, jumpRow: -1, patternOnly: -1
  };

  var master = 0.75;   // 1.0 er teoretisk maks for fire kanaler; 0,75 gir hoderom
  var separation = 1.0;
  var ledOn = false;
  var model = "a500";
  var fixedLP = makeOnePole(FIXED_LP_A500, osRate);
  var ledA = makeBiquadLP(LED_LP, osRate);
  var dc = { a: Math.exp(-2 * Math.PI * DC_HP / sampleRate), xL: 0, yL: 0, xR: 0, yR: 0 };

  // Liten ringbuffer for sanntids-oscilloskop i grensesnittet.
  var SCOPE_LEN = 64;
  var scopeBuf = new Float32Array(SCOPE_LEN);
  var scopePos = 0;
  var scopeSkip = 0;

  function recalcTick() {
    // Standard MOD-timing: ett tick = 2.5 / BPM sekunder.
    st.samplesPerTick = sampleRate * 2.5 / st.bpm;
  }
  recalcTick();

  function setSample(idx, data, loopStart, loopLen, volume, finetune) {
    samples[idx] = {
      data: data, len: data.length,
      loopStart: loopStart | 0, loopLen: loopLen | 0,
      volume: volume, finetune: finetune
    };
  }

  function applyInstrument(ch, idx, onlyMeta) {
    var s = samples[idx];
    if (!s) return;
    ch.instIdx = idx;
    ch.volume = s.volume;
    ch.finetune = s.finetune;
    if (!onlyMeta) {
      ch.data = s.data;
      ch.len = s.len;
      ch.loopStart = s.loopStart;
      ch.loopLen = s.loopLen;
    }
  }

  function startSample(ch, offset) {
    ch.pos = offset || 0;
    if (ch.pos >= ch.len) ch.pos = ch.len > 0 ? ch.len - 1 : 0;
    ch.looped = false;
    ch.jamRemain = -1;
    ch.jamFade = -1;
    ch.playing = ch.data !== null && ch.len > 0;
  }

  function updateInc(ch, period) {
    if (period < ABS_MIN_PERIOD) period = ABS_MIN_PERIOD;
    if (period > ABS_MAX_PERIOD) period = ABS_MAX_PERIOD;
    ch.inc = (PAL_CLOCK / period) / osRate;
  }

  // ------------------------------------------------------------------
  // Avspiller
  // ------------------------------------------------------------------

  function cellAt(pat, row, chn, field) {
    return pat.data[(row * 4 + chn) * 4 + field];
  }

  function currentPattern() {
    if (!song) return null;
    if (st.patternOnly >= 0) return song.patterns[st.patternOnly] || null;
    var p = song.orders[st.order];
    return song.patterns[p] || null;
  }

  function triggerCell(ch, note, inst, fx, param) {
    // E5x (finetune) og 9xx (sample-offset) må gjelde før noten starter på tick 0.
    if (fx === 14 && ((param >> 4) & 15) === 5) {
      var y = param & 15;
      ch.finetune = y > 7 ? y - 16 : y;
    }
    if (fx === 9 && param) {
      ch.offsetMem = param * 256;
    }

    if (inst > 0) {
      // I ekte ProTracker: instrumentnummer uten note tilbakestiller bare volumet
      // uten å bytte sample-peker midt i en lyd (som ellers kan gi ut-av-grensene-feil).
      var hasNewNote = note >= 0 && fx !== 3 && fx !== 5;
      applyInstrument(ch, inst, !hasNewNote);
      // Hvis E5x også står i samme celle, overstyrer den instrumentets finetune.
      if (fx === 14 && ((param >> 4) & 15) === 5) {
        var y2 = param & 15;
        ch.finetune = y2 > 7 ? y2 - 16 : y2;
      }
    }
    if (note >= 0) {
      var per = periodForNote(note, ch.finetune);
      if (fx === 3 || fx === 5) {
        // toneportamento: sett mål, ikke trigg på nytt
        ch.portaTarget = per;
        ch.note = note;
      } else {
        ch.note = note;
        ch.period = per;
        ch.portaTarget = per;
        startSample(ch, fx === 9 ? ch.offsetMem : 0);
        if (!ch.vibNoRetrig) ch.vibPos = 0;
        if (!ch.treNoRetrig) ch.trePos = 0;
      }
    }
  }

  function tick0Effect(ch, fx, param) {
    var x = (param >> 4) & 15, y = param & 15;
    if (fx !== 7) ch.treOffset = 0;
    switch (fx) {
      case 0: ch.arpBase = ch.period; break;
      case 1: if (param) ch.portaMem = param; break;
      case 2: if (param) ch.portaMem = param; break;
      case 3: if (param) ch.portaSpeed = param; break;
      case 4:
        if (x) ch.vibSpeed = x;
        if (y) ch.vibDepth = y;
        break;
      case 5: if (param) ch.volSlideMem = param; break;
      case 6: if (param) ch.volSlideMem = param; break;
      case 7:
        if (x) ch.treSpeed = x;
        if (y) ch.treDepth = y;
        break;
      case 9: if (param) ch.offsetMem = param * 256; break;
      case 10: if (param) ch.volSlideMem = param; break;
      case 11: st.jumpOrder = param; st.jumpRow = 0; break;
      case 12: ch.volume = param > 64 ? 64 : param; break;
      case 13: st.jumpRow = x * 10 + y; if (st.jumpOrder < 0) st.jumpOrder = -2; break;
      case 15:
        if (param === 0) break;
        if (param < 32) st.speed = param;
        else { st.bpm = param; recalcTick(); }
        break;
      case 14:
        switch (x) {
          case 0: ledOn = (y & 1) === 0; break;             // E0x: LED-filter
          case 1: ch.period -= y; if (ch.period < MIN_PERIOD) ch.period = MIN_PERIOD; ch.portaTarget = ch.period; break;
          case 2: ch.period += y; if (ch.period > MAX_PERIOD) ch.period = MAX_PERIOD; ch.portaTarget = ch.period; break;
          case 3: ch.glissando = y !== 0; break;
          case 4: ch.vibWave = y & 3; ch.vibNoRetrig = (y & 4) !== 0; break;
          case 5:
            ch.finetune = y > 7 ? y - 16 : y;
            break;
          case 6:
            if (y === 0) ch.loopRow = st.row;
            else if (ch.loopCount === 0) { ch.loopCount = y; st.jumpRow = ch.loopRow; st.jumpOrder = -3; }
            else { ch.loopCount--; if (ch.loopCount > 0) { st.jumpRow = ch.loopRow; st.jumpOrder = -3; } }
            break;
          case 7: ch.treWave = y & 3; ch.treNoRetrig = (y & 4) !== 0; break;
          case 9: ch.retrig = y; break;
          case 10: ch.volume += y; if (ch.volume > 64) ch.volume = 64; break;
          case 11: ch.volume -= y; if (ch.volume < 0) ch.volume = 0; break;
          case 12: if (y === 0) ch.volume = 0; break;       // EC0: notekutt på tick 0
          case 14: st.patDelay = y; break;
        }
        break;
    }
  }

  function waveValue(pos, wave) {
    var idx = pos & 31;
    var v;
    if (wave === 1) v = (pos & 63) * 8 - 255;          // sagtann
    else if (wave === 2) v = (pos & 63) < 32 ? 255 : -255; // firkant
    else v = PT_SINE[idx] * ((pos & 63) < 32 ? 1 : -1);    // sinus
    return v;
  }

  function volSlide(ch, param) {
    var x = (param >> 4) & 15, y = param & 15;
    if (x) ch.volume += x; else ch.volume -= y;
    if (ch.volume < 0) ch.volume = 0;
    if (ch.volume > 64) ch.volume = 64;
  }

  function tonePorta(ch) {
    if (!ch.portaTarget) return;
    if (ch.period < ch.portaTarget) {
      ch.period += ch.portaSpeed;
      if (ch.period > ch.portaTarget) ch.period = ch.portaTarget;
    } else if (ch.period > ch.portaTarget) {
      ch.period -= ch.portaSpeed;
      if (ch.period < ch.portaTarget) ch.period = ch.portaTarget;
    }
  }

  function tickEffect(ch, fx, param, tick) {
    var x = (param >> 4) & 15, y = param & 15;
    var per = ch.period;
    if (fx !== 7) ch.treOffset = 0;
    switch (fx) {
      case 0:
        if (param) {
          var m = tick % 3;
          var n = ch.note + (m === 1 ? x : m === 2 ? y : 0);
          per = periodForNote(n, ch.finetune);
        }
        break;
      case 1: ch.period -= ch.portaMem; if (ch.period < MIN_PERIOD) ch.period = MIN_PERIOD; per = ch.period; break;
      case 2: ch.period += ch.portaMem; if (ch.period > MAX_PERIOD) ch.period = MAX_PERIOD; per = ch.period; break;
      case 3: tonePorta(ch); per = ch.glissando ? periodForNote(noteForPeriod(ch.period, ch.finetune), ch.finetune) : ch.period; break;
      case 4:
        ch.vibPos += ch.vibSpeed;
        per = ch.period + (waveValue(ch.vibPos, ch.vibWave) * ch.vibDepth / 128);
        break;
      case 5: tonePorta(ch); volSlide(ch, ch.volSlideMem); per = ch.period; break;
      case 6:
        ch.vibPos += ch.vibSpeed;
        per = ch.period + (waveValue(ch.vibPos, ch.vibWave) * ch.vibDepth / 128);
        volSlide(ch, ch.volSlideMem);
        break;
      case 7:
        ch.trePos += ch.treSpeed;
        ch.treOffset = (waveValue(ch.trePos, ch.treWave) * ch.treDepth) / 64;
        break;
      case 10: volSlide(ch, ch.volSlideMem); break;
      case 14:
        if (x === 9 && ch.retrig > 0 && tick % ch.retrig === 0) startSample(ch, 0);
        else if (x === 12 && tick === y) ch.volume = 0;
        else if (x === 13 && tick === y && ch.delayTicks >= 0) {
          triggerCell(ch, ch.delayNote, ch.delayInst, 0, 0);
          ch.delayTicks = -1;
        }
        break;
    }
    updateInc(ch, per);
  }

  function readRow() {
    var pat = currentPattern();
    if (!pat) return;
    st.jumpOrder = -1;
    st.jumpRow = -1;
    for (var c = 0; c < 4; c++) {
      var ch = chans[c];
      var note = cellAt(pat, st.row, c, 0);
      var inst = cellAt(pat, st.row, c, 1);
      var fx = cellAt(pat, st.row, c, 2);
      var param = cellAt(pat, st.row, c, 3);
      ch.fx = fx; ch.param = param;
      ch.delayTicks = -1;

      var isDelay = fx === 14 && ((param >> 4) & 15) === 13 && (param & 15) > 0;
      if (isDelay) {
        ch.delayNote = note;
        ch.delayInst = inst;
        ch.delayTicks = param & 15;
      } else {
        triggerCell(ch, note, inst, fx, param);
      }
      tick0Effect(ch, fx, param);
      updateInc(ch, ch.period);
    }
  }

  function advanceRow() {
    var rows = 64;
    var pat = currentPattern();
    if (pat) rows = pat.rows;

    if (st.jumpOrder >= 0) {
      st.order = st.jumpOrder;
      st.row = st.jumpRow < 0 ? 0 : st.jumpRow;
      if (st.order >= song.orders.length) { st.order = 0; if (!st.loopSong) st.ended = true; }
      return;
    }
    if (st.jumpOrder === -3) { // mønsterløkke E6x
      st.row = st.jumpRow;
      return;
    }
    if (st.jumpOrder === -2) { // mønsterbrudd Dxx
      st.row = st.jumpRow;
      nextOrder();
      return;
    }
    st.row++;
    if (st.row >= rows) { st.row = 0; nextOrder(); }
  }

  function nextOrder() {
    if (st.patternOnly >= 0) return;
    st.order++;
    for (var c = 0; c < 4; c++) chans[c].loopCount = 0;
    if (st.order >= song.orders.length) {
      st.order = 0;
      if (!st.loopSong) { st.ended = true; st.playing = false; }
    }
  }

  function doTick() {
    if (st.tick === 0) {
      if (st.patDelay > 0) {
        // EEx: raden holdes, notene trigges ikke på nytt
      } else {
        readRow();
      }
    } else {
      for (var c = 0; c < 4; c++) tickEffect(chans[c], chans[c].fx, chans[c].param, st.tick);
    }
    st.tick++;
    if (st.tick >= st.speed) {
      st.tick = 0;
      if (st.patDelay > 0) st.patDelay--;
      else advanceRow();
    }
  }

  // ------------------------------------------------------------------
  // Miksing
  // ------------------------------------------------------------------

  function process(outL, outR, n) {
    var sepL = 0.5 + 0.5 * separation;
    var sepR = 0.5 - 0.5 * separation;
    var gain = master / 256;

    for (var i = 0; i < n; i++) {
      if (st.playing) {
        if (st.tickAcc <= 0) {
          doTick();
          st.tickAcc += st.samplesPerTick;
        }
        st.tickAcc -= 1;
      }

      var sumL = 0, sumR = 0;

      for (var sub = 0; sub < OS; sub++) {
        var l = 0, r = 0;
        for (var c = 0; c < 4; c++) {
          var ch = chans[c];
          var s = 0;
          if (ch.playing && ch.data) {
            var idx = ch.pos | 0;
            if (idx >= 0 && idx < ch.len) {
              var vol = ch.volume + ch.treOffset;
              if (vol < 0) vol = 0; else if (vol > 64) vol = 64;
              s = ch.data[idx] * vol * 0.015625;
            }
            if (ch.jamRemain > 0) {
              ch.jamRemain--;
              if (ch.jamRemain === 0) ch.jamFade = fadeLen;
            }
            if (ch.jamFade >= 0) {
              s *= ch.jamFade / fadeLen;
              ch.jamFade--;
              if (ch.jamFade < 0) { ch.playing = false; s = 0; }
            }

            ch.pos += ch.inc;
            var end = ch.looped ? (ch.loopStart + ch.loopLen)
                                : (ch.loopLen > 1 ? ch.loopStart + ch.loopLen : ch.len);
            if (ch.pos >= end) {
              if (ch.loopLen > 1) {
                ch.pos = ch.loopStart + (ch.pos - end) % ch.loopLen;
                ch.looped = true;
              } else {
                ch.playing = false;
                s = 0;
              }
            }
          }
          if (ch.muted) s = 0;
          var a = s < 0 ? -s : s;
          if (a > ch.vu) ch.vu = a;
          // Maskinvaren er hardkoblet: kanal 0 og 3 til venstre, 1 og 2 til høyre.
          if (c === 0 || c === 3) l += s; else r += s;
        }

        var ovL = (l * sepL + r * sepR) * gain;
        var ovR = (r * sepL + l * sepR) * gain;

        // Fast RC-lavpass (A500: 4420 Hz, A1200: 28867 Hz)
        fixedLP.zL += fixedLP.a * (ovL - fixedLP.zL);
        fixedLP.zR += fixedLP.a * (ovR - fixedLP.zR);
        ovL = fixedLP.zL; ovR = fixedLP.zR;

        // LED-filter (2-polet Butterworth på 3275 Hz).
        // Kjøres alltid i bakgrunnen så av/på-bytte er helt klikkfritt.
        var yL = ledA.b0 * ovL + ledA.b1 * ledA.x1L + ledA.b2 * ledA.x2L - ledA.a1 * ledA.y1L - ledA.a2 * ledA.y2L;
        ledA.x2L = ledA.x1L; ledA.x1L = ovL; ledA.y2L = ledA.y1L; ledA.y1L = yL;
        var yR = ledA.b0 * ovR + ledA.b1 * ledA.x1R + ledA.b2 * ledA.x2R - ledA.a1 * ledA.y1R - ledA.a2 * ledA.y2R;
        ledA.x2R = ledA.x1R; ledA.x1R = ovR; ledA.y2R = ledA.y1R; ledA.y1R = yR;
        if (ledOn) { ovL = yL; ovR = yR; }

        sumL += ovL;
        sumR += ovR;
      }

      var outLv = sumL * 0.5;
      var outRv = sumR * 0.5;

      // DC-sperre (analog utgangskondensator)
      var hL = outLv - dc.xL + dc.a * dc.yL;
      dc.xL = outLv; dc.yL = hL;
      var hR = outRv - dc.xR + dc.a * dc.yR;
      dc.xR = outRv; dc.yR = hR;
      outLv = softLimit(hL);
      outRv = softLimit(hR);

      outL[i] = outLv;
      outR[i] = outRv;

      // Fyll oscilloskop-bufferet (nedskalert 4x så ca. 6 ms vises per ramme)
      if ((scopeSkip++ & 3) === 0) {
        scopeBuf[scopePos] = (outLv + outRv) * 0.5;
        scopePos = (scopePos + 1) & 63;
      }
    }
  }

  // ------------------------------------------------------------------
  // API
  // ------------------------------------------------------------------

  function reset() {
    for (var c = 0; c < 4; c++) {
      var ch = chans[c];
      ch.playing = false; ch.volume = 0; ch.treOffset = 0; ch.pos = 0; ch.looped = false;
      ch.vibPos = 0; ch.trePos = 0; ch.loopCount = 0; ch.portaTarget = 0;
      ch.fx = 0; ch.param = 0; ch.delayTicks = -1;
      ch.jamRemain = -1; ch.jamFade = -1;
    }
    st.tick = 0; st.tickAcc = 0; st.patDelay = 0;
    st.jumpOrder = -1; st.jumpRow = -1; st.ended = false;
  }

  return {
    setSample: setSample,
    clearSamples: function () { samples = []; },
    setSong: function (s) {
      song = s;
      st.speed = s.speed || 6;
      st.bpm = s.bpm || 125;
      recalcTick();
    },
    play: function (order, row, loop) {
      if (!song) return;
      reset();
      st.patternOnly = -1;
      st.order = order || 0;
      st.row = row || 0;
      st.speed = song.speed || 6;
      st.bpm = song.bpm || 125;
      st.loopSong = loop !== false;
      recalcTick();
      st.playing = true;
    },
    playPattern: function (pat, row) {
      if (!song) return;
      reset();
      st.patternOnly = pat;
      st.row = row || 0;
      st.speed = song.speed || 6;
      st.bpm = song.bpm || 125;
      st.loopSong = true;
      recalcTick();
      st.playing = true;
    },
    stop: function () { st.playing = false; reset(); },
    jam: function (chn, note, inst, durationMs) {
      var ch = chans[chn & 3];
      applyInstrument(ch, inst, false);
      ch.treOffset = 0;
      ch.note = note;
      ch.period = periodForNote(note, ch.finetune);
      updateInc(ch, ch.period);
      startSample(ch, 0);
      if (durationMs && durationMs > 0 && ch.loopLen > 1) {
        ch.jamRemain = Math.max(1, Math.round(durationMs * osRate / 1000));
      }
    },
    jamStop: function (chn) {
      var ch = chans[chn & 3];
      if (ch.playing && ch.jamFade < 0) {
        ch.jamRemain = -1;
        ch.jamFade = fadeLen;
      }
    },
    setMaster: function (v) { master = v; },
    setSeparation: function (v) { separation = v; },
    setLed: function (on) { ledOn = !!on; },
    setModel: function (m) {
      model = m === "a1200" ? "a1200" : "a500";
      var zL = fixedLP.zL, zR = fixedLP.zR;
      fixedLP = makeOnePole(model === "a1200" ? FIXED_LP_A1200 : FIXED_LP_A500, osRate);
      fixedLP.zL = zL; fixedLP.zR = zR;
    },
    setMute: function (chn, on) { chans[chn & 3].muted = !!on; },
    setSpeed: function (speed, bpm) {
      if (speed) st.speed = speed;
      if (bpm) { st.bpm = bpm; recalcTick(); }
    },
    process: process,
    getInfo: function () {
      var vu = [];
      for (var c = 0; c < 4; c++) { vu.push(chans[c].vu / 128); chans[c].vu = 0; }
      var scope = new Array(SCOPE_LEN);
      for (var s = 0; s < SCOPE_LEN; s++) scope[s] = scopeBuf[(scopePos + s) & 63];
      return {
        playing: st.playing, ended: st.ended,
        order: st.order, row: st.row, pattern: st.patternOnly >= 0 ? st.patternOnly : (song ? song.orders[st.order] : 0),
        speed: st.speed, bpm: st.bpm, led: ledOn, model: model, vu: vu, scope: scope
      };
    },
    isEnded: function () { return st.ended; },
    PERIODS: PERIODS,
    FT_PERIODS: FT_PERIODS,
    periodForNote: periodForNote,
    PAL_CLOCK: PAL_CLOCK
  };
}
`;

  // Periodetabellen trengs også utenfor lydtråden — av .MOD-eksporten og av
  // grensesnittet. Vi henter den ut av kildestrengen i stedet for å skrive den
  // opp to steder, så det bare finnes én fasit.
  var exported = new Function(root.PAULA_DSP_SRC +
    "\nreturn { PERIODS: PERIODS, periodForNote: periodForNote, PAL_CLOCK: PAL_CLOCK };")();
  root.PAULA_PERIODS = exported.PERIODS;
  root.paulaPeriodForNote = exported.periodForNote;
  root.PAULA_CLOCK = exported.PAL_CLOCK;
})(typeof window !== "undefined" ? window : globalThis);
