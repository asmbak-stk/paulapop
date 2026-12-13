// ui-help.js — kontekstuell hjelp med ?-knapper og tilgjengelige popovers.
//
// Alle knapper med data-help="<nøkkel>" åpner en kort, lettlest forklaring rett
// ved kontrollen. Følger WCAG: aria-expanded, Escape lukker og returnerer fokus
// til ?-knappen, og kortet holder seg alltid innenfor skjermen.

(function () {
  "use strict";

  var TOPICS = {
    transport: {
      title: "Avspilling og tempo",
      body: [
        "<b>▶ Sang</b> spiller hele sangformen fra valgt posisjon (snarvei: <kbd>Mellomrom</kbd>).",
        "<b>▶ Mønster</b> looper bare mønsteret du ser nå (<kbd>Enter</kbd>), perfekt når du komponerer.",
        "<b>BPM</b> er grunntempoet (slag i minuttet). <b>Speed</b> er antall ticks per rad — 6 er standard i ProTracker og gir 4 rader per slag."
      ]
    },
    paula: {
      title: "Amiga Paula-lydmotor",
      body: [
        "<b>A500 / A1200:</b> Amiga 500 har et fast analogt RC-lavpassfilter på 4,4 kHz som gir den varme, tette retrolyden. A1200 er mer åpen og skarp i toppen.",
        "<b>LED-filter:</b> Det berømte 3,3 kHz-filteret på Amiga. Når det er på lyser power-LED-en sterkere og lyden blir varm og dempet — akkurat som på maskinen.",
        "<b>Stereo:</b> På ekte Amiga er kanal 1 og 4 hardkoblet til venstre, og 2 og 3 til høyre (100 %). Skru ned til 65–80 % for behagelig lytting i hodetelefoner."
      ]
    },
    orderbar: {
      title: "Sangform (rekkefølge på deler i sangen)",
      body: [
        "Hver boks i sangformen er én <b>posisjon</b> i sangen din (f.eks. #1 Intro → #2 Vers → #3 Refreng). Øverst ser du hvilket mønster som spilles (<code>M01</code>, <code>M02</code> …).",
        "<b>+ Ny del</b> legger til en helt ny, tom del (nytt mønster). <b>Lag variasjon</b> kopierer delen til et nytt, uavhengig mønster du kan endre fritt uten å røre originalen. <b>Gjenta (samme)</b> spiller samme mønster én gang til — endrer du en note, oppdateres begge.",
        "<b>Seksjon</b> setter navnet på den valgte posisjonen. <b>Spiller</b> lar deg bytte hvilket mønster posisjonen skal spille. <b>Dra og slipp</b> boksene med musen (eller bruk <kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd>) for å flytte dem i rekkefølgen."
      ]
    },
    grid: {
      title: "Slik leser du tracker-rutenettet",
      body: [
        "Sangen spilles ovenfra og nedover — 16 rader er én takt, og uthevede linjer markerer hvert fjerde slag.",
        "Hver celle har tre felt: <b>Note</b> (f.eks. <code>C-2</code>), <b>Instrument</b> (<code>01</code>–<code>31</code>) og <b>Effekt</b> (f.eks. <code>047</code> for dur-arpeggio eller <code>C00</code> for å stoppe en tone).",
        "<b>Demp (M)</b> skrur av en kanal. <b>Solo (S)</b> lar deg høre bare den kanalen."
      ]
    },
    gridfoot: {
      title: "Innspilling, oktav og skalalås",
      body: [
        "<b>Oktav:</b> Velger hvilket toneleie tastaturet og pianoet spiller i (Amiga har 3 oktaver: C-1 til B-3).",
        "<b>Steg:</b> Hvor mange rader markøren hopper nedover etter hver note du skriver (0 = stå i ro, 1 = hver rad, 2 = åttedeler).",
        "<b>Skalalås:</b> Flytter automatisk «feil» tangenter til nærmeste tone i sangens toneart — nesten umulig å spille surt!",
        "<b>Redigering av:</b> Lar deg jamme fritt på tastaturet eller pianoet uten å skrive noe i sangen."
      ]
    },
    notepad: {
      title: "Piano på skjermen",
      body: [
        "Klikk eller hold inne tangentene med mus eller finger for å spille med valgt instrument.",
        "Bokstavene på tangentene viser hvilke PC-taster som spiller samme tone (<kbd>Z</kbd>–<kbd>M</kbd> er nedre oktav, <kbd>Q</kbd>–<kbd>I</kbd> er oktaven over).",
        "<b>C00</b> legger inn stopp-kommando (Paula har ikke egen note-av, så volum 0 stopper loopede lyder)."
      ]
    },
    instrument: {
      title: "Instrument-synthen (8-bits samples)",
      body: [
        "Amiga-brikken Paula har ingen innebygd synth — den spiller kun av korte 8-bits samples uten interpolasjon. Her genereres samplene proseduralt.",
        "Det <b>blå feltet</b> i bølgeformen viser loop-området som gjentas så lenge tonen holdes. Uten blått felt spiller lyden én gang (f.eks. trommer).",
        "<b>Last preset</b> lar deg fylle valgt plass med en av de 25 ferdige Amiga-lydene. Bruk prøvelytt-knappene for å høre lyden mens du skrur!"
      ]
    },
    instplay: {
      title: "Volum og finetune",
      body: [
        "<b>Volum (0–64):</b> Paulas ekte 6-bits volumskala. Sett litt lavere volum på akkorder enn på bass og melodi for renere miks.",
        "<b>Finetune (−8 til +7):</b> Finjusterer stemmingen i åttedels halvtoner. Standard er +1 på melodiske lyder for å matche konsertstemming med 64-byte bølger."
      ]
    },
    toolKey: {
      title: "Toneart og akkordrekke",
      body: [
        "Velg grunntone, skala og en pop-akkordrekke. Klikk på akkordmerkene under for å høre hvordan hver akkord låter!",
        "Tonearten brukes både av verktøyene her og av <b>Skalalås</b> i rutenettet."
      ]
    },
    toolChords: {
      title: "Akkorder og bass på én kanal",
      body: [
        "<b>Akkordstøt (0xy):</b> Det klassiske Amiga-trikset! Én stemme veksler lynraskt mellom grunntone, ters og kvint hver tick slik at det høres ut som en hel akkord.",
        "<b>Brutt akkord:</b> Spiller akkordtonene én etter én nedover radene (arpeggio).",
        "<b>Bass:</b> Skriver en basslinje som følger akkordrekken automatisk. Alt kan angres med <kbd>Ctrl</kbd>+<kbd>Z</kbd>."
      ]
    },
    toolDrums: {
      title: "Trommer på én kanal",
      body: [
        "Med bare 4 kanaler på Amiga deler basstromme, skarptromme og hi-hat vanligvis én kanal.",
        "Når to slag faller på samme rad, får basstromme og skarptromme forkjørsrett mens hi-hat viker — akkurat slik Amiga-musikere gjorde det."
      ]
    },
    toolPolish: {
      title: "Finpuss på kanal",
      body: [
        "<b>Groove:</b> Legger effekten <code>EDx</code> på annenhver sekstendel for å gi sving/shuffle (1–2 ticks er diskré, 3 er kraftig sving).",
        "<b>Transponer:</b> Flytter alle toner på valgt kanal opp eller ned i halvtoner (+12 = én oktav opp).",
        "<b>Kopier / Lim inn:</b> Lar deg kopiere en hel kanal til en annen kanal eller et annet mønster."
      ]
    },
    export: {
      title: "Eksport og filformater",
      body: [
        "<b>WAV:</b> Ferdig stereolydfil rendret gjennom nøyaktig samme Amiga Paula-motor som du hører her.",
        "<b>.MOD (ProTracker):</b> En ekte Amiga-modulfil! Kan åpnes i ProTracker på ekte Amiga 500, i emulatorer (WinUAE/FS-UAE) eller i VLC og OpenMPT.",
        "<b>.JSON:</b> Lagrer hele prosjektet inkludert synth-innstillingene dine slik at du kan jobbe videre senere."
      ]
    }
  };

  var popEl = null;
  var activeBtn = null;

  function ensurePopover() {
    if (popEl) return popEl;
    popEl = document.createElement("div");
    popEl.id = "help-popover";
    popEl.className = "help-popover";
    popEl.setAttribute("role", "dialog");
    popEl.setAttribute("aria-modal", "false");
    popEl.hidden = true;
    popEl.innerHTML =
      '<div class="help-pop-head">' +
        '<strong id="help-pop-title"></strong>' +
        '<button type="button" class="help-pop-close" aria-label="Lukk hjelp">×</button>' +
      "</div>" +
      '<div id="help-pop-body" class="help-pop-body"></div>';
    document.body.appendChild(popEl);
    popEl.querySelector(".help-pop-close").addEventListener("click", function () {
      close(true);
    });
    return popEl;
  }

  function position(btn) {
    var pop = ensurePopover();
    var rect = btn.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var margin = 10;

    // Nullstill før måling
    pop.style.left = "0px";
    pop.style.top = "0px";
    var pr = pop.getBoundingClientRect();

    var left = rect.left + rect.width / 2 - pr.width / 2;
    if (left < margin) left = margin;
    if (left + pr.width > vw - margin) left = Math.max(margin, vw - pr.width - margin);

    var top = rect.bottom + 8;
    if (top + pr.height > vh - margin) {
      top = rect.top - pr.height - 8;
      if (top < margin) top = margin;
    }

    pop.style.left = Math.round(left) + "px";
    pop.style.top = Math.round(top) + "px";
  }

  function open(btn) {
    var key = btn.getAttribute("data-help");
    var topic = TOPICS[key];
    if (!topic) return;

    if (activeBtn === btn && popEl && !popEl.hidden) {
      close(false);
      return;
    }
    if (activeBtn) activeBtn.setAttribute("aria-expanded", "false");

    var pop = ensurePopover();
    pop.setAttribute("aria-labelledby", "help-pop-title");
    pop.querySelector("#help-pop-title").textContent = topic.title;
    pop.querySelector("#help-pop-body").innerHTML = topic.body.map(function (p) {
      return "<p>" + p + "</p>";
    }).join("");

    activeBtn = btn;
    btn.setAttribute("aria-expanded", "true");
    pop.hidden = false;
    position(btn);
  }

  function close(restoreFocus) {
    if (!popEl || popEl.hidden) return false;
    popEl.hidden = true;
    var prev = activeBtn;
    if (activeBtn) {
      activeBtn.setAttribute("aria-expanded", "false");
      activeBtn = null;
    }
    if (restoreFocus && prev && prev.focus) prev.focus();
    return true;
  }

  function helpBtnHtml(key, label) {
    return '<button type="button" class="help-btn" data-help="' + key +
      '" aria-expanded="false" aria-haspopup="dialog" aria-label="Hjelp om ' + label +
      '" title="Klikk for forklaring: ' + label + '">?</button>';
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest(".help-btn[data-help]");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      open(btn);
      return;
    }
    if (popEl && !popEl.hidden && !popEl.contains(e.target)) {
      close(false);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && popEl && !popEl.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  }, true);

  window.addEventListener("resize", function () {
    if (activeBtn && popEl && !popEl.hidden) position(activeBtn);
  });

  window.PaulaHelp = {
    open: open,
    close: close,
    isOpen: function () { return !!(popEl && !popEl.hidden); },
    btn: helpBtnHtml
  };
})();
