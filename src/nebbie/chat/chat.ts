/**
 * Messaggi dei giocatori (richiesta del 2026-12-20): in dimensione, con tanti giocatori, quello
 * che dice il gruppo si perde tra i colpi del combattimento. Qui si riconoscono le righe dette
 * da qualcuno e se ne tiene una copia per il pannello Messaggi; l'output resta com'è.
 *
 * Formati reali (log di dicembre 2026):
 * - gruppo: `[Mirach] dice al gruppo 'chi manca?'`, `Tu dici al gruppo '…'`
 * - tell: `[Antares] ti dice '…'`, `Tu dici a Antares '…'`,
 *   `[Antares] ti manda il messaggio '…'`, `Mandi a Antares il messaggio '…'`
 * - stanza: `[Altair] vi dice 'andiamo?'`, `Tu dici '…'`
 * - grida: `[Mizar] grida 'rivo'`, `[X] urla '…'`, `Tu gridi '…'`
 *
 * I mob che parlano (`[una guardia di Myst] dice '…'`) restano fuori. Un messaggio senza
 * l'apice di chiusura continua nelle righe dopo (un identify incollato in un tell), fino
 * all'apice, al prompt o a MAX_RIGHE righe.
 */
export type ChatKind = 'gruppo' | 'tell' | 'mess' | 'stanza' | 'grida';

export const CHAT_KINDS: { tipo: ChatKind; nome: string }[] = [
  { tipo: 'gruppo', nome: 'Gruppo' },
  { tipo: 'tell', nome: 'Tell' },
  { tipo: 'mess', nome: 'Mess' },
  { tipo: 'stanza', nome: 'Stanza' },
  { tipo: 'grida', nome: 'Grida' },
];

export interface ChatMessage {
  id: number;
  /** Ora di arrivo (ms). */
  at: number;
  tipo: ChatKind;
  /** Chi parla (`Tu` per i tuoi messaggi). */
  da: string;
  /** A chi, per i tuoi tell. */
  a?: string;
  testo: string;
  mio: boolean;
}

interface Match {
  tipo: ChatKind;
  da: string;
  a?: string;
  resto: string;
  mio: boolean;
}

const RULES: [RegExp, (m: RegExpExecArray) => Match][] = [
  [
    /^\[([^\]]+)\] dice al gruppo '(.*)$/,
    (m) => ({ tipo: 'gruppo', da: m[1], resto: m[2], mio: false }),
  ],
  [/^Tu dici al gruppo '(.*)$/, (m) => ({ tipo: 'gruppo', da: 'Tu', resto: m[1], mio: true })],
  [/^\[([^\]]+)\] ti dice '(.*)$/, (m) => ({ tipo: 'tell', da: m[1], resto: m[2], mio: false })],
  [/^Tu dici a (.+?) '(.*)$/, (m) => ({ tipo: 'tell', da: 'Tu', a: m[1], resto: m[2], mio: true })],
  // messaggio (comando `messaggio`, log del 2027-01-02): categoria a parte dai tell
  [
    /^\[([^\]]+)\] ti manda il messaggio '(.*)$/,
    (m) => ({ tipo: 'mess', da: m[1], resto: m[2], mio: false }),
  ],
  [
    /^Mandi a (.+?) il messaggio '(.*)$/,
    (m) => ({ tipo: 'mess', da: 'Tu', a: m[1], resto: m[2], mio: true }),
  ],
  [/^\[([^\]]+)\] vi dice '(.*)$/, (m) => ({ tipo: 'stanza', da: m[1], resto: m[2], mio: false })],
  [/^Tu dici '(.*)$/, (m) => ({ tipo: 'stanza', da: 'Tu', resto: m[1], mio: true })],
  [
    /^\[([^\]]+)\] (?:grida|urla) '(.*)$/,
    (m) => ({ tipo: 'grida', da: m[1], resto: m[2], mio: false }),
  ],
  [/^Tu (?:gridi|urli) '(.*)$/, (m) => ({ tipo: 'grida', da: 'Tu', resto: m[1], mio: true })],
];

/** Riconosce l'inizio di un messaggio. `chiuso`: l'apice finale è sulla stessa riga. */
export function parseChat(line: string): (Match & { testo: string; chiuso: boolean }) | null {
  const t = line.replace(/\s+$/, '');
  for (const [re, f] of RULES) {
    const m = re.exec(t);
    if (!m) continue;
    const r = f(m);
    const chiuso = r.resto.endsWith("'");
    return { ...r, testo: chiuso ? r.resto.slice(0, -1) : r.resto, chiuso };
  }
  return null;
}

export const MAX_MESSAGGI = 500;
const MAX_RIGHE = 20;

export class ChatLog {
  private list: ChatMessage[] = [];
  private nextId = 1;
  /** Messaggio ancora aperto (manca l'apice di chiusura) e quante righe ha. */
  private open?: { m: ChatMessage; righe: number };

  get messages(): ChatMessage[] {
    return this.list;
  }

  /** Riga del MUD. Restituisce true se i messaggi sono cambiati. */
  line(text: string, now: number): boolean {
    if (this.open) {
      // il messaggio aperto è sempre l'ultimo: nel frattempo non ne arrivano altri
      const t = text.replace(/\s+$/, '');
      const chiude = t.endsWith("'");
      const m = { ...this.open.m, testo: `${this.open.m.testo}\n${chiude ? t.slice(0, -1) : t}` };
      const righe = this.open.righe + 1;
      this.list = [...this.list.slice(0, -1), m];
      this.open = chiude || righe >= MAX_RIGHE ? undefined : { m, righe };
      return true;
    }
    const p = parseChat(text);
    if (!p) return false;
    const m: ChatMessage = {
      id: this.nextId++,
      at: now,
      tipo: p.tipo,
      da: p.da,
      testo: p.testo,
      mio: p.mio,
      ...(p.a ? { a: p.a } : {}),
    };
    this.list = [...this.list, m].slice(-MAX_MESSAGGI);
    if (!p.chiuso) this.open = { m, righe: 1 };
    return true;
  }

  /** Il prompt chiude un messaggio rimasto aperto. */
  prompt(): void {
    this.open = undefined;
  }

  clear(): void {
    this.list = [];
    this.open = undefined;
  }
}
