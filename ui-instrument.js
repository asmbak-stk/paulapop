// ui-instrument.js — instrumentlisten og editoren.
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

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // ---------------------------------------------------------------------
  // Liste
  // ---------------------------------------------------------------------

  function renderList() {
    var el = $("#instlist");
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
    var i = App.selectedInst;
    var spec = App.song.instruments[i];
    if (!spec) { $("#insteditor").innerHTML = ""; return; }
    var gen = INS.generators[spec.gen];

    var html = '<h3>Instrument ' + (i + 1) + "</h3>" +
      '<div class="field-row"><label for="i-name">Navn</label>' +
      '<input id="i-name" type="text" maxlength="22" value="' + esc(spec.name) + '"></div>' +
      '<div class="field-row"><label for="i-gen">Generator</label><select id="i-gen">' +
      Object.keys(INS.generators).map(function (k) {
        return '<option value="' + k + '"' + (k === spec.gen ? " selected" : "") + ">" +
          esc(INS.generators[k].label) + "</option>";
      }).join("") + "</select></div>";

    if (gen && gen.hint) html += '<p class="muted">' + esc(gen.hint) + "</p>";

    html += '<canvas id="wave" width="740" height="184" role="img" aria-label="Bølgeform for instrumentet"></canvas>' +
      '<div class="wave-meta"><span id="w-len"></span><span id="w-loop"></span></div>';

    html += "<h3>Klang</h3>";
    (gen ? gen.params : []).forEach(function (pd) {
      var v = spec.params[pd.key];
      if (v === undefined) v = pd.def;
      html += '<div class="field-row"><label for="p-' + pd.key + '">' + esc(pd.label) + "</label>" +
        '<input class="p-slider" id="p-' + pd.key + '" type="range" data-key="' + pd.key + '" min="' + pd.min +
        '" max="' + pd.max + '" step="' + pd.step + '" value="' + v + '">' +
        '<span class="val" data-val="' + pd.key + '">' + fmt(v) + "</span></div>";
    });

    html += "<h3>Avspilling</h3>" +
      '<div class="field-row"><label for="i-vol">Volum (0–64)</label>' +
      '<input id="i-vol" type="range" min="0" max="64" step="1" value="' + spec.volume + '">' +
      '<span class="val" id="i-vol-val">' + spec.volume + "</span></div>" +
      '<div class="field-row"><label for="i-ft">Finetune (−8…7)</label>' +
      '<input id="i-ft" type="range" min="-8" max="7" step="1" value="' + spec.finetune + '">' +
      '<span class="val" id="i-ft-val">' + spec.finetune + "</span></div>" +
      '<p class="muted">Volum og finetune er Paulas egne: seks bits volum og en ' +
      'åttedels halvtone per finetune-steg.</p>' +
      '<button id="i-audition" class="tbtn wide">Spill C-2</button>' +
      '<button id="i-add" class="tbtn wide">Legg til nytt instrument</button>' +
      '<button id="i-dup" class="tbtn wide">Dupliser dette instrumentet</button>';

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
      App.save();
    });

    $("#i-gen").addEventListener("change", function () {
      spec.gen = this.value;
      spec.params = INS.defaultParams(spec.gen);
      App.rebuildInstrument(i);
      renderList();
      renderEditor();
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

    $("#i-audition").addEventListener("click", function () { App.jam(12, i); });

    $("#i-add").addEventListener("click", function () {
      addInstrument(INS.defaultSpec("pulse", "Nytt instrument"));
    });
    $("#i-dup").addEventListener("click", function () {
      addInstrument({ name: (spec.name + " 2").slice(0, 22), gen: spec.gen,
        params: Object.assign({}, spec.params), volume: spec.volume, finetune: spec.finetune });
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

  // Sliderne kan sende mange hendelser i sekundet, og lange samples tar tid å
  // bygge. Vi venter til brukeren tar en liten pause.
  function scheduleRebuild(i) {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(function () {
      App.rebuildInstrument(i);
      drawWave();
    }, 60);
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

    // loop-området
    if (inst.loopLen > 1) {
      ctx.fillStyle = "rgba(74,144,217,.16)";
      ctx.fillRect(inst.loopStart / n * w, 0, inst.loopLen / n * w, h);
    }

    ctx.strokeStyle = "rgba(255,255,255,.12)";
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();

    ctx.strokeStyle = "#f08a24";
    ctx.lineWidth = 1;
    ctx.beginPath();

    if (n <= w / 2) {
      // Kort nok til at hver byte får plass: tegn trappetrinnene, for det er
      // nøyaktig det Paula spiller av — ingen interpolasjon mellom punktene.
      var step = w / n;
      for (var i = 0; i < n; i++) {
        var y = mid - (data[i] / 128) * (mid - 4);
        var x0 = i * step, x1 = x0 + step;
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0, y);
        ctx.lineTo(x1, y);
      }
    } else {
      // Lange samples: min/max per pikselkolonne.
      for (var x = 0; x < w; x++) {
        var from = Math.floor(x / w * n), to = Math.max(from + 1, Math.floor((x + 1) / w * n));
        var mn = 127, mx = -128;
        for (var j = from; j < to && j < n; j++) {
          if (data[j] < mn) mn = data[j];
          if (data[j] > mx) mx = data[j];
        }
        ctx.moveTo(x + 0.5, mid - (mx / 128) * (mid - 4));
        ctx.lineTo(x + 0.5, mid - (mn / 128) * (mid - 4));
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
      App.selectedInst = i;
      renderList();
      renderEditor();
      App.jam(12, App.selectedInst);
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
