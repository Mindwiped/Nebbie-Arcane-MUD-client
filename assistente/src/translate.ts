import { AutomationEngine, substitute } from '../../src/core/automation/engine';
import {
  aliasRegex,
  GLOBAL,
  newAlias,
  newTrigger,
  validateAlias,
  validateTrigger,
  type Alias,
  type Trigger,
} from '../../src/core/automation/model';
import { newButton, validateButton, type ActionButton } from '../../src/core/buttons/model';
import { newScriptId, type UserScript } from '../../src/core/scripts/scripts';
import { DEFAULT_TABLE, expandSpell, type SpellTable } from '../../src/nebbie/spells/abbreviations';
import {
  ArgumentMatters,
  calledFunctions,
  LuaUnsupported,
  splitCommands,
  translateLua,
  type Command,
  type LuaResult,
  type Shape,
} from './lua';
import type { MudletItem } from './mudlet';
import { aliasPattern, escapeRegex, RegexError, splitOptional, toJs, type JsRegex } from './regex';

/**
 * - `pronto`: tradotto, fa le stesse cose;
 * - `esiste`: il client lo fa già (se c'è una traduzione si può importare lo stesso);
 * - `rivedere`: serve l'utente, `motivo` dice perché;
 * - `no`: non ha senso nel client, o in Mudlet non faceva niente.
 */
export type Status = 'pronto' | 'esiste' | 'rivedere' | 'no';

export interface Translation {
  voce: MudletItem;
  stato: Status;
  motivo: string;
  note: string[];
  alias: Alias[];
  trigger: Trigger[];
  pulsanti: ActionButton[];
  script: UserScript[];
}

class Review extends Error {}

/** Pacchetti Mudlet noti → cosa c'è al loro posto nel client. */
const PACKAGES: [RegExp, Status, string][] = [
  [/^generic_mapper$/, 'esiste', 'mappa di serie di Mudlet: il client ha la sua'],
  [/^mudlet-base-ui$/, 'esiste', 'finestre di serie di Mudlet: ci sono i pannelli del client'],
  [
    /^(echo|run-lua-code(-v\d+)?|deleteOldProfiles|enable-accessibility|gui-drop|mpkg)$/i,
    'no',
    'strumento di serie di Mudlet, serve solo a Mudlet',
  ],
  [/^mappa_automatica/, 'esiste', 'il client ha la sua mappa'],
  [/^percorsi_ui/, 'esiste', 'il client ha il pannello Percorsi'],
  [/^eqset/, 'esiste', 'il client ha i set nel pannello Equipaggiamento'],
  [/^(oggetti_ui|identi_mudlet)/, 'esiste', 'il client ha il pannello Reliquiario'],
  [/^XpTracker/, 'esiste', 'il client ha le statistiche di sessione'],
  [/^fabbro_riparazioni/, 'esiste', 'il client ha il modulo Fabbro'],
];

const quote = (v: string[]) => v.join('; ');

function knownPackage(it: MudletItem): [Status, string] | null {
  const name = it.pacchetto.replace(/\s*\(\d+\)$/, '');
  const p = PACKAGES.find(([re]) => re.test(name));
  return p ? [p[1], p[2]] : null;
}

/** Comandi della voce: prima il campo "comando", poi il codice Lua. */
function actions(
  it: MudletItem,
  nomi: Record<string, number>,
  fisse?: Map<number, Shape>,
): LuaResult {
  const res: LuaResult = it.codice
    ? translateLua(it.codice, nomi, fisse)
    : { comandi: [], nascondi: false, note: [] };
  if (it.comando) {
    if (/\$\d/.test(it.comando)) throw new Review('il comando ha un $ seguito da un numero');
    const own: Command[] = splitCommands(it.comando).map((testo) => ({ testo, alias: true }));
    res.comandi = [...own, ...res.comandi];
  }
  return res;
}

const join = (c: Command[]) => c.map((x) => x.testo).join(';');
const groupsUsed = (c: Command[]) => [
  ...new Set(c.flatMap((x) => [...x.testo.matchAll(/\$(\d)/g)].map((m) => Number(m[1])))),
];

function cssColor(c: string, note: string[]): string {
  if (/^#[0-9a-f]{6}$/i.test(c) || (/^[a-z]+$/.test(c) && !c.startsWith('ansi'))) return c;
  note.push(`il colore ${c} non esiste nel client: scegline uno`);
  return '';
}

/** Un alias per quando l'argomento c'è e uno per quando manca. */
function translateTwoCases(
  it: MudletItem,
  t: Translation,
  re: JsRegex,
  due: { senza: string; con: string },
): void {
  const con = actions(it, re.nomi, new Map([[1, 'scritto']]));
  // un gruppo finale non scritto in Mudlet è nil (TAlias.cpp), non un testo vuoto
  let senza: LuaResult;
  try {
    senza = actions(it, re.nomi, new Map([[1, 'nil']]));
  } catch {
    // il codice si aspetta un testo vuoto
    senza = actions(it, re.nomi, new Map([[1, 'vuoto']]));
  }
  const add = (nome: string, pattern: string, r: LuaResult) => {
    if (!r.comandi.length) return;
    const a = { ...newAlias(''), nome, pattern, azione: join(r.comandi), attivo: it.attivo };
    const bad = validateAlias(a);
    if (bad.length) throw new Review(bad.join(' '));
    t.alias.push(a);
  };
  add(it.nome, due.con, con);
  add(`${it.nome} (senza argomento)`, due.senza, senza);
  if (!t.alias.length) throw new Review('in Mudlet scrive solo a schermo');
  t.note.push(...new Set([...con.note, ...senza.note]));
  t.note.push(
    t.alias.length === 2
      ? "diventa due alias: con l'argomento e senza"
      : "scatta solo nel caso in cui in Mudlet mandava qualcosa; nell'altro il testo va al MUD com'è",
  );
}

function translateAlias(it: MudletItem, t: Translation): void {
  if (!it.pattern.length) throw new Review('non ha un pattern');
  const re = toJs(it.pattern[0].testo);
  let res: LuaResult;
  try {
    res = actions(it, re.nomi);
  } catch (e) {
    const due = e instanceof ArgumentMatters ? splitOptional(re) : null;
    if (!due) throw e;
    translateTwoCases(it, t, re, due);
    return;
  }
  t.note.push(...res.note);
  if (!res.comandi.length) throw new Review('in Mudlet scrive solo a schermo');
  const { pattern, intero } = aliasPattern(re);
  const used = groupsUsed(res.comandi);
  if (used.includes(0) && !intero) throw new Review('usa solo la parte di comando riconosciuta');
  if (used.some((g) => g > re.gruppi)) throw new Review('usa un gruppo che la regex non ha');
  const a = {
    ...newAlias(''),
    nome: it.nome,
    pattern,
    azione: join(res.comandi),
    attivo: it.attivo,
  };
  const bad = validateAlias(a);
  if (bad.length) throw new Review(bad.join(' '));
  t.alias.push(a);
}

function translateTrigger(it: MudletItem, t: Translation): void {
  if (it.catena !== undefined) throw new Review(`scatta solo dopo il trigger "${it.catena}"`);
  if (it.tutti) throw new Review('aspetta più righe insieme');
  if (!it.pattern.length) throw new Review('non ha un testo da cercare');
  const parts: { tipo: Trigger['tipo']; pattern: string; re: JsRegex | null }[] = [];
  for (const p of it.pattern) {
    if (p.tipo === 'testo') parts.push({ tipo: 'testo', pattern: p.testo, re: null });
    else if (p.tipo === 'regex') {
      const re = toJs(p.testo);
      parts.push({ tipo: 'regex', pattern: re.js, re });
    } else if (p.tipo === 'inizio')
      parts.push({ tipo: 'regex', pattern: `^${escapeRegex(p.testo)}`, re: null });
    else if (p.tipo === 'esatto')
      parts.push({ tipo: 'regex', pattern: `^${escapeRegex(p.testo)}$`, re: null });
    else
      throw new Review(
        {
          lua: 'il pattern è una funzione Lua',
          righe: 'conta le righe passate',
          colore: 'riconosce un colore e non un testo',
          prompt: 'scatta a ogni prompt: nel client si fa con una regola',
        }[p.tipo],
      );
  }
  const names = JSON.stringify(parts[0].re?.nomi ?? {});
  if (parts.some((p) => JSON.stringify(p.re?.nomi ?? {}) !== names))
    throw new Review('i pattern hanno gruppi con nomi diversi');
  const res = actions(it, parts[0].re?.nomi ?? {});
  t.note.push(...res.note);
  if (it.suono) t.note.push('il suono non viene importato');
  if (it.ripeti && res.comandi.length)
    throw new Review('scatta per ogni occorrenza nella riga, nel client una volta sola');
  const comando = join(res.comandi);
  const css = res.colore ?? it.colore ?? '';
  const colore = css ? cssColor(css, t.note) : '';
  if (!comando && !colore && !res.nascondi) throw new Review('in Mudlet scrive solo a schermo');
  const used = groupsUsed(res.comandi);
  for (const p of parts)
    if (used.some((g) => g > (p.re?.gruppi ?? 0)))
      throw new Review('usa un gruppo che la regex non ha');
  const make = (tipo: Trigger['tipo'], pattern: string): Trigger => ({
    ...newTrigger(''),
    nome: it.nome,
    tipo,
    pattern,
    comando,
    colore,
    nascondi: res.nascondi,
    // quelli che mandano comandi arrivano spenti: li accende l'utente
    attivo: it.attivo && !comando,
  });
  // più pattern = basta uno. Un trigger solo, così una riga che ne contiene due scatta una volta
  if (parts.length === 1) t.trigger.push(make(parts[0].tipo, parts[0].pattern));
  else if (!used.length && names === '{}')
    t.trigger.push(
      make(
        'regex',
        parts
          .map((p) => (p.tipo === 'testo' ? escapeRegex(p.pattern) : p.pattern))
          .map((p) => `(?:${p})`)
          .join('|'),
      ),
    );
  else {
    for (const p of parts) t.trigger.push(make(p.tipo, p.pattern));
    t.note.push('diventa un trigger per ogni pattern');
  }
  if (parts.length > 1 && !used.length && parts.some((p) => /\\[1-9]/.test(p.pattern)))
    throw new Review('la regex richiama i propri gruppi');
  for (const x of t.trigger) {
    const bad = validateTrigger(x);
    if (bad.length) throw new Review(bad.join(' '));
  }
}

/** Codici Qt: F1 = 0x01000030; ⌥ = 0x08000000; il tastierino aggiunge 0x20000000. */
export function shortcut(codice: number, modificatori: number): string {
  if (modificatori === 0 && codice >= 0x01000030 && codice <= 0x0100003b)
    return `F${codice - 0x0100002f}`;
  if (modificatori === 0x08000000 && codice >= 0x30 && codice <= 0x39)
    return `Alt+${String.fromCharCode(codice)}`;
  return '';
}

function translateButton(it: MudletItem, t: Translation): void {
  if (it.comandoSu) throw new Review('è un pulsante a due stati');
  const res = actions(it, {});
  t.note.push(...res.note);
  if (!res.comandi.length) throw new Review('in Mudlet scrive solo a schermo');
  if (groupsUsed(res.comandi).length) throw new Review('usa i gruppi di una regex che non ha');
  const tasto = it.tasto ? shortcut(it.tasto.codice, it.tasto.modificatori) : '';
  if (it.tasto && !tasto)
    t.note.push(
      'quel tasto nel client non si può usare: diventa un pulsante, scegli F1-F12 o ⌥1-⌥0',
    );
  if (!it.attivo) t.note.push('in Mudlet era spento');
  const b = {
    ...newButton(GLOBAL),
    etichetta: it.nome || 'Mudlet',
    comando: join(res.comandi),
    tasto,
  };
  const bad = validateButton(b, []);
  if (bad.length) throw new Review(bad.join(' '));
  t.pulsanti.push(b);
}

function translateTimer(it: MudletItem, t: Translation): void {
  if (it.catena !== undefined) throw new Review(`parte solo dopo il timer "${it.catena}"`);
  const res = actions(it, {});
  t.note.push(...res.note);
  if (!res.comandi.length) throw new Review('in Mudlet scrive solo a schermo');
  if (groupsUsed(res.comandi).length) throw new Review('usa i gruppi di una regex che non ha');
  if (!it.ogni || it.ogni < 1000) throw new Review('si ripete più di una volta al secondo');
  t.script.push({
    id: newScriptId(),
    nome: it.nome || 'Timer',
    codice: `// Timer di Mudlet: ogni ${it.ogni / 1000} secondi\nnebbie.every(${it.ogni}, () => {\n  nebbie.send(${JSON.stringify(join(res.comandi))});\n});\n`,
    attivo: false,
  });
  t.note.push('diventa uno script, spento');
}

/** Cosa fa il codice che non si traduce, detto dalle funzioni che chiama. */
function explain(it: MudletItem): [Status, string] {
  const f = calledFunctions(it.codice);
  if (f.some((x) => /^(Geyser|Adjustable)\b|^(createLabel|createMiniConsole|createGauge)$/.test(x)))
    return ['no', 'crea finestre di Mudlet: nel client ci sono i pannelli'];
  const own = f.filter((x) => /^[A-Z]\w*\./.test(x));
  if (own.length)
    return ['rivedere', `usa funzioni di un altro script (${quote(own.slice(0, 3))})`];
  return ['rivedere', ''];
}

/** Il client lo fa già da solo? */
function builtIn(t: Translation, spells: Readonly<SpellTable>): string | null {
  const a = t.alias[0];
  if (t.alias.length === 1) {
    const word = /^\^(\w+)/.exec(a.pattern)?.[1];
    if (!word) return null;
    const m = [word, `${word} orco`].map((c) => {
      const g = aliasRegex(a.pattern).exec(c);
      return g ? substitute(a.azione, g).trim() === expandSpell(c, spells) : null;
    });
    return m.includes(true) && !m.includes(false) ? 'è già tra le abbreviazioni del client' : null;
  }
  const g = t.trigger[0];
  if (!g || g.colore || g.nascondi) return null;
  if (/^cast '[^']+'(?: \{pg\})?$/.test(g.comando))
    return 'rinnovare gli incantesimi lo fa "Mantieni attivi"';
  if (/^get all\.coins? \S+(?:;get all\.coins? \S+)?$/.test(g.comando))
    return 'c\'è la regola pronta "monete dopo un uccisione"';
  if (/^split \$\d$/.test(g.comando)) return 'c\'è la regola pronta "split delle monete"';
  if (g.comando === 'stand') return 'c\'è la regola pronta "in piedi dopo bash o disarm fallito"';
  return null;
}

/**
 * Nel client ogni comando passa anche da alias e abbreviazioni, `send` di Mudlet no. Un alias
 * che finisce per richiamare sé stesso non si importa; gli altri casi si segnalano.
 */
function checkExpansion(all: Translation[], spells: Readonly<SpellTable>): void {
  const live = all.filter((t) => t.stato === 'pronto');
  const engine = new AutomationEngine();
  const load = (alias: Alias[]) =>
    engine.load(
      {
        versione: 1,
        gruppi: [{ id: '', nome: '', attivo: true, ambito: GLOBAL, interruttore: false }],
        alias: alias.map((a) => ({ ...a, attivo: true })),
        trigger: [],
      },
      undefined,
    );
  const changes = (cmd: string) => {
    const out = engine.expand(cmd);
    return out !== null && !(out.length === 1 && out[0] === cmd);
  };
  const samples = (t: Translation) =>
    [
      ...t.alias.map((a) => a.azione),
      ...t.trigger.map((x) => x.comando),
      ...t.pulsanti.map((b) => b.comando),
    ]
      .flatMap((x) => x.split(/(?<!\\);/))
      .flatMap((x) => [x.replace(/\$\d/g, 'orco'), x.replace(/\s*\$\d/g, '')])
      .map((x) => x.replace(/\\;/g, ';').trim())
      .filter(Boolean);
  for (const t of live) {
    if (!t.alias.length) continue;
    load(t.alias);
    if (!samples(t).some(changes)) continue;
    t.stato = 'rivedere';
    t.motivo = 'manda un comando che lui stesso riconosce: nel client si richiamerebbe da solo';
  }
  const good = live.filter((t) => t.stato === 'pronto');
  for (const t of good) {
    const mine = samples(t);
    for (const o of good) {
      if (o === t || !o.alias.length) continue;
      load(o.alias);
      if (mine.some(changes))
        t.note.push(`il suo comando nel client passa anche dall'alias "${o.voce.nome}"`);
    }
    if (mine.some((c) => expandSpell(c, spells) !== null))
      t.note.push("il suo comando per il client è anche un'abbreviazione di un incantesimo");
  }
}

export function translate(
  items: MudletItem[],
  spells: Readonly<SpellTable> = DEFAULT_TABLE,
): Translation[] {
  const out = items.map((voce): Translation => {
    const t: Translation = {
      voce,
      stato: 'pronto',
      motivo: '',
      note: [],
      alias: [],
      trigger: [],
      pulsanti: [],
      script: [],
    };
    const set = (stato: Status, motivo: string) => {
      t.stato = stato;
      t.motivo = motivo;
      return t;
    };
    const known = knownPackage(voce);
    if (known) return set(...known);
    if (!voce.codice && !voce.comando && !voce.colore) return set('no', 'in Mudlet è vuoto');
    if (voce.tipo === 'script') {
      const [stato, why] = explain(voce);
      return set(stato, why || 'gli script vanno riscritti in JavaScript');
    }
    try {
      if (voce.tipo === 'alias') translateAlias(voce, t);
      else if (voce.tipo === 'trigger') translateTrigger(voce, t);
      else if (voce.tipo === 'timer') translateTimer(voce, t);
      else translateButton(voce, t);
    } catch (e) {
      t.alias = [];
      t.trigger = [];
      t.pulsanti = [];
      t.script = [];
      if (e instanceof LuaUnsupported) {
        const [stato, why] = explain(voce);
        return set(stato, why || `il codice usa ${e.message}`);
      }
      if (e instanceof Review || e instanceof RegexError) return set('rivedere', e.message);
      throw e;
    }
    const doppione = builtIn(t, spells);
    return doppione ? set('esiste', doppione) : t;
  });
  checkExpansion(out, spells);
  return out;
}
