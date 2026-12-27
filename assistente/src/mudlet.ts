import { parseXml, type XmlNode } from './xml';

/**
 * Legge un profilo o un pacchetto Mudlet (.xml). La parte `HostPackage` (impostazioni e dati di
 * connessione) e le variabili salvate non si guardano mai: potrebbero contenere dati privati.
 */
export type MudletKind = 'alias' | 'trigger' | 'timer' | 'tasto' | 'pulsante' | 'script';

export type PatternKind =
  'testo' | 'regex' | 'inizio' | 'esatto' | 'lua' | 'righe' | 'colore' | 'prompt';

const PATTERN_KINDS: PatternKind[] = [
  'testo',
  'regex',
  'inizio',
  'esatto',
  'lua',
  'righe',
  'colore',
  'prompt',
];

export interface MudletItem {
  tipo: MudletKind;
  nome: string;
  /** Cartelle che lo contengono, dalla più esterna. */
  cartelle: string[];
  /** Pacchetto Mudlet da cui viene, vuoto se è dell'utente. */
  pacchetto: string;
  /** Acceso, e accese tutte le cartelle che lo contengono. */
  attivo: boolean;
  codice: string;
  /** Comando semplice (campo a parte, si manda prima del codice). */
  comando: string;
  /** Alias: una regex. Trigger: uno o più pattern. */
  pattern: { testo: string; tipo: PatternKind }[];
  /** Trigger: tutti i pattern devono scattare (AND su più righe). */
  tutti?: boolean;
  /** Trigger o timer che dipende da un altro: il nome di quello che lo contiene. */
  catena?: string;
  /** Trigger: colora il testo trovato (colore CSS). */
  colore?: string;
  suono?: boolean;
  /** Trigger: scatta per ogni occorrenza nella riga. */
  ripeti?: boolean;
  /** Timer: intervallo in millisecondi. */
  ogni?: number;
  tasto?: { codice: number; modificatori: number };
  /** Pulsante a due stati: comando di quando si rialza. */
  comandoSu?: string;
}

const KIND: Record<string, MudletKind> = {
  Alias: 'alias',
  Trigger: 'trigger',
  Timer: 'timer',
  Key: 'tasto',
  Action: 'pulsante',
  Script: 'script',
};

const child = (n: XmlNode, tag: string) => n.figli.find((c) => c.tag === tag);
const text = (n: XmlNode, ...tags: string[]) => {
  for (const t of tags) {
    const c = child(n, t);
    if (c?.testo) return c.testo;
  }
  return '';
};

function duration(t: string): number {
  const m = /^(\d+):(\d+):(\d+)(?:\.(\d+))?$/.exec(t.trim());
  if (!m) return 0;
  const ms = Number((m[4] ?? '0').padEnd(3, '0').slice(0, 3));
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + ms;
}

interface Context {
  cartelle: string[];
  pacchetto: string;
  attivo: boolean;
  catena?: string;
}

function read(n: XmlNode, tipo: MudletKind, ctx: Context): MudletItem {
  const it: MudletItem = {
    tipo,
    nome: text(n, 'name').trim(),
    cartelle: ctx.cartelle,
    pacchetto: text(n, 'packageName').trim() || ctx.pacchetto,
    attivo: ctx.attivo && n.attr.isActive !== 'no',
    codice: text(n, 'script').trim(),
    comando: text(n, 'command', 'mCommand', 'commandButtonDown').trim(),
    pattern: [],
  };
  if (ctx.catena !== undefined) it.catena = ctx.catena;
  if (tipo === 'alias') {
    const regex = text(n, 'regex');
    if (regex) it.pattern.push({ testo: regex, tipo: 'regex' });
  } else if (tipo === 'trigger') {
    const codes = child(n, 'regexCodeList')?.figli ?? [];
    const kinds = child(n, 'regexCodePropertyList')?.figli ?? [];
    codes.forEach((c, i) => {
      const tipoPattern = PATTERN_KINDS[Number(kinds[i]?.testo ?? 0)] ?? 'lua';
      if (c.testo || tipoPattern === 'prompt')
        it.pattern.push({ testo: c.testo, tipo: tipoPattern });
    });
    if (n.attr.isMultiline === 'yes' && it.pattern.length > 1) it.tutti = true;
    if (n.attr.isPerlSlashGOption === 'yes') it.ripeti = true;
    if (n.attr.isSoundTrigger === 'yes' && text(n, 'mSoundFile')) it.suono = true;
    const fg = text(n, 'mFgColor').trim();
    if (n.attr.isColorizerTrigger === 'yes' && fg && fg !== 'transparent') it.colore = fg;
  } else if (tipo === 'timer') it.ogni = duration(text(n, 'time'));
  else if (tipo === 'tasto')
    it.tasto = {
      codice: Number(text(n, 'keyCode')),
      modificatori: Number(text(n, 'keyModifier')) >>> 0,
    };
  else if (tipo === 'pulsante') {
    const su = text(n, 'commandButtonUp').trim();
    if (su) it.comandoSu = su;
  }
  return it;
}

function walk(n: XmlNode, ctx: Context, out: MudletItem[]): void {
  for (const c of n.figli) {
    const folder = c.tag.endsWith('Group');
    const tipo = KIND[folder ? c.tag.slice(0, -5) : c.tag];
    if (!tipo) continue;
    const it = read(c, tipo, ctx);
    // una cartella conta come voce solo se fa qualcosa di suo
    if (!folder || it.codice || it.comando || it.colore) out.push(it);
    const next: Context = {
      cartelle:
        folder || c.figli.some((x) => x.tag in KIND) ? [...ctx.cartelle, it.nome] : ctx.cartelle,
      pacchetto: it.pacchetto,
      attivo: it.attivo,
      catena:
        it.pattern.length && tipo === 'trigger'
          ? it.nome
          : tipo === 'timer' && !folder
            ? it.nome
            : ctx.catena,
    };
    walk(c, next, out);
  }
}

export function readMudlet(xml: string): MudletItem[] {
  const root = parseXml(xml);
  if (root.tag !== 'MudletPackage') throw new Error('Non è un file di Mudlet.');
  const out: MudletItem[] = [];
  for (const p of root.figli) {
    if (p.tag === 'HostPackage' || p.tag === 'VariablePackage') continue;
    walk(p, { cartelle: [], pacchetto: '', attivo: true }, out);
  }
  return out;
}
