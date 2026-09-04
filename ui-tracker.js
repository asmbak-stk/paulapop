// ui-tracker.js — mønsterrutenettet, tastaturet, sangformen og transporten.
//
// Rutenettet følger tracker-idiomet: fire kanaler side om side, én rad per
// sekstendel, og hver celle viser note, instrument og effekt. Det er samme
// oppsett som ProTracker, og det er også nøyaktig det som havner i .MOD-filen.
//
// Tilgjengelighet: rutenettet er ett fokuserbart element (role="grid") som
// peker på den aktive cellen med aria-activedescendant, slik WAI-ARIA
// anbefaler for tabeller man navigerer med piltaster.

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
  var FIELD_NAMES = ["note", "instrument", "effekt"];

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

  // Tekst for skjermlesere: «C-2, instrument 5, effekt A08» eller «tom».
  function cellLabel(pat, row, ch) {
    var c = S.getCell(pat, row, ch);
    var parts = [];
    if (c.note >= 0) parts.push(S.noteName(c.note));
    if (c.inst > 0) parts.push("instrument " + c.inst);
    if (c.fx || c.param) parts.push("effekt " + HEX[c.fx].toUpperCase() + pad2hex(c.param));
    return parts.length ? parts.join(", ") : "tom";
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
      html += '<div class="' + cls + '" role="row" data-row="' + r + '"><span class="rownum" role="rowheader">' + pad2(r) + "</span>";
      for (var c = 0; c < 4; c++) {
        html += '<span class="cell" role="gridcell" id="cell-' + r + "-" + c + '" data-ch="' + c +
          '" aria-label="Rad ' + r + ", kanal " + (c + 1) + ": " + cellLabel(pat, r, c) + '">' +
          cellHtml(pat, r, c) + "</span>";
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
    for (var c = 0; c < 4; c++) {
      cells[c].innerHTML = cellHtml(pat, r, c);
      cells[c].setAttribute("aria-label", "Rad " + r + ", kanal " + (c + 1) + ": " + cellLabel(pat, r, c));
    }
    updateCursor();
  }

  function updateCursor() {
    var old = gridEl.querySelector(".cell.cur");
    if (old) {
      old.classList.remove("cur");
      old.removeAttribute("aria-selected");
      var s = old.querySelector(".field.sel");
      if (s) s.classList.remove("sel");
    }
    var row = rowEls[App.cursor.row];
    if (!row) return;
    var cell = row.querySelectorAll(".cell")[App.cursor.ch];
    if (!cell) return;
    cell.classList.add("cur");
    cell.setAttribute("aria-selected", "true");
    gridEl.setAttribute("aria-activedescendant", cell.id);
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
    App.snapshot("note " + S.noteName(note));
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
    if (App.cursor.field === 0) return;
    var c = S.getCell(pat, App.cursor.row, App.cursor.ch);
    App.snapshot("skrev i " + FIELD_NAMES[App.cursor.field] + "kolonnen");
    if (App.cursor.field === 1) {
      var v = ((c.inst << 4) | digit) & 0xFF;
      if (v > 31) v = digit;                 // begynn på nytt når det renner over
      S.setCell(pat, App.cursor.row, App.cursor.ch, { inst: v });
      if (v > 0) App.selectedInst = v - 1;
    } else if (App.cursor.field === 2) {
      var cur = ((c.fx & 15) << 8) | (c.param & 0xFF);
      var nv = ((cur << 4) | digit) & 0xFFF;
      S.setCell(pat, App.cursor.row, App.cursor.ch, { fx: (nv >> 8) & 15, param: nv & 0xFF });
    }
    renderRow(App.cursor.row);
    App.changed();
    App.emit("instruments");
  }

  function clearAtCursor() {
    if (!App.editMode) return;
    var pat = App.pattern();
    App.snapshot("slettet");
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
    App.snapshot("stopp (C00)");
    S.setCell(pat, App.cursor.row, App.cursor.ch, { note: S.NOTE_NONE, inst: 0, fx: 12, param: 0 });
    renderRow(App.cursor.row);
    App.changed();
    advance();
  }

  function isTyping(el) {
    var t = el.tagName;
    return t === "INPUT" || t === "SELECT" || t === "TEXTAREA" || el.isContentEditable;
  }

  function onKey(e) {
    var target = e.target;
    if (isTyping(target)) {
      // Escape i et felt: slipp feltet og gå tilbake til rutenettet.
      if (e.key === "Escape") { target.blur(); gridEl.focus(); }
      return;
    }
    if (!$("#startup").hidden) return;

    var mod = e.ctrlKey || e.metaKey;

    // Vanlige snarveier som ikke skal kollidere med noteskriving.
    if (mod && !e.altKey) {
      var mk = e.key.toLowerCase();
      if (mk === "z" && !e.shiftKey) { e.preventDefault(); App.undo(); return; }
      if (mk === "y" || (mk === "z" && e.shiftKey)) { e.preventDefault(); App.redo(); return; }
      if (mk === "s") { e.preventDefault(); var b = $("#save-json"); if (b) b.click(); return; }
      // Ctrl+piltast bytter kanal. (Tab gjør det i ProTracker, men Tab må få
      // forlate rutenettet — ellers er det en tastaturfelle.)
      if (target === gridEl && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault(); moveCursor(0, 0, e.key === "ArrowRight" ? 1 : -1); return;
      }
      return;
    }

    if (e.key === "Escape") { e.preventDefault(); App.stop(); gridEl.focus(); return; }

    // Mellomrom og Enter på en knapp skal aktivere knappen — ikke også spille.
    var onButton = target.tagName === "BUTTON" || target.tagName === "SUMMARY" || target.tagName === "A";
    if (e.key === " " && !onButton) { e.preventDefault(); App.toggle(); return; }
    if (e.key === "Enter" && !onButton) { e.preventDefault(); App.playPattern(); return; }

    // Resten hører til rutenettet. Er fokus på en knapp eller i sidepanelet,
    // skal piltaster og bokstaver få gjøre det de vanligvis gjør der.
    var inGrid = target === gridEl || gridEl.contains(target) || target === document.body;
    if (!inGrid) return;

    switch (e.key) {
      case "ArrowUp": e.preventDefault(); moveCursor(-1, 0, 0); return;
      case "ArrowDown": e.preventDefault(); moveCursor(1, 0, 0); return;
      case "ArrowLeft": e.preventDefault(); moveCursor(0, -1, 0); return;
      case "ArrowRight": e.preventDefault(); moveCursor(0, 1, 0); return;
      case "PageUp": e.preventDefault(); moveCursor(-16, 0, 0); return;
      case "PageDown": e.preventDefault(); moveCursor(16, 0, 0); return;
      case "Home": e.preventDefault(); App.cursor.row = 0; updateCursor(); return;
      case "End": e.preventDefault(); App.cursor.row = App.pattern().rows - 1; updateCursor(); return;
      case "Delete": case "Backspace": e.preventDefault(); clearAtCursor(); return;
      case "=": e.preventDefault(); insertStop(); return;
    }

    if (e.altKey) return;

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
  // Notetastatur på skjermen — for mus, berøring og de som ikke husker QWERTY-pianoet.
  // ---------------------------------------------------------------------

  var KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B", "C"];
  var KEY_HINT = ["Z", "S", "X", "D", "C", "V", "G", "B", "H", "N", "J", "M", ","];

  function renderNotepad() {
    var el = $("#notepad");
    var html = "";
    for (var i = 0; i < 13; i++) {
      var black = KEY_NAMES[i].length > 1;
      html += '<button class="key' + (black ? " black" : "") + '" data-semi="' + i +
        '" aria-label="' + KEY_NAMES[i] + (i === 12 ? " (oktaven over)" : "") + ', tast ' + KEY_HINT[i] + '">' +
        KEY_NAMES[i] + "<br><small>" + KEY_HINT[i] + "</small></button>";
    }
    html += '<button class="key stop" data-action="stop" aria-label="Sett inn stopp (C00), tast =">C00<br><small>=</small></button>';
    html += '<button class="key" data-action="clear" aria-label="Slett, tast Delete">slett<br><small>Del</small></button>';
    el.innerHTML = html;
    el.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.action === "stop") insertStop();
      else if (b.dataset.action === "clear") clearAtCursor();
      else writeNote(+b.dataset.semi, false);
    });
  }

  function setNotepad(on) {
    $("#notepad").hidden = !on;
    $("#btn-notepad").setAttribute("aria-pressed", on ? "true" : "false");
    App.prefs.notepad = on;
    App.savePrefs();
  }

  // ---------------------------------------------------------------------
  // Sangform
  // ---------------------------------------------------------------------

  function renderOrders() {
    var wrap = $("#orders");
    wrap.innerHTML = App.song.orders.map(function (o, i) {
      var sel = i === App.selectedOrder;
      var patName = App.song.patterns[o.pat] && App.song.patterns[o.pat].name;
      return '<button class="order' + (sel ? " sel" : "") + '" role="option" aria-selected="' + sel +
        '" data-i="' + i + '" tabindex="' + (sel ? 0 : -1) +
        '" aria-label="Posisjon ' + (i + 1) + ", mønster " + (o.pat + 1) +
        (o.label ? ", " + esc(o.label) : "") + '" title="' + esc(patName || "") + '">' +
        "<b>" + pad2(o.pat + 1) + "</b><span>" + (o.label ? esc(o.label) : "&nbsp;") + "</span></button>";
    }).join("");

    var sel = $("#order-pat");
    sel.innerHTML = App.song.patterns.map(function (p, i) {
      return '<option value="' + i + '">' + pad2(i + 1) + (p.name ? " · " + esc(p.name) : "") + "</option>";
    }).join("");
    var o = App.song.orders[App.selectedOrder];
    if (o) {
      sel.value = String(o.pat);
      $("#order-label").value = o.label || "";
    }
    $("#order-del").disabled = App.song.orders.length <= 1;
    updatePos();
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function selectOrder(i, keepRow) {
    var hadFocus = document.activeElement && document.activeElement.closest("#orders");
    App.selectedOrder = i;
    App.curPattern = App.song.orders[i].pat;
    if (!keepRow) App.cursor.row = 0;
    renderOrders();
    renderGrid();
    App.emit("pattern");
    if (hadFocus) { var b = $("#orders .order.sel"); if (b) b.focus(); }
  }

  function updatePos(info) {
    var total = pad2(App.song.orders.length);
    if (info && info.playing) {
      $("#pos").textContent = pad2(info.order + 1) + " / " + total + "  rad " + pad2(info.row);
    } else {
      $("#pos").textContent = pad2(App.selectedOrder + 1) + " / " + total;
    }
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
      if (App.audioReady) window.PaulaEngine.send("setSpeed", [0, App.song.bpm]);
      App.changed();
    });
    $("#speed").addEventListener("change", function () {
      App.song.speed = Math.max(1, Math.min(31, +this.value || 6));
      this.value = App.song.speed;
      if (App.audioReady) window.PaulaEngine.send("setSpeed", [App.song.speed, 0]);
      App.changed();
    });

    var led = $("#btn-led");
    led.setAttribute("aria-pressed", App.prefs.led ? "true" : "false");
    led.addEventListener("click", function () {
      var on = this.getAttribute("aria-pressed") !== "true";
      this.setAttribute("aria-pressed", on ? "true" : "false");
      App.prefs.led = on; App.savePrefs();
      if (App.audioReady) window.PaulaEngine.send("setLed", [on]);
    });

    var sep = $("#sep");
    sep.value = App.prefs.separation;
    $("#sep-val").textContent = sep.value + " %";
    sep.addEventListener("input", function () {
      $("#sep-val").textContent = this.value + " %";
      App.prefs.separation = +this.value; App.savePrefs();
      if (App.audioReady) window.PaulaEngine.send("setSeparation", [this.value / 100]);
    });

    var master = $("#master");
    master.value = App.prefs.master;
    $("#master-val").textContent = master.value + " %";
    master.addEventListener("input", function () {
      $("#master-val").textContent = this.value + " %";
      App.prefs.master = +this.value; App.savePrefs();
      if (App.audioReady) window.PaulaEngine.send("setMaster", [this.value / 100]);
    });

    document.querySelectorAll("#chanctl .mute").forEach(function (b) {
      b.addEventListener("click", function () {
        var ch = +b.dataset.ch;
        var on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.textContent = on ? "Dempet" : "Demp";
        $('#chanhead .ch[data-ch="' + ch + '"]').classList.toggle("muted", on);
        if (App.audioReady) window.PaulaEngine.send("setMute", [ch, on]);
      });
    });
  }

  function bindGridFoot() {
    var oct = $("#octave");
    oct.value = String(App.octave);
    oct.addEventListener("change", function () {
      App.octave = +this.value; App.prefs.octave = App.octave; App.savePrefs();
    });
    var step = $("#step");
    step.value = App.step;
    step.addEventListener("change", function () {
      App.step = Math.max(0, Math.min(16, +this.value || 0));
      this.value = App.step;
      App.prefs.step = App.step; App.savePrefs();
    });
    $("#scalelock").addEventListener("change", function () {
      App.scaleLock = this.checked;
      App.status(this.checked ? "Skalalås på: noter utenfor tonearten flyttes til nærmeste skalatone." : "Skalalås av.");
    });
    $("#editmode").addEventListener("change", function () {
      App.editMode = this.checked;
      App.status(this.checked ? "Redigering på." : "Redigering av: tastaturet bare spiller, ingenting skrives.");
    });

    $("#btn-undo").addEventListener("click", function () { App.undo(); gridEl.focus(); });
    $("#btn-redo").addEventListener("click", function () { App.redo(); gridEl.focus(); });
    App.on("undo", function () {
      var u = $("#btn-undo"), r = $("#btn-redo");
      u.disabled = App.undoStack.length === 0;
      r.disabled = App.redoStack.length === 0;
      var last = App.undoStack[App.undoStack.length - 1];
      u.title = "Angre" + (last && last.label ? " " + last.label : "") + " (Ctrl+Z)";
    });

    renderNotepad();
    $("#btn-notepad").addEventListener("click", function () {
      setNotepad($("#notepad").hidden);
    });
    if (App.prefs.notepad) setNotepad(true);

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
    var ordersEl = $("#orders");
    ordersEl.addEventListener("click", function (e) {
      var el = e.target.closest(".order");
      if (el) selectOrder(+el.dataset.i);
    });
    // Piltaster i posisjonslisten, slik en listbox skal oppføre seg.
    ordersEl.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      var n = App.song.orders.length;
      selectOrder((App.selectedOrder + d + n) % n);
    });

    $("#order-add").addEventListener("click", function () {
      if (App.song.orders.length >= 128) { App.status("Modulformatet har plass til 128 posisjoner.", true); return; }
      var o = App.song.orders[App.selectedOrder];
      App.song.orders.splice(App.selectedOrder + 1, 0, { pat: o ? o.pat : 0, label: o ? o.label : "" });
      selectOrder(App.selectedOrder + 1);
      App.changed();
      App.status("La til posisjon " + (App.selectedOrder + 1) + ".");
    });
    $("#order-del").addEventListener("click", function () {
      if (App.song.orders.length <= 1) return;
      App.song.orders.splice(App.selectedOrder, 1);
      selectOrder(Math.min(App.selectedOrder, App.song.orders.length - 1));
      App.changed();
      App.status("Fjernet posisjonen. Mønsteret finnes fortsatt i listen «Spiller».");
    });
    $("#order-pat").addEventListener("change", function () {
      App.song.orders[App.selectedOrder].pat = +this.value;
      selectOrder(App.selectedOrder);
      App.changed();
    });
    $("#order-label").addEventListener("input", function () {
      App.song.orders[App.selectedOrder].label = this.value;
      var b = $("#orders .order.sel span");
      if (b) b.textContent = this.value || " ";
      App.save();
    });
    $("#pat-new").addEventListener("click", function () {
      if (App.song.patterns.length >= 128) { App.status("Modulformatet har plass til 128 mønstre.", true); return; }
      App.song.patterns.push(S.newPattern(64, "Mønster " + (App.song.patterns.length + 1)));
      App.song.orders[App.selectedOrder].pat = App.song.patterns.length - 1;
      selectOrder(App.selectedOrder);
      App.changed();
      App.status("Nytt tomt mønster " + App.song.patterns.length + " på denne posisjonen.");
    });
    $("#pat-clone").addEventListener("click", function () {
      if (App.song.patterns.length >= 128) { App.status("Modulformatet har plass til 128 mønstre.", true); return; }
      var copy = S.clonePattern(App.pattern(), "Mønster " + (App.song.patterns.length + 1));
      App.song.patterns.push(copy);
      App.song.orders[App.selectedOrder].pat = App.song.patterns.length - 1;
      selectOrder(App.selectedOrder, true);
      App.changed();
      App.status("Kopierte mønsteret til mønster " + App.song.patterns.length + ".");
    });
  }

  function syncSongFields() {
    $("#songtitle").value = App.song.title;
    $("#bpm").value = App.song.bpm;
    $("#speed").value = App.song.speed;
    renderOrders();
    renderGrid();
  }

  document.addEventListener("DOMContentLoaded", function () {
    gridEl = $("#grid");

    bindHeader();
    bindGridFoot();
    bindOrders();
    document.addEventListener("keydown", onKey);

    App.on("song", syncSongFields);
    App.on("pattern", function () { renderOrders(); });
    App.on("rebuild", renderGrid);

    App.on("transport", function () {
      $("#btn-play").classList.toggle("playing", App.playingWhat === "song");
      $("#btn-playpat").classList.toggle("playing", App.playingWhat === "pattern");
      $("#btn-play").setAttribute("aria-pressed", App.playingWhat === "song" ? "true" : "false");
      $("#btn-playpat").setAttribute("aria-pressed", App.playingWhat === "pattern" ? "true" : "false");
      if (!App.playing) {
        setPlayRow(-1);
        document.querySelectorAll("#orders .order.playing").forEach(function (o) { o.classList.remove("playing"); });
        updatePos();
      }
    });

    App.on("pos", function (info) {
      if (info.playing) {
        setPlayRow(info.row);
        updatePos(info);
        // Følg sangen når den bytter mønster.
        if (info.pattern !== App.curPattern && info.order !== App.selectedOrder) {
          App.selectedOrder = info.order;
          App.curPattern = info.pattern;
          renderOrders();
          renderGrid();
        }
        var orders = document.querySelectorAll("#orders .order");
        for (var o = 0; o < orders.length; o++) orders[o].classList.toggle("playing", o === info.order && App.playingWhat === "song");
      }
      var vus = document.querySelectorAll("#chanctl .vu");
      for (var i = 0; i < vus.length; i++) {
        var pct = (Math.min(1, (info.vu[i] || 0) * 1.6) * 100).toFixed(0);
        vus[i].style.background = "linear-gradient(to right, var(--ok) " + pct +
          "%, var(--panel-3) " + pct + "%)";
      }
    });

    // Første tegning når app.js allerede har lastet sangen.
    if (App.song) syncSongFields();

    window.PaulaTracker = { renderGrid: renderGrid, renderOrders: renderOrders, selectOrder: selectOrder };
  });
})();
