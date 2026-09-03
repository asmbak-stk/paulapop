// ui-tracker.js — mønsterrutenettet, tastaturet, sangformen og transporten.
//
// Rutenettet følger tracker-idiomet: fire kanaler side om side, én rad per
// sekstendel, og hver celle viser note, instrument og effekt. Det er samme
// oppsett som ProTracker, og det er også nøyaktig det som havner i .MOD-filen.

(function () {
  "use strict";

  var S = window.PaulaSong;
  var App = window.App;
  var $ = function (s) { return document.querySelector(s); };

  var gridEl, rowEls = [], lastPlayRow = -1;

  // Tastaturet som piano, slik trackerne har gjort det siden 80-tallet:
  // nederste rad er én oktav, tallrekken/QWERTY er oktaven over.
  var LOWER = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ",": 12 };
  var UPPER = { q: 0, "2": 1, w: 2, "3": 3, e: 4, r: 5, "5": 6, t: 7, "6": 8, y: 9, "7": 10, u: 11, i: 12 };

  var HEX = "0123456789abcdef";

  // ---------------------------------------------------------------------
  // Rutenettet
  // ---------------------------------------------------------------------

  function cellHtml(pat, row, ch) {
    var c = S.getCell(pat, row, ch);
    var note = c.note >= 0
      ? '<span class="n field" data-f="0">' + S.noteName(c.note) + "</span>"
      : '<span class="off field" data-f="0">---</span>';
    var inst = c.inst > 0
      ? '<span class="i field" data-f="1">' + pad2(c.inst) + "</span>"
      : '<span class="off field" data-f="1">--</span>';
    var fx = (c.fx || c.param)
      ? '<span class="f field" data-f="2">' + HEX[c.fx].toUpperCase() + pad2hex(c.param) + "</span>"
      : '<span class="off field" data-f="2">---</span>';
    return note + " " + inst + " " + fx;
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function pad2hex(n) { return (n < 16 ? "0" : "") + n.toString(16).toUpperCase(); }

  function renderGrid() {
    var pat = App.pattern();
    if (!pat) return;
    var rowsPerBar = App.song.rowsPerBar || 16;
    var html = "";
    for (var r = 0; r < pat.rows; r++) {
      var cls = "row" + (r % rowsPerBar === 0 ? " bar" : (r % 4 === 0 ? " beat" : ""));
      html += '<div class="' + cls + '" data-row="' + r + '"><span class="rownum">' + pad2(r) + "</span>";
      for (var c = 0; c < 4; c++) {
        html += '<span class="cell" data-ch="' + c + '">' + cellHtml(pat, r, c) + "</span>";
      }
      html += "</div>";
    }
    gridEl.innerHTML = html;
    rowEls = Array.prototype.slice.call(gridEl.children);
    lastPlayRow = -1;
    updateCursor();
  }

  function renderRow(r) {
    var pat = App.pattern();
    var el = rowEls[r];
    if (!el || !pat) return;
    var cells = el.querySelectorAll(".cell");
    for (var c = 0; c < 4; c++) cells[c].innerHTML = cellHtml(pat, r, c);
    updateCursor();
  }

  function updateCursor() {
    var old = gridEl.querySelector(".cell.cur");
    if (old) {
      old.classList.remove("cur");
      var s = old.querySelector(".field.sel");
      if (s) s.classList.remove("sel");
    }
    var row = rowEls[App.cursor.row];
    if (!row) return;
    var cell = row.querySelectorAll(".cell")[App.cursor.ch];
    if (!cell) return;
    cell.classList.add("cur");
    var f = cell.querySelector('[data-f="' + App.cursor.field + '"]');
    if (f) f.classList.add("sel");
    scrollIntoView(row);
  }

  function scrollIntoView(row) {
    var top = row.offsetTop, h = row.offsetHeight;
    var view = gridEl.scrollTop, height = gridEl.clientHeight;
    if (top < view) gridEl.scrollTop = top - h * 2;
    else if (top + h > view + height - height * 0.35) gridEl.scrollTop = top - height * 0.6;
  }

  function setPlayRow(r) {
    if (r === lastPlayRow) return;
    if (rowEls[lastPlayRow]) rowEls[lastPlayRow].classList.remove("playrow");
    if (rowEls[r]) {
      rowEls[r].classList.add("playrow");
      scrollIntoView(rowEls[r]);
    }
    lastPlayRow = r;
  }

  // ---------------------------------------------------------------------
  // Redigering
  // ---------------------------------------------------------------------

  function moveCursor(dRow, dField, dCh) {
    var pat = App.pattern();
    var cur = App.cursor;
    if (dRow) cur.row = (cur.row + dRow + pat.rows) % pat.rows;
    if (dField) {
      cur.field += dField;
      while (cur.field > 2) { cur.field -= 3; cur.ch++; }
      while (cur.field < 0) { cur.field += 3; cur.ch--; }
    }
    if (dCh) cur.ch += dCh;
    cur.ch = (cur.ch + 4) % 4;
    updateCursor();
  }

  function writeNote(semi, upper) {
    var oct = App.octave + (upper ? 1 : 0);
    var note = S.clampNote(oct * 12 + semi);
    if (App.scaleLock) note = S.snapToScale(note, App.song.key, App.song.scale);

    App.jam(note, App.selectedInst);
    if (!App.editMode) return;

    var pat = App.pattern();
    S.setCell(pat, App.cursor.row, App.cursor.ch, {
      note: note, inst: App.selectedInst + 1
    });
    renderRow(App.cursor.row);
    App.changed();
    advance();
  }

  function advance() {
    if (App.step > 0) moveCursor(App.step, 0, 0);
  }

  function typeHex(digit) {
    if (!App.editMode) return;
    var pat = App.pattern();
    var c = S.getCell(pat, App.cursor.row, App.cursor.ch);
    if (App.cursor.field === 1) {
      var v = ((c.inst << 4) | digit) & 0xFF;
      if (v > 31) v = digit;                 // begynn på nytt når det renner over
      S.setCell(pat, App.cursor.row, App.cursor.ch, { inst: v });
      if (v > 0) App.selectedInst = v - 1;
    } else if (App.cursor.field === 2) {
      var cur = ((c.fx & 15) << 8) | (c.param & 0xFF);
      var nv = ((cur << 4) | digit) & 0xFFF;
      S.setCell(pat, App.cursor.row, App.cursor.ch, { fx: (nv >> 8) & 15, param: nv & 0xFF });
    } else {
      return;
    }
    renderRow(App.cursor.row);
    App.changed();
    App.emit("instruments");
  }

  function clearAtCursor() {
    if (!App.editMode) return;
    var pat = App.pattern();
    if (App.cursor.field === 0) {
      S.setCell(pat, App.cursor.row, App.cursor.ch, { note: S.NOTE_NONE, inst: 0 });
    } else if (App.cursor.field === 1) {
      S.setCell(pat, App.cursor.row, App.cursor.ch, { inst: 0 });
    } else {
      S.setCell(pat, App.cursor.row, App.cursor.ch, { fx: 0, param: 0 });
    }
    renderRow(App.cursor.row);
    App.changed();
    advance();
  }

  // Paula har ingen note-av. C00 setter volumet til null og er måten en loopet
  // tone stoppes på — både her og i ProTracker.
  function insertStop() {
    if (!App.editMode) return;
    var pat = App.pattern();
    S.setCell(pat, App.cursor.row, App.cursor.ch, { note: S.NOTE_NONE, inst: 0, fx: 12, param: 0 });
    renderRow(App.cursor.row);
    App.changed();
    advance();
  }

  function onKey(e) {
    var t = e.target.tagName;
    if (t === "INPUT" || t === "SELECT" || t === "TEXTAREA") return;

    if (e.key === " ") { e.preventDefault(); App.toggle(); return; }
    if (e.key === "Enter") { e.preventDefault(); App.playPattern(); return; }

    switch (e.key) {
      case "ArrowUp": e.preventDefault(); moveCursor(-1, 0, 0); return;
      case "ArrowDown": e.preventDefault(); moveCursor(1, 0, 0); return;
      case "ArrowLeft": e.preventDefault(); moveCursor(0, -1, 0); return;
      case "ArrowRight": e.preventDefault(); moveCursor(0, 1, 0); return;
      case "Tab": e.preventDefault(); moveCursor(0, 0, e.shiftKey ? -1 : 1); return;
      case "PageUp": e.preventDefault(); moveCursor(-16, 0, 0); return;
      case "PageDown": e.preventDefault(); moveCursor(16, 0, 0); return;
      case "Home": e.preventDefault(); App.cursor.row = 0; updateCursor(); return;
      case "End": e.preventDefault(); App.cursor.row = App.pattern().rows - 1; updateCursor(); return;
      case "Delete": case "Backspace": e.preventDefault(); clearAtCursor(); return;
      case "=": e.preventDefault(); insertStop(); return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    var k = e.key.toLowerCase();

    // Tall og hex hører til instrument- og effektkolonnen.
    if (App.cursor.field > 0 && HEX.indexOf(k) >= 0) {
      e.preventDefault();
      typeHex(HEX.indexOf(k));
      return;
    }

    if (LOWER[k] !== undefined && App.cursor.field === 0) { e.preventDefault(); writeNote(LOWER[k], false); return; }
    if (UPPER[k] !== undefined && App.cursor.field === 0) { e.preventDefault(); writeNote(UPPER[k], true); return; }
  }

  // ---------------------------------------------------------------------
  // Sangform
  // ---------------------------------------------------------------------

  function renderOrders() {
    var wrap = $("#orders");
    wrap.innerHTML = App.song.orders.map(function (o, i) {
      return '<div class="order' + (i === App.selectedOrder ? " sel" : "") + '" data-i="' + i + '">' +
        "<b>" + pad2(o.pat + 1) + "</b><span>" + (o.label || "&nbsp;") + "</span></div>";
    }).join("");

    var sel = $("#order-pat");
    sel.innerHTML = App.song.patterns.map(function (p, i) {
      return '<option value="' + i + '">' + pad2(i + 1) + (p.name ? " · " + p.name : "") + "</option>";
    }).join("");
    var o = App.song.orders[App.selectedOrder];
    if (o) {
      sel.value = String(o.pat);
      $("#order-label").value = o.label || "";
    }
  }

  function selectOrder(i) {
    App.selectedOrder = i;
    App.curPattern = App.song.orders[i].pat;
    App.cursor.row = 0;
    renderOrders();
    renderGrid();
    App.emit("pattern");
  }

  // ---------------------------------------------------------------------
  // Kobling
  // ---------------------------------------------------------------------

  function bindHeader() {
    $("#btn-play").addEventListener("click", function () { App.play(); });
    $("#btn-playpat").addEventListener("click", function () { App.playPattern(); });
    $("#btn-stop").addEventListener("click", function () { App.stop(); });

    $("#songtitle").addEventListener("input", function () {
      App.song.title = this.value; App.save();
    });
    $("#bpm").addEventListener("change", function () {
      App.song.bpm = Math.max(32, Math.min(255, +this.value || 125));
      this.value = App.song.bpm;
      window.PaulaEngine.send("setSpeed", [0, App.song.bpm]);
      App.changed();
    });
    $("#speed").addEventListener("change", function () {
      App.song.speed = Math.max(1, Math.min(31, +this.value || 6));
      this.value = App.song.speed;
      window.PaulaEngine.send("setSpeed", [App.song.speed, 0]);
      App.changed();
    });

    $("#btn-led").addEventListener("click", function () {
      var on = this.classList.toggle("on");
      window.PaulaEngine.send("setLed", [on]);
    });
    $("#sep").addEventListener("input", function () {
      $("#sep-val").textContent = this.value + "%";
      window.PaulaEngine.send("setSeparation", [this.value / 100]);
    });
    $("#master").addEventListener("input", function () {
      window.PaulaEngine.send("setMaster", [this.value / 100]);
    });

    document.querySelectorAll("#chanhead .mute").forEach(function (b) {
      b.addEventListener("click", function () {
        var on = b.classList.toggle("on");
        window.PaulaEngine.send("setMute", [+b.dataset.ch, on]);
      });
    });
  }

  function bindGridFoot() {
    $("#octave").addEventListener("change", function () { App.octave = +this.value; });
    $("#step").addEventListener("change", function () { App.step = Math.max(0, Math.min(16, +this.value)); });
    $("#scalelock").addEventListener("change", function () { App.scaleLock = this.checked; });
    $("#editmode").addEventListener("change", function () { App.editMode = this.checked; });

    gridEl.addEventListener("mousedown", function (e) {
      var cell = e.target.closest(".cell");
      if (!cell) return;
      var row = cell.parentElement;
      App.cursor.row = +row.dataset.row;
      App.cursor.ch = +cell.dataset.ch;
      var f = e.target.closest(".field");
      if (f) App.cursor.field = +f.dataset.f;
      updateCursor();
      gridEl.focus();
    });
  }

  function bindOrders() {
    $("#orders").addEventListener("click", function (e) {
      var el = e.target.closest(".order");
      if (el) selectOrder(+el.dataset.i);
    });
    $("#order-add").addEventListener("click", function () {
      var o = App.song.orders[App.selectedOrder];
      App.song.orders.splice(App.selectedOrder + 1, 0, { pat: o ? o.pat : 0, label: o ? o.label : "" });
      selectOrder(App.selectedOrder + 1);
      App.changed();
    });
    $("#order-del").addEventListener("click", function () {
      if (App.song.orders.length <= 1) return;
      App.song.orders.splice(App.selectedOrder, 1);
      selectOrder(Math.min(App.selectedOrder, App.song.orders.length - 1));
      App.changed();
    });
    $("#order-pat").addEventListener("change", function () {
      App.song.orders[App.selectedOrder].pat = +this.value;
      selectOrder(App.selectedOrder);
      App.changed();
    });
    $("#order-label").addEventListener("input", function () {
      App.song.orders[App.selectedOrder].label = this.value;
      renderOrders();
      App.save();
    });
    $("#pat-new").addEventListener("click", function () {
      App.song.patterns.push(S.newPattern(64, "Mønster " + (App.song.patterns.length + 1)));
      App.song.orders[App.selectedOrder].pat = App.song.patterns.length - 1;
      selectOrder(App.selectedOrder);
      App.changed();
    });
    $("#pat-clone").addEventListener("click", function () {
      var copy = S.clonePattern(App.pattern(), "Mønster " + (App.song.patterns.length + 1));
      App.song.patterns.push(copy);
      App.song.orders[App.selectedOrder].pat = App.song.patterns.length - 1;
      selectOrder(App.selectedOrder);
      App.changed();
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    gridEl = $("#grid");

    bindHeader();
    bindGridFoot();
    bindOrders();
    document.addEventListener("keydown", onKey);

    App.on("song", function () {
      $("#songtitle").value = App.song.title;
      $("#bpm").value = App.song.bpm;
      $("#speed").value = App.song.speed;
      renderOrders();
      renderGrid();
    });
    App.on("pattern", function () { renderOrders(); });
    App.on("rebuild", renderGrid);

    App.on("transport", function () {
      $("#btn-play").classList.toggle("playing", App.playing);
      if (!App.playing) setPlayRow(-1);
    });

    App.on("pos", function (info) {
      if (info.playing) {
        setPlayRow(info.row);
        $("#pos").textContent = pad2(info.order + 1) + " / " + pad2(App.song.orders.length) +
          "  rad " + pad2(info.row);
        // Følg sangen når den bytter mønster.
        if (info.pattern !== App.curPattern && info.order !== App.selectedOrder) {
          App.selectedOrder = info.order;
          App.curPattern = info.pattern;
          renderOrders();
          renderGrid();
        }
      }
      var vus = document.querySelectorAll("#chanhead .vu");
      for (var i = 0; i < vus.length; i++) {
        var pct = (Math.min(1, (info.vu[i] || 0) * 1.6) * 100).toFixed(0);
        vus[i].style.background = "linear-gradient(to right, var(--ok) " + pct +
          "%, var(--panel-3) " + pct + "%)";
      }
    });

    // Første tegning når app.js allerede har lastet sangen.
    if (App.song) {
      $("#songtitle").value = App.song.title;
      $("#bpm").value = App.song.bpm;
      $("#speed").value = App.song.speed;
      renderOrders();
      renderGrid();
    }

    window.PaulaTracker = { renderGrid: renderGrid, renderOrders: renderOrders, selectOrder: selectOrder };
  });
})();
