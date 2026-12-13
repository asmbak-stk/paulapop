// ui-tracker.js — mønsterrutenettet, tastaturet, piano, sangform, transport og oscilloskop.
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
  var heldKey = null;

  // Tastaturet som piano, slik trackerne har gjort det siden 80-tallet:
  // nederste rad er én oktav, tallrekken/QWERTY er oktaven over.
  var LOWER = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ",": 12 };
  var UPPER = { q: 0, "2": 1, w: 2, "3": 3, e: 4, r: 5, "5": 6, t: 7, "6": 8, y: 9, "7": 10, u: 11, i: 12 };

  var HEX = "0123456789abcdef";
  var DEC = "0123456789";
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
    var tag = $("#cur-pat-tag");
    if (tag) tag.textContent = "M" + pad2(App.curPattern + 1);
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
    if (top < view) gridEl.scrollTop = Math.max(0, top - h * 2);
    else if (top + h > view + height - height * 0.3) gridEl.scrollTop = Math.max(0, top - height * 0.55);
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

  function writeNote(semi, upper, hold) {
    var oct = App.octave + (upper ? 1 : 0);
    var note = S.clampNote(oct * 12 + semi);
    if (App.scaleLock) note = S.snapToScale(note, App.song.key, App.song.scale);

    App.jam(note, App.selectedInst, hold ? { hold: true } : { durationMs: 420 });
    flashPianoKey(semi, upper);
    if (!App.editMode) return;

    var pat = App.pattern();
    App.snapshot("note " + S.noteName(note));
    S.setCell(pat, App.cursor.row, App.cursor.ch, {
      note: note, inst: App.selectedInst + 1
    });
    renderRow(App.cursor.row);
    App.changed(false);
    advance();
  }

  function advance() {
    if (App.step > 0) moveCursor(App.step, 0, 0);
  }

  function typeDigit(k) {
    if (!App.editMode) return;
    var pat = App.pattern();
    if (App.cursor.field === 0) return;
    var c = S.getCell(pat, App.cursor.row, App.cursor.ch);

    if (App.cursor.field === 1) {
      // Instrumentkolonnen vises og skrives i desimal (01–31).
      var d = DEC.indexOf(k);
      if (d < 0) return;
      App.snapshot("skrev i " + FIELD_NAMES[1] + "kolonnen");
      var v = (c.inst % 10) * 10 + d;
      if (v > 31) v = d;
      S.setCell(pat, App.cursor.row, App.cursor.ch, { inst: v });
      if (v >= 1 && v <= App.song.instruments.length) {
        App.selectedInst = v - 1;
        App.emit("instruments");
      }
    } else if (App.cursor.field === 2) {
      var h = HEX.indexOf(k);
      if (h < 0) return;
      App.snapshot("skrev i " + FIELD_NAMES[2] + "kolonnen");
      var cur = ((c.fx & 15) << 8) | (c.param & 0xFF);
      var nv = ((cur << 4) | h) & 0xFFF;
      S.setCell(pat, App.cursor.row, App.cursor.ch, { fx: (nv >> 8) & 15, param: nv & 0xFF });
    }
    renderRow(App.cursor.row);
    App.changed(false);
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
    App.changed(false);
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
    App.changed(false);
    advance();
  }

  function isTyping(el) {
    var t = el.tagName;
    if (t === "TEXTAREA" || t === "SELECT" || el.isContentEditable) return true;
    if (t === "INPUT") {
      var typ = (el.type || "text").toLowerCase();
      return typ !== "range" && typ !== "checkbox" && typ !== "button";
    }
    return false;
  }

  function onKey(e) {
    var target = e.target;
    if (isTyping(target)) {
      if (e.key === "Escape" || (e.key === "Enter" && target.tagName === "INPUT")) {
        e.preventDefault();
        target.blur();
        gridEl.focus({ preventScroll: true });
      }
      return;
    }
    if (!$("#startup").hidden) return;
    if ($("#confirm-modal") && !$("#confirm-modal").hidden) return;

    var mod = e.ctrlKey || e.metaKey;

    if (mod && !e.altKey) {
      var mk = e.key.toLowerCase();
      if (mk === "z" && !e.shiftKey) { e.preventDefault(); App.undo(); return; }
      if (mk === "y" || (mk === "z" && e.shiftKey)) { e.preventDefault(); App.redo(); return; }
      if (mk === "s") { e.preventDefault(); var b = $("#save-json"); if (b) b.click(); return; }
      if (target === gridEl && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault(); moveCursor(0, 0, e.key === "ArrowRight" ? 1 : -1); return;
      }
      return;
    }

    if (e.key === "Escape") { e.preventDefault(); App.stop(); App.jamStop(); gridEl.focus(); return; }

    // Mellomrom starter og stopper avspillingen overalt i studioet (unntatt
    // tekstfelt, avkrysningsbokser, hjelpeknapper og sammenleggbare overskrifter).
    var keepSpace = target.tagName === "SUMMARY" ||
      (target.tagName === "INPUT" && (target.type || "").toLowerCase() === "checkbox") ||
      (target.classList && target.classList.contains("help-btn"));
    if (e.key === " " && !keepSpace) {
      e.preventDefault();
      if (!e.repeat) App.toggle();
      return;
    }

    var onButton = target.tagName === "BUTTON" || target.tagName === "SUMMARY" || target.tagName === "A" || target.tagName === "INPUT";
    if (e.key === "Enter" && !onButton) { e.preventDefault(); if (!e.repeat) App.playPattern(); return; }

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
      case "=": case "|": case "§": e.preventDefault(); insertStop(); return;
    }

    if (e.altKey) return;

    var k = e.key.toLowerCase();

    if (App.cursor.field > 0 && HEX.indexOf(k) >= 0) {
      e.preventDefault();
      typeDigit(k);
      return;
    }

    if (App.cursor.field === 0 && (LOWER[k] !== undefined || UPPER[k] !== undefined)) {
      e.preventDefault();
      if (e.repeat) return;
      heldKey = k;
      var isUp = UPPER[k] !== undefined && LOWER[k] === undefined;
      writeNote(isUp ? UPPER[k] : LOWER[k], isUp, !App.editMode);
    }
  }

  function onKeyUp(e) {
    if (!heldKey) return;
    if (e.key.toLowerCase() === heldKey) {
      heldKey = null;
      if (!App.editMode) App.jamStop();
      clearPianoHighlights();
    }
  }

  // ---------------------------------------------------------------------
  // Interaktivt piano på skjermen
  // ---------------------------------------------------------------------

  var WHITE_KEYS = [
    { semi: 0, name: "C", hint: "Z", sharp: { semi: 1, name: "C#", hint: "S" } },
    { semi: 2, name: "D", hint: "X", sharp: { semi: 3, name: "D#", hint: "D" } },
    { semi: 4, name: "E", hint: "C", sharp: null },
    { semi: 5, name: "F", hint: "V", sharp: { semi: 6, name: "F#", hint: "G" } },
    { semi: 7, name: "G", hint: "B", sharp: { semi: 8, name: "G#", hint: "H" } },
    { semi: 9, name: "A", hint: "N", sharp: { semi: 10, name: "A#", hint: "J" } },
    { semi: 11, name: "B", hint: "M", sharp: null },
    { semi: 12, name: "C+", hint: ",", sharp: null }
  ];

  function flashPianoKey(semi, upper) {
    var s = upper ? (semi === 0 ? 12 : -1) : semi;
    if (s < 0 || s > 12) return;
    var k = $('#notepad .key[data-semi="' + s + '"]');
    if (!k) return;
    k.classList.add("active");
    clearTimeout(k._t);
    k._t = setTimeout(function () { k.classList.remove("active"); }, 220);
  }

  function clearPianoHighlights() {
    document.querySelectorAll("#notepad .key.active").forEach(function (k) { k.classList.remove("active"); });
  }

  function renderNotepad() {
    var el = $("#notepad");
    var keysHtml = '<div class="piano-keys">';
    WHITE_KEYS.forEach(function (wk) {
      keysHtml += '<div class="piano-white-wrap">';
      keysHtml += '<button type="button" class="key white" data-semi="' + wk.semi +
        '" aria-label="' + wk.name + (wk.semi === 12 ? " (oktaven over)" : "") + ', tast ' + wk.hint + '">' +
        '<span>' + wk.name + '</span><small>' + wk.hint + '</small></button>';
      if (wk.sharp) {
        keysHtml += '<button type="button" class="key black" data-semi="' + wk.sharp.semi +
          '" aria-label="' + wk.sharp.name + ', tast ' + wk.sharp.hint + '">' +
          '<span>' + wk.sharp.name + '</span><small>' + wk.sharp.hint + '</small></button>';
      }
      keysHtml += "</div>";
    });
    keysHtml += "</div>";

    var sideHtml = '<div class="piano-side">' +
      '<div class="piano-side-row">' +
        '<button type="button" class="key util" data-action="oct-down" aria-label="Oktav ned" title="Én oktav ned">− Okt</button>' +
        '<button type="button" class="key util" data-action="oct-up" aria-label="Oktav opp" title="Én oktav opp">+ Okt</button>' +
        window.PaulaHelp.btn("notepad", "piano på skjermen") +
      "</div>" +
      '<div class="piano-side-row">' +
        '<button type="button" class="key util stop" data-action="stop" aria-label="Sett inn stopp (C00), tast =" title="Stopp loopet tone (C00)">C00</button>' +
        '<button type="button" class="key util" data-action="clear" aria-label="Slett, tast Delete" title="Slett celle (Delete)">Slett</button>' +
      "</div>" +
    "</div>";

    el.innerHTML = keysHtml + sideHtml;

    var pointerActive = false;

    function handleKeyTrigger(b, isPointer) {
      if (b.dataset.action === "stop") { insertStop(); return; }
      if (b.dataset.action === "clear") { clearAtCursor(); return; }
      if (b.dataset.action === "oct-down") { setOctave(App.octave - 1); return; }
      if (b.dataset.action === "oct-up") { setOctave(App.octave + 1); return; }
      if (b.dataset.semi !== undefined) {
        b.classList.add("active");
        writeNote(+b.dataset.semi, false, isPointer);
      }
    }

    el.addEventListener("pointerdown", function (e) {
      var b = e.target.closest("button.key");
      if (!b) return;
      pointerActive = true;
      handleKeyTrigger(b, true);
    });
    function releasePiano() {
      if (!pointerActive) return;
      pointerActive = false;
      clearPianoHighlights();
      App.jamStop();
    }
    el.addEventListener("pointerup", releasePiano);
    el.addEventListener("pointercancel", releasePiano);
    el.addEventListener("pointerleave", releasePiano);

    // Tastaturaktivering (Enter/Mellomrom) på pianoknappene
    el.addEventListener("click", function (e) {
      if (e.detail !== 0) return; // museklikk håndteres av pointerdown
      var b = e.target.closest("button.key");
      if (b) handleKeyTrigger(b, false);
    });
  }

  function setOctave(v) {
    var next = Math.max(0, Math.min(2, v));
    App.octave = next;
    App.prefs.octave = next;
    App.savePrefs();
    var oct = $("#octave");
    if (oct) oct.value = String(next);
    App.status("Oktav " + (next + 1) + " valgt.");
  }

  function setNotepad(on) {
    $("#notepad").hidden = !on;
    $("#btn-notepad").setAttribute("aria-pressed", on ? "true" : "false");
    App.prefs.notepad = on;
    App.savePrefs();
  }

  // ---------------------------------------------------------------------
  // Sanntids-oscilloskop
  // ---------------------------------------------------------------------

  function drawScope(samples) {
    var cnv = $("#scope");
    if (!cnv) return;
    var ctx = cnv.getContext("2d");
    var w = cnv.width, h = cnv.height, mid = h / 2;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(91, 224, 130, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();

    if (!samples || !samples.length) return;
    ctx.strokeStyle = App.playing ? "#5be082" : "#ff9f43";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    var step = w / (samples.length - 1);
    for (var i = 0; i < samples.length; i++) {
      var x = i * step;
      var y = mid - Math.max(-1, Math.min(1, samples[i] * 1.35)) * (mid - 2);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // ---------------------------------------------------------------------
  // Sangform
  // ---------------------------------------------------------------------

  function renderOrders() {
    var wrap = $("#orders");
    wrap.innerHTML = App.song.orders.map(function (o, i) {
      var sel = i === App.selectedOrder;
      var patName = App.song.patterns[o.pat] && App.song.patterns[o.pat].name;
      return '<button class="order' + (sel ? " sel" : "") + '" draggable="true" role="option" aria-selected="' + sel +
        '" data-i="' + i + '" tabindex="' + (sel ? 0 : -1) +
        '" aria-label="Posisjon ' + (i + 1) + ", mønster " + (o.pat + 1) +
        (o.label ? ", " + esc(o.label) : "") + '" title="Dra for å flytte · Posisjon ' + (i + 1) + " · M" + pad2(o.pat + 1) +
        (patName ? " (" + esc(patName) + ")" : "") + '">' +
        '<b><em class="ord-idx">#' + (i + 1) + "</em>M" + pad2(o.pat + 1) + "</b><span>" +
        (o.label ? esc(o.label) : "&nbsp;") + "</span></button>";
    }).join("");

    var sel = $("#order-pat");
    sel.innerHTML = App.song.patterns.map(function (p, i) {
      return '<option value="' + i + '">M' + pad2(i + 1) + (p.name ? " · " + esc(p.name) : "") + "</option>";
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
      var ord = App.playingWhat === "pattern" ? App.selectedOrder : info.order;
      $("#pos").textContent = pad2(ord + 1) + " / " + total + " · r" + pad2(info.row);
    } else {
      $("#pos").textContent = pad2(App.selectedOrder + 1) + " / " + total;
    }
  }

  function updateActiveInstChip() {
    var chip = $("#active-inst-chip");
    if (!chip || !App.song) return;
    var spec = App.song.instruments[App.selectedInst];
    if (!spec) { chip.textContent = "Ingen lyd"; return; }
    chip.innerHTML = '<span class="chip-num">' + pad2(App.selectedInst + 1) + "</span> " + esc(spec.name);
  }

  function syncAudioOptsUI() {
    var led = $("#btn-led");
    if (led) led.setAttribute("aria-pressed", App.prefs.led ? "true" : "false");
    var isA1200 = App.prefs.model === "a1200";
    var a500 = $("#btn-a500"), a1200 = $("#btn-a1200");
    if (a500 && a1200) {
      a500.classList.toggle("on", !isA1200);
      a500.setAttribute("aria-pressed", !isA1200 ? "true" : "false");
      a1200.classList.toggle("on", isA1200);
      a1200.setAttribute("aria-pressed", isA1200 ? "true" : "false");
    }
  }

  function syncChannelsUI() {
    for (var ch = 0; ch < 4; ch++) {
      var mBtn = $('#chanctl .mute[data-ch="' + ch + '"]');
      var sBtn = $('#chanctl .solo[data-ch="' + ch + '"]');
      var head = $('#chanhead .ch[data-ch="' + ch + '"]');
      if (mBtn) mBtn.setAttribute("aria-pressed", App.muted[ch] ? "true" : "false");
      if (sBtn) sBtn.setAttribute("aria-pressed", App.solo[ch] ? "true" : "false");
      if (head) head.classList.toggle("muted", App.isChannelMuted(ch));
    }
  }

  // ---------------------------------------------------------------------
  // Kobling
  // ---------------------------------------------------------------------

  function bindHeader() {
    $("#btn-play").addEventListener("click", function () {
      if (App.playing && App.playingWhat === "song") App.stop(); else App.play();
    });
    $("#btn-playpat").addEventListener("click", function () {
      if (App.playing && App.playingWhat === "pattern") App.stop(); else App.playPattern();
    });
    $("#btn-stop").addEventListener("click", function () { App.stop(); App.jamStop(); });

    $("#songtitle").addEventListener("input", function () {
      App.song.title = this.value; App.save();
    });
    $("#bpm").addEventListener("change", function () {
      App.song.bpm = Math.max(32, Math.min(255, +this.value || 125));
      this.value = App.song.bpm;
      if (App.audioReady) window.PaulaEngine.send("setSpeed", [0, App.song.bpm]);
      App.changed(false);
    });
    $("#speed").addEventListener("change", function () {
      App.song.speed = Math.max(1, Math.min(31, +this.value || 6));
      this.value = App.song.speed;
      if (App.audioReady) window.PaulaEngine.send("setSpeed", [App.song.speed, 0]);
      App.changed(false);
    });

    $("#btn-a500").addEventListener("click", function () {
      App.setModel("a500");
      App.status("Amiga 500-filter (4,4 kHz varm RC-utgang).");
    });
    $("#btn-a1200").addEventListener("click", function () {
      App.setModel("a1200");
      App.status("Amiga 1200-utgang (åpen og lysere diskant).");
    });

    $("#btn-led").addEventListener("click", function () {
      var on = !App.prefs.led;
      App.setLed(on);
      App.status(on ? "LED-filter på (3,3 kHz varm lavpass)." : "LED-filter av.");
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
      b.addEventListener("click", function () { App.toggleMute(+b.dataset.ch); });
    });
    document.querySelectorAll("#chanctl .solo").forEach(function (b) {
      b.addEventListener("click", function () { App.toggleSolo(+b.dataset.ch); });
    });

    syncAudioOptsUI();
    syncChannelsUI();
  }

  function bindGridFoot() {
    $("#active-inst-chip").addEventListener("click", function () {
      if (window.PaulaTabs) window.PaulaTabs.show("inst");
    });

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
      App.status(this.checked ? "Redigering på." : "Redigering av: tastaturet og pianoet bare spiller, ingenting skrives.");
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
    var dragFrom = -1;

    function moveOrder(fromIdx, toIdx) {
      var arr = App.song.orders;
      if (fromIdx < 0 || fromIdx >= arr.length) return;
      if (toIdx < 0) toIdx = 0;
      if (toIdx >= arr.length) toIdx = arr.length - 1;
      if (fromIdx === toIdx) return;
      var item = arr.splice(fromIdx, 1)[0];
      arr.splice(toIdx, 0, item);
      selectOrder(toIdx, true);
      App.changed(true);
      App.status("Flyttet «" + (item.label || ("M" + pad2(item.pat + 1))) + "» til posisjon #" + (toIdx + 1) + ".");
    }

    function clearDropHints() {
      ordersEl.querySelectorAll(".drop-before, .drop-after, .dragging").forEach(function (el) {
        el.classList.remove("drop-before", "drop-after", "dragging");
      });
    }

    ordersEl.addEventListener("click", function (e) {
      var el = e.target.closest(".order");
      if (el) selectOrder(+el.dataset.i);
    });
    ordersEl.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      var n = App.song.orders.length;
      if (e.altKey) {
        moveOrder(App.selectedOrder, App.selectedOrder + d);
        return;
      }
      selectOrder((App.selectedOrder + d + n) % n);
    });

    // Dra og slipp for å endre rekkefølgen i sangformen med musen
    ordersEl.addEventListener("dragstart", function (e) {
      var el = e.target.closest(".order");
      if (!el) return;
      dragFrom = +el.dataset.i;
      el.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(dragFrom));
      }
    });
    ordersEl.addEventListener("dragover", function (e) {
      if (dragFrom < 0) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      var target = e.target.closest(".order");
      ordersEl.querySelectorAll(".drop-before, .drop-after").forEach(function (x) {
        x.classList.remove("drop-before", "drop-after");
      });
      if (!target || +target.dataset.i === dragFrom) return;
      var r = target.getBoundingClientRect();
      var after = (e.clientX - r.left) > r.width / 2;
      target.classList.add(after ? "drop-after" : "drop-before");
    });
    ordersEl.addEventListener("dragleave", function (e) {
      if (!ordersEl.contains(e.relatedTarget)) {
        ordersEl.querySelectorAll(".drop-before, .drop-after").forEach(function (x) {
          x.classList.remove("drop-before", "drop-after");
        });
      }
    });
    ordersEl.addEventListener("drop", function (e) {
      if (dragFrom < 0) return;
      e.preventDefault();
      var from = dragFrom;
      dragFrom = -1;
      var target = e.target.closest(".order");
      clearDropHints();
      if (!target) return;
      var to = +target.dataset.i;
      var r = target.getBoundingClientRect();
      var after = (e.clientX - r.left) > r.width / 2;
      var dest = after ? to + 1 : to;
      if (from < dest) dest--;
      moveOrder(from, dest);
    });
    ordersEl.addEventListener("dragend", function () {
      dragFrom = -1;
      clearDropHints();
    });

    $("#order-add").addEventListener("click", function () {
      if (App.song.orders.length >= 128) { App.status("Modulformatet har plass til 128 posisjoner.", true); return; }
      var o = App.song.orders[App.selectedOrder];
      App.song.orders.splice(App.selectedOrder + 1, 0, { pat: o ? o.pat : 0, label: o ? o.label : "" });
      selectOrder(App.selectedOrder + 1);
      App.changed(true);
      App.status("Gjentok M" + pad2((o ? o.pat : 0) + 1) + " på posisjon #" + (App.selectedOrder + 1) + " (koblet til samme mønster).");
    });
    $("#order-del").addEventListener("click", function () {
      if (App.song.orders.length <= 1) return;
      App.song.orders.splice(App.selectedOrder, 1);
      selectOrder(Math.min(App.selectedOrder, App.song.orders.length - 1));
      App.changed(true);
      App.status("Fjernet posisjonen. Mønsteret finnes fortsatt i listen «Spiller».");
    });
    $("#order-pat").addEventListener("change", function () {
      var ord = App.song.orders[App.selectedOrder];
      var oldPat = App.song.patterns[ord.pat];
      var newPatIdx = +this.value;
      var newPat = App.song.patterns[newPatIdx];
      // Oppdater seksjonsnavnet hvis det fulgte det gamle mønsterets navn (eller var tomt),
      // så det ikke virker som det nye mønsteret har feil navn.
      if (!ord.label || (oldPat && ord.label === oldPat.name)) {
        if (newPat && newPat.name) ord.label = newPat.name;
      }
      ord.pat = newPatIdx;
      selectOrder(App.selectedOrder);
      App.changed(true);
    });
    $("#order-label").addEventListener("input", function () {
      var ord = App.song.orders[App.selectedOrder];
      var val = this.value;
      ord.label = val;
      var b = $("#orders .order.sel span");
      if (b) b.textContent = val || "\u00a0";
      // Hvis bare denne posisjonen bruker mønsteret (eller det har standardnavnet),
      // oppdater mønsternavnet også så «Spiller»-listen stemmer overens.
      var pat = App.song.patterns[ord.pat];
      if (pat) {
        var uses = App.song.orders.filter(function (x) { return x.pat === ord.pat; }).length;
        if (uses <= 1 || /^Mønster \d+$/.test(pat.name || "")) {
          pat.name = val || ("Mønster " + (ord.pat + 1));
          var opt = $('#order-pat option[value="' + ord.pat + '"]');
          if (opt) opt.textContent = "M" + pad2(ord.pat + 1) + " · " + pat.name;
        }
      }
      App.save();
    });
    $("#pat-new").addEventListener("click", function () {
      if (App.song.patterns.length >= 128) { App.status("Modulformatet har plass til 128 mønstre.", true); return; }
      if (App.song.orders.length >= 128) { App.status("Modulformatet har plass til 128 posisjoner.", true); return; }
      var num = App.song.patterns.length + 1;
      var lbl = "Del " + num;
      App.song.patterns.push(S.newPattern(64, lbl));
      var newPat = App.song.patterns.length - 1;
      App.song.orders.splice(App.selectedOrder + 1, 0, { pat: newPat, label: lbl });
      selectOrder(App.selectedOrder + 1);
      App.changed(true);
      App.status("La til ny, tom del (M" + pad2(num) + ") på posisjon #" + (App.selectedOrder + 1) + ".");
    });
    $("#pat-clone").addEventListener("click", function () {
      if (App.song.patterns.length >= 128) { App.status("Modulformatet har plass til 128 mønstre.", true); return; }
      if (App.song.orders.length >= 128) { App.status("Modulformatet har plass til 128 posisjoner.", true); return; }
      var curOrd = App.song.orders[App.selectedOrder];
      var baseName = (curOrd && curOrd.label) ? curOrd.label.replace(/\s*\(\d+\)$/, "") : ("Del " + (App.song.patterns.length + 1));
      var lbl = (baseName + " (2)").slice(0, 16);
      var copy = S.clonePattern(App.pattern(), lbl);
      App.song.patterns.push(copy);
      var newPat = App.song.patterns.length - 1;
      App.song.orders.splice(App.selectedOrder + 1, 0, { pat: newPat, label: lbl });
      selectOrder(App.selectedOrder + 1, true);
      App.changed(true);
      App.status("Laget uavhengig variasjon (M" + pad2(App.song.patterns.length) + ") på posisjon #" + (App.selectedOrder + 1) + ".");
    });
  }

  function syncSongFields() {
    $("#songtitle").value = App.song.title;
    $("#bpm").value = App.song.bpm;
    $("#speed").value = App.song.speed;
    renderOrders();
    renderGrid();
    updateActiveInstChip();
  }

  document.addEventListener("DOMContentLoaded", function () {
    gridEl = $("#grid");

    bindHeader();
    bindGridFoot();
    bindOrders();
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
    drawScope(null);

    App.on("song", syncSongFields);
    App.on("orders", renderOrders);
    App.on("rebuild", renderGrid);
    App.on("instruments", updateActiveInstChip);
    App.on("inst", updateActiveInstChip);
    App.on("audioOpts", syncAudioOptsUI);
    App.on("channels", syncChannelsUI);

    App.on("saved", function () {
      var el = $("#save-state");
      if (!el) return;
      el.textContent = "Lagret";
      el.classList.add("pulse");
      clearTimeout(el._t);
      el._t = setTimeout(function () { el.classList.remove("pulse"); }, 900);
    });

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
        if (App.playingWhat === "song") {
          if (info.pattern !== App.curPattern) {
            App.selectedOrder = info.order;
            App.curPattern = info.pattern;
            renderOrders();
            renderGrid();
          } else if (info.order !== App.selectedOrder) {
            App.selectedOrder = info.order;
            var orders0 = document.querySelectorAll("#orders .order");
            for (var k = 0; k < orders0.length; k++) {
              orders0[k].classList.toggle("sel", k === info.order);
            }
          }
        }
        setPlayRow(info.row);
        updatePos(info);
        var orders = document.querySelectorAll("#orders .order");
        for (var o = 0; o < orders.length; o++) {
          orders[o].classList.toggle("playing", o === info.order && App.playingWhat === "song");
        }
      }
      var vus = document.querySelectorAll("#chanctl .vu");
      for (var i = 0; i < vus.length; i++) {
        var pct = Math.min(100, (info.vu[i] || 0) * 155);
        vus[i].style.width = pct.toFixed(0) + "%";
      }
      if (info.scope) drawScope(info.scope);
    });

    if (App.song) syncSongFields();

    window.PaulaTracker = { renderGrid: renderGrid, renderOrders: renderOrders, selectOrder: selectOrder };
  });
})();
