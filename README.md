# PaulaPop

En synth og tracker som etterligner lyden fra Amiga 500-spill, laget for å
komponere popmusikk. Statisk side, ingen byggverktøy, ingen server, ingen
avhengigheter. Laget med [Claude Code](https://claude.ai/code).

Amiga-lyden kommer ikke fra en synth i vanlig forstand. Lydbrikken **Paula**
spiller av fire kanaler med 8-bits samples — uten interpolasjon, med hardkoblet
venstre/høyre-panorering og et analogt lavpassfilter på utgangen. Knasingen,
aliasingen og den brede stereoen *er* begrensningene. PaulaPop emulerer brikken
presist og genererer samplene proseduralt, i stedet for å pynte på en vanlig
oscillatorsynth.

## Hva den gjør

- **Paula-emulering** — fire kanaler, 8-bits samples spilt av med
  zero-order-hold, volum 0–64, maskinvarens panorering og A500-filterkjeden
- **16 prosedyrale generatorer** — puls, sagtann, PWM, stablet sagtann,
  Karplus-Strong, 2-operators FM, formant/kor, orkesterslag og trommer, med
  25 ferdige presets
- **Tracker-rutenett** med ekte ProTracker-idiom: fire kanaler, 64 rader,
  celler som `C-3 05 A08`, og hele effektsettet
- **Popverktøy** — akkordrekker, brutt akkord, bass, trommemønstre, groove,
  toneart og skalalås. Verktøyene skriver inn i rutenettet, så alt kan
  redigeres for hånd etterpå
- **Sangform** med navngitte seksjoner (intro, vers, refreng, bro)
- **Angre/gjør om** (Ctrl+Z / Ctrl+Y), kopier og lim inn hele kanaler
- **Tilgjengelig**: alt kan gjøres med tastatur, skjermleser får note, instrument og
  effekt lest opp per celle, og et notetastatur på skjermen dekker mus og berøring
- **Eksport** til WAV, til `.MOD` som kan spilles i ProTracker eller en
  emulator, og til JSON

## Kjør lokalt

Åpne `index.html` i en nettleser. Ingenting skal installeres, og siden fungerer
også uten nettilgang.

Vil du heller kjøre den over en webserver:

```
npx http-server -p 8080 .
```

Demolåten **«Nattbuss»** lastes automatisk første gang. Sangen du jobber med
lagres i nettleseren underveis.

## Kom i gang

1. Trykk **Start lyden** (nettlesere krever et klikk før lyd)
2. **Mellomrom** spiller sangen, **Enter** spiller mønsteret du står i
3. Velg **Popverktøy**, sett toneart, velg en akkordrekke og trykk
   *Skriv akkordstøt* — akkordene havner i rutenettet
4. Skriv bass og trommer på hver sin kanal
5. Skriv melodien for hånd: `Z S X D C…` er noter i valgt oktav,
   `Q 2 W 3 E…` er oktaven over
6. **Fil → Last ned .MOD** når du er fornøyd

Hele tastaturet og hele effektsettet er dokumentert i **Hjelp**-fanen inne i
appen.

## Fire kanaler

Skal du ha bass, trommer, akkorder og melodi, er det én kanal på hver. Triksene
Amiga-musikerne brukte er bygget inn i verktøyene:

- **Akkorder på én kanal:** arpeggio-effekten `0xy` bytter tonehøyde hver tick,
  slik at én stemme høres ut som en treklang. `047` er dur, `037` moll.
- **Trommer deler kanal:** samplene holdes korte, og hi-hat viker der
  basstromme eller skarptromme allerede ligger.
- **Ingen note-av:** `C00` setter volumet til null. Det er slik en loopet tone
  stoppes — her som i ProTracker.

## Arkitektur

| Fil | Rolle |
|---|---|
| `paula-dsp.js` | Hele lyd- og avspillerkjernen, som kildestreng |
| `engine.js` | AudioWorklet-oppstart, meldinger, offline-render, WAV |
| `instruments.js` | De prosedyrale 8-bits generatorene — selve synthen |
| `song.js` | Datamodell for mønstre og sangform, og popverktøyene |
| `mod-export.js` | ProTracker-modulskriver |
| `app.js` | Navet: sangen, instrumentene, forbindelsen til motoren |
| `ui-tracker.js` | Mønsterrutenett, tastatur, sangform, transport |
| `ui-instrument.js` | Instrumentliste, editor og bølgetegning |
| `ui-tools.js` | Popverktøy, hjelpepanel og eksport |
| `data/presets.js` | Instrumentpalett |
| `data/song-demo.js` | Demolåten «Nattbuss» |
| `test/selftest.js` | Selvtest, uten avhengigheter |
| `test/render-wav.js` | Rendrer en sang til WAV fra kommandolinjen |

`CLAUDE.md` har arbeidsnotatene: invarianter, feller og hvor ting hører hjemme.

### Hvorfor DSP-en ligger i en streng

Avspilleren må kjøre i en `AudioWorklet` for at effektene skal bli
tick-nøyaktige, men `addModule()` kan ikke laste en vanlig fil fra `file://`.
Derfor ligger hele kjernen som en kildestreng i `paula-dsp.js`, og lastes som en
**data-URL** — den slipper gjennom både fra `file://` og fra en webserver.
Samme streng kjøres på hovedtråden ved offline-render og i Node under testene,
så alle tre stedene oppfører seg likt. Faller `AudioWorklet` bort, brukes
`ScriptProcessorNode` med nøyaktig samme kjerne.

Konsekvens for vedlikehold: DSP-koden kan ikke inneholde backtick eller
dollar-krøllparentes.

## Slik er Paula emulert

| | |
|---|---|
| Klokke | 3 546 895 Hz (PAL). Kanalrate = klokke / periode |
| Tonehøyde | ProTrackers periodetabell, C-1 (856) til B-3 (113) |
| Oppløsning | 8 bit, `Int8Array`, avspilt med zero-order-hold — ingen interpolasjon |
| Volum | 0–64, lineært |
| Panorering | Kanal 1 og 4 til venstre, 2 og 3 til høyre — helt adskilt |
| Fast filter | 1-polet RC-lavpass på 4420 Hz (R = 360 Ω, C = 0,1 µF) |
| LED-filter | 2-polet Butterworth på 3275 Hz, styres også av effekt `E0x` |
| Timing | Ett tick = 2,5 / BPM sekunder, rad = `speed` ticks |

Stereobredden kan mykes opp i grensesnittet. 100 % er slik maskinen faktisk
låter; alt under er en innrømmelse til hodetelefoner.

## Grenser

Begrensningene er beholdt fordi de er lyden — og fordi de er det som gjør at en
eksportert `.MOD` faktisk spiller:

- Tre oktaver, C-1 til B-3
- 31 instrumenter, hvert på høyst 128 KB
- 64 rader per mønster, 128 posisjoner i sangformen
- Volum 0–64, finetune −8 til +7

Bølgene bruker 64 byte per sykel. Det gir 129,47 Hz på C-2 mot tonens
egentlige 130,81 Hz, så instrumentene har finetune +1 som kompenserer — de
lander da omtrent 5 cent fra konsertstemming. Alt er stemt likt, så det høres
ikke, men det er verdt å vite om du skal spille sammen med noe annet.

## Tester

```
node test/selftest.js        # 56 tester, ingen avhengigheter
node test/render-wav.js ut.wav
```

Selvtesten kjører den samme DSP-kildestrengen som nettleseren bruker, og måler
på selve lyden: at C-2 med en 64-byte bølge gir 129,5 Hz, at kanal 1 bare gir
utslag i venstre kanal, at LED-filteret demper 7,8 kHz med over 12 dB, at et
mønster på 64 rader varer 7,68 sekunder, og at effektene `Cxx`, `ECx`, `Fxx` og
arpeggio gjør det de skal.

`.MOD`-eksporten er verifisert mot formatet byte for byte: filstørrelsen,
`M.K.`-signaturen, at hver notecelle leses uendret tilbake, at alle perioder
finnes i ProTracker-tabellen, at ordrelisten bare peker på mønstre som ligger i
filen, og at sample-hodene summerer seg til filens slutt. Den er derimot ikke
spilt av i en tredjeparts modulspiller — det fantes ingen tilgjengelig i miljøet
den ble laget i.

## Forbehold

Filterverdiene er de vanlig siterte for A500 og gir riktig karakter, men
maskinene varierte, og dette er en emulering — ikke en måling av en konkret
Amiga. Periodetabellen er ProTrackers egen for finetune 0; øvrige finetuner
regnes ut som en åttedels halvtone per steg, som er en tilnærming til
ProTrackers 16-raders tabell.
