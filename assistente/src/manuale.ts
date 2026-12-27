import { newAlias, newTrigger } from '../../src/core/automation/model';
import { aliasPattern, escapeRegex, toJs } from './regex';
import type { Translation } from './translate';

/**
 * Bozza per una voce che non si traduce da sola: il pattern convertito se si può, il comando da
 * scrivere. Solo alias e trigger.
 */
export function draft(t: Translation): void {
  const p = t.voce.pattern[0];
  if (t.voce.tipo === 'alias') {
    let pattern = '';
    try {
      if (p) pattern = aliasPattern(toJs(p.testo)).pattern;
    } catch {
      /* lo scrive l'utente */
    }
    t.alias = [{ ...newAlias(''), nome: t.voce.nome, pattern }];
  } else if (t.voce.tipo === 'trigger') {
    const x = { ...newTrigger(''), nome: t.voce.nome, attivo: false };
    try {
      if (p?.tipo === 'testo') x.pattern = p.testo;
      else if (p?.tipo === 'regex') Object.assign(x, { tipo: 'regex', pattern: toJs(p.testo).js });
      else if (p?.tipo === 'inizio' || p?.tipo === 'esatto')
        Object.assign(x, {
          tipo: 'regex',
          pattern: `^${escapeRegex(p.testo)}${p.tipo === 'esatto' ? '$' : ''}`,
        });
    } catch {
      /* lo scrive l'utente */
    }
    t.trigger = [x];
  }
}

export const canDraft = (t: Translation) =>
  t.alias.length + t.trigger.length + t.pulsanti.length + t.script.length === 0 &&
  t.stato !== 'no' &&
  (t.voce.tipo === 'alias' || t.voce.tipo === 'trigger');
