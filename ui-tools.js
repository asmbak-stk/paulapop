// ui-tools.js — popverktøyene, hjelpepanelet og eksport.
//
// Verktøyene skriver noter og effekter rett inn i mønsteret. Ingenting av det
// er «magi» som lever utenfor sangen: alt kan etterpå redigeres for hånd, og
// alt havner uendret i en eksportert modul. Hvert verktøy tar et øyeblikksbilde
// først, så Ctrl+Z tar det tilbake.

(function () {
  "use strict";

  var S = window.PaulaSong;
  var App = window.App;
  var $ = function (s) { return document.querySelector(s); };

  // Tracker-notasjon: B, ikke H — det er det rutenettet og .MOD-formatet bruker.
  var NOTE_LABELS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var CH_LABELS = ["1 (venstre)", "2 (høyre)", "3 (høyre)", "4 (venstre)"];

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function instOptions(selected) {
    return App.song.instruments.map(function (spec, i) {
      return '<option value="' + i + '"' + (i === selected ? " selected" : "") + ">" +
        (i + 1) + " · " + esc(spec.name) + "</option>";
    }).join("");
  }

  function chOptions(id, selected) {
    return '<select id="' + id + '">' + CH_LABELS.map(function (l, i) {
      return '<option value="' + i + '"' + (i === selected ? " selected" : "") + ">" + l + "</option>";
    }).join("") + "</select>";
  }

  function row(id, label, control) {
    return '<div class="field-row"><label for="' + id + '">' + label + "</label>" + control + "</div>";
  }

  function group(title, helpKey, body, open) {
    var hbtn = helpKey && window.PaulaHelp ? window.PaulaHelp.btn(helpKey, title.toLowerCase()) : "";
    return "<details" + (open ? " open" : "") + '><summary><span class="sum-title">' + title +
      "</span>" + hbtn + '</summary><div class="body">' + body + "</div></details>";
  }

  function findDrums() {
    var byGen = {};
    App.song.instruments.forEach(function (spec, i) {
      (byGen[spec.gen] = byGen[spec.gen] || []).push(i);
    });
    var hats = (byGen.hat || []).slice().sort(function (a, b) {
      return (App.song.instruments[a].params.ms || 0) - (App.song.instruments[b].params.ms || 0);
    });
    return {
      k: byGen.kick ? byGen.kick[0] + 1 : 0,
      s: byGen.snare ? byGen.snare[0] + 1 : 0,
      c: byGen.clap ? byGen.clap[0] + 1 : (byGen.snare ? byGen.snare[0] + 1 : 0),
      h: hats.length ? hats[0] + 1 : 0,
      o: hats.length ? hats[hats.length - 1] + 1 : 0
    };
  }

  // ---------------------------------------------------------------------
  // Popverktøy-panelet
  // ---------------------------------------------------------------------

  function renderTools() {
    var song = App.song;
    var html = '<p class="muted">Verktøyene skriver noter direkte inn i mønsteret du står i. Rediger for hånd etterpå — og <kbd>Ctrl</kbd>+<kbd>Z</kbd> angrer alltid.</p>';

    html += group("Toneart og akkordrekke", "toolKey",
      row("t-key", "Grunntone", '<select id="t-key">' +
        NOTE_LABELS.map(function (n, i) {
          return '<option value="' + i + '"' + (i === song.key ? " selected" : "") + ">" + n + "</option>";
        }).join("") + "</select>") +
      row("t-scale", "Skala", '<select id="t-scale">' +
        Object.keys(S.SCALES).map(function (k) {
          return '<option value="' + k + '"' + (k === song.scale ? " selected" : "") + ">" +
            esc(S.SCALES[k].label) + "</option>";
        }).join("") + "</select>") +
      row("t-prog", "Akkordrekke", '<select id="t-prog">' +
        S.PROGRESSIONS.map(function (p, i) {
          return '<option value="' + i + '">' + esc(p.name) + "</option>";
        }).join("") + "</select>") +
      '<div id="t-chords" class="chord-chips" aria-live="polite" role="group" aria-label="Akkorder i valgt rekke (klikk for å høre)"></div>' +
      row("t-bars", "Takter per akkord", '<input id="t-bars" type="number" min="0.5" max="4" step="0.5" value="1">'),
      true);

    html += group("Akkorder og bass", "toolChords",
      row("t-ch", "Kanal", chOptions("t-ch", 1)) +
      row("t-inst", "Instrument", '<select id="t-inst">' + instOptions(App.selectedInst) + "</select>") +
      row("t-oct", "Oktav", '<select id="t-oct"><option value="0">1 (bass)</option><option value="1" selected>2 (midt)</option><option value="2">3 (melodi)</option></select>') +
      row("t-every", "Tetthet (rader)", '<input id="t-every" type="number" min="1" max="16" value="4">') +
      '<div class="btn-pair">' +
        '<button type="button" id="t-stabs" class="tbtn primary">Skriv akkordstøt</button>' +
        '<button type="button" id="t-arp" class="tbtn">Brutt akkord</button>' +
      "</div>" +
      row("t-bassstyle", "Bass-stil", '<select id="t-bassstyle">' +
        '<option value="atter">Åttedeler</option><option value="hel">Helnoter</option>' +
        '<option value="oktav">Oktavsprang</option><option value="gaaende">Gående bass</option></select>') +
      '<button type="button" id="t-bass" class="tbtn wide">Skriv basslinje</button>',
      true);

    html += group("Trommer", "toolDrums",
      row("t-drum", "Mønster", '<select id="t-drum">' +
        S.DRUM_STYLES.map(function (d, i) {
          return '<option value="' + i + '">' + esc(d.name) + "</option>";
        }).join("") + "</select>") +
      row("t-drumch", "Kanal", chOptions("t-drumch", 0)) +
      '<button type="button" id="t-drums" class="tbtn primary wide">Skriv trommer</button>',
      true);

    html += group("Finpuss på kanal", "toolPolish",
      row("t-polish-ch", "Kanal", chOptions("t-polish-ch", 1)) +
      '<div class="field-row"><label for="t-groove">Groove (ticks)</label>' +
      '<input id="t-groove" type="range" min="0" max="4" step="1" value="2">' +
      '<output class="val" id="t-groove-val" for="t-groove">2</output></div>' +
      '<button type="button" id="t-groove-go" class="tbtn wide">Legg groove på kanalen</button>' +
      row("t-trans", "Transponer (halvtoner)", '<input id="t-trans" type="number" min="-24" max="24" value="12">') +
      '<button type="button" id="t-trans-go" class="tbtn wide">Transponer kanalen</button>' +
      '<div class="btn-pair">' +
        '<button type="button" id="t-copy" class="tbtn">Kopier kanal</button>' +
        '<button type="button" id="t-paste" class="tbtn" disabled>Lim inn</button>' +
      "</div>" +
      '<button type="button" id="t-clear" class="tbtn danger wide">Tøm kanalen</button>',
      false);

    $("#panel-tools").innerHTML = html;
    bindTools();
    showChords();
  }

  function degrees() {
    return S.PROGRESSIONS[+$("#t-prog").value].degrees;
  }

  function showChords() {
    var d = degrees();
    var song = App.song;
    $("#t-chords").innerHTML = d.map(function (deg, idx) {
      var rom = S.romanFor(deg, song.key, song.scale);
      var lbl = S.chordLabel(deg, song.key, song.scale);
      return '<button type="button" class="chord-chip" data-deg="' + deg + '" data-idx="' + idx +
        '" title="Klikk for å høre akkorden ' + esc(lbl) + '"><b>' + esc(rom) + "</b> " + esc(lbl) + "</button>";
    }).join("");
  }

  var previewTimers = [];
  function previewChord(deg) {
    previewTimers.forEach(function (t) { clearTimeout(t); });
    previewTimers = [];
    var notes = S.chordNotes(deg, App.song.key, App.song.scale, 1, false).map(S.fitNote);
    var inst = +$("#t-inst").value;
    notes.forEach(function (n, idx) {
      previewTimers.push(setTimeout(function () {
        App.jam(n, inst, { durationMs: idx === notes.length - 1 ? 420 : 120 });
      }, idx * 85));
    });
  }

  function opts(extra) {
    var o = {
      degrees: degrees(),
      key: App.song.key,
      scale: App.song.scale,
      octave: +$("#t-oct").value,
      inst: (+$("#t-inst").value) + 1,
      barsPerChord: parseFloat($("#t-bars").value) || 1,
      rowsPerBar: App.song.rowsPerBar || 16,
      every: Math.max(1, +$("#t-every").value || 4)
    };
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }

  function after(msg) {
    App.changed(false);
    App.emit("rebuild");
    if (msg) App.status(msg);
  }

  function chName(i) { return "kanal " + (i + 1); }

  var clipboard = null;

  function bindTools() {
    $("#t-key").addEventListener("change", function () {
      App.song.key = +this.value; showChords(); App.save();
    });
    $("#t-scale").addEventListener("change", function () {
      App.song.scale = this.value; showChords(); App.save();
    });
    $("#t-prog").addEventListener("change", showChords);

    $("#t-chords").addEventListener("click", function (e) {
      var chip = e.target.closest(".chord-chip");
      if (chip) previewChord(+chip.dataset.deg);
    });

    $("#t-ch").addEventListener("change", function () {
      var pc = $("#t-polish-ch");
      if (pc) pc.value = this.value;
    });

    $("#t-stabs").addEventListener("click", function () {
      var ch = +$("#t-ch").value;
      App.snapshot("akkordstøt");
      S.writeChordStabs(App.pattern(), ch, opts());
      after("Skrev akkordstøt på " + chName(ch) + ".");
    });
    $("#t-arp").addEventListener("click", function () {
      var ch = +$("#t-ch").value;
      App.snapshot("brutt akkord");
      S.writeArpeggio(App.pattern(), ch, opts({ direction: "oppned", every: Math.max(1, +$("#t-every").value || 2) }));
      after("Skrev brutt akkord på " + chName(ch) + ".");
    });
    $("#t-bass").addEventListener("click", function () {
      var ch = +$("#t-ch").value;
      App.snapshot("bass");
      S.writeBass(App.pattern(), ch, opts({ style: $("#t-bassstyle").value }));
      after("Skrev bass på " + chName(ch) + ".");
    });
    $("#t-drums").addEventListener("click", function () {
      var ch = +$("#t-drumch").value;
      var drums = findDrums();
      if (!drums.k && !drums.s && !drums.h) {
        App.status("Fant ingen trommeinstrumenter (basstromme, skarptromme, hi-hat) i sangen.", true);
        return;
      }
      var style = S.DRUM_STYLES[+$("#t-drum").value].name;
      App.snapshot("trommer");
      var r = S.writeDrums(App.pattern(), ch, {
        style: style, rowsPerBar: App.song.rowsPerBar || 16, instruments: drums
      });
      after("Skrev trommer («" + style + "») på " + chName(ch) + "." +
        (r.skipped ? " " + r.skipped + " hi-hat-slag måtte vike for basstromme eller skarptromme." : ""));
    });

    $("#t-groove").addEventListener("input", function () { $("#t-groove-val").textContent = this.value; });
    $("#t-groove-go").addEventListener("click", function () {
      var ch = +$("#t-polish-ch").value;
      App.snapshot("groove");
      S.applyGroove(App.pattern(), ch, +$("#t-groove").value);
      after("La groove på " + chName(ch) + ".");
    });
    $("#t-trans-go").addEventListener("click", function () {
      var ch = +$("#t-polish-ch").value, n = +$("#t-trans").value;
      if (!n) return;
      App.snapshot("transponering");
      S.transposeChannel(App.pattern(), ch, n);
      after("Transponerte " + chName(ch) + " " + (n > 0 ? "+" : "") + n + " halvtoner.");
    });
    $("#t-copy").addEventListener("click", function () {
      var ch = +$("#t-polish-ch").value, pat = App.pattern();
      clipboard = new Int16Array(pat.rows * S.FIELDS);
      for (var r = 0; r < pat.rows; r++) {
        var c = S.getCell(pat, r, ch);
        clipboard.set([c.note, c.inst, c.fx, c.param], r * S.FIELDS);
      }
      $("#t-paste").disabled = false;
      App.status("Kopierte " + chName(ch) + ". Velg en annen kanal og klikk «Lim inn».");
    });
    $("#t-paste").addEventListener("click", function () {
      if (!clipboard) return;
      var ch = +$("#t-polish-ch").value, pat = App.pattern();
      App.snapshot("innliming");
      for (var r = 0; r < pat.rows && r * S.FIELDS < clipboard.length; r++) {
        var o = r * S.FIELDS;
        S.setCell(pat, r, ch, { note: clipboard[o], inst: clipboard[o + 1], fx: clipboard[o + 2], param: clipboard[o + 3] });
      }
      after("Limte inn på " + chName(ch) + ".");
    });
    $("#t-clear").addEventListener("click", function () {
      var ch = +$("#t-polish-ch").value;
      App.snapshot("tømming av " + chName(ch));
      S.clearChannel(App.pattern(), ch);
      after("Tømte " + chName(ch) + ". Angre med Ctrl+Z.");
    });
  }

  // ---------------------------------------------------------------------
  // Hjelp
  // ---------------------------------------------------------------------

  function renderHelp() {
    $("#panel-help").innerHTML = [
      "<h3>Kom i gang på 30 sekunder</h3>",
      "<ol>",
      "<li><b>Mellomrom</b> spiller sangen, <b>Enter</b> spiller mønsteret du står i, <b>Escape</b> stopper.</li>",
      "<li>Velg en lyd i <b>Instrument</b>-fanen, klikk i rutenettet og spill med tastaturet — eller åpne <b>🎹 Piano</b> nederst.</li>",
      "<li>Åpne <b>Popverktøy</b> for å skrive akkorder, bass og trommer på sekunder. Alt kan finredigeres etterpå.</li>",
      "<li>Bygg sangen i <b>Sangform</b> øverst: hver posisjon spiller et mønster (Intro, Vers, Refreng).</li>",
      "<li>Klikk på <b>?</b>-knappene ved kontrollene når som helst for korte forklaringer der du er.</li>",
      "</ol>",

      "<h3>Amiga 500-lyden (Paula 8364)</h3>",
      "<p>Paula spiller fire kanaler med 8-bits samples uten interpolasjon, hardkoblet <b>V–H–H–V</b>. Den varme knasingen kommer fra:</p>",
      "<ul>",
      "<li><b>A500 vs A1200:</b> A500 har et fast 4,4 kHz analogt RC-filter. A1200 lar mer diskant slippe gjennom.</li>",
      "<li><b>LED-filter:</b> 2-polet Butterworth-filter på 3,3 kHz — skrur av skarphet og gir ekte 80-tallsvarme.</li>",
      "<li><b>Akkorder på én kanal:</b> Arpeggio <kbd>047</kbd> (dur) / <kbd>037</kbd> (moll) bytter tone hver tick.</li>",
      "<li><b>Stopp en tone:</b> Bruk <kbd>=</kbd> for å skrive <kbd>C00</kbd> (volum 0). Paula har ingen note-av.</li>",
      "</ul>",

      "<h3>Tastatursnarveier</h3>",
      "<table class=\"ref\"><thead><tr><th scope=\"col\">Tast</th><th scope=\"col\">Gjør</th></tr></thead><tbody>",
      "<tr><td>Z S X D C…</td><td>Noter i valgt oktav (Z = C, S = C#, X = D …)</td></tr>",
      "<tr><td>Q 2 W 3 E…</td><td>Noter én oktav opp</td></tr>",
      "<tr><td>Piltaster</td><td>Flytt markør · Ctrl+← / → bytter kanal</td></tr>",
      "<tr><td>0–9 / A–F</td><td>Tall i instrumentkolonnen (01–31), hex i effektkolonnen</td></tr>",
      "<tr><td>Delete</td><td>Slett i markørens kolonne</td></tr>",
      "<tr><td>=</td><td>Sett inn C00 (stopp loopet tone)</td></tr>",
      "<tr><td>Ctrl+Z / Y</td><td>Angre / gjør om</td></tr>",
      "<tr><td>Ctrl+S</td><td>Lagre sangen som .json</td></tr>",
      "<tr><td>Mellomrom</td><td>Spill / stopp sangen</td></tr>",
      "<tr><td>Enter</td><td>Spill bare valgt mønster</td></tr>",
      "<tr><td>Escape</td><td>Lukk hjelp / stopp avspilling</td></tr>",
      "</tbody></table>",

      "<h3>ProTracker-effekter</h3>",
      "<table class=\"ref\"><thead><tr><th scope=\"col\">Effekt</th><th scope=\"col\">Gjør</th></tr></thead><tbody>",
      "<tr><td>0xy</td><td>Arpeggio — grunntone, +x, +y halvtoner</td></tr>",
      "<tr><td>1xx / 2xx</td><td>Glid tonehøyden opp / ned</td></tr>",
      "<tr><td>3xx</td><td>Glid til noten (portamento)</td></tr>",
      "<tr><td>4xy</td><td>Vibrato: hastighet x, dybde y</td></tr>",
      "<tr><td>7xy</td><td>Tremolo: hastighet x, dybde y</td></tr>",
      "<tr><td>9xx</td><td>Start samplet lenger inne (offset)</td></tr>",
      "<tr><td>Axy</td><td>Volumglidning opp x / ned y</td></tr>",
      "<tr><td>Bxx / Dxx</td><td>Hopp til posisjon / bryt mønsteret</td></tr>",
      "<tr><td>Cxx</td><td>Sett volum (00–40 i hex = 0–64)</td></tr>",
      "<tr><td>E0x</td><td>LED-filter på (E00) / av (E01)</td></tr>",
      "<tr><td>E9x</td><td>Trigg noten på nytt hver x tick</td></tr>",
      "<tr><td>ECx</td><td>Kutt noten etter x ticks</td></tr>",
      "<tr><td>EDx</td><td>Forsink noten x ticks (groove)</td></tr>",
      "<tr><td>Fxx</td><td>01–1F: speed · 20–FF: BPM</td></tr>",
      "</tbody></table>",

      "<h3>Grensene i .MOD-formatet</h3>",
      "<ul>",
      "<li>Tre oktaver, C-1 til B-3 (periodene 856 til 113).</li>",
      "<li>Inntil 31 instrumenter og 64 rader per mønster.</li>",
      "<li>Volum 0–64, finetune −8 til +7 (ekte ProTracker 2.3D-tabell).</li>",
      "</ul>"
    ].join("\n");
  }

  // ---------------------------------------------------------------------
  // Fil og eksport
  // ---------------------------------------------------------------------

  function renderOpts() {
    return {
      led: !!App.prefs.led,
      model: App.prefs.model || "a500",
      separation: (+$("#sep").value) / 100,
      master: (+$("#master").value) / 100
    };
  }

  function saveJsonNow() {
    App.download(new Blob([S.serialize(App.song)], { type: "application/json" }), App.slug() + ".json");
    App.status("Sangen ble lagret som " + App.slug() + ".json.");
  }

  function bindFile() {
    $("#exp-wav").addEventListener("click", function () {
      var btn = this;
      if (btn.disabled) return;
      btn.textContent = "Rendrer …";
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      App.status("Rendrer WAV gjennom Paula-motoren …");
      window.PaulaEngine.renderOfflineAsync(S.toEngineSong(App.song), App.instruments, renderOpts(),
        function (sec) { btn.textContent = "Rendrer … " + Math.round(sec) + " s"; })
        .then(function (rendered) {
          App.download(window.PaulaEngine.wavBlob(rendered), App.slug() + ".wav");
          App.status("WAV lastet ned: " + (rendered.left.length / rendered.sampleRate).toFixed(1) + " sekunder.");
        })
        .catch(function (e) { App.status("Kunne ikke rendre: " + e.message, true); })
        .then(function () {
          btn.textContent = "⬇ Last ned lydfil (.WAV)";
          btn.disabled = false;
          btn.removeAttribute("aria-busy");
        });
    });

    $("#exp-mod").addEventListener("click", function () {
      var r;
      try { r = window.PaulaMod.blob(App.song, App.instruments); }
      catch (e) { App.status("Kunne ikke skrive modulen: " + e.message, true); return; }
      App.download(r.blob, App.slug() + ".mod");
      $("#exp-warn").innerHTML = r.warnings.length
        ? r.warnings.map(function (w) { return '<div class="warn" role="alert">' + esc(w) + "</div>"; }).join("")
        : '<div class="ok-note">Modulen ble skrevet uten avvik — klar for ProTracker eller emulator.</div>';
      App.status(r.warnings.length
        ? ".MOD lastet ned, med " + r.warnings.length + " merknad" + (r.warnings.length > 1 ? "er" : "") + " under."
        : ".MOD lastet ned uten avvik.");
    });

    $("#save-json").addEventListener("click", saveJsonNow);
    $("#load-json").addEventListener("click", function () { $("#file-input").click(); });
    $("#file-input").addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          App.setSong(S.deserialize(reader.result));
          App.status("Åpnet «" + App.song.title + "».");
        } catch (e) { App.status("Kunne ikke lese filen: " + e.message, true); }
      };
      reader.readAsText(f);
      this.value = "";
    });

    $("#load-demo").addEventListener("click", function () {
      App.confirm({
        title: "Last inn demolåten «Nattbuss»?",
        message: "Sangen du jobber med nå blir erstattet. Vil du lagre den som .json først?",
        okText: "Last inn demolåt",
        cancelText: "Avbryt",
        extraText: "Lagre (.json) først",
        onExtra: saveJsonNow
      }).then(function (ok) {
        if (!ok) return;
        App.setSong(window.PAULA_DEMO());
        App.status("Demolåten «Nattbuss» er lastet inn.");
      });
    });

    $("#new-song").addEventListener("click", function () {
      App.confirm({
        title: "Start på en tom sang?",
        message: "Sangen du jobber med nå blir erstattet, men alle 25 Amiga-instrumentene følger med.",
        okText: "Lag tom sang",
        cancelText: "Avbryt",
        extraText: "Lagre (.json) først",
        onExtra: saveJsonNow
      }).then(function (ok) {
        if (!ok) return;
        App.setSong(S.newSong());
        App.status("Tom sang klar. Instrumentpaletten er med.");
      });
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderHelp();
    bindFile();

    App.on("song", function () { renderTools(); });
    App.on("instruments", function () {
      var sel = $("#t-inst");
      if (sel) sel.innerHTML = instOptions(Math.min(App.selectedInst, App.song.instruments.length - 1));
    });

    if (App.song) renderTools();
  });
})();
