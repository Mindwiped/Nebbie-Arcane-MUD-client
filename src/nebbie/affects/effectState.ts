import flagPrompt from '../prompt/flagPrompt.json';
import type { AffectFlag } from '../prompt/affectFlags';
import { TICK_MS, type AffectTimer } from './affectTimers';

/**
 * Stato di un incantesimo su di te, per colorare un pulsante (o un pannello):
 * - `attivo` / `inScadenza` (lettera minuscola nel prompt);
 * - `spento`: non c'è, e il client ha dati per dirlo (`att` letto, oppure l'effetto ha la lettera
 *   nel prompt e il prompt mostra gli effetti);
 * - `ignoto`: non lo sa ancora.
 * Fonti: le lettere del prompt (`[ST]`) e i timer (da `att`, dai lanci e dai messaggi di fine).
 */
export type EffectStatus = 'attivo' | 'inScadenza' | 'spento' | 'ignoto';

export interface EffectContext {
  /** Lettere del prompt; undefined = il prompt non mostra gli effetti. */
  flags: AffectFlag[] | undefined;
  timers: AffectTimer[];
  /** `att` è stato letto in questa sessione: i timer sono l'elenco completo. */
  attLetto: boolean;
  now: number;
}

export interface EffectResult {
  stato: EffectStatus;
  /** Tick che restano (stima), se c'è un timer. */
  tick?: number;
}

/** Incantesimi che hanno una lettera nel prompt (tabella `flagPrompt.json`). */
const CON_LETTERA = new Set(
  Object.entries(flagPrompt)
    .filter(([k]) => !k.startsWith('_'))
    .map(([, v]) => String(v).toLowerCase()),
);

export function effectState(nome: string, ctx: EffectContext): EffectResult {
  const name = nome.trim().toLowerCase();
  if (!name) return { stato: 'ignoto' };
  const timer = ctx.timers.find((t) => t.nome.toLowerCase() === name);
  const tick = timer ? Math.max(1, Math.ceil((timer.fine - ctx.now) / TICK_MS)) : undefined;
  const flag = ctx.flags?.find((f) => f.incantesimo?.toLowerCase() === name);
  if (flag) return { stato: flag.inScadenza ? 'inScadenza' : 'attivo', tick };
  if (timer) return { stato: 'attivo', tick };
  const conDati = ctx.attLetto || (ctx.flags !== undefined && CON_LETTERA.has(name));
  return { stato: conDati ? 'spento' : 'ignoto' };
}
