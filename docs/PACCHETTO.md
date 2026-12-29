# Pacchetto per macOS

Questa pagina spiega come creare l'app vera (`Nebbie Client <versione>.app`) e il disco di
installazione (`.dmg`), firmati sul tuo Mac.

## Una volta sola: il certificato

L'app viene firmata con un certificato autofirmato che resta sul tuo Mac. Il nome deve essere
**Nebbie Client Locale**.

1. Apri Accesso Portachiavi (Keychain Access) e seleziona il portachiavi **login**.
2. Dal menu scegli **Keychain Access → Certificate Assistant → Create a Certificate…**
3. Compila così:
   - Nome: `Nebbie Client Locale`
   - Identity Type: Self-Signed Root
   - Certificate Type: Code Signing

macOS lo segnala come "non attendibile" (`CSSMERR_TP_NOT_TRUSTED`): per firmare in locale va bene.

**Perché serve.** La password del MUD sta nel portachiavi, e macOS la lascia leggere solo al
programma che l'ha salvata, riconoscendolo dalla firma.
- La versione di sviluppo cambia firma a ogni compilazione, quindi macOS chiede ogni volta la
  password del Mac.
- Con l'app firmata la richiede una volta per ogni versione nuova: scegli "Always Allow" e fino
  all'aggiornamento successivo non chiede più. Il Portachiavi si fida da una versione all'altra
  solo dei certificati rilasciati da Apple (con un Team ID); con uno autofirmato riconosce la
  singola compilazione.

## Creare il pacchetto

La versione fa parte del nome dell'app (`Nebbie Client 0.2.0`) e del titolo della finestra. Prima
di ogni pacchetto nuovo aumenta il numero, che sta solo in `package.json`:

```bash
npm version minor --no-git-tag-version
```

(`patch` invece di `minor` per una correzione piccola.) Se il numero è già stato usato, il comando
qui sotto si ferma e lo dice.

```bash
cd ~/Desktop/github/nebbie-client && . "$HOME/.cargo/env" && npm run pacchetto
```

`npm run pacchetto` (`tools/pacchetto.mjs`) è `tauri build` con la versione nel nome e i percorsi della compilazione accorciati: senza, la parte
Rust conterrebbe la cartella del tuo utente (`/Users/<nome>/…`). Il server MUD finto per le
prove (`npm run mock`) non entra nel pacchetto.

Il risultato è `src-tauri/target/release/bundle/dmg/Nebbie Client <versione>.dmg`. L'app sta solo lì
dentro: una copia nel progetto comparirebbe in Spotlight accanto a quella installata.

L'avviso "skipping app notarization" è normale: la notarizzazione serve solo per distribuire
l'app ad altri e richiede un account sviluppatore Apple.

## Installare e aggiornare

1. Chiudi il client, apri il `.dmg` e trascina **Nebbie Client <versione>** in **Applicazioni**.
2. Butta nel Cestino la versione vecchia: il nome è diverso, quindi non viene sostituita. I dati
   sono in comune, perciò due versioni non vanno mai tenute aperte insieme.
3. Aprila da Applicazioni o da Spotlight.

I dati sono gli stessi della versione di sviluppo, nella stessa cartella:
`~/Library/Application Support/io.github.mindwiped.nebbie-client/`. Ci sono profili, mappa,
percorsi, script e log.

Non tenere aperte insieme l'app e la versione di sviluppo (`npm run tauri dev`): scriverebbero
sugli stessi file.

## Pubblicare una versione

Il client avvisa chi lo usa quando su GitHub esce una **release** più nuova della sua (il solo push
del codice non basta). Dopo il push:

1. Sulla pagina del progetto su GitHub: **Releases → Draft a new release**.
2. In **Choose a tag** scrivi `v` e la versione, per esempio `v0.3.0`, e scegli **Create new tag**.
   Il numero deve essere quello di `package.json`: l'avviso confronta questo.
3. Trascina nella pagina il `.dmg` e premi **Publish release**. Le bozze e le «pre-release» non fanno
   partire l'avviso.

## Passarlo ad altri giocatori

Il `.dmg` contiene solo il programma. I dati di chi lo usa nascono vuoti sul suo Mac: profili,
password, mappa, percorsi registrati, script, log e impostazioni. Dentro l'app ci sono solo i
dati del gioco:
- i percorsi dei pacchetti Mudlet;
- le abbreviazioni degli incantesimi;
- i messaggi di Nebbie riconosciuti dal client.

Niente del tuo personaggio, niente nomi utente (controllato il 2026-11-15).

Cosa deve sapere chi lo riceve:
- **Solo Mac con chip Apple** (M1 e successivi): il pacchetto è `aarch64`. Per i Mac Intel
  serve una versione universale, che si crea a parte.
- **Primo avvio**: l'app non è notarizzata da Apple. Scaricata da internet o da una chat,
  macOS dice che non può verificarne lo sviluppatore. Per aprirla:
  1. fare clic destro sull'app e scegliere **Apri**;
  2. oppure, se non basta, andare in **Impostazioni di Sistema → Privacy e sicurezza → Apri
     comunque**.

  Basta la prima volta.
- **Portachiavi**: con il tuo certificato l'identità dell'app è la stessa anche per gli altri;
  la loro password resta nel loro portachiavi.
