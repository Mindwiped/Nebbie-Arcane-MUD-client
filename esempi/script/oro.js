// Pannello Oro: oro in tasca, costo giornaliero della rent e per quanti giorni basta.
//
// - L'oro viene dal prompt (se mostra le monete) e dalla riga di `score`.
// - Il costo viene dalle righe del ricevente dopo `offer` ("Ti viene a costare N monete al
//   giorno"; nei castelli anche "quindi ti costa N…": vale l'ultima).
// - AGGIORNA manda `score` e `offer`. `offer` funziona solo davanti a un ricevente: altrimenti
//   il MUD risponde "Mi dispiace, ma non puoi farlo qui!" e il pannello lo dice.
// Il MUD scrive i numeri con i punti delle migliaia (29.640.568).

const num = (s) => Number(String(s).replace(/\./g, ''));
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

let oro = nebbie.state.oro;
let costoGiorno = null;
let avviso = '';
let offerInviato = 0;

const pannello = nebbie.panel('oro', { titolo: 'Oro' });

function disegna() {
  const righe = [
    [
      { testo: 'Oro', dim: true },
      { testo: oro === undefined ? '?' : fmt(oro), colore: 'oro', forte: true },
    ],
  ];
  if (costoGiorno) {
    const giorni = oro === undefined ? undefined : Math.floor(oro / costoGiorno);
    righe.push([
      { testo: 'Rent', dim: true },
      `${fmt(costoGiorno)}/g`,
      giorni === undefined
        ? ''
        : {
            testo: `${fmt(giorni)} giorni`,
            colore: giorni < 3 ? 'rosso' : giorni < 10 ? 'giallo' : 'verde',
            forte: true,
          },
    ]);
  } else {
    righe.push([{ testo: 'Rent: premi AGGIORNA davanti a un ricevente', dim: true }]);
  }
  if (avviso) righe.push([{ testo: avviso, colore: 'giallo' }]);
  righe.push([{ pulsante: 'AGGIORNA', id: 'aggiorna', titolo: 'Manda score e offer' }]);
  pannello.set(righe);
}

nebbie.onPrompt((s) => {
  if (s.oro !== undefined && s.oro !== oro) {
    oro = s.oro;
    disegna();
  }
});

nebbie.onLine(/Hai effettuato [\d.]+ exp, ed hai ([\d.]+) monete d'oro\./, (m) => {
  oro = num(m[1]);
  disegna();
});

nebbie.onLine(/(?:Ti viene a costare|quindi ti costa) ([\d.]+) monete al giorno/, (m) => {
  costoGiorno = num(m[1]);
  avviso = '';
  disegna();
});

nebbie.onLine('Mi dispiace, ma non puoi farlo qui!', () => {
  // solo se è la risposta al nostro `offer` (non a un altro comando)
  if (Date.now() - offerInviato < 3000) {
    avviso = 'Nessun ricevente qui: vai in una locanda.';
    disegna();
  }
});

pannello.onClick((id) => {
  if (id !== 'aggiorna') return;
  offerInviato = Date.now();
  avviso = '';
  nebbie.send('score', 'offer');
});

disegna();
