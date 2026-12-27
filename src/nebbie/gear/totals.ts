/**
 * DAM e SP dell'equipaggiamento (richiesta del 2026-12-07): per ogni pezzo indossato si può
 * scrivere a mano il DAM e lo SP che dà; il pannello mostra il totale di quello che hai addosso.
 * I valori si salvano per nome dell'oggetto, quindi tornano da soli quando rimetti lo stesso
 * pezzo (anche in un set diverso). Senza un valore scritto a mano si usa quello dell'identify
 * (Reliquiario), se c'è.
 */
export interface PieceStats {
  dam?: number;
  sp?: number;
}

export interface PieceTotal extends PieceStats {
  nome: string;
  slot?: string;
  /** Da dove vengono i valori: scritti a mano, dall'identify, o nessuno. */
  fonte?: 'manuale' | 'reliquiario';
}

export interface Totals {
  righe: PieceTotal[];
  dam: number;
  sp: number;
  /** Pezzi senza nessun valore (né a mano né dall'identify). */
  senza: number;
}

// HIT-N-DAM dà lo stesso valore al colpire e al danno
const DAM = /^(?:DAMROLL|DAM_ROLL|DAM|DAMAGE|DANNO|HIT-N-DAM|HIT_N_DAM|HITNDAM)$/i;
const SP = /^(?:SPELLPOWER|SPELL_POWER|SP)$/i;

/** DAM e SP dalle statistiche di un identify (`Ti puo' dare : DAMROLL by 2`). */
export function relicStats(stats: Record<string, number> | undefined): PieceStats {
  const out: PieceStats = {};
  for (const [k, v] of Object.entries(stats ?? {})) {
    if (DAM.test(k)) out.dam = (out.dam ?? 0) + v;
    else if (SP.test(k)) out.sp = (out.sp ?? 0) + v;
  }
  return out;
}

/** Valore scritto nel campo: vuoto = nessuno, numero intero (anche negativo), altro = errore. */
export function parseStat(text: string): number | undefined | null {
  const t = text.trim().replace(/^\+/, '');
  if (!t) return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : null;
}

const has = (s: PieceStats | undefined) => !!s && (s.dam !== undefined || s.sp !== undefined);

/** Valori di ogni pezzo indossato e totale. */
export function totals(
  worn: { nome: string; slot?: string }[],
  valori: Record<string, PieceStats>,
  fromRelic?: (nome: string) => PieceStats | undefined,
): Totals {
  let dam = 0;
  let sp = 0;
  let senza = 0;
  const righe = worn.map((p): PieceTotal => {
    const r: PieceTotal = { nome: p.nome, ...(p.slot ? { slot: p.slot } : {}) };
    const man = valori[p.nome];
    const rel = has(man) ? undefined : fromRelic?.(p.nome);
    const v = has(man) ? man : has(rel) ? rel : undefined;
    if (v) {
      r.fonte = has(man) ? 'manuale' : 'reliquiario';
      if (v.dam !== undefined) r.dam = v.dam;
      if (v.sp !== undefined) r.sp = v.sp;
      dam += v.dam ?? 0;
      sp += v.sp ?? 0;
    } else senza += 1;
    return r;
  });
  return { righe, dam, sp, senza };
}

/** Lettura tollerante dei valori salvati. */
export function parseValues(v: unknown): Record<string, PieceStats> {
  const out: Record<string, PieceStats> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [nome, s] of Object.entries(v as Record<string, unknown>)) {
    if (!s || typeof s !== 'object') continue;
    const x = s as Record<string, unknown>;
    const p: PieceStats = {};
    if (typeof x.dam === 'number' && Number.isFinite(x.dam)) p.dam = x.dam;
    if (typeof x.sp === 'number' && Number.isFinite(x.sp)) p.sp = x.sp;
    if (has(p)) out[nome] = p;
  }
  return out;
}
