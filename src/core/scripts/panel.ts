/**
 * Pannelli degli script (docs/SCRIPT.md, "Pannelli"). Uno script descrive il contenuto con dati
 * semplici (testo, barre, pulsanti), mai con HTML: il client valida tutto qui e lo disegna con
 * un componente suo. Quello che arriva dal Worker non è fidato.
 */

export type PanelCell =
  | { tipo: 'testo'; testo: string; colore?: string; forte: boolean; dim: boolean; titolo?: string }
  | { tipo: 'barra'; valore: number; testo?: string; colore?: string; titolo?: string }
  | {
      tipo: 'pulsante';
      testo: string;
      colore?: string;
      titolo?: string;
      /** Comando mandato al MUD al clic (come scritto nella riga di comando). */
      comando?: string;
      /** Altrimenti: l'id passato a `onClick` dello script. */
      id?: string;
      attivo: boolean;
    };

export interface PanelRow {
  celle: PanelCell[];
}

/** Un pannello com'è nello stato della sessione. */
export interface ScriptPanelState {
  titolo: string;
  righe: PanelRow[];
  /** Falso quando lo script è fermo: il pannello resta, vuoto. */
  attivo: boolean;
  /** Nome dello script che lo mantiene (per il messaggio "script fermo"). */
  script: string;
}

export const MAX_ROWS = 100;
export const MAX_CELLS = 16;
export const MAX_PANELS_PER_SCRIPT = 8;
const MAX_TEXT = 200;
const MAX_COMMAND = 200;

/** Identificatore di un pannello dentro uno script. */
export const PANEL_ID = /^[a-z0-9_-]{1,32}$/i;

/** Colori ammessi: nomi della tavolozza del client oppure `#rgb`/`#rrggbb`. */
export const COLOR_TOKENS: Record<string, string> = {
  verde: 'var(--c-green)',
  rosso: 'var(--c-red)',
  giallo: 'var(--c-gold)',
  oro: 'var(--c-gold)',
  azzurro: 'var(--c-blue)',
  blu: '#61afef',
  ciano: '#56b6c2',
  fucsia: '#c678dd',
  viola: 'var(--tag-purple-fg)',
  grigio: 'var(--text-dim)',
  bianco: 'var(--text)',
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Valore CSS di un colore già validato (undefined = predefinito). */
export function colorCss(colore: string | undefined): string | undefined {
  if (!colore) return undefined;
  return COLOR_TOKENS[colore] ?? (HEX.test(colore) ? colore : undefined);
}

const DARK_TEXT = '#10141a';
const LIGHT_TEXT = '#f4f6f8';

/**
 * Colore del testo leggibile su uno sfondo di pulsante: scuro sui colori della tavolozza (tutti
 * medio-chiari) e, per `#rrggbb`, scuro o chiaro secondo la luminosità. undefined = nessun colore
 * di sfondo, quindi il testo resta quello del tema.
 */
export function textOn(colore: string | undefined): string | undefined {
  if (!colore) return undefined;
  if (colore in COLOR_TOKENS) return DARK_TEXT;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colore);
  if (!m) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  // luminanza percepita (0-255): sopra la metà lo sfondo è chiaro
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? DARK_TEXT : LIGHT_TEXT;
}

export interface SanitizedPanel {
  righe: PanelRow[];
  /** Problemi trovati (voci scartate o corrette): l'host li mostra allo script. */
  errori: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, max = MAX_TEXT): string {
  return String(v ?? '')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, max);
}

function color(v: unknown, errori: string[]): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const c = String(v).trim().toLowerCase();
  if (c in COLOR_TOKENS || HEX.test(c)) return c;
  errori.push(
    `colore "${text(v, 30)}" non valido (usa ${Object.keys(COLOR_TOKENS).join(', ')} o #rrggbb)`,
  );
  return undefined;
}

function cell(raw: unknown, errori: string[]): PanelCell | null {
  if (typeof raw === 'string' || typeof raw === 'number') {
    return { tipo: 'testo', testo: text(raw), forte: false, dim: false };
  }
  if (!isObj(raw)) {
    errori.push('una cella deve essere un testo o un oggetto');
    return null;
  }
  const titolo = raw.titolo === undefined ? undefined : text(raw.titolo);
  if ('pulsante' in raw) {
    const comando = raw.comando === undefined ? undefined : text(raw.comando, MAX_COMMAND).trim();
    const id = raw.id === undefined ? undefined : text(raw.id, 64);
    if (!comando && !id) {
      errori.push(`il pulsante "${text(raw.pulsante, 30)}" non ha né comando né id`);
      return null;
    }
    return {
      tipo: 'pulsante',
      testo: text(raw.pulsante),
      colore: color(raw.colore, errori),
      titolo,
      ...(comando ? { comando } : { id }),
      attivo: raw.attivo !== false,
    };
  }
  if ('barra' in raw) {
    const v = Number(raw.barra);
    const max = raw.max === undefined ? 100 : Number(raw.max);
    if (!Number.isFinite(v) || !Number.isFinite(max) || max <= 0) {
      errori.push('una barra ha bisogno di numeri (barra e max > 0)');
      return null;
    }
    return {
      tipo: 'barra',
      valore: Math.min(1, Math.max(0, v / max)),
      testo: raw.testo === undefined ? undefined : text(raw.testo),
      colore: color(raw.colore, errori),
      titolo,
    };
  }
  if ('testo' in raw) {
    return {
      tipo: 'testo',
      testo: text(raw.testo),
      colore: color(raw.colore, errori),
      forte: raw.forte === true,
      dim: raw.dim === true,
      titolo,
    };
  }
  errori.push('cella senza "testo", "barra" o "pulsante"');
  return null;
}

/**
 * Contenuto di un pannello: un elenco di righe; una riga è una cella o un elenco di celle
 * (stringa = testo; `{testo}`, `{barra}`, `{pulsante}`).
 */
export function sanitizePanel(raw: unknown): SanitizedPanel {
  const errori: string[] = [];
  const righe: PanelRow[] = [];
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
  if (list.length > MAX_ROWS)
    errori.push(`troppe righe (massimo ${MAX_ROWS}): le altre sono ignorate`);
  for (const r of list.slice(0, MAX_ROWS)) {
    const cells = Array.isArray(r) ? r : [r];
    if (cells.length > MAX_CELLS) errori.push(`troppe celle in una riga (massimo ${MAX_CELLS})`);
    const celle = cells
      .slice(0, MAX_CELLS)
      .map((c) => cell(c, errori))
      .filter((c): c is PanelCell => c !== null);
    righe.push({ celle });
  }
  return { righe, errori };
}
