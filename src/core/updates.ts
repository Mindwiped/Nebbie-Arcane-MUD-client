/**
 * Avviso di versione nuova: confronta quella installata con l'ultima release su GitHub, al
 * massimo una volta al giorno. Avvisa e basta: scaricare e installare resta all'utente.
 */
export interface UpdateState {
  versione: 1;
  /** Quando GitHub ha risposto l'ultima volta (ms). */
  controllo: number;
  /** Ultima versione vista: l'avviso resta anche riaprendo il client nella stessa giornata. */
  ultima?: string;
  /** Versione che l'utente ha scelto di non farsi più ricordare. */
  ignorata?: string;
}

export const DAY = 24 * 60 * 60 * 1000;

function numbers(v: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(v.trim());
  return m ? [+m[1], +m[2], +(m[3] ?? 0)] : null;
}

/** `a` è più nuova di `b`? Quello che non è una versione (es. "0.3.0-beta") non lo è mai. */
export function isNewer(a: string, b: string): boolean {
  const x = numbers(a);
  const y = numbers(b);
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

export function parseUpdateState(json: string | null): UpdateState {
  let d: Partial<UpdateState> | null = null;
  try {
    d = JSON.parse(json ?? 'null') as Partial<UpdateState> | null;
  } catch {
    // file rovinato: si ricomincia da capo
  }
  const s: UpdateState = {
    versione: 1,
    controllo: typeof d?.controllo === 'number' ? d.controllo : 0,
  };
  if (typeof d?.ultima === 'string') s.ultima = d.ultima;
  if (typeof d?.ignorata === 'string') s.ignorata = d.ignorata;
  return s;
}

/** Vero anche se l'ultimo controllo risulta nel futuro (orologio spostato). */
export function isDue(s: UpdateState, now: number): boolean {
  return now < s.controllo || now - s.controllo >= DAY;
}

/** Versione da annunciare (senza "v"), se ce n'è una più nuova e non ignorata. */
export function toAnnounce(s: UpdateState, installed: string): string | undefined {
  if (!s.ultima || s.ultima === s.ignorata || !isNewer(s.ultima, installed)) return undefined;
  return s.ultima.replace(/^v/, '');
}

export interface UpdateIo {
  installed(): Promise<string>;
  /** Ultima release, o null se non ce n'è nessuna. */
  latest(): Promise<string | null>;
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
  now(): number;
}

/** Controllo all'avvio: in silenzio, qualunque cosa vada storta. */
export async function checkAtStartup(io: UpdateIo): Promise<string | undefined> {
  try {
    const s = parseUpdateState(await io.read());
    if (isDue(s, io.now())) {
      try {
        await store(io, s, await io.latest());
      } catch {
        // senza rete vale quello che si sapeva; si riprova al prossimo avvio
      }
    }
    return toAnnounce(s, await io.installed());
  } catch {
    return undefined;
  }
}

/** Controllo chiesto dall'utente: subito, anche per una versione ignorata; gli errori si vedono. */
export async function checkNow(io: UpdateIo): Promise<string | undefined> {
  const s = parseUpdateState(await io.read());
  const latest = await io.latest();
  delete s.ignorata;
  await store(io, s, latest);
  return toAnnounce(s, await io.installed());
}

export async function ignore(io: UpdateIo): Promise<void> {
  const s = parseUpdateState(await io.read());
  s.ignorata = s.ultima;
  await io.write(JSON.stringify(s));
}

async function store(io: UpdateIo, s: UpdateState, latest: string | null) {
  s.controllo = io.now();
  if (latest) s.ultima = latest;
  else delete s.ultima;
  await io.write(JSON.stringify(s));
}
