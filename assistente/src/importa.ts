import { AutomationEngine } from '../../src/core/automation/engine';
import {
  aliasRegex,
  GLOBAL,
  newGroup,
  newId,
  parseAutomation,
  validateAlias,
  validateTrigger,
  type Alias,
  type AutomationFile,
} from '../../src/core/automation/model';
import { parseInput } from '../../src/core/commandParser';
import { newButton, parseButtons, validateButton } from '../../src/core/buttons/model';
import { newScriptId, parseScripts } from '../../src/core/scripts/scripts';
import type { Translation } from './translate';

/** File del client che l'assistente legge e cambia (contenuto, o null se non c'è). */
export type FileName = 'automazioni' | 'pulsanti' | 'script';
export type ClientFiles = Record<FileName, string | null>;

export interface ImportResult {
  /** Solo i file che cambiano. */
  file: Partial<Record<FileName, string>>;
  aggiunti: { alias: number; trigger: number; pulsanti: number; script: number };
  /** Cosa è stato saltato o cambiato rispetto alla scelta, da dire all'utente. */
  note: string[];
}

/** Il client di una versione più nuova potrebbe avere campi che qui si perderebbero. */
function checkVersion(nome: string, json: string | null): void {
  if (!json) return;
  let v: unknown;
  try {
    v = (JSON.parse(json) as { versione?: unknown }).versione;
  } catch {
    throw new Error(`${nome}.json del client è danneggiato: non lo tocco.`);
  }
  if (v !== 1)
    throw new Error(
      `${nome}.json ha un formato che questo assistente non conosce: serve una versione più nuova.`,
    );
}

/** Un gruppo per cartella di Mudlet: si spegne o si cancella in blocco. */
export function groupName(t: Translation): string {
  const f = t.voce.cartelle.filter(Boolean).at(-1) ?? t.voce.pacchetto;
  return f ? `Mudlet · ${f.replace(/\s*\(\d+\)$/, '')}` : 'Mudlet';
}

/**
 * L'alias manda un comando che lui stesso riconosce e che cambierebbe ancora: nel client, dove i
 * comandi ripassano dagli alias, si ripeterebbe.
 */
export function selfLoop(a: Alias): boolean {
  const e = new AutomationEngine();
  const g = newGroup('');
  e.load(
    { versione: 1, gruppi: [g], alias: [{ ...a, gruppo: g.id, attivo: true }], trigger: [] },
    '',
  );
  return [a.azione.replace(/\$\d/g, 'orco'), a.azione.replace(/\s*\$\d/g, '')]
    .flatMap((x) => parseInput(x))
    .some((c) => {
      const out = c ? e.expand(c) : null;
      return out !== null && !(out.length === 1 && out[0] === c);
    });
}

/** Errori che impediscono di importare la voce (dopo le modifiche dell'utente). */
export function problems(t: Translation): string[] {
  return [
    ...t.alias.flatMap((a) => {
      const bad = validateAlias(a);
      return bad.length || !selfLoop(a)
        ? bad
        : ["Manda un comando che l'alias stesso riconosce: cambia la parola che lo fa scattare."];
    }),
    ...t.trigger.flatMap(validateTrigger),
    ...t.pulsanti.flatMap((b) => validateButton(b, [])),
    ...t.script.flatMap((s) => (s.codice.trim() ? [] : ['Lo script è vuoto.'])),
  ];
}

export const importable = (t: Translation): boolean =>
  t.alias.length + t.trigger.length + t.pulsanti.length + t.script.length > 0 &&
  problems(t).length === 0;

const visible = (f: AutomationFile, ambito: string) =>
  new Set(
    f.gruppi
      .filter((g) => ambito === GLOBAL || g.ambito === GLOBAL || g.ambito === ambito)
      .map((g) => g.id),
  );

/** Alias del client che risponderebbe al posto di questo (nel client vince il primo). */
export function clash(a: Alias, f: AutomationFile, ambito: string): Alias | undefined {
  const ids = visible(f, ambito);
  const w = /^\^?([\p{L}\p{N}_ ]+)/u.exec(a.pattern)?.[1].trim();
  const samples = w ? [w, `${w} orco`] : [];
  const mine = aliasRegex(a.pattern);
  return f.alias.find((x) => {
    if (!ids.has(x.gruppo)) return false;
    if (x.pattern.trim() === a.pattern.trim()) return true;
    try {
      const re = aliasRegex(x.pattern);
      return samples.some((s) => mine.test(s) && re.test(s));
    } catch {
      return false;
    }
  });
}

export function buildImport(
  scelte: Translation[],
  dati: ClientFiles,
  ambito: string = GLOBAL,
): ImportResult {
  for (const n of ['automazioni', 'pulsanti', 'script'] as const) checkVersion(n, dati[n]);
  const note: string[] = [];
  const aggiunti = { alias: 0, trigger: 0, pulsanti: 0, script: 0 };
  const auto = parseAutomation(dati.automazioni);
  const buttons = parseButtons(dati.pulsanti);
  const scripts = parseScripts(dati.script);
  const before = { alias: [...auto.alias], trigger: [...auto.trigger], gruppi: [...auto.gruppi] };

  const group = (t: Translation): string => {
    const nome = groupName(t);
    let g = auto.gruppi.find((x) => x.nome === nome && x.ambito === ambito);
    if (!g) auto.gruppi.push((g = newGroup(nome, ambito)));
    return g.id;
  };
  const ids = visible(auto, ambito);

  for (const t of scelte) {
    const bad = problems(t);
    if (bad.length) {
      note.push(`"${t.voce.nome}" saltato: ${bad[0]}`);
      continue;
    }
    for (const a of t.alias) {
      if (
        before.alias.some(
          (x) => ids.has(x.gruppo) && x.pattern === a.pattern && x.azione === a.azione,
        )
      ) {
        note.push(`alias "${a.nome}": c'era già uguale, saltato`);
        continue;
      }
      const c = clash(a, { ...auto, ...before }, ambito);
      if (c)
        note.push(
          `alias "${a.nome}": risponde prima il tuo "${c.nome || c.pattern}", finché non lo spegni`,
        );
      auto.alias.push({ ...a, id: newId('a'), gruppo: group(t) });
      aggiunti.alias++;
    }
    for (const x of t.trigger) {
      if (
        before.trigger.some(
          (y) =>
            ids.has(y.gruppo) &&
            y.tipo === x.tipo &&
            y.pattern === x.pattern &&
            y.comando === x.comando,
        )
      ) {
        note.push(`trigger "${x.nome}": c'era già uguale, saltato`);
        continue;
      }
      auto.trigger.push({ ...x, id: newId('t'), gruppo: group(t) });
      aggiunti.trigger++;
    }
    for (const b of t.pulsanti) {
      const nuovo = { ...b, id: newButton().id, ambito };
      if (validateButton(nuovo, buttons.pulsanti).length) {
        note.push(`pulsante "${b.etichetta}": ${b.tasto} è già usato, importato senza tasto`);
        nuovo.tasto = '';
      }
      buttons.pulsanti.push(nuovo);
      aggiunti.pulsanti++;
    }
    for (const s of t.script) {
      if (scripts.script.some((x) => x.codice === s.codice)) {
        note.push(`script "${s.nome}": c'era già uguale, saltato`);
        continue;
      }
      scripts.script.push({ ...s, id: newScriptId() });
      aggiunti.script++;
    }
  }
  const file: ImportResult['file'] = {};
  const json = (x: unknown) => JSON.stringify(x, null, 2);
  if (aggiunti.alias + aggiunti.trigger) file.automazioni = json(auto);
  if (aggiunti.pulsanti) file.pulsanti = json(buttons);
  if (aggiunti.script) file.script = json(scripts);
  return { file, aggiunti, note };
}

export interface TryResult {
  nome: string;
  comandi: string[];
  extra: string;
}

/** Cosa succederebbe con le voci scelte: un comando scritto da te, o una riga del MUD. */
export function tryOut(
  scelte: Translation[],
  tipo: 'comando' | 'riga',
  testo: string,
): TryResult[] {
  const g = newGroup('prova');
  const file: AutomationFile = { versione: 1, gruppi: [g], alias: [], trigger: [] };
  // anche quelli che arriveranno spenti: serve a sapere cosa faranno
  for (const t of scelte) {
    if (!importable(t)) continue;
    file.alias.push(...t.alias.map((a) => ({ ...a, gruppo: g.id, attivo: true })));
    file.trigger.push(...t.trigger.map((x) => ({ ...x, gruppo: g.id, attivo: true })));
  }
  const e = new AutomationEngine();
  e.load(file, undefined);
  if (tipo === 'comando') {
    const out = e.expand(testo.trim());
    if (!out) return [];
    const a = file.alias.find((x) => aliasRegex(x.pattern).test(testo.trim()));
    return [{ nome: a?.nome ?? '', comandi: out, extra: '' }];
  }
  const r = e.matchLine(testo);
  const out = r.fires.map((f) => ({ nome: f.trigger.nome, comandi: f.comandi, extra: '' }));
  const look = [r.nascondi && 'la riga viene nascosta', r.colore && `colore ${r.colore}`];
  const extra = look.filter(Boolean).join(', ');
  return extra ? [...out, { nome: '', comandi: [], extra }] : out;
}
