// ui-instrument.js — instrumentlisten, synth-editoren og bølgeform-oscilloskopet.
//
// Editoren viser bølgen slik den faktisk ligger i minnet: 8 bit, med
// trappetrinn når samplet er kort nok til at de er synlige. Det er den samme
// bølgen som spilles av, og den samme som havner i en eksportert .MOD.

(function () {
  "use strict";

  var INS = window.PaulaInstruments;
  var App = window.App;
  var $ = function (s) { return document.querySelector(s); };

  var rebuildTimer = null;
  var arpTimers = [];

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function clearArpTimers() {
    arpTimers.forEach(function (t) { clearTimeout(t); });
    arpTimers = [];
  }

  // ---------------------------------------------------------------------
  // Liste
  // ---------------------------------------------------------------------

  function renderList() {
    var el = $("#instlist");
    var cnt = $("#inst-count");
    if (cnt) cnt.textContent = App.song.instruments.length + " / 31";
    el.innerHTML = App.song.instruments.map(function (spec, i) {
      var gen = INS.generators[spec.gen];
      var sel = i === App.selectedInst;
      return '<button class="inst-row' + (sel ? " sel" : "") + '" role="option" aria-selected="' + sel +
        '" tabindex="' + (sel ? 0 : -1) + '" data-i="' + i + '">' +
        '<span class="num">' + (i + 1 < 10 ? "0" : "") + (i + 1) + "</span>" +
        "<span>" + esc(spec.name) + "</span>" +
        '<span class="gen">' + esc(gen ? gen.label : spec.gen) + "</span></button>";
    }).join("");
  }

  // ---------------------------------------------------------------------
  // Editor
  // ---------------------------------------------------------------------

  function renderEditor() {
    clearTimeout(rebuildTimer);
    var i = App.selectedInst;
    var spec = App.song.instruments[i];
    if (!spec) { $("#insteditor").innerHTML = ""; return; }
    var gen = INS.generators[spec.gen];
    var presets = window.PAULA_PRESETS || [];

    var html =
      '<div class="panel-head-row">' +
        "<h3>Instrument " + (i + 1 < 10 ? "0" : "") + (i + 1) + "</h3>" +
        window.PaulaHelp.btn("instrument", "instrument-synthen") +
      "</div>" +
      '<div class="field-row"><label for="i-name">Navn</label>' +
      '<input id="i-name" type="text" maxlength="22" value="' + esc(spec.name) + '"></div>' +
      '<div class="field-row"><label for="i-gen">Generator</label><select id="i-gen">' +
      Object.keys(INS.generators).map(function (k) {
        return '<option value="' + k + '"' + (k === spec.gen ? " selected" : "") + ">" +
          esc(INS.generators[k].label) + "</option>";
      }).join("") + "</select></div>" +
      '<div class="field-row"><label for="i-preset">Last preset</label><select id="i-preset">' +
      '<option value="">Velg ferdig Amiga-lyd …</option>' +
      presets.map(function (p, pi) {
        return '<option value="' + pi + '">' + esc(p.name) + " (" + esc(INS.generators[p.gen].label) + ")</option>";
      }).join("") + "</select></div>";

    if (gen && gen.hint) html += '<p class="muted">' + esc(gen.hint) + "</p>";

    html +=
      '<canvas id="wave" width="740" height="192" role="img" aria-label="Bølgeform for instrumentet"></canvas>' +
      '<div class="wave-meta"><span id="w-len"></span><span id="w-loop"></span></div>' +
      '<div class="audition-bar" role="group" aria-label="Prøvelytt instrumentet">' +
        '<button type="button" id="i-aud-1" class="tbtn small" title="Spill C-1 (lav)">▶ C-1</button>' +
        '<button type="button" id="i-audition" class="tbtn small primary" title="Spill C-2 (standard)">▶ C-2</button>' +
        '<button type="button" id="i-aud-3" class="tbtn small" title="Spill C-3 (høy)">▶ C-3</button>' +
        '<button type="button" id="i-aud-arp" class="tbtn small" title="Spill en kort akkordfigur">▶ Akkord</button>' +
      "</div>";

    html += "<h3>Klang</h3>";
    (gen ? gen.params : []).forEach(function (pd) {
      var v = spec.params[pd.key];
      if (v === undefined) v = pd.def;
      html += '<div class="field-row"><label for="p-' + pd.key + '">' + esc(pd.label) + "</label>" +
        '<input class="p-slider" id="p-' + pd.key + '" type="range" data-key="' + pd.key + '" min="' + pd.min +
        '" max="' + pd.max + '" step="' + pd.step + '" value="' + v + '">' +
        '<span class="val" data-val="' + pd.key + '">' + fmt(v) + "</span></div>";
    });

    html +=
      '<div class="panel-head-row">' +
        "<h3>Avspilling</h3>" +
        window.PaulaHelp.btn("instplay", "volum og finetune") +
      "</div>" +
      '<div class="field-row"><label for="i-vol">Volum (0–64)</label>' +
      '<input id="i-vol" type="range" min="0" max="64" step="1" value="' + spec.volume + '">' +
      '<span class="val" id="i-vol-val">' + spec.volume + "</span></div>" +
      '<div class="field-row"><label for="i-ft">Finetune (−8…7)</label>' +
      '<input id="i-ft" type="range" min="-8" max="7" step="1" value="' + spec.finetune + '">' +
      '<span class="val" id="i-ft-val">' + spec.finetune + "</span></div>" +
      '<div class="btn-trio">' +
        '<button type="button" id="i-add" class="tbtn small">+ Nytt</button>' +
        '<button type="button" id="i-dup" class="tbtn small">Dupliser</button>' +
        '<button type="button" id="i-del" class="tbtn small danger"' + (App.song.instruments.length <= 1 ? " disabled" : "") + '>Slett</button>' +
      "</div>";

    $("#insteditor").innerHTML = html;
    bindEditor();
    drawWave();
  }

  function fmt(v) {
    return (Math.abs(v) >= 100 || Number.isInteger(v)) ? String(v) : v.toFixed(2);
  }

  function bindEditor() {
    var i = App.selectedInst;
    var spec = App.song.instruments[i];

    $("#i-name").addEventListener("input", function () {
      spec.name = this.value;
      renderList();
      App.emit("inst", i);
      App.save();
    });

    $("#i-gen").addEventListener("change", function () {
      clearTimeout(rebuildTimer);
      spec.gen = this.value;
      spec.params = INS.defaultParams(spec.gen);
      App.rebuildInstrument(i);
      renderList();
      renderEditor();
      App.jam(12, i, { durationMs: 420 });
    });

    $("#i-preset").addEventListener("change", function () {
      if (this.value === "") return;
      var p = (window.PAULA_PRESETS || [])[+this.value];
      if (!p) return;
      clearTimeout(rebuildTimer);
      spec.name = p.name;
      spec.gen = p.gen;
      spec.params = Object.assign({}, p.params);
      spec.volume = p.volume;
      spec.finetune = p.finetune;
      App.rebuildInstrument(i);
      renderList();
      renderEditor();
      App.emit("instruments");
      App.jam(12, i, { durationMs: 450 });
      App.status("Lastet preset «" + p.name + "» på plass " + (i + 1) + ".");
    });

    document.querySelectorAll(".p-slider").forEach(function (sl) {
      sl.addEventListener("input", function () {
        var v = parseFloat(this.value);
        spec.params[this.dataset.key] = v;
        var out = document.querySelector('[data-val="' + this.dataset.key + '"]');
        if (out) out.textContent = fmt(v);
        scheduleRebuild(i);
      });
    });

    $("#i-vol").addEventListener("input", function () {
      spec.volume = +this.value;
      $("#i-vol-val").textContent = spec.volume;
      scheduleRebuild(i);
    });
    $("#i-ft").addEventListener("input", function () {
      spec.finetune = +this.value;
      $("#i-ft-val").textContent = spec.finetune;
      scheduleRebuild(i);
    });

    $("#i-aud-1").addEventListener("click", function () { clearArpTimers(); App.jam(0, i, { durationMs: 500 }); });
    $("#i-audition").addEventListener("click", function () { clearArpTimers(); App.jam(12, i, { durationMs: 500 }); });
    $("#i-aud-3").addEventListener("click", function () { clearArpTimers(); App.jam(24, i, { durationMs: 500 }); });
    $("#i-aud-arp").addEventListener("click", function () {
      clearArpTimers();
      var notes = [12, 16, 19, 24];
      notes.forEach(function (n, idx) {
        arpTimers.push(setTimeout(function () {
          App.jam(n, i, { durationMs: idx === notes.length - 1 ? 450 : 160 });
        }, idx * 115));
      });
    });

    $("#i-add").addEventListener("click", function () {
      addInstrument(INS.defaultSpec("pulse", "Nytt instrument"));
    });
    $("#i-dup").addEventListener("click", function () {
      addInstrument({ name: (spec.name + " 2").slice(0, 22), gen: spec.gen,
        params: Object.assign({}, spec.params), volume: spec.volume, finetune: spec.finetune });
    });
    $("#i-del").addEventListener("click", function () {
      if (App.song.instruments.length <= 1) return;
      var removed = spec.name;
      App.song.instruments.splice(i, 1);
      App.selectedInst = Math.min(i, App.song.instruments.length - 1);
      App.renderInstruments();
      renderList();
      renderEditor();
      App.emit("instruments");
      App.save();
      App.status("Fjernet instrumentet «" + removed + "».");
    });
  }

  function addInstrument(newSpec) {
    if (App.song.instruments.length >= 31) {
      App.status("Modulformatet har plass til 31 instrumenter.", true);
      return;
    }
    App.song.instruments.push(newSpec);
    App.selectedInst = App.song.instruments.length - 1;
    App.renderInstruments();
    renderList();
    renderEditor();
    App.emit("instruments");
    App.save();
    App.status("Instrument " + App.song.instruments.length + " lagt til. Det er nå valgt for noteskriving.");
    var nm = $("#i-name");
    if (nm) { nm.focus(); nm.select(); }
  }

  function scheduleRebuild(i) {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(function () {
      if (i >= App.song.instruments.length) return;
      App.rebuildInstrument(i);
      if (i === App.selectedInst) drawWave();
    }, 55);
  }

  // ---------------------------------------------------------------------
  // Bølgetegning
  // ---------------------------------------------------------------------

  function drawWave() {
    var cnv = $("#wave");
    if (!cnv) return;
    var inst = App.instruments[App.selectedInst];
    if (!inst) return;
    var ctx = cnv.getContext("2d");
    var w = cnv.width, h = cnv.height, mid = h / 2;
    var data = inst.data, n = data.length;

    ctx.clearRect(0, 0, w, h);

    // Svakt oscilloskop-rutenett
    ctx.strokeStyle = "rgba(99, 168, 245, 0.08)";
    ctx.lineWidth = 1;
    for (var gx = 1; gx < 8; gx++) {
      var xPos = Math.round((w / 8) * gx) + 0.5;
      ctx.beginPath(); ctx.moveTo(xPos, 0); ctx.lineTo(xPos, h); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, h * 0.25); ctx.lineTo(w, h * 0.25); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, h * 0.75); ctx.lineTo(w, h * 0.75); ctx.stroke();

    // Loop-området
    if (inst.loopLen > 1) {
      var lx = inst.loopStart / n * w;
      var lw = inst.loopLen / n * w;
      ctx.fillStyle = "rgba(99, 168, 245, 0.16)";
      ctx.fillRect(lx, 0, lw, h);
      ctx.strokeStyle = "rgba(99, 168, 245, 0.65)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx + 1, 0); ctx.lineTo(lx + 1, h);
      ctx.moveTo(lx + lw - 1, 0); ctx.lineTo(lx + lw - 1, h);
      ctx.stroke();
    }

    // Nullinje
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();

    ctx.strokeStyle = "#ff9f43";
    ctx.lineWidth = 2;
    ctx.beginPath();

    if (n <= w / 2) {
      // Kort nok til at hver byte får plass: tegn trappetrinnene, for det er
      // nøyaktig det Paula spiller av — ingen interpolasjon mellom punktene.
      var step = w / n;
      for (var i = 0; i < n; i++) {
        var y = mid - (data[i] / 128) * (mid - 8);
        var x0 = i * step, x1 = x0 + step;
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0, y);
        ctx.lineTo(x1, y);
      }
    } else {
      ctx.lineWidth = 1.25;
      for (var x = 0; x < w; x++) {
        var from = Math.floor(x / w * n), to = Math.max(from + 1, Math.floor((x + 1) / w * n));
        var mn = 127, mx = -128;
        for (var j = from; j < to && j < n; j++) {
          if (data[j] < mn) mn = data[j];
          if (data[j] > mx) mx = data[j];
        }
        ctx.moveTo(x + 0.5, mid - (mx / 128) * (mid - 6));
        ctx.lineTo(x + 0.5, mid - (mn / 128) * (mid - 6));
      }
    }
    ctx.stroke();

    var ms = (n / INS.BASE_RATE * 1000).toFixed(0);
    $("#w-len").textContent = n + " byte · " + ms + " ms ved C-2";
    $("#w-loop").textContent = inst.loopLen > 1
      ? "loop " + inst.loopStart + " → " + (inst.loopStart + inst.loopLen)
      : "uten loop (one-shot)";
  }

  // ---------------------------------------------------------------------

  document.addEventListener("DOMContentLoaded", function () {
    function selectInst(i, focus) {
      clearArpTimers();
      App.selectedInst = i;
      renderList();
      renderEditor();
      App.emit("instruments");
      App.jam(12, App.selectedInst, { durationMs: 420 });
      if (focus) { var b = $("#instlist .inst-row.sel"); if (b) b.focus(); }
    }
    $("#instlist").addEventListener("click", function (e) {
      var row = e.target.closest(".inst-row");
      if (row) selectInst(+row.dataset.i, false);
    });
    $("#instlist").addEventListener("keydown", function (e) {
      var d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (e.key === "Home") d = -App.selectedInst;
      if (e.key === "End") d = App.song.instruments.length - 1 - App.selectedInst;
      if (!d) return;
      e.preventDefault();
      var n = App.song.instruments.length;
      selectInst(Math.max(0, Math.min(n - 1, App.selectedInst + d)), true);
    });

    var tabs = Array.prototype.slice.call(document.querySelectorAll("#tabs .tab"));
    function showTab(t, focus) {
      tabs.forEach(function (x) {
        var on = x === t;
        x.classList.toggle("on", on);
        x.setAttribute("aria-selected", on ? "true" : "false");
        x.tabIndex = on ? 0 : -1;
        var panel = $("#panel-" + x.dataset.tab);
        panel.classList.toggle("on", on);
        panel.hidden = !on;
      });
      if (t.dataset.tab === "inst") drawWave();
      if (focus) t.focus();
    }
    tabs.forEach(function (t, idx) {
      t.addEventListener("click", function () { showTab(t, false); });
      t.addEventListener("keydown", function (e) {
        var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (e.key === "Home") d = -idx;
        if (e.key === "End") d = tabs.length - 1 - idx;
        if (!d) return;
        e.preventDefault();
        showTab(tabs[(idx + d + tabs.length) % tabs.length], true);
      });
    });
    window.PaulaTabs = { show: function (name) { var t = $('#tabs .tab[data-tab="' + name + '"]'); if (t) showTab(t, true); } };

    App.on("song", function () { renderList(); renderEditor(); });
    App.on("instruments", renderList);
    App.on("inst", function () { drawWave(); });

    if (App.song) { renderList(); renderEditor(); }
  });
})();
