# Nettlesertest

Selftesten (`node test/selftest.js`) dekker lyd og datamodell. Grensesnittet
testes i en ekte nettleser med Playwright, som ikke er en avhengighet i repoet:

```
npm i -D playwright && npx playwright install chromium
OUT=/tmp node test/smoke-browser.js
```

Skriptet åpner `index.html` fra `file://`, starter lyden, spiller, skriver en
note, angrer, bruker popverktøyene, eksporterer .MOD og WAV, og rapporterer
konsollfeil. Skjermbilder havner i `$OUT`.
