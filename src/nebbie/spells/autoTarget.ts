/**
 * Bersaglio automatico in combattimento (richiesta del 2026-12-19, rifatto il 2026-12-27 sui
 * log). `cast 'disintegrate'` vuole il bersaglio anche mentre combatti: il client aggiunge da
 * solo il mob che stai colpendo.
 *
 * - Quali incantesimi: solo quelli dell'elenco, che cambia solo l'utente (`bersagli aggiungi`,
 *   `bersagli via`). Gli altri partono anche senza bersaglio (log di dicembre: `magic missile`
 *   120 volte, `dispel magic` 141) e non si toccano. Prima il client li imparava dalla domanda
 *   del MUD, che però arriva anche a cavallo dell'inizio del combattimento: sbagliava, e
 *   rimandava un secondo cast sopra quello dell'utente. Adesso non manda mai niente da solo.
 * - Quale mob: quello che stai colpendo; il bersaglio scritto da te vale finché è lui. Quando
 *   muore si passa a chi ti attacca o al prossimo che colpisci.
 * - Più mob con la stessa prima parola (elementale di terra e di fuoco): si usa la parola che
 *   li distingue. Se non c'è, o il MUD non la conosce, il comando resta com'è: meglio la domanda
 *   del MUD che il mob sbagliato. Due mob con lo stesso nome non si possono distinguere.
 */

/** Risposta del MUD a un bersaglio che non c'è (o a una parola che il mob non ha). */
const NOBODY = /^Non c'e' nessuno con quel nome qui\./;

/** Incantesimi che sappiamo volere il bersaglio anche in combattimento. */
export const DEFAULT_TARGET_SPELLS = ['disintegrate'];

const CAST = /^(?:c|ca|cas|cast)\s+'([^']+)'\s*(.*)$/i;
/** Comandi d'attacco con il bersaglio come primo argomento. */
const ATTACK = /^(?:k|ki|kil|kill|hit|murder|bash|bs|backstab|kick)\s+(\S+)/i;

export function parseCast(cmd: string): { nome: string; arg: string } | null {
  const m = CAST.exec(cmd.trim());
  return m ? { nome: m[1].trim().toLowerCase(), arg: m[2].trim() } : null;
}

// l'articolo solo se è una parola intera: `Irham` e `Unga` non perdono l'inizio
const ARTICOLI = /^(?:(?:il|lo|la|i|gli|le|un|uno|una|an?|the)\s+|(?:l|un)')/iu;

/** Parola chiave di un nome di mob: la prima parola dopo l'articolo (`l'orco guardia` → `orco`). */
export function mobKeyword(nome: string): string | undefined {
  const t = nome.trim().replace(ARTICOLI, '');
  const w = t
    .split(/[\s']+/)[0]
    ?.toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
  return w || undefined;
}

const LUOGHI =
  'sul|sulla|sullo|sui|sulle|sugli|al|alla|allo|alle|ai|agli|nel|nella|nello|nei|nelle|negli|in|a|dietro|con|molto|duramente';
const HIT = new RegExp(`^Colpisci (.+?)(?: (?:${LUOGHI}) [^!.]*)?[!.](?: \\[-?\\d+\\])?\\s*$`, 'u');
const MISS = /^Manchi (.+?)\.(?: \[-?\d+\])?\s*$/u;

/** Il mob che stai colpendo, da una riga di combattimento. */
export function opponentFrom(line: string): string | undefined {
  const m = HIT.exec(line) ?? MISS.exec(line);
  return m ? m[1] : undefined;
}

/**
 * Il mob che attacca te ("Una formica guardia d'elite ti punge sul corpo. [-14]"): serve quando
 * il combattimento lo comincia lui e non l'hai ancora colpito (log del 2026-12-19). Solo righe
 * con il danno (`[-14]`, `[0]`), non le descrizioni della stanza ("ti osserva", "[2]").
 */
const ATTACKS_ME = /^(.+?) ti \p{L}+\b[^[]*\[(?:-\d+|0)\]\s*$/u;
export function attackerFrom(line: string): string | undefined {
  const m = ATTACKS_ME.exec(line);
  if (!m || /^con\s/i.test(m[1])) return undefined; // "Con un calcio la leonessa ti sposta"
  return m[1];
}

/** Altre righe in cui il nome del mob è intero. */
const NAMED = [
  /^Le cellule (?:di|del|della|dello|degli|delle|dell') ?(.+?) sembrano volersi separare/u,
  /^((?:Il|Lo|La|Un|Uno|Una) .+?|(?:L|Un)'.+?) arriva (?:da|volando|dal)/u,
];
const DEAD = /^(.+?) is dead! R\.I\.P\./;

const bare = (nome: string) => nome.trim().replace(ARTICOLI, '').toLowerCase();
const VUOTE = new Set(
  'il lo la i gli le l un uno una di del dello della dei degli delle d dell da dal in nel nella con su sul sulla per a al alla e che'.split(
    ' ',
  ),
);
/** Parole del nome che possono essere parole chiave, nell'ordine. */
const words = (nome: string) =>
  bare(nome)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !VUOTE.has(w));

export interface AutoTargetHost {
  now(): number;
  /** L'elenco degli incantesimi è cambiato (l'app lo salva). */
  save?(spells: string[]): void;
  info?(text: string): void;
}

/**
 * Un bersaglio scritto o colpito prima che il prompt mostri il combattimento vale se è recente
 * (le prime righe "Colpisci…" arrivano prima del prompt che apre il combattimento).
 */
const BEFORE_FIGHT_MS = 30000;
/** Un altro mob conta come presente per questo tempo dall'ultima riga che lo nomina. */
const AROUND_MS = 30000;
/** Le righe subito prima del prompt che apre il combattimento ne fanno parte. */
const OPENING_MS = 3000;
const MAX_LINES = 500;
/** Dopo tanti rifiuti una parola distintiva non è una parola chiave del mob. */
const MAX_REFUSED = 2;

export class AutoTarget {
  private readonly spells = new Set<string>(DEFAULT_TARGET_SPELLS);
  private fighting = false;
  /** Bersaglio scritto da te. */
  private typed?: { k: string; at: number };
  /** Il mob che colpisci, e quello che attacca te. */
  private seen?: { nome: string; at: number; morto?: boolean };
  private attacker?: { nome: string; at: number };
  /** Ultime righe del combattimento: ci si cercano altri mob con la stessa prima parola. */
  private recent: { at: number; text: string }[] = [];
  /** Nomi interi letti con certezza (colpiti da te, che ti attaccano, morti). */
  private readonly known = new Set<string>();
  /** Parole distintive rifiutate dal MUD (`elementale di terra|terra` → quante volte). */
  private refused = new Map<string, number>();
  private lastWord?: string;
  private warned = '';

  constructor(private readonly host: AutoTargetHost) {}

  get list(): string[] {
    return [...this.spells].sort();
  }

  /** Elenco salvato (bersagli.json); file assente = quello predefinito. */
  load(spells: string[] | undefined): void {
    this.spells.clear();
    for (const s of spells ?? DEFAULT_TARGET_SPELLS)
      if (s.trim()) this.spells.add(s.trim().toLowerCase());
  }

  /** Nome del mob con cui sei ingaggiato: quello che colpisci, se è vivo; o chi ti attacca. */
  private get current(): string | undefined {
    const s = this.seen;
    if (s && !s.morto) return s.nome;
    // morto senza altri attorno: forse ce n'è un altro uguale
    return this.attacker?.nome ?? s?.nome;
  }

  /** Parola con cui chiamare il mob, se si può dire con certezza. */
  get opponent(): string | undefined {
    if (!this.fighting) return undefined;
    const nome = this.current;
    const typed = this.typed?.k;
    if (!nome) return typed;
    const mine = words(nome);
    // quello scritto da te vale finché è il mob che stai colpendo (`unic`, `2.guardia`)
    const t = typed?.replace(/^\d+\./, '');
    if (typed && t && mine.some((w) => w.startsWith(t))) return typed;
    const first = mobKeyword(nome);
    if (!first) return undefined;
    const others = this.namesakes(bare(nome), first).map(words);
    const shared = (w: string) => others.some((o) => o.some((x) => x.startsWith(w)));
    if (!shared(first)) return first;
    // dall'ultima: `elementale di terra` → `terra`
    return mine
      .slice(1)
      .reverse()
      .find((w) => !shared(w) && (this.refused.get(`${bare(nome)}|${w}`) ?? 0) < MAX_REFUSED);
  }

  /**
   * Altri mob nominati da poco che cominciano con la stessa parola. Solo nomi interi già letti
   * con certezza: nella stanza lo stesso mob può essere descritto con altre parole ("un
   * basilisco immaturo…" è il basilisco giovane).
   */
  private namesakes(mio: string, first: string): string[] {
    const now = this.host.now();
    const names = [...this.known]
      .filter((n) => n !== mio && n.startsWith(`${first} `))
      // il più lungo per primo: `diavolo a catena` non è `diavolo`
      .sort((x, y) => y.length - x.length);
    if (!names.length) return [];
    return names.filter((n) =>
      this.recent.some(
        ({ at, text }) =>
          now - at <= AROUND_MS &&
          text.includes(n) &&
          // la riga può parlare del mio, se il suo nome comincia con questo
          !(mio.startsWith(n) && text.includes(mio)),
      ),
    );
  }

  combat(inizio: boolean): void {
    this.fighting = inizio;
    if (inizio) {
      // un bersaglio scritto molto prima non è di questo combattimento
      const now = this.host.now();
      const old = (x?: { at: number }) => !!x && now - x.at > BEFORE_FIGHT_MS;
      if (old(this.typed)) this.typed = undefined;
      if (old(this.seen)) this.seen = undefined;
      if (old(this.attacker)) this.attacker = undefined;
      this.recent = this.recent.filter((x) => now - x.at <= OPENING_MS);
    } else {
      this.typed = undefined;
      this.seen = undefined;
      this.attacker = undefined;
      this.recent = [];
      this.lastWord = undefined;
      this.warned = '';
    }
  }

  /** Comando prima dell'invio: aggiunge il bersaglio se serve. */
  rewrite(cmd: string): string {
    const c = parseCast(cmd);
    if (!c || c.arg || !this.spells.has(c.nome)) return cmd;
    const k = this.opponent;
    const nome = this.fighting ? this.current : undefined;
    this.lastWord = undefined;
    if (!k) {
      if (nome && this.warned !== nome) {
        this.warned = nome;
        this.host.info?.(`più mob si chiamano come ${nome}: scrivi tu il bersaglio.`);
      }
      return cmd;
    }
    if (nome && k !== mobKeyword(nome) && k !== this.typed?.k) this.lastWord = `${bare(nome)}|${k}`;
    // si vede nell'eco del comando (`disi → cast 'disintegrate' unicorno`)
    return `${cmd.trim()} ${k}`;
  }

  /** Comando mandato al MUD (dopo le espansioni): ricorda il bersaglio scritto da te. */
  sent(cmd: string): void {
    const t = cmd.trim();
    const c = parseCast(t);
    // solo gli incantesimi dell'elenco: `cast 'armor' rig` non è il nemico
    const k =
      ATTACK.exec(t)?.[1] ?? (c?.arg && this.spells.has(c.nome) ? c.arg.split(/\s+/)[0] : '');
    // quello aggiunto dal client non è scritto da te
    if (k && k.toLowerCase() !== this.opponent)
      this.typed = { k: k.toLowerCase(), at: this.host.now() };
  }

  /** Riga del MUD: chi colpisci, chi ti attacca, chi c'è attorno, chi muore. */
  line(text: string): void {
    const now = this.host.now();
    const o = opponentFrom(text);
    const a = o ? undefined : attackerFrom(text);
    if (o) this.seen = { nome: o, at: now };
    else if (a) this.attacker = { nome: a, at: now };
    const n = o ?? a;
    const named = n ?? NAMED.map((re) => re.exec(text)?.[1]).find(Boolean);
    if (named) this.known.add(bare(named));
    const d = DEAD.exec(text);
    if (d) {
      const m = bare(d[1]);
      this.known.add(m);
      this.recent = this.recent.filter((x) => !x.text.includes(m));
      if (this.seen && bare(this.seen.nome) === m) this.seen.morto = true;
      if (this.attacker && bare(this.attacker.nome) === m) this.attacker = undefined;
      return;
    }
    this.recent.push({ at: now, text: text.toLowerCase() });
    if (this.recent.length > MAX_LINES) this.recent.splice(0, 100);
    if (this.lastWord && NOBODY.test(text) && this.seen && !this.seen.morto) {
      this.refused.set(this.lastWord, (this.refused.get(this.lastWord) ?? 0) + 1);
      this.lastWord = undefined;
    }
  }

  /** Comando `bersagli [aggiungi|via <incantesimo>]`. */
  command(arg: string): string {
    const m = /^(aggiungi|via)\s+'?([^']+?)'?\s*$/i.exec(arg.trim());
    if (m) {
      const n = m[2].toLowerCase();
      if (m[1].toLowerCase() === 'aggiungi') {
        this.spells.add(n);
        this.host.save?.(this.list);
        return `${n}: in combattimento aggiungo il mob che stai colpendo.`;
      }
      if (!this.spells.delete(n)) return `${n} non è nell'elenco.`;
      this.host.save?.(this.list);
      return `${n} tolto: non aggiungo più il bersaglio.`;
    }
    if (arg.trim())
      return 'uso: bersagli · bersagli aggiungi <incantesimo> · bersagli via <incantesimo>';
    const opp = this.opponent;
    return (
      `incantesimi a cui aggiungo il mob in combattimento: ${this.list.join(', ') || 'nessuno'}` +
      (opp ? ` · ora: ${opp}` : '')
    );
  }
}

/** La versione 1 conteneva incantesimi imparati per errore: si riparte dal predefinito. */
export function parseTargetFile(json: string | null): string[] | undefined {
  if (!json) return undefined;
  const d = JSON.parse(json) as { versione?: unknown; incantesimi?: unknown };
  return d.versione === 2 && Array.isArray(d.incantesimi)
    ? d.incantesimi.filter((x): x is string => typeof x === 'string')
    : undefined;
}

export function serializeTargetFile(spells: string[]): string {
  return JSON.stringify({ versione: 2, incantesimi: spells });
}
