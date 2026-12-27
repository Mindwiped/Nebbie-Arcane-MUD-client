/**
 * Interprete simbolico del Lua semplice che si trova in alias, trigger, timer e tasti: `send`,
 * testo e gruppi della regex uniti con `..`, `if` sul gruppo scritto o no. Non esegue niente:
 * segue tutte le strade possibili e ricava un solo modello di comandi per il client. Se una
 * parte non si può dire con certezza lancia `LuaUnsupported`: meglio non tradurre che tradurre
 * male.
 */
export class LuaUnsupported extends Error {}
/** Con e senza argomento fa cose diverse: si può tradurre solo separando i due casi. */
export class ArgumentMatters extends LuaUnsupported {
  constructor() {
    super("comandi diversi se l'argomento manca");
  }
}
const no = (m: string): never => {
  throw new LuaUnsupported(m);
};

// ---------- lettura ----------

type Tok = { t: 'nome' | 'num' | 'str' | 'op' | 'fine'; v: string };
const KEYWORDS_NO = new Set(['function', 'for', 'while', 'repeat', 'goto', 'break', 'do']);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const long = (at: number): [string, number] | null => {
    const m = /^\[(=*)\[/.exec(src.slice(at));
    if (!m) return null;
    const end = src.indexOf(`]${m[1]}]`, at + m[0].length);
    if (end < 0) return no('un testo [[ mai chiuso');
    return [src.slice(at + m[0].length, end).replace(/^\n/, ''), end + m[0].length];
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (src.startsWith('--', i)) {
      const l = long(i + 2);
      if (l) i = l[1];
      else {
        const nl = src.indexOf('\n', i);
        i = nl < 0 ? src.length : nl;
      }
      continue;
    }
    if (c === '[') {
      const l = long(i);
      if (l) {
        out.push({ t: 'str', v: l[0] });
        i = l[1];
        continue;
      }
    }
    if (c === '"' || c === "'") {
      let v = '';
      for (i++; src[i] !== c; i++) {
        if (src[i] === undefined || src[i] === '\n') no('un testo mai chiuso');
        if (src[i] !== '\\') {
          v += src[i];
          continue;
        }
        const e = src[++i];
        const num = /^\d{1,3}/.exec(src.slice(i));
        const esc: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\n': '\n' };
        if (num) {
          v += String.fromCharCode(Number(num[0]));
          i += num[0].length - 1;
        } else if (e in esc) v += esc[e];
        else if (/[abfvxzu]/.test(e)) no(`\\${e} in un testo`);
        else v += e;
      }
      i++;
      out.push({ t: 'str', v });
      continue;
    }
    const w = /^[A-Za-z_]\w*/.exec(src.slice(i)) ?? null;
    const n = w ? null : /^(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)/.exec(src.slice(i));
    const o =
      w || n ? null : /^(?:\.\.\.|\.\.|==|~=|<=|>=|[-+*/%^#<>=(){}[\];:,.])/.exec(src.slice(i));
    const m = w ?? n ?? o ?? no(`il carattere ${c}`);
    out.push({ t: w ? 'nome' : n ? 'num' : 'op', v: m[0] });
    i += m[0].length;
  }
  out.push({ t: 'fine', v: '' });
  return out;
}

type Expr =
  | { k: 'str'; v: string }
  | { k: 'num'; v: number }
  | { k: 'lit'; v: true | false | null }
  | { k: 'var'; v: string }
  | { k: 'idx'; o: Expr; i: Expr }
  | { k: 'call'; f: string; a: Expr[] }
  | { k: 'un'; op: string; e: Expr }
  | { k: 'bin'; op: string; l: Expr; r: Expr };
type Stat =
  | { k: 'set'; nome: string; locale: boolean; e: Expr }
  | { k: 'call'; e: Expr & { k: 'call' } }
  | { k: 'if'; rami: { c: Expr | null; b: Stat[] }[] }
  | { k: 'return' };

const PREC: Record<string, number> = {
  or: 1,
  and: 2,
  '==': 3,
  '~=': 3,
  '<': 3,
  '>': 3,
  '<=': 3,
  '>=': 3,
  '..': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};

const mentions = (e: Expr, nomi: string[]): boolean => {
  if (e.k === 'var') return nomi.includes(e.v);
  if (e.k === 'idx') return mentions(e.o, nomi) || mentions(e.i, nomi);
  if (e.k === 'call') return e.a.some((x) => mentions(x, nomi));
  if (e.k === 'un') return mentions(e.e, nomi);
  return e.k === 'bin' && (mentions(e.l, nomi) || mentions(e.r, nomi));
};

function parse(src: string): Stat[] {
  const toks = tokenize(src);
  let p = 0;
  const is = (v: string) => toks[p].t !== 'str' && toks[p].v === v;
  const eat = (v: string) => (is(v) ? (p++, true) : false);
  const need = (v: string) => {
    if (!eat(v)) no(`"${toks[p].v || 'fine del codice'}" dove mi aspettavo "${v}"`);
  };
  const name = () => (toks[p].t === 'nome' ? toks[p++].v : no(`"${toks[p].v}"`));
  const args = (): Expr[] => {
    if (toks[p].t === 'str') return [{ k: 'str', v: toks[p++].v }];
    need('(');
    const a: Expr[] = [];
    if (!is(')'))
      do a.push(expr(0));
      while (eat(','));
    need(')');
    return a;
  };
  /** `string.gsub`, `Percorsi.toggle`: il nome completo della funzione chiamata. */
  const path = (e: Expr): string => {
    if (e.k === 'var') return e.v;
    if (e.k === 'idx' && e.i.k === 'str') return `${path(e.o)}.${e.i.v}`;
    return no('una funzione calcolata');
  };
  const primary = (): Expr => {
    const t = toks[p];
    let e: Expr;
    if (t.t === 'str') return (p++, { k: 'str', v: t.v });
    if (t.t === 'num') return (p++, { k: 'num', v: Number(t.v) });
    if (eat('true')) return { k: 'lit', v: true };
    if (eat('false')) return { k: 'lit', v: false };
    if (eat('nil')) return { k: 'lit', v: null };
    if (eat('(')) {
      e = expr(0);
      need(')');
    } else if (t.t === 'nome' && !KEYWORDS_NO.has(t.v)) e = { k: 'var', v: name() };
    else return no(t.v === '{' ? 'una tabella' : `"${t.v}"`);
    for (;;) {
      if (eat('.')) e = { k: 'idx', o: e, i: { k: 'str', v: name() } };
      else if (eat('[')) {
        e = { k: 'idx', o: e, i: expr(0) };
        need(']');
      } else if (is(':')) return no('metodi degli oggetti (:)');
      else if (is('(') || (toks[p].t === 'str' && (e.k === 'var' || e.k === 'idx')))
        e = { k: 'call', f: path(e), a: args() };
      else return e;
    }
  };
  const expr = (min: number): Expr => {
    let l: Expr;
    const u = toks[p].v;
    if (toks[p].t !== 'str' && (u === 'not' || u === '#' || u === '-')) {
      p++;
      l = { k: 'un', op: u, e: expr(7) };
    } else l = primary();
    for (;;) {
      const op = toks[p].t === 'str' ? '' : toks[p].v;
      const pr = Object.hasOwn(PREC, op) ? PREC[op] : 0;
      if (pr === 0 || pr <= min) return l;
      p++;
      l = { k: 'bin', op, l, r: expr(op === '..' ? pr - 1 : pr) };
    }
  };
  const block = (ends: string[]): Stat[] => {
    const out: Stat[] = [];
    while (!ends.some((e) => (e === '' ? toks[p].t === 'fine' : is(e)))) {
      if (eat(';')) continue;
      if (toks[p].t === 'fine') no('un blocco senza end');
      if (KEYWORDS_NO.has(toks[p].v) && toks[p].t === 'nome')
        no(toks[p].v === 'function' ? 'funzioni proprie' : `cicli o blocchi (${toks[p].v})`);
      if (eat('if')) {
        const rami: { c: Expr | null; b: Stat[] }[] = [];
        do {
          const c = expr(0);
          need('then');
          rami.push({ c, b: block(['elseif', 'else', 'end']) });
        } while (eat('elseif'));
        if (eat('else')) rami.push({ c: null, b: block(['end']) });
        need('end');
        out.push({ k: 'if', rami });
      } else if (eat('return')) {
        if (!ends.some((e) => (e === '' ? toks[p].t === 'fine' : is(e))) && !is(';')) {
          // `return send(…)`
          const e = primary();
          if (e.k !== 'call') return no('un valore restituito');
          out.push({ k: 'call', e });
        }
        out.push({ k: 'return' });
      } else if (eat('local')) {
        if (is('function')) no('funzioni proprie');
        const nomi = [name()];
        while (eat(',')) nomi.push(name());
        const valori: Expr[] = [];
        if (eat('='))
          do valori.push(expr(0));
          while (eat(','));
        // `local a, b = b, a`: i valori si calcolano tutti prima, qui no
        if (nomi.length > 1 && valori.some((v) => v.k === 'call' || mentions(v, nomi)))
          no('più variabili insieme');
        nomi.forEach((nome, i) =>
          out.push({ k: 'set', nome, locale: true, e: valori[i] ?? { k: 'lit', v: null } }),
        );
      } else {
        const e = primary();
        if (e.k === 'call') out.push({ k: 'call', e });
        else if (e.k === 'var' && eat('='))
          out.push({ k: 'set', nome: e.v, locale: false, e: expr(0) });
        else if (is('=')) no('valori salvati in tabelle');
        else no(`"${toks[p].v}"`);
      }
    }
    return out;
  };
  return block(['']);
}

// ---------- esecuzione simbolica ----------

interface Str {
  t: 'str';
  p: ({ lit: string } | { g: number } | { pg: true })[];
}
type Val =
  Str | { t: 'num'; n: number } | { t: 'lit'; v: true | false | null } | { t: 'boh'; nome: string };

/** Com'è un gruppo in una delle strade: scritto, vuoto, o assente (nil). */
export type Shape = 'scritto' | 'vuoto' | 'nil';
class NeedShape extends Error {
  constructor(readonly g: number) {
    super();
  }
}
/** Lua si sarebbe fermato con un errore (testo unito a nil). */
class LuaCrash extends Error {}
class Return extends Error {}

export interface Command {
  /** Modello per il client: `$1`, `{pg}`, `;` già protetti. */
  testo: string;
  /** `expandAlias`: anche in Mudlet passa dagli alias. */
  alias: boolean;
}

export interface LuaResult {
  comandi: Command[];
  nascondi: boolean;
  colore?: string;
  note: string[];
}

interface Path extends LuaResult {
  forme: Map<number, Shape>;
}

/** Testo mandato da Mudlet → comandi del client (`;;` separa, un `;` da solo è testo). */
export function splitCommands(t: string): string[] {
  const cmds = t.split(';;').map((c) => c.trim());
  for (const c of cmds) {
    if (!c) no('un invio vuoto');
    if (/^#\d+\s/.test(c)) no('un comando che comincia con #numero');
  }
  return cmds.map((c) => c.replace(/;/g, '\\;'));
}

const ECHO = new Set(['echo', 'cecho', 'decho', 'hecho', 'print', 'debugc']);
const SELECT = new Set([
  'selectString',
  'selectCurrentLine',
  'selectCaptureGroup',
  'deselect',
  'resetFormat',
]);
const LINES = new Set(['line', 'multimatches', 'command']);

const lit = (s: string): Str => ({ t: 'str', p: s ? [{ lit: s }] : [] });

function run(ast: Stat[], nomi: Record<string, number>, forme: Map<number, Shape>): Path {
  const env = new Map<string, Val>();
  const out: Path = { comandi: [], nascondi: false, note: [], forme };
  const note = (t: string) => void (out.note.includes(t) || out.note.push(t));

  const str = (v: Val): Str => {
    if (v.t === 'num') return lit(String(v.n));
    if (v.t === 'str') {
      const p: Str['p'] = [];
      for (const x of v.p) {
        if (!('g' in x) || x.g === 0) p.push(x);
        else {
          const f = forme.get(x.g);
          if (f === 'nil') throw new LuaCrash();
          if (f !== 'vuoto') p.push(x);
        }
      }
      return { t: 'str', p };
    }
    if (v.t === 'boh') return no(`la variabile ${v.nome}, decisa altrove`);
    throw new LuaCrash();
  };
  /** Gruppo da solo: vero, vuoto o nil dipende da cosa si è scritto. */
  const group = (v: Val): number | null =>
    v.t === 'str' && v.p.length === 1 && 'g' in v.p[0] && v.p[0].g > 0 ? v.p[0].g : null;
  const shape = (g: number): Shape => {
    const f = forme.get(g);
    if (!f) throw new NeedShape(g);
    return f;
  };
  const truthy = (v: Val): boolean => {
    if (v.t === 'lit') return v.v !== null && v.v !== false;
    if (v.t === 'boh') return no(`la variabile ${v.nome}, decisa altrove`);
    const g = group(v);
    return g === null || shape(g) !== 'nil';
  };
  const equal = (a: Val, b: Val): boolean => {
    const ga = group(a);
    if (ga === null && group(b) !== null) return equal(b, a);
    if (ga !== null) {
      if (b.t === 'lit') return b.v === null && shape(ga) === 'nil';
      if (b.t === 'str' && b.p.length === 0) return shape(ga) === 'vuoto';
      if (shape(ga) !== 'scritto') return false;
      return no('scelte diverse secondo quello che scrivi');
    }
    if (a.t === 'boh' || b.t === 'boh')
      return no(
        `la variabile ${(a.t === 'boh' ? a : (b as { nome: string })).nome}, decisa altrove`,
      );
    if (a.t !== b.t) return false;
    if (a.t === 'num') return a.n === (b as typeof a).n;
    if (a.t === 'lit') return a.v === (b as typeof a).v;
    const [x, y] = [a.p, (b as Str).p];
    if (!x.length || !y.length) return x.length === y.length;
    if (x.every((q) => 'lit' in q) && y.every((q) => 'lit' in q))
      return JSON.stringify(x) === JSON.stringify(y);
    return no('confronti tra testi');
  };
  const ev = (e: Expr): Val => {
    switch (e.k) {
      case 'str':
        return lit(e.v);
      case 'num':
        return { t: 'num', n: e.v };
      case 'lit':
        return { t: 'lit', v: e.v };
      case 'var':
        if (env.has(e.v)) return env.get(e.v)!;
        if (LINES.has(e.v) || e.v === 'matches') return no(`${e.v} intero`);
        return { t: 'boh', nome: e.v };
      case 'idx': {
        if (e.o.k !== 'var' || e.o.v !== 'matches' || env.has('matches'))
          return no('tabelle proprie');
        const i = ev(e.i);
        let g = -1;
        if (i.t === 'num') g = i.n - 1;
        else if (i.t === 'str' && i.p.length === 1 && 'lit' in i.p[0]) g = nomi[i.p[0].lit] ?? -1;
        if (!Number.isInteger(g) || g < 0) return no('un gruppo della regex che non esiste');
        if (g > 9) return no('più di 9 gruppi');
        return { t: 'str', p: [{ g }] };
      }
      case 'call': {
        if (e.f === 'getCharacterName' && !e.a.length) return { t: 'str', p: [{ pg: true }] };
        if (e.f === 'tostring' && e.a.length === 1) {
          const v = ev(e.a[0]);
          const g = group(v);
          return g !== null && shape(g) === 'nil' ? lit('nil') : str(v);
        }
        return no(`la funzione ${e.f}`);
      }
      case 'un':
        if (e.op === 'not') return { t: 'lit', v: !truthy(ev(e.e)) };
        if (e.op === '-') {
          const v = ev(e.e);
          if (v.t === 'num') return { t: 'num', n: -v.n };
        }
        return no(`calcoli (${e.op})`);
      case 'bin': {
        if (e.op === 'and' || e.op === 'or') {
          const l = ev(e.l);
          if (l.t === 'boh') {
            // `pgnome or getCharacterName()`: una variabile propria con il nome del pg
            const r = e.op === 'or' ? ev(e.r) : l;
            if (r.t === 'str' && r.p.length === 1 && 'pg' in r.p[0]) {
              note(`usa il nome del personaggio collegato (in Mudlet poteva deciderlo ${l.nome})`);
              return r;
            }
            return no(`la variabile ${l.nome}, decisa altrove`);
          }
          return truthy(l) === (e.op === 'and') ? ev(e.r) : l;
        }
        const [l, r] = [ev(e.l), ev(e.r)];
        if (e.op === '==') return { t: 'lit', v: equal(l, r) };
        if (e.op === '~=') return { t: 'lit', v: !equal(l, r) };
        if (e.op === '..') return { t: 'str', p: [...str(l).p, ...str(r).p] };
        return no(`calcoli (${e.op})`);
      }
    }
  };
  const template = (v: Val): string[] => {
    let t = '';
    for (const q of str(v).p) {
      if ('g' in q) t += `$${q.g}`;
      else if ('pg' in q) t += '{pg}';
      else {
        if (/\$\d/.test(q.lit)) no('un $ seguito da un numero');
        if (/[\n\r]/.test(q.lit)) no('un comando su più righe');
        t += q.lit;
      }
    }
    return splitCommands(t);
  };
  const call = (f: string, a: Expr[]) => {
    if (f === 'send' || f === 'expandAlias' || f === 'sendAll') {
      const vals = a.map(ev);
      if (vals.some((v) => v.t === 'lit' && v.v === false))
        note('nel client il comando si vede sempre');
      const cmds = f === 'sendAll' ? vals.filter((v) => v.t !== 'lit') : vals.slice(0, 1);
      if (!cmds.length) no(`${f} senza comando`);
      for (const c of cmds)
        for (const t of template(c)) out.comandi.push({ testo: t, alias: f === 'expandAlias' });
    } else if (f === 'deleteLine') out.nascondi = true;
    else if (ECHO.has(f)) note('il messaggio che Mudlet scriveva a schermo non viene importato');
    else if (SELECT.has(f)) note('nel client si colora la riga intera');
    else if (f === 'fg' || f === 'setFgColor') {
      const v = a.map(ev);
      const last = v[v.length - 1];
      if (f === 'fg' && last?.t === 'str' && last.p.length === 1 && 'lit' in last.p[0])
        out.colore = last.p[0].lit.toLowerCase().replace(/[_ ]/g, '');
      else if (v.length >= 3 && v.slice(-3).every((x) => x.t === 'num'))
        out.colore = `#${v
          .slice(-3)
          .map((x) => (x as { n: number }).n.toString(16).padStart(2, '0'))
          .join('')}`;
      else no('un colore calcolato');
    } else no(`la funzione ${f}`);
  };
  const exec = (b: Stat[]) => {
    for (const s of b) {
      if (s.k === 'set') {
        if (!s.locale && !env.has(s.nome)) no(`la variabile globale ${s.nome}`);
        env.set(s.nome, ev(s.e));
      } else if (s.k === 'call') call(s.e.f, s.e.a);
      else if (s.k === 'return') throw new Return();
      else {
        const r = s.rami.find((x) => x.c === null || truthy(ev(x.c)));
        if (r) exec(r.b);
      }
    }
  };
  try {
    exec(ast);
  } catch (e) {
    if (!(e instanceof Return)) throw e;
  }
  return out;
}

/** Tutte le strade possibili; quelle in cui Lua si fermava con un errore si scartano. */
function explore(
  ast: Stat[],
  nomi: Record<string, number>,
  fisse: Map<number, Shape>,
): { strade: Path[]; errori: boolean } {
  const strade: Path[] = [];
  let errori = false;
  const visit = (forme: Map<number, Shape>) => {
    try {
      strade.push(run(ast, nomi, forme));
    } catch (e) {
      if (e instanceof LuaCrash) errori = true;
      else if (e instanceof NeedShape) {
        if (forme.size >= 3) no('troppe scelte');
        for (const f of ['scritto', 'vuoto', 'nil'] as const) visit(new Map(forme).set(e.g, f));
      } else throw e;
    }
  };
  visit(fisse);
  return { strade, errori };
}

/** Il modello con i gruppi non scritti tolti, come lo manderebbe il client. */
const without = (p: Path, forme: Map<number, Shape>) =>
  p.comandi
    .map((c) =>
      c.testo
        .replace(/\$(\d)/g, (t, d: string) =>
          (forme.get(Number(d)) ?? 'scritto') === 'scritto' ? t : '',
        )
        .trim(),
    )
    .filter(Boolean);

/** `fisse`: gruppi di cui si sa già se ci sono (per tradurre i due casi separati). */
export function translateLua(
  src: string,
  nomi: Record<string, number> = {},
  fisse: Map<number, Shape> = new Map(),
): LuaResult {
  const { strade, errori } = explore(parse(src), nomi, fisse);
  const full = strade.find((s) => [...s.forme].every(([g, f]) => fisse.has(g) || f === 'scritto'));
  if (!full) return no('un codice che dà errore anche in Mudlet');
  for (const s of strade) {
    const same =
      JSON.stringify(without(full, s.forme)) === JSON.stringify(s.comandi.map((c) => c.testo)) &&
      s.nascondi === full.nascondi &&
      s.colore === full.colore;
    if (!same) throw new ArgumentMatters();
  }
  const note = [...new Set(strade.flatMap((s) => s.note))];
  if (errori) note.push("senza argomento in Mudlet dava errore, nel client manda il comando com'è");
  const { comandi, nascondi, colore } = full;
  return { comandi, nascondi, note, ...(colore ? { colore } : {}) };
}

/** Funzioni chiamate in un codice qualsiasi (per spiegare cosa fa quello che non si traduce). */
export function calledFunctions(src: string): string[] {
  const clean = src
    .replace(/--\[\[[\s\S]*?\]\]|--[^\n]*/g, '')
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
  const own = new Set([...clean.matchAll(/function\s+([\w.:]+)/g)].map((m) => m[1]));
  const words = new Set([
    'if',
    'and',
    'or',
    'not',
    'function',
    'return',
    'while',
    'for',
    'elseif',
    'in',
    'until',
  ]);
  const out = [...clean.matchAll(/(?<![\w.:])([A-Za-z_][\w.:]*)\s*\(/g)].map((m) => m[1]);
  return [...new Set(out)].filter((f) => !own.has(f) && !words.has(f));
}
