# CLAUDE.md — arbeidsnotater for PaulaPop

PaulaPop er en Amiga 500-synth og tracker: en emulering av lydbrikken Paula, med
prosedyrale 8-bits instrumenter, tracker-rutenett, popverktøy og eksport til
WAV og ProTracker-modul (`.MOD`).

## Kjøring og testing

- **Appen:** åpne `index.html` i en nettleser. Ingen bygging, ingen server,
  ingen avhengigheter. (Vil du ha en server likevel: `npx http-server -p 8080 .`)
- **Testene:** `node test/selftest.js` — 56 tester, ingen avhengigheter.
  **Kjør dem før og etter enhver endring i lyd, instrumenter eller datamodell.**
  De måler på selve lyden, ikke bare på API-et, og har allerede fanget opp
  klipping, feilstemte akkorder og en navnefeil på oktavene.
- **Lytting:** `node test/render-wav.js ut.wav` rendrer demolåten uten nettleser.

## Konvensjoner

- Vanilla JavaScript. Ingen rammeverk, ingen byggesteg, ingen `node_modules`.
- Hver fil er en IIFE som legger igjen ett globalt objekt: `window.PaulaSong`,
  `window.PaulaInstruments`, `window.PaulaEngine`, `window.App`, …
- Norsk i grensesnitt, kommentarer og commit-meldinger. Engelske
  identifikatorer der begrepet er engelsk (`loopStart`, `finetune`).
- Kommentarer forklarer *hvorfor*, særlig der koden bøyer seg etter maskinvaren.

## Fellen du må kjenne til

`paula-dsp.js` inneholder hele DSP-kjernen som en **`String.raw`-literal**.
Den kan derfor ikke inneholde backtick eller dollar-krøllparentes.

Grunnen: avspilleren må kjøre i en `AudioWorklet` for tick-nøyaktige effekter,
men `addModule()` kan ikke laste en vanlig fil fra `file://`. Strengen lastes
som en **data-URL** — Chrome nekter blob-URL fra `file://`, men slipper gjennom
data-URL. Samme streng kjøres også på hovedtråden (offline-render) og i Node
(testene), så alle tre stedene oppfører seg likt.

## Invarianter — ikke endre uten å vite hva du gjør

| | |
|---|---|
| Periodetabellen | ProTrackers egen, C-1 (856) til B-3 (113). Finnes bare ett sted, i DSP-strengen; `window.PAULA_PERIODS` hentes ut derfra |
| 64 byte per sykel | All stemming henger på dette. Endrer du det, må finetune-standarden endres tilsvarende |
| Referanserate | `BASE_RATE` = 3546895/428 ≈ 8287 Hz, altså periode 428, som ProTracker kaller **C-2**. Trommer og faste lyder regnes i denne raten |
| Masternivå 0,75 | 1,0 er teoretisk maks for fire kanaler. Målinger viste klipping over 0,75 |
| Volum 0–64 | Paulas seks bits. Ikke gjør det finere |
| `.MOD`-offsets | 1084-byte header, 1024 byte per mønster, lengder i **ord**, big-endian |
| Ingen interpolasjon | Zero-order-hold er poenget. Aliasingen *er* lyden |

## Hvor ting hører hjemme

| Fil | Rolle |
|---|---|
| `paula-dsp.js` | Mikser, filterkjede og ProTracker-avspiller (kildestreng) |
| `engine.js` | AudioWorklet, meldinger, offline-render (synkront og i Web Worker), WAV |
| `instruments.js` | De prosedyrale generatorene |
| `song.js` | Datamodell for mønstre og sangform + popverktøyene |
| `mod-export.js` | `.MOD`-skriver |
| `app.js` | Navet: sang, instrumenter, motor. UI-filene snakker bare med App |
| `ui-tracker.js` | Rutenett, tastatur, sangform, transport |
| `ui-instrument.js` | Instrumentliste, editor, bølgetegning |
| `ui-tools.js` | Popverktøy, hjelpepanel, eksport |
| `data/presets.js` | Instrumentpalett |
| `data/song-demo.js` | Demolåten «Nattbuss» |

Ny instrumenttype = én ny generator i `instruments.js`. Nytt popverktøy = én ny
funksjon i `song.js` som skriver i mønsteret, pluss en knapp i `ui-tools.js`.

## Tilgjengelighet og brukervennlighet

- Rutenettet er ett fokuserbart element med `role="grid"` og
  `aria-activedescendant`; hver celle har `aria-label` med note, instrument og
  effekt. Sangform og instrumentliste er `<button role="option">` i en listbox
  med piltaster. Fanene følger WAI-ARIA tabs (piltaster, `aria-selected`).
- All tilbakemelding går gjennom `App.status(msg, isError)` — en `role="status"`-
  linje nederst. Bruk den i stedet for `alert`/`console.log`.
- Kontrast: fylte flater med hvit tekst bruker `--accent-bg`, ikke `--accent`.
  `--muted` og `--dim` er valgt for ≥ 4,5:1 / ≥ 3:1. Fokus er `--focus` (gul).
- Tab forlater alltid rutenettet (ingen tastaturfelle); kanalbytte er Ctrl+←/→.
  Klikkmål er minst 24 px (avmerkingsbokser sitter i label med min-height 24 px). Brukerinnstillinger (LED, stereo, volum, oktav, steg,
  notetastatur) lagres i `localStorage` under `paulapop-prefs`.
- Nettlesertest: se `test/README-browser.md` (Playwright-røyktest, ingen npm-avhengighet i repoet).

## Ting som bevisst ikke er gjort

- **Ingen `.MOD`-import.** Eksporten er verifisert mot formatet byte for byte,
  men modulen er aldri spilt av i en tredjeparts spiller — det fantes ingen
  tilgjengelig der prosjektet ble laget. Har du en Amiga eller en emulator:
  prøv en eksportert fil, det er den egentlige prøven.
- **Ingen klipp/lim av vilkårlige blokker** i rutenettet — bare hele kanaler
  (Popverktøy → Finpuss). Angre/gjør om finnes (Ctrl+Z/Y): `App.snapshot()`
  kopierer hele mønsteret før hver endring, så alt som skriver i et mønster
  **må** kalle `App.snapshot(label)` først.
- **Ingen sample-import.** Alle lyder er prosedyrale.
