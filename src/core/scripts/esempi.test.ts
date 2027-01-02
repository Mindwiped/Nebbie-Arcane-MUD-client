import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FakeWorker } from './fakeWorker';
import type { PanelCell, ScriptPanelState } from './panel';
import { ScriptHost } from './scripts';

/** Gli script di esempio (`esempi/script/`) girano davvero nel worker finto, su righe del MUD. */
const codice = (nome: string) => readFileSync(`esempi/script/${nome}.js`, 'utf-8');
const flush = () => new Promise((r) => setTimeout(r, 0));

function avvia(
  nome: string,
  stato: Record<string, unknown> = {},
  trasforma: (codice: string) => string = (c) => c,
) {
  const sent: string[] = [];
  const errors: string[] = [];
  const panels = new Map<string, ScriptPanelState>();
  const host = new ScriptHost({
    createWorker: (src) => new FakeWorker(src),
    send: (_n, raw) => sent.push(raw),
    echo: () => {},
    error: (n, t) => errors.push(`${n}: ${t}`),
    panel: (k, p) => (p ? panels.set(k, p) : panels.delete(k)),
    now: () => 0,
    // un Worker vero riceve una copia: quello finto congelerebbe l'oggetto del test
    state: () => structuredClone(stato),
  });
  host.start({ id: nome, nome, codice: trasforma(codice(nome)), attivo: true });
  const celle = (chiave: string): PanelCell[] =>
    (panels.get(`${nome}:${chiave}`)?.righe ?? []).flatMap((r) => r.celle);
  const testi = (chiave: string) =>
    (panels.get(`${nome}:${chiave}`)?.righe ?? []).map((r) =>
      r.celle
        .map((c: PanelCell) => (c.tipo === 'pulsante' || c.tipo === 'testo' ? c.testo : ''))
        .filter(Boolean)
        .join(' | '),
    );
  return { host, sent, errors, panels, celle, testi };
}

describe('esempio oro.js', () => {
  it('mostra l oro del prompt e non sa ancora il costo', async () => {
    const { testi, errors } = avvia('oro', { oro: 29640568 });
    await flush();
    expect(errors).toEqual([]);
    expect(testi('oro')[0]).toBe('Oro | 29.640.568');
    expect(testi('oro')[1]).toMatch(/premi AGGIORNA/);
  });

  it('legge oro e punti da score, costo da offer, e calcola i giorni', async () => {
    const { host, testi } = avvia('oro');
    await flush();
    host.line("Hai effettuato 534.366.565 exp, ed hai 29.640.568 monete d'oro.");
    host.line("Il ricevente ti dice 'Ti viene a costare 1.234.567 monete al giorno.'");
    await flush();
    expect(testi('oro')[0]).toBe('Oro | 29.640.568');
    expect(testi('oro')[1]).toBe('Rent | 1.234.567/g | 24 giorni');
  });

  it('nel castello vale l ultimo costo (sconto del 20%)', async () => {
    const { host, testi } = avvia('oro', { oro: 1000 });
    await flush();
    host.line("Il ricevente ti dice 'Ti viene a costare 500 monete al giorno.'");
    host.line("Il ricevente ti dice 'Ma sei nel castello, quindi ti costa 400 monete al giorno.'");
    await flush();
    expect(testi('oro')[1]).toBe('Rent | 400/g | 2 giorni');
  });

  it('AGGIORNA manda score e offer; senza ricevente lo dice', async () => {
    const { host, sent, testi } = avvia('oro', { oro: 5 });
    await flush();
    host.panelClick('oro:oro', { id: 'aggiorna' });
    await flush();
    expect(sent).toEqual(['score;offer']);
    host.line('Mi dispiace, ma non puoi farlo qui!');
    await flush();
    expect(testi('oro').join('\n')).toMatch(/Nessun ricevente qui/);
  });

  it('lo stesso messaggio senza aver mandato offer non dà avvisi', async () => {
    const { host, testi } = avvia('oro', { oro: 5 });
    await flush();
    host.line('Mi dispiace, ma non puoi farlo qui!');
    await flush();
    expect(testi('oro').join('\n')).not.toMatch(/Nessun ricevente/);
  });
});

/** Righe di `group` come le scrive il server (act.other.cpp: `%-15s` e `%2.0f%%`). */
const pct = (n: number) => String(n).padStart(2);
const capo = (nome: string, hp: number, mp: number, mv: number) =>
  `    ${nome.padEnd(15)} (Head of group) HP:${pct(hp)}% MANA:${pct(mp)}% MV:${pct(mv)}%`;
const seguace = (nome: string, hp: number, mp: number, mv: number, ordine = false) =>
  `    ${nome.padEnd(15)}${' '.repeat(13)}${ordine ? '(O)' : '   '} HP:${pct(hp)}% MANA:${pct(mp)}% MV:${pct(mv)}%`;
const INTESTAZIONE = 'Your group "I connessi di Ryltar" consists of:';

describe('esempio gruppo.js', () => {
  const gruppo = (host: ScriptHost, stato: Record<string, unknown> = { nome: 'Rigel' }) => {
    host.line(INTESTAZIONE);
    host.line(capo('Taita', 73, 51, 100));
    host.line(seguace('Rigel', 5, 100, 20));
    host.line(seguace('Orso', 90, 100, 100, true));
    host.prompt({ ...stato });
  };
  const bottone = (celle: PanelCell[], testo: string, n = 0) =>
    celle.filter((c) => c.tipo === 'pulsante' && c.testo === testo)[n] as
      Extract<PanelCell, { tipo: 'pulsante' }> | undefined;

  it('legge il report: capogruppo, HP a una cifra, seguace (O); il report si chiude al prompt', async () => {
    const { host, celle, errors } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    await flush();
    expect(errors).toEqual([]);
    const nomi = celle('gruppo').filter((c) => c.tipo === 'testo' && c.forte);
    expect(nomi.map((c) => (c.tipo === 'testo' ? c.testo : ''))).toEqual([
      '★ Taita',
      'Rigel',
      'Orso (O)',
    ]);
    const barre = celle('gruppo').filter((c) => c.tipo === 'barra');
    expect(barre.slice(0, 6).map((c) => (c.tipo === 'barra' ? c.testo : ''))).toEqual([
      '73',
      '51',
      '100',
      '5',
      '100',
      '20',
    ]);
    // Rigel ha HP 5: sotto la soglia, rosso
    expect(barre[3]).toMatchObject({ colore: 'rosso' });
    expect(barre[0]).toMatchObject({ colore: 'verde' });
  });

  it('il report si chiude anche alla prima riga che non è un membro', async () => {
    const { host, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    host.line(INTESTAZIONE);
    host.line(capo('Taita', 73, 51, 100));
    host.line('Il goblin ti colpisce forte.');
    await flush();
    expect(celle('gruppo').some((c) => c.tipo === 'testo' && c.testo === '★ Taita')).toBe(true);
  });

  it('senza gruppo lo dice e svuota', async () => {
    const { host, testi } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    host.line('But you are a member of no group?!');
    await flush();
    expect(testi('gruppo').join('\n')).toMatch(/Nessun gruppo/);
  });

  it('sanctuary su un compagno: attivo, in scadenza, scaduto; gli estranei si ignorano', async () => {
    const { host, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    const sank = () => bottone(celle('gruppo'), 'SANK', 0);
    expect(sank()).toBeUndefined();
    await flush();
    // il primo SANK è quello di Taita (il primo membro)
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBeUndefined();
    host.line('Taita viene avvolto da un alone di luce Divina.');
    host.line('Sconosciuto viene avvolto da un alone di luce Divina.');
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBe('verde');
    host.line("L'aura bianca intorno al corpo di Taita perde di intensita'.");
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBe('giallo');
    host.line("L'aura bianca che avvolgeva il corpo di Taita si spegne.");
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBe('rosso');
    // Rigel (secondo membro) non è toccato
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBeUndefined();
  });

  it('i buff dal look: armor, bless, aid, prot evil (Darkstar), true sight, darkness', async () => {
    const { host, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    host.line("Taita e' circondata da uno schermo magico simile ad una armatura.");
    host.line("Taita e' protetto dalla benedizione Divina.");
    host.line('Taita appare sorretta dal favore degli Dei!');
    host.line('Darkstar protegge Taita dai maligni.');
    host.line('Gli occhi di Taita emanano una luce argentea.');
    host.line("Uno spesso strato di oscurita' circonda Taita.");
    await flush();
    for (const sigla of ['ARMOR', 'BLESS', 'AID', 'PROT EVIL', 'T.SIGHT', 'DARK']) {
      expect(bottone(celle('gruppo'), sigla, 0)?.colore, sigla).toBe('verde');
    }
    host.line('Taita perde la benedizione Divina.');
    host.line('Taita sembra essere meno protetta dal Male.');
    await flush();
    expect(bottone(celle('gruppo'), 'BLESS', 0)?.colore).toBe('rosso');
    expect(bottone(celle('gruppo'), 'PROT EVIL', 0)?.colore).toBe('rosso');
  });

  it('su di te i buff vengono dai timer del client, non dai messaggi', async () => {
    const stato: Record<string, unknown> = { nome: 'Rigel', timer: [] };
    const { host, celle } = avvia('gruppo', stato);
    await flush();
    gruppo(host, stato);
    await flush();
    // senza dati di att: non lo so
    expect(bottone(celle('gruppo'), 'ARMOR', 1)?.colore).toBeUndefined();
    stato.timer = [{ nome: 'armor', fine: Date.now() + 60_000 }];
    host.prompt({ ...stato });
    await flush();
    expect(bottone(celle('gruppo'), 'ARMOR', 1)?.colore).toBe('verde');
    expect(bottone(celle('gruppo'), 'BLESS', 1)?.colore).toBe('rosso');
    // un messaggio con il tuo nome non cambia nulla (lo decidono i timer)
    host.line('Rigel viene avvolto da un alone di luce Divina.');
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBe('rosso');
  });

  it('su di te il buff resta attivo finché il timer c è: la fine prevista è solo una stima', async () => {
    const stato: Record<string, unknown> = {
      nome: 'Rigel',
      timer: [{ nome: 'armor', fine: Date.now() - 5000 }],
    };
    const { host, celle } = avvia('gruppo', stato);
    await flush();
    gruppo(host, stato);
    await flush();
    expect(bottone(celle('gruppo'), 'ARMOR', 1)?.colore).toBe('verde');
    // il messaggio di fine toglie il timer dallo stato: ora è scaduto
    stato.timer = [{ nome: 'bless', fine: Date.now() + 1000 }];
    host.prompt({ ...stato });
    await flush();
    expect(bottone(celle('gruppo'), 'ARMOR', 1)?.colore).toBe('rosso');
  });

  it('su di te sanctuary si illumina dalla lettera S del prompt, giallo se è minuscola', async () => {
    const stato: Record<string, unknown> = { nome: 'Rigel', effetti: [], timer: [] };
    const { host, celle } = avvia('gruppo', stato);
    await flush();
    gruppo(host, stato);
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBeUndefined();
    host.prompt({ ...stato, effetti: ['sanctuary', 'true sight'], effettiInScadenza: [] });
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBe('verde');
    expect(bottone(celle('gruppo'), 'T.SIGHT', 1)?.colore).toBe('verde');
    host.prompt({ ...stato, effetti: ['sanctuary'], effettiInScadenza: ['sanctuary'] });
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBe('giallo');
    // sparita la lettera e senza timer: non lo so, non "scaduto"
    host.prompt({ ...stato, effetti: [], effettiInScadenza: [] });
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 1)?.colore).toBeUndefined();
  });

  it('il clic lancia su quel membro; i pulsanti si filtrano con la classe', async () => {
    const { host, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    await flush();
    const heal = bottone(celle('gruppo'), 'HEAL', 1);
    expect(heal).toMatchObject({ comando: "cast 'heal' Rigel", attivo: true });
    const pa = avvia('gruppo', { nome: 'Rigel' }, (c) => c.replace("classe: 'CL'", "classe: 'PA'"));
    await flush();
    gruppo(pa.host);
    await flush();
    expect(bottone(pa.celle('gruppo'), 'HEAL', 0)?.attivo).toBe(false);
    expect(bottone(pa.celle('gruppo'), 'M.HEAL', 0)?.attivo).toBe(true);
    expect(bottone(pa.celle('gruppo'), 'PROT EVIL', 0)?.attivo).toBe(true);
    expect(bottone(pa.celle('gruppo'), 'SANK', 0)?.attivo).toBe(false);
    const multi = avvia('gruppo', { nome: 'Rigel' }, (c) =>
      c.replace("classe: 'CL'", "classe: 'MK/CL'"),
    );
    await flush();
    gruppo(multi.host);
    await flush();
    expect(bottone(multi.celle('gruppo'), 'HEAL', 0)?.attivo).toBe(true);
  });

  it('SYNC azzera i buff, manda att per te e look agli altri (non ai seguaci)', async () => {
    const { host, sent, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    host.line('Taita viene avvolto da un alone di luce Divina.');
    await flush();
    host.panelClick('gruppo:gruppo', { id: 'sync' });
    await flush();
    expect(sent).toEqual(['att;look Taita']);
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBeUndefined();
  });

  it('GRUPPO ON manda group subito e poi ogni intervallo; OFF lo ferma; non durante una sequenza', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const stato: Record<string, unknown> = { nome: 'Rigel', inSequenza: false };
      const { host, sent, celle } = avvia('gruppo', stato);
      await flush();
      host.panelClick('gruppo:gruppo', { id: 'polling' });
      await flush();
      expect(sent).toEqual(['group']);
      expect(celle('gruppo').some((c) => c.tipo === 'pulsante' && c.testo === 'GRUPPO ON')).toBe(
        true,
      );
      vi.advanceTimersByTime(5000);
      await flush();
      expect(sent).toEqual(['group', 'group']);
      stato.inSequenza = true;
      host.prompt({ ...stato });
      await flush();
      vi.advanceTimersByTime(5000);
      await flush();
      expect(sent).toHaveLength(2);
      host.panelClick('gruppo:gruppo', { id: 'polling' });
      await flush();
      stato.inSequenza = false;
      host.prompt({ ...stato });
      vi.advanceTimersByTime(20_000);
      await flush();
      expect(sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('chi esce dal gruppo perde i buff', async () => {
    const { host, celle } = avvia('gruppo', { nome: 'Rigel' });
    await flush();
    gruppo(host);
    host.line('Taita viene avvolto da un alone di luce Divina.');
    host.line(INTESTAZIONE);
    host.line(seguace('Rigel', 5, 100, 20));
    host.prompt({ nome: 'Rigel' });
    host.line(INTESTAZIONE);
    host.line(capo('Taita', 73, 51, 100));
    host.line(seguace('Rigel', 5, 100, 20));
    host.prompt({ nome: 'Rigel' });
    await flush();
    expect(bottone(celle('gruppo'), 'SANK', 0)?.colore).toBeUndefined();
  });
});
