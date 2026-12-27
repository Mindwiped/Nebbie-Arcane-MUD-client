# Assistente Mudlet

App a parte per chi passa da Mudlet a Nebbie Client: porta alias, trigger, tasti e timer semplici.
Si usa una volta, poi si può cancellare: quello che ha importato resta nel client.

1. Installa Nebbie Client, aprilo una volta, crea i personaggi e chiudilo.
2. Apri l'assistente e scegli il profilo di Mudlet, o un file esportato (`.xml`, `.mpackage`).
3. Controlla le voci, correggi quello che vuoi, provale in basso.
4. Scegli per quali personaggi valgono e importa. Dalla prima schermata puoi annullare.

Gli script Lua complessi non si traducono: finiscono in "Da rivedere" con il motivo.

## Sviluppo

- `src/xml.ts`, `mudlet.ts`: lettura · `regex.ts`: PCRE → JavaScript · `lua.ts`: Lua semplice
  seguito per tutte le strade possibili, senza eseguirlo · `translate.ts`: voci → client ·
  `importa.ts`: aggiunta ai file del client. Alias e trigger usano il codice del client in `../src`.
- `npm run assistente` (dalla radice) lo avvia; `NEBBIE_DATI=/cartella` usa una copia dei dati
  (solo nelle build di sviluppo).
- Test: `npx vitest run assistente`, `npm run test:rust:assistente`.
