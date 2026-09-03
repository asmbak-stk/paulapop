// ui-tools.js — popverktøyene, hjelpepanelet og eksport.
//
// Verktøyene skriver noter og effekter rett inn i mønsteret. Ingenting av det
// er «magi» som lever utenfor sangen: alt kan etterpå redigeres for hånd, og
// alt havner uendret i en eksportert modul.

(function () {
  "use strict";

  var S = window.PaulaSong;
  var App = window.App;
  var $ = function (s) { return document.querySelector(s); };

  // Tracker-notasjon: B, ikke H — det er det rutenettet og .MOD-formatet bruker.
  var NOTE_LABELS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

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
    var html = "";

    html += "<h3>Toneart</h3>" +
      '<div class="field-row"><label>Grunntone</label><select id="t-key">' +
      NOTE_LABELS.map(function (n, i) {
        return '<option value="' + i + '"' + (i === song.key ? " selected" : "") + ">" + n + "</option>";
      }).join("") + "</select></div>" +
      '<div class="field-row"><label>Skala</label><select id="t-scale">' +
      Object.keys(S.SCALES).map(function (k) {
        return '<option value="' + k + '"' + (k === song.scale ? " selected" : "") + ">" +
          esc(S.SCALES[k].label) + "</option>";
      }).join("") + "</select></div>" +
      '<p class="muted">Tonearten styrer akkordverktøyene og skalalåsen i rutenettet.</p>';

    html += "<h3>Akkordrekke</h3>" +
      '<div class="field-row"><label>Velg</label><select id="t-prog">' +
      S.PROGRESSIONS.map(function (p, i) {
        return '<option value="' + i + '">' + esc(p.name) + "</option>";
      }).join("") + "</select></div>" +
      '<div id="t-chords" class="muted"></div>' +
      '<p class="muted">Tallene er skalatrinn. Hvilke akkorder de blir, avhenger av ' +
      'tonearten — trinn 6 er moll i dur, men dur i moll.</p>' +
      '<div class="field-row"><label>Takter per akkord</label>' +
      '<input id="t-bars" type="number" min="0.5" max="4" step="0.5" value="1"></div>';

    html += "<h3>Skriv inn</h3>" +
      '<div class="field-row"><label>Kanal</label><select id="t-ch">' +
      "<option value=\"0\">1 (venstre)</option><option value=\"1\">2 (høyre)</option>" +
      "<option value=\"2\">3 (høyre)</option><option value=\"3\">4 (venstre)</option>" +
      "</select></div>" +
      '<div class="field-row"><label>Instrument</label><select id="t-inst">' + instOptions(App.selectedInst) + "</select></div>" +
      '<div class="field-row"><label>Oktav</label><select id="t-oct">' +
      "<option value=\"0\">1 (bass)</option><option value=\"1\" selected>2</option><option value=\"2\">3 (melodi)</option>" +
      "</select></div>" +
      '<div class="field-row"><label>Tetthet (rader)</label>' +
      '<input id="t-every" type="number" min="1" max="16" value="4"></div>' +
      '<button id="t-stabs" class="tbtn wide">Skriv akkordstøt (0xy-arpeggio)</button>' +
      '<button id="t-arp" class="tbtn wide">Skriv brutt akkord</button>' +
      '<div class="field-row"><label>Bass-stil</label><select id="t-bassstyle">' +
      '<option value="atter">Åttedeler</option><option value="hel">Helnoter</option>' +
      '<option value="oktav">Oktavsprang</option><option value="gaaende">Gående bass</option>' +
      "</select></div>" +
      '<button id="t-bass" class="tbtn wide">Skriv bass</button>';

    html += "<h3>Trommer</h3>" +
      '<div class="field-row"><label>Mønster</label><select id="t-drum">' +
      S.DRUM_STYLES.map(function (d, i) {
        return '<option value="' + i + '">' + esc(d.name) + "</option>";
      }).join("") + "</select></div>" +
      '<div class="field-row"><label>Kanal</label><select id="t-drumch">' +
      "<option value=\"0\" selected>1 (venstre)</option><option value=\"1\">2 (høyre)</option>" +
      "<option value=\"2\">3 (høyre)</option><option value=\"3\">4 (venstre)</option>" +
      "</select></div>" +
      '<button id="t-drums" class="tbtn wide">Skriv trommer</button>' +
      '<p class="muted">Alle trommene deler én kanal. Hi-hat viker der basstromme ' +
      'eller skarptromme allerede ligger — samme avveining som på maskinen.</p>';

    html += "<h3>Finpuss</h3>" +
      '<div class="field-row"><label>Groove (ticks)</label>' +
      '<input id="t-groove" type="range" min="0" max="4" step="1" value="2">' +
      '<span class="val" id="t-groove-val">2</span></div>' +
      '<button id="t-groove-go" class="tbtn wide">Legg groove på valgt kanal</button>' +
      '<div class="field-row"><label>Transponer</label>' +
      '<input id="t-trans" type="number" min="-24" max="24" value="12"></div>' +
      '<button id="t-trans-go" class="tbtn wide">Transponer valgt kanal</button>' +
      '<button id="t-clear" class="tbtn wide">Tøm valgt kanal</button>';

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

  function after() {
    App.changed();
    App.emit("rebuild");
  }

  function bindTools() {
    $("#t-key").addEventListener("change", function () {
      App.song.key = +this.value; showChords(); App.save();
    });
    $("#t-scale").addEventListener("change", function () {
      App.song.scale = this.value; showChords(); App.save();
    });
    $("#t-prog").addEventListener("change", showChords);

    $("#t-stabs").addEventListener("click", function () {
      S.writeChordStabs(App.pattern(), +$("#t-ch").value, opts());
      after();
    });
    $("#t-arp").addEventListener("click", function () {
      S.writeArpeggio(App.pattern(), +$("#t-ch").value, opts({ direction: "oppned", every: Math.max(1, +$("#t-every").value || 2) }));
      after();
    });
    $("#t-bass").addEventListener("click", function () {
      S.writeBass(App.pattern(), +$("#t-ch").value, opts({ style: $("#t-bassstyle").value }));
      after();
    });
    $("#t-drums").addEventListener("click", function () {
      var style = S.DRUM_STYLES[+$("#t-drum").value].name;
      var r = S.writeDrums(App.pattern(), +$("#t-drumch").value, {
        style: style, rowsPerBar: App.song.rowsPerBar || 16, instruments: findDrums()
      });
      after();
      if (r.skipped) {
        console.log(r.skipped + " hi-hat-slag måtte vike for basstromme/skarptromme.");
      }
    });

    $("#t-groove").addEventListener("input", function () { $("#t-groove-val").textContent = this.value; });
    $("#t-groove-go").addEventListener("click", function () {
      S.applyGroove(App.pattern(), +$("#t-ch").value, +$("#t-groove").value);
      after();
    });
    $("#t-trans-go").addEventListener("click", function () {
      S.transposeChannel(App.pattern(), +$("#t-ch").value, +$("#t-trans").value);
      after();
    });
    $("#t-clear").addEventListener("click", function () {
      S.clearChannel(App.pattern(), +$("#t-ch").value);
      after();
    });
  }

  // ---------------------------------------------------------------------
  // Hjelp
  // ---------------------------------------------------------------------

  function renderHelp() {
    $("#panel-help").innerHTML = [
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
      "<table class=\"ref\">",
      "<tr><td>Z S X D C…</td><td>Noter i valgt oktav</td></tr>",
      "<tr><td>Q 2 W 3 E…</td><td>Noter én oktav opp</td></tr>",
      "<tr><td>Piltaster</td><td>Flytt markøren · Tab bytter kanal</td></tr>",
      "<tr><td>0–9 A–F</td><td>Skriver i instrument- og effektkolonnen</td></tr>",
      "<tr><td>Delete</td><td>Slett i markørens kolonne</td></tr>",
      "<tr><td>=</td><td>Sett inn C00 (stopp tonen)</td></tr>",
      "<tr><td>Mellomrom</td><td>Spill / stopp sangen</td></tr>",
      "<tr><td>Enter</td><td>Spill mønsteret</td></tr>",
      "</table>",

      "<h3>Effekter</h3>",
      "<table class=\"ref\">",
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
      "</table>",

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
      led: $("#btn-led").classList.contains("on"),
      separation: (+$("#sep").value) / 100,
      master: (+$("#master").value) / 100
    };
  }

  function bindFile() {
    $("#exp-wav").addEventListener("click", function () {
      var btn = this;
      btn.textContent = "Rendrer …";
      btn.disabled = true;
      // La knappen få tegne seg før vi blokkerer tråden med renderingen.
      setTimeout(function () {
        try {
          var o = renderOpts();
          var rendered = window.PaulaEngine.renderOffline(S.toEngineSong(App.song), App.instruments, o);
          App.download(window.PaulaEngine.wavBlob(rendered), App.slug() + ".wav");
        } catch (e) {
          alert("Kunne ikke rendre: " + e.message);
        }
        btn.textContent = "Last ned WAV";
        btn.disabled = false;
      }, 30);
    });

    $("#exp-mod").addEventListener("click", function () {
      var r = window.PaulaMod.blob(App.song, App.instruments);
      App.download(r.blob, App.slug() + ".mod");
      $("#exp-warn").innerHTML = r.warnings.length
        ? r.warnings.map(function (w) { return '<div class="warn">' + esc(w) + "</div>"; }).join("")
        : '<p class="muted">Modulen ble skrevet uten avvik.</p>';
    });

    $("#save-json").addEventListener("click", function () {
      App.download(new Blob([S.serialize(App.song)], { type: "application/json" }), App.slug() + ".json");
    });
    $("#load-json").addEventListener("click", function () { $("#file-input").click(); });
    $("#file-input").addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try { App.setSong(S.deserialize(reader.result)); }
        catch (e) { alert("Kunne ikke lese filen: " + e.message); }
      };
      reader.readAsText(f);
      this.value = "";
    });

    $("#load-demo").addEventListener("click", function () {
      App.setSong(window.PAULA_DEMO());
    });
    $("#new-song").addEventListener("click", function () {
      if (!confirm("Starte på en tom sang? Det du har nå forsvinner.")) return;
      App.setSong(S.newSong());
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
