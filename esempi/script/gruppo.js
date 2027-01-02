// Pannello Gruppo: i membri con HP/MA/MV, i buff che hanno addosso e le azioni di cura.
//
// Come funziona
// - Legge il report del comando `group` (anche quando lo scrivi tu). Con GRUPPO ON lo manda da
//   solo ogni POLLING secondi: è l'unico invio automatico, e il pulsante è sempre visibile.
// - I buff degli altri si sanno solo dai messaggi del MUD: "viene avvolto da un alone di luce
//   Divina", "L'aura bianca … si spegne", il `look`… Verde = attivo, giallo = sta per finire
//   (solo sanctuary), rosso = appena scaduto, grigio = non lo so. SYNC manda `att` (per te) e
//   `look <nome>` agli altri: il look dice solo i buff attivi, quindi chi non ce li ha resta "non lo so".
// - I buff su di te vengono dal prompt (lettere come [ST]) e dai timer del client (att e lanci),
//   non dai messaggi.
// - Clic su un buff = lancia quell'incantesimo su quel membro; le azioni (M.HEAL, HEAL…) lo
//   stesso. Vale solo per le classi indicate: cambia CONFIG.classe per il tuo personaggio.
// - Durante GRUPPO ON il comando parte in silenzio e il report non si vede (compare solo nel
//   pannello); la pausa si vede in Automatismi. Con GRUPPO OFF, `group` scritto a mano si vede.
//   Il pulsante REPORT sceglie se nasconderlo (CONFIG.nascondiReport).
//
// Formati verificati nel sorgente del MUD (act.other.cpp: do_group; constants.cpp: messaggi).

// ---------------------------------------------------------------- dati del personaggio
const CONFIG = {
  /** Classe di chi gioca: "CL", "PA", "CL/MK" (più classi separate da /). */
  classe: 'CL',
  /** Secondi tra un `group` e l'altro con GRUPPO ON (minimo 2). */
  polling: 5,
  /** Con GRUPPO ON il report di `group` (e il suo prompt) non compare nell'output. */
  nascondiReport: true,
  /** Mostra anche i seguaci con (O), cioè pet e ordini. */
  mostraSeguaci: true,
  /** Sotto questa percentuale HP/MA/MV cambiano colore. */
  soglia: 50,
  /** Incantesimi tracciati per membro, nell'ordine in cui compaiono. */
  buff: [
    { incantesimo: 'sanctuary', sigla: 'SANK', classi: ['CL'] },
    { incantesimo: 'armor', sigla: 'ARMOR', classi: ['CL'] },
    { incantesimo: 'bless', sigla: 'BLESS', classi: ['CL'] },
    { incantesimo: 'aid', sigla: 'AID', classi: ['CL'] },
    { incantesimo: 'protection from evil', sigla: 'PROT EVIL', classi: ['CL', 'PA'] },
    { incantesimo: 'true sight', sigla: 'T.SIGHT', classi: ['CL'] },
    { incantesimo: 'darkness', sigla: 'DARK', classi: ['CL'] },
  ],
  /** Azioni istantanee su un membro. */
  azioni: [
    { etichetta: 'M.HEAL', incantesimo: 'minor heal', classi: ['CL', 'PA'] },
    { etichetta: 'HEAL', incantesimo: 'heal', classi: ['CL'] },
    { etichetta: 'S.WIND', incantesimo: 'second wind', classi: ['CL', 'PA'] },
  ],
};

// ---------------------------------------------------------------- messaggi del MUD
// `(.+)` è il nome del membro. Gli apostrofi sostituiscono le lettere accentate, come nel MUD.
const MESSAGGI = {
  sanctuary: {
    attivo: [
      /^(.+) viene avvolt[oa] da un alone di luce Divina\.$/,
      /^(.+) e' circondat[oa] da una rilucente aura bianca\.$/,
    ],
    inScadenza: [/^L'aura bianca intorno al corpo di (.+) perde di intensita'\.$/],
    scaduto: [/^L'aura bianca che avvolgeva il corpo di (.+) si spegne\.$/],
  },
  armor: {
    attivo: [/^(.+) e' circondat[oa] da uno schermo magico simile ad una armatura\.$/],
    scaduto: [/^L'armatura magica di (.+) si dissolve lentamente\.$/],
  },
  bless: {
    attivo: [/^(.+) e' protett[oa] dalla benedizione Divina\.$/],
    scaduto: [/^(.+) perde la benedizione Divina\.$/],
  },
  aid: {
    attivo: [
      /^(.+) appare sorrett[oa] dal favore degli Dei!$/,
      /^(.+) sembra essere aiutat[oa] dagli Dei\.$/,
    ],
    scaduto: [/^(.+) perde l'aiuto Divino\.$/],
  },
  'protection from evil': {
    // "Darkstar" è testo fisso del MUD, non un nome.
    attivo: [/^Darkstar protegge (.+) dai maligni\.$/],
    scaduto: [/^(.+) sembra essere meno protett[oa] dal Male\.$/],
  },
  'true sight': {
    attivo: [
      /^Gli occhi di (.+) emanano una luce argentea\.$/,
      /^Gli occhi di (.+) vengono illuminati da una luce argentea\.$/,
    ],
    scaduto: [/^(.+) sbatte rapidamente le palpebre, l'alone argenteo scompare dai suoi occhi\.$/],
  },
  darkness: {
    attivo: [
      /^Uno spesso strato di oscurita' circonda (.+)\.$/,
      /^Evochi il potere dell'oscurita' intorno a (.+)\.$/,
    ],
    scaduto: [/^Il globo oscuro che avvolgeva (.+) si dissolve\.$/],
  },
};

const RE_INTESTAZIONE = /^Your group(?: "[^"]*")? consists of:$/;
// "    Nome            (Head of group) HP:73% MANA:51% MV:100%"  (capogruppo)
// "    Nome                        (O) HP: 5% MANA:…"            (seguace; senza (O) ci sono spazi)
const RE_MEMBRO =
  /^\s*(\S+)\s+(\(Head of group\)\s+)?(\(O\)\s+)?HP:\s*(-?\d+)%\s+MANA:\s*(-?\d+)%\s+MV:\s*(-?\d+)%/;
const NESSUN_GRUPPO = 'But you are a member of no group?!';

// ---------------------------------------------------------------- stato
const chiave = (nome) => String(nome).toLowerCase();
const haClasse = (classi) => {
  const mie = CONFIG.classe.toUpperCase().split('/');
  return classi.some((c) => mie.includes(c));
};

let membri = []; // { nome, capo, seguace, hp, mp, mv }
let buff = {}; // chiave(nome) → { incantesimo → 'attivo' | 'inScadenza' | 'scaduto' }
let cattura = null; // membri letti finora dal report in corso
let rigaDelReport = null; // l'ultima riga che il report ha usato
let polling = false;
let nascondi = CONFIG.nascondiReport;
let timerPolling = null;

const pannello = nebbie.panel('gruppo', { titolo: 'Gruppo' });

const sono = (nome) => chiave(nome) === chiave(nebbie.state.nome || '');
const nelGruppo = (nome) => membri.some((m) => chiave(m.nome) === chiave(nome));

function statoBuff(membro, incantesimo) {
  if (sono(membro.nome)) {
    // su di te: prima le lettere del prompt (T, S, F…), poi i timer del client (att e lanci)
    if ((nebbie.state.effettiInScadenza || []).includes(incantesimo)) return 'inScadenza';
    if ((nebbie.state.effetti || []).includes(incantesimo)) return 'attivo';
    const timer = nebbie.state.timer || [];
    // il timer resta finché non arriva il messaggio di fine (la durata è solo una stima)
    if (timer.some((t) => t.nome === incantesimo)) return 'attivo';
    return timer.length > 0 ? 'scaduto' : undefined;
  }
  return (buff[chiave(membro.nome)] || {})[incantesimo];
}

// ---------------------------------------------------------------- pannello
const COLORE_BUFF = { attivo: 'verde', inScadenza: 'giallo', scaduto: 'rosso' };
const colori = (valore, alto, basso) => (valore >= CONFIG.soglia ? alto : basso);

function riga(membro) {
  const celle = [
    {
      testo: `${membro.capo ? '★ ' : ''}${membro.nome}${membro.seguace ? ' (O)' : ''}`,
      forte: true,
      dim: membro.seguace,
      colore: sono(membro.nome) ? 'oro' : undefined,
    },
    {
      barra: membro.hp,
      testo: String(membro.hp),
      colore: colori(membro.hp, 'verde', 'rosso'),
      titolo: 'HP',
    },
    {
      barra: membro.mp,
      testo: String(membro.mp),
      colore: colori(membro.mp, 'blu', 'giallo'),
      titolo: 'Mana',
    },
    {
      barra: membro.mv,
      testo: String(membro.mv),
      colore: colori(membro.mv, 'ciano', 'fucsia'),
      titolo: 'Movimento',
    },
  ];
  const azioni = [];
  for (const b of CONFIG.buff) {
    const stato = statoBuff(membro, b.incantesimo);
    azioni.push({
      pulsante: b.sigla,
      comando: `cast '${b.incantesimo}' ${membro.nome}`,
      colore: COLORE_BUFF[stato],
      attivo: haClasse(b.classi),
      titolo: `${b.incantesimo}: ${stato || 'non lo so'}`,
    });
  }
  for (const a of CONFIG.azioni) {
    azioni.push({
      pulsante: a.etichetta,
      comando: `cast '${a.incantesimo}' ${membro.nome}`,
      colore: 'azzurro',
      attivo: haClasse(a.classi),
      titolo: `${a.incantesimo} su ${membro.nome}`,
    });
  }
  return [celle, azioni];
}

function disegna() {
  const righe = [
    [
      {
        pulsante: polling ? 'GRUPPO ON' : 'GRUPPO OFF',
        id: 'polling',
        colore: polling ? 'verde' : undefined,
        titolo: `Manda \`group\` ogni ${intervallo()} s`,
      },
      { pulsante: 'SYNC', id: 'sync', titolo: 'look su ogni membro, per leggere i buff attivi' },
      { pulsante: 'GROUP', comando: 'group', titolo: 'Manda group una volta' },
      {
        pulsante: nascondi ? 'REPORT NASCOSTO' : 'REPORT VISIBILE',
        id: 'report',
        titolo: 'Nasconde il report di group mentre GRUPPO è ON',
      },
      { testo: polling ? `ogni ${intervallo()} s` : '', dim: true },
    ],
  ];
  const visibili = membri.filter((m) => CONFIG.mostraSeguaci || !m.seguace);
  if (visibili.length === 0) {
    righe.push([{ testo: 'Nessun gruppo (premi GROUP o accendi GRUPPO ON).', dim: true }]);
  }
  for (const m of visibili) {
    const [principale, azioni] = riga(m);
    if (righe.length > 1) righe.push([]); // riga vuota: un po' di spazio tra un membro e l'altro
    righe.push(principale, azioni);
  }
  pannello.set(righe);
}

const intervallo = () => Math.max(2, Number(CONFIG.polling) || 5);

// ---------------------------------------------------------------- report di `group`
function chiudiReport() {
  if (!cattura) return;
  membri = cattura;
  cattura = null;
  // chi è uscito dal gruppo perde i suoi buff
  const presenti = new Set(membri.map((m) => chiave(m.nome)));
  for (const k of Object.keys(buff)) if (!presenti.has(k)) delete buff[k];
  disegna();
}

nebbie.onLine(RE_INTESTAZIONE, (_m, testo) => {
  chiudiReport();
  cattura = [];
  rigaDelReport = testo;
});

nebbie.onLine(RE_MEMBRO, (m, testo) => {
  if (!cattura) return; // una riga simile fuori dal report (non dovrebbe succedere)
  rigaDelReport = testo;
  cattura.push({
    nome: m[1],
    capo: Boolean(m[2]),
    seguace: Boolean(m[3]),
    hp: Number(m[4]),
    mp: Number(m[5]),
    mv: Number(m[6]),
  });
});

nebbie.onLine(NESSUN_GRUPPO, () => {
  cattura = null;
  membri = [];
  buff = {};
  disegna();
});

// La prima riga che non è un membro chiude il report (registrato per ultimo dei tre).
nebbie.onLine(/^/, (_m, testo) => {
  if (cattura && testo !== rigaDelReport) chiudiReport();
});
nebbie.onPrompt(() => {
  chiudiReport();
  // gli effetti su di te cambiano coi timer: si ridisegna solo se il gruppo c'è
  if (membri.length) disegna();
});

// ---------------------------------------------------------------- buff degli altri
for (const [incantesimo, gruppi] of Object.entries(MESSAGGI)) {
  for (const [stato, liste] of Object.entries(gruppi)) {
    for (const re of liste) {
      nebbie.onLine(re, (m) => {
        const nome = m[1];
        if (!nelGruppo(nome) || sono(nome)) return;
        (buff[chiave(nome)] = buff[chiave(nome)] || {})[incantesimo] = stato;
        disegna();
      });
    }
  }
}

// ---------------------------------------------------------------- pulsanti
// Le righe del report e la risposta a `group` fuori dal gruppo: nascoste solo col polling acceso.
const RIGHE_REPORT = [RE_INTESTAZIONE, RE_MEMBRO, NESSUN_GRUPPO];
const applicaNascondi = () => nebbie.hideLines(polling && nascondi ? RIGHE_REPORT : []);

function avviaPolling() {
  polling = true;
  applicaNascondi();
  nebbie.sendQuiet('group');
  timerPolling = nebbie.every(intervallo() * 1000, () => {
    if (!nebbie.state.inSequenza) nebbie.sendQuiet('group');
  });
}

function fermaPolling() {
  polling = false;
  applicaNascondi();
  if (timerPolling !== null) nebbie.cancel(timerPolling);
  timerPolling = null;
}

pannello.onClick((id) => {
  if (id === 'polling') {
    if (polling) fermaPolling();
    else avviaPolling();
    disegna();
  } else if (id === 'report') {
    nascondi = !nascondi;
    applicaNascondi();
    disegna();
  } else if (id === 'sync') {
    buff = {};
    // `att` legge i tuoi effetti (riempie i timer), i `look` quelli degli altri
    const altri = membri.filter((m) => !sono(m.nome) && !m.seguace);
    nebbie.send(['att', ...altri.map((m) => `look ${m.nome}`)]);
    disegna();
  }
});

disegna();
