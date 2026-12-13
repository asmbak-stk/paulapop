// instruments.js — selve «synthen»: prosedyrale generatorer som lager 8-bits
// samples i Paula-format.
//
// Paula har verken oscillatorer, filtre eller konvolutter — den spiller bare av
// en sample. Alt som skal høres ut som en synth må derfor bakes inn i selve
// samplet, akkurat slik musikerne gjorde det på Amigaen. Det er også derfor
// bølgene holdes korte: en 64-byte enkelt-sykel spilt av uten interpolasjon er
// nettopp der den karakteristiske knasingen kommer fra.
//
// Stemming: alle bølger bruker 64 byte per sykel. Referansetonen er periode 428
// — den ProTracker kaller C-2, og som ligger rundt 130 Hz. Der gir 64 byte
// 3546895/428/64 = 129,47 Hz, mens tonen egentlig er 130,81 Hz — altså 17,8
// cent for lavt. Derfor har enkelt-sykel-instrumenter finetune +1 (12,5 cent)
// som standard, som lander 5 cent fra konsertstemming.

(function () {
  "use strict";

  var BYTES_PER_CYCLE = 64;
  // 8287,1 Hz: samplingsraten når en sample spilles på periode 428 (C-2). Alle
  // generatorene regner i denne raten, så trommer og andre faste lyder stemmer.
  var BASE_RATE = 3546895 / 428;
  var MAX_LEN = 32768;           // holder .MOD-filene i rimelig størrelse

  // ---------------------------------------------------------------------
  // Småverktøy
  // ---------------------------------------------------------------------

  // Deterministisk støy: samme preset skal gi nøyaktig samme sample hver gang,
  // ellers ville en eksportert .MOD ikke stemme med det man hørte i appen.
  function makeRandom(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1;
    };
  }

  function evenLen(n) {
    n = Math.round(n);
    if (n % 2) n++;
    if (n < 2) n = 2;
    if (n > MAX_LEN) n = MAX_LEN;
    return n;
  }

  function msToSamples(ms) { return evenLen(ms / 1000 * BASE_RATE); }

  // Ett-polet lavpass. For loopede bølger kjøres filteret over flere
  // repetisjoner først, slik at loopen fortsatt er sømløs.
  function lowpass(buf, cutoff, cyclic) {
    if (cutoff >= 1) return buf;
    var a = 1 - Math.exp(-2 * Math.PI * cutoff * BASE_RATE * 0.5 / BASE_RATE);
    var z = 0, i;
    if (cyclic) {
      for (var pass = 0; pass < 3; pass++) {
        for (i = 0; i < buf.length; i++) z += a * (buf[i] - z);
      }
    }
    for (i = 0; i < buf.length; i++) { z += a * (buf[i] - z); buf[i] = z; }
    return buf;
  }

  // Myk metning — gir bølgen litt «bånd»-karakter uten å bli firkant.
  function drive(buf, amount) {
    if (amount <= 0) return buf;
    var k = 1 + amount * 8;
    for (var i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i] * k) / Math.tanh(k);
    return buf;
  }

  // Normaliser til full 8-bits utstyring og kvantiser. Vi bruker -127..127 og
  // ikke -128, slik trackerne gjør, så bølgen forblir symmetrisk.
  function quantize(buf) {
    var peak = 0, i;
    for (i = 0; i < buf.length; i++) { var a = Math.abs(buf[i]); if (a > peak) peak = a; }
    var g = peak > 0 ? 127 / peak : 0;
    var out = new Int8Array(buf.length);
    for (i = 0; i < buf.length; i++) {
      var v = Math.round(buf[i] * g);
      out[i] = v > 127 ? 127 : v < -127 ? -127 : v;
    }
    return out;
  }

  // Eksponentiell dø-ut med kort attack, bakt inn i samplet.
  function envelope(buf, attackMs, decay) {
    var att = Math.max(1, attackMs / 1000 * BASE_RATE);
    var n = buf.length;
    for (var i = 0; i < n; i++) {
      var a = i < att ? i / att : 1;
      var d = Math.exp(-decay * i / n);
      buf[i] *= a * d;
    }
    return buf;
  }

  // ---------------------------------------------------------------------
  // Bølgeformer for én sykel
  // ---------------------------------------------------------------------

  function cycleValue(shape, ph, width) {
    switch (shape) {
      case "saw": return 1 - 2 * ph;
      case "square": return ph < width ? 1 : -1;
      case "tri": return ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph;
      default: return Math.sin(2 * Math.PI * ph);
    }
  }

  // ---------------------------------------------------------------------
  // Generatorer
  //
  // Hver generator returnerer { buf, loopStart, loopLen }. loopLen <= 1 betyr
  // one-shot, slik som i Paula selv.
  // ---------------------------------------------------------------------

  var generators = {

    pulse: {
      label: "Puls",
      hint: "Enkelt-sykel firkant med regulerbar pulsbredde. Klassisk chiplead og chipbass.",
      params: [
        { key: "width", label: "Pulsbredde", min: 0.05, max: 0.95, step: 0.01, def: 0.5 },
        { key: "cutoff", label: "Lavpass", min: 0.02, max: 1, step: 0.01, def: 1 },
        { key: "drive", label: "Metning", min: 0, max: 1, step: 0.01, def: 0 }
      ],
      build: function (p) {
        var n = BYTES_PER_CYCLE, buf = new Float32Array(n);
        for (var i = 0; i < n; i++) buf[i] = cycleValue("square", i / n, p.width);
        lowpass(buf, p.cutoff, true);
        drive(buf, p.drive);
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    saw: {
      label: "Sagtann",
      hint: "Enkelt-sykel sagtann — grunnlyden i utallige Amiga-leads og basslinjer.",
      params: [
        { key: "cutoff", label: "Lavpass", min: 0.02, max: 1, step: 0.01, def: 1 },
        { key: "drive", label: "Metning", min: 0, max: 1, step: 0.01, def: 0 }
      ],
      build: function (p) {
        var n = BYTES_PER_CYCLE, buf = new Float32Array(n);
        for (var i = 0; i < n; i++) buf[i] = cycleValue("saw", i / n);
        lowpass(buf, p.cutoff, true);
        drive(buf, p.drive);
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    tri: {
      label: "Trekant / sinus",
      hint: "Myk bølge for bass og sub. Trekant har litt mer overtoner enn sinus.",
      params: [
        { key: "shape", label: "Sinus ← → trekant", min: 0, max: 1, step: 0.01, def: 1 },
        { key: "drive", label: "Metning", min: 0, max: 1, step: 0.01, def: 0 }
      ],
      build: function (p) {
        var n = BYTES_PER_CYCLE, buf = new Float32Array(n);
        for (var i = 0; i < n; i++) {
          var ph = i / n;
          buf[i] = cycleValue("sine", ph) * (1 - p.shape) + cycleValue("tri", ph) * p.shape;
        }
        drive(buf, p.drive);
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    pwm: {
      label: "PWM-lead",
      hint: "Flere sykler der pulsbredden svinger gjennom loopen. Den «levende» chiplyden.",
      params: [
        { key: "cycles", label: "Sykler i loopen", min: 8, max: 64, step: 1, def: 32 },
        { key: "depth", label: "Bredde-utslag", min: 0.05, max: 0.45, step: 0.01, def: 0.35 },
        { key: "cutoff", label: "Lavpass", min: 0.02, max: 1, step: 0.01, def: 1 }
      ],
      build: function (p) {
        var cyc = Math.round(p.cycles);
        var n = evenLen(cyc * BYTES_PER_CYCLE);
        var buf = new Float32Array(n);
        for (var i = 0; i < n; i++) {
          // Én full PWM-svingning over hele loopen gir sømløs gjentakelse.
          var w = 0.5 + p.depth * Math.sin(2 * Math.PI * i / n);
          buf[i] = cycleValue("square", (i % BYTES_PER_CYCLE) / BYTES_PER_CYCLE, w);
        }
        lowpass(buf, p.cutoff, true);
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    stack: {
      label: "Stablet sagtann",
      hint: "Flere sagtenner som er stemt så vidt fra hverandre — «hoover» og brede leads. " +
            "Detuningen lages ved å legge et helt antall ekstra sykler i loopen, slik at den forblir sømløs.",
      params: [
        { key: "voices", label: "Stemmer", min: 2, max: 4, step: 1, def: 3 },
        { key: "cycles", label: "Sykler i loopen", min: 32, max: 128, step: 8, def: 64 },
        { key: "shape", label: "Sag ← → firkant", min: 0, max: 1, step: 0.01, def: 0 },
        { key: "cutoff", label: "Lavpass", min: 0.02, max: 1, step: 0.01, def: 1 }
      ],
      build: function (p) {
        var cyc = Math.round(p.cycles);
        var n = evenLen(cyc * BYTES_PER_CYCLE);
        var buf = new Float32Array(n);
        var voices = Math.round(p.voices);
        var offs = [0, 1, -1, 2];
        for (var v = 0; v < voices; v++) {
          var c = cyc + offs[v];              // detune = én sykel over hele loopen
          for (var i = 0; i < n; i++) {
            var ph = (i * c / n) % 1;
            buf[i] += (cycleValue("saw", ph) * (1 - p.shape) + cycleValue("square", ph, 0.5) * p.shape) / voices;
          }
        }
        lowpass(buf, p.cutoff, true);
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    formant: {
      label: "Kor / formant",
      hint: "Additiv bølge med formanttopper. Den klassiske «aah»-paden fra Amiga-demoer.",
      params: [
        { key: "f1", label: "Formant 1 (Hz)", min: 300, max: 900, step: 10, def: 700 },
        { key: "f2", label: "Formant 2 (Hz)", min: 800, max: 2400, step: 20, def: 1150 },
        { key: "width", label: "Formantbredde", min: 0.2, max: 2, step: 0.05, def: 0.8 },
        { key: "tilt", label: "Overtonefall", min: 0.5, max: 3, step: 0.05, def: 1.2 }
      ],
      build: function (p) {
        var n = BYTES_PER_CYCLE * 2;   // 128 byte gir plass til flere overtoner
        var buf = new Float32Array(n);
        var f0 = BASE_RATE / n;
        for (var h = 1; h < n / 2; h++) {
          var f = f0 * h;
          var a = Math.pow(h, -p.tilt);
          a += 0.9 * Math.exp(-Math.pow((f - p.f1) / (p.f1 * p.width * 0.5), 2));
          a += 0.6 * Math.exp(-Math.pow((f - p.f2) / (p.f2 * p.width * 0.4), 2));
          if (a < 0.001) continue;
          for (var i = 0; i < n; i++) buf[i] += a * Math.sin(2 * Math.PI * h * i / n);
        }
        return { buf: buf, loopStart: 0, loopLen: n };
      }
    },

    karplus: {
      label: "Plukket streng",
      hint: "Karplus-Strong: støyburst gjennom en forsinkelseslinje. Bassgitar, harpe, gitar.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 100, max: 1500, step: 10, def: 500 },
        { key: "damp", label: "Demping", min: 0.05, max: 0.6, step: 0.01, def: 0.2 },
        { key: "decay", label: "Utklang", min: 0.9, max: 0.999, step: 0.001, def: 0.99 },
        { key: "pick", label: "Anslag", min: 0, max: 1, step: 0.01, def: 0.5 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var d = BYTES_PER_CYCLE;
        var line = new Float32Array(d);
        var rnd = makeRandom(1337);
        for (var i = 0; i < d; i++) {
          // «pick» blander mellom ren støy og en mykere startbølge
          line[i] = rnd() * p.pick + Math.sin(2 * Math.PI * i / d) * (1 - p.pick);
        }
        var buf = new Float32Array(n);
        var idx = 0, prev = 0;
        for (var j = 0; j < n; j++) {
          var s = line[idx];
          buf[j] = s;
          var filtered = s * (1 - p.damp) + prev * p.damp;
          prev = s;
          line[idx] = filtered * p.decay;
          idx = (idx + 1) % d;
        }
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    fm: {
      label: "FM (2 operatorer)",
      hint: "Bærebølge modulert av en annen. Klokker, e-piano, DX-messing.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 100, max: 2000, step: 10, def: 700 },
        { key: "ratio", label: "Modulatorforhold", min: 0.5, max: 8, step: 0.5, def: 2 },
        { key: "index", label: "Modulasjonsdybde", min: 0, max: 12, step: 0.1, def: 4 },
        { key: "mdecay", label: "Dybdefall", min: 0, max: 8, step: 0.1, def: 3 },
        { key: "decay", label: "Utklang", min: 0.2, max: 8, step: 0.1, def: 2.5 },
        { key: "loop", label: "Loop halen", min: 0, max: 1, step: 1, def: 0 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        if (p.loop >= 0.5) {
          // Sørg for at total lengde og looplengde er eksakte multipler av BYTES_PER_CYCLE,
          // slik at loopen gjentar uten fasehopp eller klikk.
          var loopLen = BYTES_PER_CYCLE * 8;
          n = Math.max(loopLen * 2, Math.round(n / BYTES_PER_CYCLE) * BYTES_PER_CYCLE);
          if (n > MAX_LEN) n = Math.floor(MAX_LEN / BYTES_PER_CYCLE) * BYTES_PER_CYCLE;
          var ls = n - loopLen;
          var buf = new Float32Array(n);
          var f0 = 1 / BYTES_PER_CYCLE;
          var sustainEnv = Math.exp(-p.decay * ls / n);
          var sustainMod = Math.exp(-p.mdecay * ls / n);
          for (var i = 0; i < n; i++) {
            var inLoop = i >= ls;
            var mEnv = inLoop ? sustainMod : Math.exp(-p.mdecay * i / n);
            var aEnv = inLoop ? sustainEnv : Math.exp(-p.decay * i / n);
            var att = i < 16 ? i / 16 : 1;
            var m = Math.sin(2 * Math.PI * f0 * p.ratio * i) * p.index * mEnv;
            buf[i] = Math.sin(2 * Math.PI * f0 * i + m) * aEnv * att;
          }
          return { buf: buf, loopStart: ls, loopLen: loopLen };
        }
        var buf2 = new Float32Array(n);
        var f02 = 1 / BYTES_PER_CYCLE;
        for (var j = 0; j < n; j++) {
          var env = Math.exp(-p.mdecay * j / n);
          var m2 = Math.sin(2 * Math.PI * f02 * p.ratio * j) * p.index * env;
          buf2[j] = Math.sin(2 * Math.PI * f02 * j + m2);
        }
        envelope(buf2, 2, p.decay);
        return { buf: buf2, loopStart: 0, loopLen: 0 };
      }
    },

    attack: {
      label: "Stryk / messing",
      hint: "Anslag foran en loopet bølge — slik gjorde man treg attack på Amigaen, " +
            "siden Paula ikke har konvolutt: loop-punktet settes etter anslaget.",
      params: [
        { key: "attackMs", label: "Anslag (ms)", min: 5, max: 400, step: 5, def: 120 },
        { key: "voices", label: "Stemmer", min: 1, max: 4, step: 1, def: 3 },
        { key: "bright", label: "Lysstyrke", min: 0.05, max: 1, step: 0.01, def: 0.5 },
        { key: "shape", label: "Sag ← → firkant", min: 0, max: 1, step: 0.01, def: 0 },
        { key: "cycles", label: "Sykler i loopen", min: 16, max: 64, step: 8, def: 32 }
      ],
      build: function (p) {
        var cyc = Math.round(p.cycles);
        var loopLen = evenLen(cyc * BYTES_PER_CYCLE);
        var attack = evenLen(Math.max(BYTES_PER_CYCLE, p.attackMs / 1000 * BASE_RATE));
        var n = attack + loopLen;
        var buf = new Float32Array(n);
        var voices = Math.round(p.voices);
        var offs = [0, 1, -1, 2];

        // Loopdelen bygges først, så kopieres den inn i anslaget med stigende
        // filteråpning og amplitude.
        var loop = new Float32Array(loopLen);
        for (var v = 0; v < voices; v++) {
          var c = cyc + offs[v];
          for (var i = 0; i < loopLen; i++) {
            var ph = (i * c / loopLen) % 1;
            loop[i] += (cycleValue("saw", ph) * (1 - p.shape) + cycleValue("square", ph, 0.5) * p.shape) / voices;
          }
        }
        lowpass(loop, p.bright, true);

        // Fasejuster anslaget slik at siste byte i anslaget møter første byte i
        // loopen helt sømløst uten klikk.
        var phaseOff = (loopLen - (attack % loopLen)) % loopLen;
        for (var j = 0; j < attack; j++) {
          var t = j / attack;
          buf[j] = loop[(j + phaseOff) % loopLen] * t * t;
        }
        for (var k = 0; k < loopLen; k++) buf[attack + k] = loop[k];
        return { buf: buf, loopStart: attack, loopLen: loopLen };
      }
    },

    orchhit: {
      label: "Orkesterslag",
      hint: "Det obligatoriske «hit»-slaget: støyburst og stablede overtoner med bratt fall.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 100, max: 800, step: 10, def: 320 },
        { key: "noise", label: "Støymengde", min: 0, max: 1, step: 0.01, def: 0.45 },
        { key: "spread", label: "Overtonespredning", min: 1, max: 12, step: 1, def: 7 },
        { key: "decay", label: "Utklang", min: 1, max: 8, step: 0.1, def: 4 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(4711);
        var f0 = 1 / BYTES_PER_CYCLE;
        var harm = Math.round(p.spread);
        for (var i = 0; i < n; i++) {
          var tone = 0;
          for (var h = 1; h <= harm; h++) tone += Math.sin(2 * Math.PI * f0 * h * i) / h;
          buf[i] = tone * (1 - p.noise) + rnd() * p.noise;
        }
        envelope(buf, 1, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    kick: {
      label: "Basstromme",
      hint: "Sinus med fallende tonehøyde. Spilles på C-2.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 60, max: 500, step: 10, def: 200 },
        { key: "from", label: "Start (Hz)", min: 80, max: 400, step: 5, def: 180 },
        { key: "to", label: "Slutt (Hz)", min: 30, max: 120, step: 1, def: 48 },
        { key: "sweep", label: "Fallhastighet", min: 1, max: 20, step: 0.5, def: 8 },
        { key: "click", label: "Klikk", min: 0, max: 1, step: 0.01, def: 0.2 },
        { key: "decay", label: "Utklang", min: 1, max: 10, step: 0.1, def: 4 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(21);
        var ph = 0;
        for (var i = 0; i < n; i++) {
          var t = i / n;
          var f = p.to + (p.from - p.to) * Math.exp(-p.sweep * t);
          ph += f / BASE_RATE;
          buf[i] = Math.sin(2 * Math.PI * ph);
          if (i < n * 0.02) buf[i] += rnd() * p.click * (1 - i / (n * 0.02));
        }
        envelope(buf, 0.5, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    snare: {
      label: "Skarptromme",
      hint: "Støy pluss en stemt tone. Spilles på C-2.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 60, max: 500, step: 10, def: 180 },
        { key: "tone", label: "Tonehøyde (Hz)", min: 100, max: 400, step: 5, def: 190 },
        { key: "mix", label: "Støy/tone", min: 0, max: 1, step: 0.01, def: 0.65 },
        { key: "cutoff", label: "Lavpass", min: 0.05, max: 1, step: 0.01, def: 0.8 },
        { key: "decay", label: "Utklang", min: 1, max: 12, step: 0.1, def: 6 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(99);
        for (var i = 0; i < n; i++) {
          var tone = Math.sin(2 * Math.PI * p.tone * i / BASE_RATE) +
                     0.5 * Math.sin(2 * Math.PI * p.tone * 1.6 * i / BASE_RATE);
          buf[i] = rnd() * p.mix + tone * (1 - p.mix) * 0.7;
        }
        lowpass(buf, p.cutoff, false);
        envelope(buf, 0.5, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    hat: {
      label: "Hi-hat / cymbal",
      hint: "Filtrert støy. Kort = lukket hi-hat, lang = åpen. Spilles på C-2.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 20, max: 600, step: 5, def: 60 },
        { key: "cutoff", label: "Lavpass", min: 0.1, max: 1, step: 0.01, def: 1 },
        { key: "metal", label: "Metallisk", min: 0, max: 1, step: 0.01, def: 0.3 },
        { key: "decay", label: "Utklang", min: 1, max: 14, step: 0.1, def: 7 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(555);
        var ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
        for (var i = 0; i < n; i++) {
          var m = 0;
          for (var k = 0; k < ratios.length; k++) m += Math.sin(2 * Math.PI * 400 * ratios[k] * i / BASE_RATE);
          buf[i] = rnd() * (1 - p.metal) + (m / ratios.length) * p.metal;
        }
        lowpass(buf, p.cutoff, false);
        // Hi-hats trenger et høypass-preg, ellers blir de dumpe
        var prev = 0;
        for (var j = 0; j < n; j++) { var x = buf[j]; buf[j] = x - prev * 0.85; prev = x; }
        envelope(buf, 0.3, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    tom: {
      label: "Tom / perkusjon",
      hint: "Stemt tromme med lite fall. Spilles på C-2.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 60, max: 500, step: 10, def: 220 },
        { key: "from", label: "Start (Hz)", min: 80, max: 600, step: 5, def: 260 },
        { key: "to", label: "Slutt (Hz)", min: 50, max: 400, step: 5, def: 150 },
        { key: "noise", label: "Støy", min: 0, max: 1, step: 0.01, def: 0.15 },
        { key: "decay", label: "Utklang", min: 1, max: 10, step: 0.1, def: 4 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(77);
        var ph = 0;
        for (var i = 0; i < n; i++) {
          var t = i / n;
          var f = p.to + (p.from - p.to) * Math.exp(-4 * t);
          ph += f / BASE_RATE;
          buf[i] = Math.sin(2 * Math.PI * ph) * (1 - p.noise) + rnd() * p.noise;
        }
        envelope(buf, 0.5, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    clap: {
      label: "Klapp",
      hint: "Fire raske støyburst etter hverandre. Spilles på C-2.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 80, max: 500, step: 10, def: 220 },
        { key: "spread", label: "Avstand", min: 2, max: 30, step: 1, def: 10 },
        { key: "cutoff", label: "Lavpass", min: 0.1, max: 1, step: 0.01, def: 0.7 },
        { key: "decay", label: "Utklang", min: 1, max: 12, step: 0.1, def: 5 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(313);
        var gap = p.spread / 1000 * BASE_RATE;
        for (var i = 0; i < n; i++) {
          var amp = 0;
          for (var b = 0; b < 3; b++) {
            var d = i - b * gap;
            if (d >= 0) amp += Math.exp(-d / (gap * 0.4)) * 0.6;
          }
          amp += Math.exp(-(i - 3 * gap > 0 ? i - 3 * gap : 0) / (n * 0.25));
          buf[i] = rnd() * amp;
        }
        lowpass(buf, p.cutoff, false);
        envelope(buf, 0.2, p.decay);
        return { buf: buf, loopStart: 0, loopLen: 0 };
      }
    },

    noise: {
      label: "Støy",
      hint: "Ren støy med filter — effektlyder, brus, perkusjon.",
      params: [
        { key: "ms", label: "Lengde (ms)", min: 20, max: 2000, step: 10, def: 300 },
        { key: "cutoff", label: "Lavpass", min: 0.02, max: 1, step: 0.01, def: 1 },
        { key: "decay", label: "Utklang", min: 0, max: 12, step: 0.1, def: 0 },
        { key: "loop", label: "Loop", min: 0, max: 1, step: 1, def: 0 }
      ],
      build: function (p) {
        var n = msToSamples(p.ms);
        var buf = new Float32Array(n);
        var rnd = makeRandom(8080);
        for (var i = 0; i < n; i++) buf[i] = rnd();
        lowpass(buf, p.cutoff, p.loop >= 0.5);
        if (p.decay > 0) envelope(buf, 0.5, p.decay);
        return { buf: buf, loopStart: 0, loopLen: p.loop >= 0.5 ? n : 0 };
      }
    }
  };

  // ---------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------

  function defaultParams(genKey) {
    var g = generators[genKey];
    var out = {};
    g.params.forEach(function (pd) { out[pd.key] = pd.def; });
    return out;
  }

  function defaultSpec(genKey, name) {
    return {
      name: name || generators[genKey].label,
      gen: genKey,
      params: defaultParams(genKey),
      volume: 64,
      // Enkelt-sykel-bølger er 17,8 cent lave ved 64 byte per sykel; +1 finetune
      // (12,5 cent) tar det meste av det. Trommer stemmes ikke.
      finetune: isDrum(genKey) ? 0 : 1
    };
  }

  function isDrum(genKey) {
    return genKey === "kick" || genKey === "snare" || genKey === "hat" ||
           genKey === "tom" || genKey === "clap";
  }

  // Bygger selve samplet ut fra spesifikasjonen. Resultatet er det som sendes
  // til lydmotoren og det som havner i en eksportert .MOD.
  function render(spec) {
    var g = generators[spec.gen];
    if (!g) throw new Error("Ukjent generator: " + spec.gen);
    var p = {};
    g.params.forEach(function (pd) {
      var v = spec.params && spec.params[pd.key];
      p[pd.key] = (v === undefined || v === null) ? pd.def : v;
    });
    var r = g.build(p);
    var data = quantize(r.buf);

    // Paula og .MOD-formatet regner i ord: lengder og loop-punkter må være like tall.
    var len = data.length;
    if (len % 2) { data = data.slice(0, len - 1); len--; }
    var ls = r.loopStart - (r.loopStart % 2);
    var ll = r.loopLen - (r.loopLen % 2);
    if (ls + ll > len) ll = len - ls;
    if (ll < 2) ll = 0;

    return {
      name: spec.name,
      gen: spec.gen,
      params: p,
      volume: Math.max(0, Math.min(64, spec.volume === undefined ? 64 : spec.volume)),
      finetune: Math.max(-8, Math.min(7, spec.finetune || 0)),
      data: data,
      loopStart: ls,
      loopLen: ll
    };
  }

  window.PaulaInstruments = {
    generators: generators,
    render: render,
    defaultSpec: defaultSpec,
    defaultParams: defaultParams,
    isDrum: isDrum,
    BASE_RATE: BASE_RATE,
    BYTES_PER_CYCLE: BYTES_PER_CYCLE,
    MAX_LEN: MAX_LEN
  };
})();
