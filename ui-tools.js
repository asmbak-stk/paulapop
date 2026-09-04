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

  function group(title, body, open) {
    return "<details" + (open ? " open" : "") + "><summary>" + title + '</summary><div class="body">' + body + "</div></details>";
  }

  // Finner fornuftige trommer i instrumentlisten, slik at trommeverktøyet
  // fungerer uten at man må sette opp noe først.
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
    var html = '<p class="muted">Verktøyene skriver inn i mønsteret du står i. Alt kan redigeres for hånd etterpå, og <kbd>Ctrl</kbd>+<kbd>Z</kbd> angrer.</p>';

    html += group("Toneart og akkordrekke",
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
      '<p id="t-chords" class="muted" aria-live="polite"></p>' +
      '<p class="muted">Tallene er skalatrinn. Hvilke akkorder de blir, avhenger av ' +
      'tonearten — trinn 6 er moll i dur, men dur i moll. Tonearten styrer også skalalåsen i rutenettet.</p>' +
      row("t-bars", "Takter per akkord", '<input id="t-bars" type="number" min="0.5" max="4" step="0.5" value="1">'),
      true);

    html += group("Akkorder og bass",
      row("t-ch", "Kanal", chOptions("t-ch", 1)) +
      row("t-inst", "Instrument", '<select id="t-inst">' + instOptions(App.selectedInst) + "</select>") +
      row("t-oct", "Oktav", '<select id="t-oct"><option value="0">1 (bass)</option><option value="1" selected>2</option><option value="2">3 (melodi)</option></select>') +
      row("t-every", "Tetthet (rader)", '<input id="t-every" type="number" min="1" max="16" value="4">') +
      '<button id="t-stabs" class="tbtn wide">Skriv akkordstøt (0xy-arpeggio)</button>' +
      '<button id="t-arp" class="tbtn wide">Skriv brutt akkord</button>' +
      row("t-bassstyle", "Bass-stil", '<select id="t-bassstyle">' +
        '<option value="atter">Åttedeler</option><option value="hel">Helnoter</option>' +
        '<option value="oktav">Oktavsprang</option><option value="gaaende">Gående bass</option></select>') +
      '<button id="t-bass" class="tbtn wide">Skriv bass</button>',
      true);

    html += group("Trommer",
      row("t-drum", "Mønster", '<select id="t-drum">' +
        S.DRUM_STYLES.map(function (d, i) {
          return '<option value="' + i + '">' + esc(d.name) + "</option>";
        }).join("") + "</select>") +
      row("t-drumch", "Kanal", chOptions("t-drumch", 0)) +
      '<button id="t-drums" class="tbtn wide">Skriv trommer</button>' +
      '<p class="muted">Alle trommene deler én kanal. Hi-hat viker der basstromme ' +
      'eller skarptromme allerede ligger — samme avveining som på maskinen.</p>',
      true);

    html += group("Finpuss på valgt kanal",
      '<p class="muted">Gjelder kanalen valgt under «Akkorder og bass».</p>' +
      '<div class="field-row"><label for="t-groove">Groove (ticks)</label>' +
      '<input id="t-groove" type="range" min="0" max="4" step="1" value="2">' +
      '<output class="val" id="t-groove-val" for="t-groove">2</output></div>' +
      '<button id="t-groove-go" class="tbtn wide">Legg groove på kanalen</button>' +
      row("t-trans", "Transponer (halvtoner)", '<input id="t-trans" type="number" min="-24" max="24" value="12">') +
      '<button id="t-trans-go" class="tbtn wide">Transponer kanalen</button>' +
      '<button id="t-copy" class="tbtn wide">Kopier kanalen</button>' +
      '<button id="t-paste" class="tbtn wide" disabled>Lim inn på kanalen</button>' +
      '<button id="t-clear" class="tbtn wide">Tøm kanalen</button>',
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
    $("#t-chords").innerHTML = d.map(function (deg) {
      return "<b>" + esc(S.romanFor(deg, song.key, song.scale)) + "</b> " +
        esc(S.chordLabel(deg, song.key, song.scale));
    }).join(" · ");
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
    App.changed();
    App.emit("rebuild");
    if (msg) App.status(msg);
  }

  function chName(i) { return "kanal " + (i + 1); }

  var clipboard = null;   // kopiert kanal: Int16Array med [note, inst, fx, param] per rad

  function bindTools() {
    $("#t-key").addEventListener("change", function () {
      App.song.key = +this.value; showChords(); App.save();
    });
    $("#t-scale").addEventListener("change", function () {
      App.song.scale = this.value; showChords(); App.save();
    });
    $("#t-prog").addEventListener("change", showChords);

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
      var ch = +$("#t-ch").value;
      App.snapshot("groove");
      S.applyGroove(App.pattern(), ch, +$("#t-groove").value);
      after("La groove på " + chName(ch) + ".");
    });
    $("#t-trans-go").addEventListener("click", function () {
      var ch = +$("#t-ch").value, n = +$("#t-trans").value;
      if (!n) return;
      App.snapshot("transponering");
      S.transposeChannel(App.pattern(), ch, n);
      after("Transponerte " + chName(ch) + " " + (n > 0 ? "+" : "") + n + " halvtoner.");
    });
    $("#t-copy").addEventListener("click", function () {
      var ch = +$("#t-ch").value, pat = App.pattern();
      clipboard = new Int16Array(pat.rows * S.FIELDS);
      for (var r = 0; r < pat.rows; r++) {
        var c = S.getCell(pat, r, ch);
        clipboard.set([c.note, c.inst, c.fx, c.param], r * S.FIELDS);
      }
      $("#t-paste").disabled = false;
      App.status("Kopierte " + chName(ch) + ". Velg en annen kanal og lim inn.");
    });
    $("#t-paste").addEventListener("click", function () {
      if (!clipboard) return;
      var ch = +$("#t-ch").value, pat = App.pattern();
      App.snapshot("innliming");
      for (var r = 0; r < pat.rows && r * S.FIELDS < clipboard.length; r++) {
        var o = r * S.FIELDS;
        S.setCell(pat, r, ch, { note: clipboard[o], inst: clipboard[o + 1], fx: clipboard[o + 2], param: clipboard[o + 3] });
      }
      after("Limte inn på " + chName(ch) + ".");
    });
    $("#t-clear").addEventListener("click", function () {
      var ch = +$("#t-ch").value;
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
      "<h3>Kom i gang</h3>",
      "<ol>",
      "<li><b>Mellomrom</b> spiller sangen, <b>Enter</b> spiller mønsteret du står i, <b>Escape</b> stopper.</li>",
      "<li>Velg et instrument i <b>Instrument</b>-fanen, klikk i rutenettet og skriv noter",
      "med tastaturet — eller slå på <b>Notetastatur</b> under rutenettet.</li>",
      "<li>La <b>Popverktøy</b> skrive akkorder, bass og trommer. Rediger for hånd etterpå.</li>",
      "<li>Bygg sangen av seksjoner i <b>Sangform</b> øverst: hver posisjon peker på et mønster.</li>",
      "<li><b>Fil → Last ned .MOD</b> når du er fornøyd. Sangen lagres automatisk i nettleseren underveis.</li>",
      "</ol>",

      "<h3>Fire kanaler — og hvordan man får plass</h3>",
      "<p>Paula har fire stemmer. Skal du ha bass, trommer, akkorder og melodi, er",
      "det én kanal på hver. Triksene Amiga-musikerne brukte:</p>",
      "<ul>",
      "<li><b>Akkorder på én kanal:</b> arpeggio-effekten <kbd>0xy</kbd> bytter tonehøyde",
      "hver tick, slik at én stemme høres ut som en treklang. <i>x</i> og <i>y</i> er",
      "antall halvtoner opp til ters og kvint — <kbd>047</kbd> er dur, <kbd>037</kbd> moll.</li>",
      "<li><b>Trommer deler kanal:</b> hold samplene korte, og la hi-hat vike der",
      "basstrommen ligger. Trommeverktøyet gjør nettopp det.</li>",
      "<li><b>Bass og trommer sammen:</b> legg basstrommen på bassens kanal på slag",
      "der bassen likevel er stille.</li>",
      "<li><b>Stopp en tone</b> med <kbd>C00</kbd> (volum null). Paula har ingen note-av.</li>",
      "</ul>",

      "<h3>Panorering</h3>",
      "<p>Maskinvaren er hardkoblet: kanal 1 og 4 går til venstre, 2 og 3 til høyre —",
      "helt adskilt. Det er derfor Amiga-musikk låter så bred, og litt anstrengende i",
      "hodetelefoner. Stereo-skyveren mikser kanalene sammen igjen; 100 % er slik",
      "maskinen faktisk låter.</p>",

      "<h3>Tastatur</h3>",
      "<table class=\"ref\"><thead><tr><th scope=\"col\">Tast</th><th scope=\"col\">Gjør</th></tr></thead><tbody>",
      "<tr><td>Z S X D C…</td><td>Noter i valgt oktav (Z er C, S er C#, X er D …)</td></tr>",
      "<tr><td>Q 2 W 3 E…</td><td>Noter én oktav opp</td></tr>",
      "<tr><td>Piltaster</td><td>Flytt markøren · Ctrl+← / → bytter kanal</td></tr>",
      "<tr><td>0–9 A–F</td><td>Skriver i instrument- og effektkolonnen</td></tr>",
      "<tr><td>Delete</td><td>Slett i markørens kolonne</td></tr>",
      "<tr><td>=</td><td>Sett inn C00 (stopp tonen)</td></tr>",
      "<tr><td>Ctrl+Z / Y</td><td>Angre / gjør om</td></tr>",
      "<tr><td>Ctrl+S</td><td>Lagre sangen som .json</td></tr>",
      "<tr><td>Mellomrom</td><td>Spill / stopp sangen</td></tr>",
      "<tr><td>Enter</td><td>Spill mønsteret</td></tr>",
      "<tr><td>Escape</td><td>Stopp, og tilbake til rutenettet</td></tr>",
      "</tbody></table>",

      "<h3>Effekter</h3>",
      "<table class=\"ref\"><thead><tr><th scope=\"col\">Effekt</th><th scope=\"col\">Gjør</th></tr></thead><tbody>",
      "<tr><td>0xy</td><td>Arpeggio — grunntone, +x, +y halvtoner</td></tr>",
      "<tr><td>1xx / 2xx</td><td>Glid tonehøyden opp / ned</td></tr>",
      "<tr><td>3xx</td><td>Glid til noten (portamento)</td></tr>",
      "<tr><td>4xy</td><td>Vibrato: hastighet x, dybde y</td></tr>",
      "<tr><td>7xy</td><td>Tremolo</td></tr>",
      "<tr><td>9xx</td><td>Start samplet lenger inne</td></tr>",
      "<tr><td>Axy</td><td>Volumglidning opp x / ned y</td></tr>",
      "<tr><td>Bxx / Dxx</td><td>Hopp til posisjon / bryt mønsteret</td></tr>",
      "<tr><td>Cxx</td><td>Sett volum (0–64, altså 00–40 i hex)</td></tr>",
      "<tr><td>E0x</td><td>LED-filter av/på</td></tr>",
      "<tr><td>E9x</td><td>Trigg noten på nytt hver x tick</td></tr>",
      "<tr><td>ECx</td><td>Kutt noten etter x ticks</td></tr>",
      "<tr><td>EDx</td><td>Forsink noten x ticks (groove)</td></tr>",
      "<tr><td>Fxx</td><td>Under 32: speed. Over: BPM</td></tr>",
      "</tbody></table>",

      "<h3>Grensene</h3>",
      "<ul>",
      "<li>Tre oktaver, C-1 til B-3 — det er periodene 856 til 113.</li>",
      "<li>31 instrumenter, hvert på høyst 128 KB.</li>",
      "<li>Volum 0–64, finetune −8 til +7 (en åttedels halvtone per steg).</li>",
      "<li>64 rader per mønster i .MOD-formatet.</li>",
      "</ul>",
      "<p class=\"muted\">Bølgene bruker 64 byte per sykel. Det gir 129,47 Hz på C-2 mot",
      "ekte 130,81 Hz, så instrumentene har finetune +1 som kompenserer. Alt er stemt",
      "likt, så det hører man ikke — men vil du spille sammen med noe annet, er det",
      "verdt å vite.</p>"
    ].join("\n");
  }

  // ---------------------------------------------------------------------
  // Fil og eksport
  // ---------------------------------------------------------------------

  function renderOpts() {
    return {
      led: $("#btn-led").getAttribute("aria-pressed") === "true",
      separation: (+$("#sep").value) / 100,
      master: (+$("#master").value) / 100
    };
  }

  function bindFile() {
    $("#exp-wav").addEventListener("click", function () {
      var btn = this;
      if (btn.disabled) return;
      btn.textContent = "Rendrer …";
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      App.status("Rendrer WAV …");
      window.PaulaEngine.renderOfflineAsync(S.toEngineSong(App.song), App.instruments, renderOpts(),
        function (sec) { btn.textContent = "Rendrer … " + Math.round(sec) + " s"; })
        .then(function (rendered) {
          App.download(window.PaulaEngine.wavBlob(rendered), App.slug() + ".wav");
          App.status("WAV lastet ned: " + (rendered.left.length / rendered.sampleRate).toFixed(1) + " sekunder.");
        })
        .catch(function (e) { App.status("Kunne ikke rendre: " + e.message, true); })
        .then(function () {
          btn.textContent = "Last ned WAV";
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
        : '<p class="muted">Modulen ble skrevet uten avvik.</p>';
      App.status(r.warnings.length
        ? ".MOD lastet ned, med " + r.warnings.length + " merknad" + (r.warnings.length > 1 ? "er" : "") + " under."
        : ".MOD lastet ned uten avvik.");
    });

    $("#save-json").addEventListener("click", function () {
      App.download(new Blob([S.serialize(App.song)], { type: "application/json" }), App.slug() + ".json");
      App.status("Sangen ble lagret som " + App.slug() + ".json.");
    });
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
      if (!confirm("Laste inn demolåten? Sangen du har nå erstattes. Lagre den først med «Lagre sang» om du vil beholde den.")) return;
      App.setSong(window.PAULA_DEMO());
      App.status("Demolåten «Nattbuss» er lastet inn.");
    });
    $("#new-song").addEventListener("click", function () {
      if (!confirm("Starte på en tom sang? Sangen du har nå erstattes. Lagre den først med «Lagre sang» om du vil beholde den.")) return;
      App.setSong(S.newSong());
      App.status("Tom sang. Instrumentpaletten er med.");
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderHelp();
    bindFile();

    App.on("song", function () { renderTools(); });
    App.on("instruments", function () {
      var sel = $("#t-inst");
      if (sel) sel.innerHTML = instOptions(+sel.value);
    });

    if (App.song) renderTools();
  });
})();
