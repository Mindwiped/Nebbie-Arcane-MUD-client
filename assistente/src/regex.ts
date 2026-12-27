/** Regex di Mudlet (PCRE) → JavaScript con il flag `u`, quello che usa il client. */
export class RegexError extends Error {}

export interface JsRegex {
  js: string;
  /** Gruppi con nome → numero. */
  nomi: Record<string, number>;
  gruppi: number;
  /** Ha una `|` fuori da ogni parentesi. */
  alternativa: boolean;
}

const SYNTAX = '^$\\.*+?()[]{}|/';
const POSIX: Record<string, string> = {
  alpha: '\\p{L}',
  digit: '0-9',
  alnum: '\\p{L}0-9',
  space: '\\s',
  upper: '\\p{Lu}',
  lower: '\\p{Ll}',
  word: '\\w',
  xdigit: '0-9A-Fa-f',
};
const no = (cosa: string): never => {
  throw new RegexError(`la regex usa ${cosa}, che nel client non esiste`);
};
const isLetter = (c: string) => c.toLowerCase() !== c.toUpperCase();
const both = (c: string) => c.toLowerCase() + c.toUpperCase();

export const escapeRegex = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

export function toJs(pcre: string): JsRegex {
  let s = pcre;
  let ci = false;
  const flags = /^(\^?)\(\?([a-zA-Z]+)\)/.exec(s);
  if (flags) {
    if (/[^i]/.test(flags[2])) no(`l'opzione (?${flags[2]})`);
    ci = true;
    s = flags[1] + s.slice(flags[0].length);
  }
  let out = '';
  let depth = 0;
  let alternativa = false;
  let gruppi = 0;
  const nomi: Record<string, number> = {};

  const readClass = (start: number): number => {
    let i = start + 1;
    out += '[';
    if (s[i] === '^') out += s[i++];
    let first = true;
    let afterSet = false;
    for (; ; first = false) {
      const c = s[i];
      if (c === undefined) no('una classe [ mai chiusa');
      if (c === ']' && !first) break;
      const posix = /^\[:(\w+):\]/.exec(s.slice(i));
      if (posix) {
        out += POSIX[posix[1]] ?? no(posix[0]);
        i += posix[0].length;
        afterSet = true;
        continue;
      }
      if (c === '\\') {
        const e = s[i + 1] ?? '';
        i += 2;
        afterSet = false;
        if (e === 'h') out += ' \\t';
        else if (/[dDwWsS]/.test(e)) {
          out += `\\${e}`;
          afterSet = true;
        } else if (/[bnrtfv]/.test(e)) out += `\\${e}`;
        else if (e === 'x') out += '\\x';
        else if (/[pP]/.test(e)) {
          const p = /^\{[^}]+\}/.exec(s.slice(i)) ?? no(`\\${e}`);
          out += `\\${e}${p[0]}`;
          i += p[0].length;
          afterSet = true;
        } else if (/[a-zA-Z0-9]/.test(e)) no(`\\${e} in una classe`);
        else out += SYNTAX.includes(e) || e === '-' ? `\\${e}` : e;
        continue;
      }
      if (c === '-' && afterSet && s[i + 1] !== ']') out += '\\-';
      else if (ci && isLetter(c)) {
        if (s[i + 1] === '-' && s[i + 2] && s[i + 2] !== ']' && s[i + 2] !== '\\') {
          const [a, b] = [c, s[i + 2]];
          if (!isLetter(b)) no('un intervallo misto con (?i)');
          out += `${a.toLowerCase()}-${b.toLowerCase()}${a.toUpperCase()}-${b.toUpperCase()}`;
          i += 2;
        } else out += both(c);
      } else out += c === ']' || c === '[' ? `\\${c}` : c;
      afterSet = false;
      i++;
    }
    out += ']';
    return i;
  };

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const e = s[++i] ?? no('una \\ finale');
      if (e === 'Q') {
        const end = s.indexOf('\\E', i + 1);
        out += escapeRegex(s.slice(i + 1, end < 0 ? undefined : end));
        i = end < 0 ? s.length : end + 1;
      } else if (e === 'h') out += '[ \\t]';
      else if (e === 'A') out += '^';
      else if (e === 'Z' || e === 'z') out += '$';
      else if (e === 'p' || e === 'P') {
        const p = /^\{[^}]+\}/.exec(s.slice(i + 1)) ?? no(`\\${e}`);
        out += `\\${e}${p[0]}`;
        i += p[0].length;
      } else if (/[dDwWsSbBnrtfvx1-9]/.test(e)) out += `\\${e}`;
      else if (/[a-zA-Z0]/.test(e)) no(`\\${e}`);
      else out += SYNTAX.includes(e) ? `\\${e}` : e;
    } else if (c === '[') i = readClass(i);
    else if (c === '(') {
      depth++;
      if (s[i + 1] !== '?') {
        gruppi++;
        out += '(';
        continue;
      }
      const rest = s.slice(i);
      const nome = /^\(\?(?:P?<([A-Za-z_]\w*)>|'([A-Za-z_]\w*)')/.exec(rest);
      const plain = /^\(\?(?::|=|!|<=|<!)/.exec(rest);
      const back = /^\(\?P=(\w+)\)/.exec(rest);
      if (nome) {
        nomi[nome[1] ?? nome[2]] = ++gruppi;
        out += `(?<${nome[1] ?? nome[2]}>`;
        i += nome[0].length - 1;
      } else if (plain) {
        out += plain[0];
        i += plain[0].length - 1;
      } else if (back) {
        depth--;
        out += `\\k<${back[1]}>`;
        i += back[0].length - 1;
      } else no(`${rest.slice(0, 4)}…`);
    } else if (c === ')') {
      depth--;
      out += c;
    } else if (c === '|') {
      if (depth === 0) alternativa = true;
      out += c;
    } else if (c === '{') {
      const q = /^\{\d+(?:,\d*)?\}/.exec(s.slice(i));
      if (!q && /^\{,\d+\}/.test(s.slice(i))) no('{,n}');
      if (!q) out += '\\{';
      else {
        out += q[0];
        i += q[0].length - 1;
        if (s[i + 1] === '+') no('un quantificatore possessivo');
      }
    } else if (c === '}' || c === ']') out += `\\${c}`;
    else if ((c === '*' || c === '+' || c === '?') && s[i + 1] === '+')
      no('un quantificatore possessivo');
    else out += ci && isLetter(c) ? `[${both(c)}]` : c;
  }
  try {
    new RegExp(out, 'u');
  } catch (e) {
    throw new RegexError(`regex non valida (${(e as Error).message})`);
  }
  return { js: out, nomi, gruppi, alternativa };
}

/**
 * `^k(?: (.+))?$` → `^k$` e `^k (.+)$`: un alias con un solo argomento facoltativo diviso nei
 * due casi. Il client toglie gli spazi finali dal comando, quindi scritto = non vuoto.
 */
export function splitOptional(r: JsRegex): { senza: string; con: string } | null {
  if (r.gruppi !== 1) return null;
  const m = /^(\^(?:[^()|\\]|\\.)*)\(\?:((?: |\\s)\+?\((?:[^()|\\]|\\.)*\))\)\?\$$/.exec(r.js);
  return m ? { senza: `${m[1]}$`, con: `${m[1]}${m[2]}$` } : null;
}

/**
 * Pattern di un alias. Il client lo àncora sempre all'inizio e alla fine, Mudlet no: se manca un
 * àncora si aggiunge quello che serve perché riconosca gli stessi comandi. `intero`: `$0` è
 * ancora il testo trovato da Mudlet e non tutto il comando.
 */
export function aliasPattern(r: JsRegex): { pattern: string; intero: boolean } {
  const start = r.js.startsWith('^');
  const end = /(?:^|[^\\])(?:\\\\)*\$$/.test(r.js);
  if (!r.alternativa) {
    if (start && end) return { pattern: r.js, intero: true };
    if (start) return { pattern: `${r.js}.*$`, intero: false };
  }
  return { pattern: `^(?:.*?(?:${r.js}).*)$`, intero: false };
}
