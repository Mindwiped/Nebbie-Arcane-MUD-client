# Script utente

Gli script sono pezzi di JavaScript tuoi che reagiscono a quello che succede nel gioco.
Li trovi in **Automazioni… → Script…**.

- **+ Nuovo script** crea uno script con un esempio.
- **Importa file…** crea uno script dal contenuto di un file `.js` (anche più file insieme): il nome
  è quello del file, parte spento, e se il nome c'è già aggiunge "(2)" senza toccare l'esistente.
  Gli script pronti sono in `esempi/script/` (`oro.js`, `gruppo.js`).
- **Prova** lo avvia subito, anche senza salvare.
- **Ferma** lo spegne.
- **parte da solo** lo accende a ogni avvio del client.
- **Salva** tiene le modifiche (in `script.json`) e riavvia gli script che partono da soli.

Da tastiera:
- `script` mostra quali script ci sono e se sono accesi.
- `script avvia <nome>` e `script ferma <nome>` li accendono e spengono.

## Sicurezza

Ogni script gira in un **Web Worker** isolato. Vede solo l'oggetto `nebbie`: non vede la
finestra, i file, il portachiavi né le password, e non può collegarsi a internet perché la
politica di sicurezza dell'app lo blocca.

Non ci sono automatismi nascosti. Ogni comando che uno script manda compare nell'output, così:
`⚙ Script <nome> → comando`.

Se uno script manda più di **40 comandi in 10 secondi**, il client lo ferma, per non inondare
il MUD. Un errore nello script compare nell'output, ma non lo ferma.

## API

| Funzione | Cosa fa |
|---|---|
| `nebbie.send(cmd, …)` | Manda uno o più comandi al MUD, come se li scrivessi: valgono `;`, alias e abbreviazioni. |
| `nebbie.sendQuiet(cmd, …)` | Come `send`, ma senza scrivere `⚙ Script … → comando` nell'output: per un controllo ripetuto (il polling di `group`). Resta nel pannello Automatismi e vale lo stesso limite di comandi. Se la risposta è tutta nascosta con `hideLines`, sparisce anche il prompt che la chiude. |
| `nebbie.hideLines([pattern, …])` | Nasconde dall'output le righe del MUD che combaciano (RegExp, o testo preso alla lettera), finché lo script è acceso. Ogni chiamata sostituisce l'elenco; `hideLines([])` lo svuota. Le righe restano nel log. Massimo 20 modelli. |
| `nebbie.echo(testo)` | Scrive una riga nell'output, senza mandarla al MUD. |
| `nebbie.onLine(pattern, (m, riga) => …)` | Su ogni riga del MUD. `pattern` è una RegExp (`m` sono i gruppi) o un testo da cercare nella riga. |
| `nebbie.onPrompt((stato) => …)` | A ogni prompt. |
| `nebbie.on(evento, (dati) => …)` | Su un evento del client (tabella sotto). |
| `nebbie.command('parola', (argomenti) => …)` | Un comando tuo: se scrivi `parola …` nella riga di comando, non va al MUD e lo gestisce lo script. |
| `nebbie.state` | Lo stato all'ultimo prompt. |
| `nebbie.panel(id, { titolo })` | Un pannello agganciabile, come Effetti o Statistiche (vedi **Pannelli**). |
| `nebbie.after(ms, fn)` / `nebbie.every(ms, fn)` / `nebbie.cancel(id)` | Attesa e ripetizione. Ripetere ogni meno di 250 ms non è permesso. |

**Stato** (`nebbie.state` e l'argomento di `onPrompt`):
- `nome`: il tuo personaggio (dal prompt);
- punti vita, mana e movimento: `hp`, `hpMax`, `mp`, `mpMax`, `mv`, `mvMax`;
- `oro` e `stanza` (titolo);
- combattimento: `tank`, `bersaglio`, `inCombattimento`;
- `effetti`: incantesimi attivi, dalle lettere del prompt (`effettiInScadenza`: quelli con la lettera minuscola);
- `timer`: incantesimi attivi su di te, `{ nome, fine }` (`fine` in ms come `Date.now()`), da `att` e dai lanci;
- `inSequenza`: un percorso o un cambio di set è in corso.

**Eventi**:

| Evento | Dati |
|---|---|
| `stanza` | `{ titolo, uscite, contenuti, guardata }` |
| `mobUcciso` | `{ nome }` |
| `combattimento` | `{ inizio }` (`true` all'inizio, `false` alla fine) |
| `aTerra` | `{ causa }`: `bash`, `disarm`, `finger` o `ancora` (stand non riuscito) |
| `incantesimoFinito` | `{ nome, avviso }` (`avviso` = sta per finire, "vacilla") |
| `messaggio` | `{ da, gruppo, testo }`: "ti dice" o "dice al gruppo" |

## Pannelli

Uno script può avere un suo pannello, che si sposta e si salva nel layout come gli altri. Si
descrive con **dati**, non con HTML: il client li controlla e li disegna.

```js
const p = nebbie.panel('oro', { titolo: 'Oro' });   // id: lettere, cifre, - _ (max 32)
p.set([
  [{ testo: 'Oro', dim: true }, { testo: '29.640.568', colore: 'oro', forte: true }],
  [{ barra: 73, max: 100, testo: '73%', colore: 'verde' }],
  [{ pulsante: 'AGGIORNA', comando: 'score' }, { pulsante: 'SYNC', id: 'sync' }],
]);
p.onClick((id) => { if (id === 'sync') nebbie.send('att'); });
```

`set` sostituisce tutto il contenuto. Il contenuto è un elenco di **righe**; una riga è una cella
o un elenco di celle (una stringa è un testo). Le celle:

| Cella | Campi |
|---|---|
| testo | `{ testo, colore?, forte?, dim?, titolo? }` (o solo una stringa) |
| barra | `{ barra: valore, max?: 100, testo?, colore?, titolo? }` |
| pulsante | `{ pulsante: 'ETICHETTA', comando \| id, colore?, titolo?, attivo?: false }` |

- `colore`: `verde`, `rosso`, `giallo` (`oro`), `azzurro`, `blu`, `ciano`, `fucsia`, `viola`,
  `grigio`, `bianco`, oppure `#rrggbb`. `titolo` è il suggerimento al passaggio del mouse.
- Un pulsante con `comando` lo manda il client al clic, e compare nell'output come
  `⚙ Script <nome> → comando`. Con `id` chiama `onClick(id)` dello script, che decide cosa fare.
  `attivo: false` lo rende non cliccabile.
- `p.close()` toglie il pannello. Limiti: 100 righe, 16 celle per riga, 8 pannelli per script.
  Le voci non valide vengono scartate e lo script riceve un avviso nell'output (una volta).
- Il pannello si apre da solo la prima volta che lo script lo crea. Dopo che l'hai chiuso lo
  riapri da **Pannelli → Degli script**. Se lo script è fermo il pannello resta, vuoto.
- Aggiornare con lo stesso contenuto non costa nulla: puoi chiamare `set` a ogni prompt.

## Esempi

Una pozione quando gli HP scendono sotto un terzo, al massimo una ogni 10 secondi:

```js
let ultima = 0;
nebbie.onPrompt((s) => {
  if (s.hp < s.hpMax / 3 && Date.now() - ultima > 10000) {
    ultima = Date.now();
    nebbie.send('quaff rossa');
  }
});
```

Un comando `cura <nome>`:

```js
nebbie.command('cura', (chi) => nebbie.send("cast 'cure light' " + (chi || nebbie.state.nome)));
```

Rispondere a chi ti scrive mentre sei via:

```js
nebbie.on('messaggio', (m) => {
  if (!m.gruppo) nebbie.send(`tell ${m.da} sono AFK, ti rispondo appena torno`);
});
```
