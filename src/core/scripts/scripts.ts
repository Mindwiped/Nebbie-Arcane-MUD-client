import { workerSource } from './bootstrap';
import { MAX_PANELS_PER_SCRIPT, PANEL_ID, sanitizePanel, type ScriptPanelState } from './panel';

/**
 * Script utente (Fase 5): codice JavaScript dell'utente, ognuno nel suo Web Worker, con l'API
 * `nebbie` (docs/SCRIPT.md). Salvati in script.json; quelli attivi partono collegandosi.
 */
export interface UserScript {
  id: string;
  nome: string;
  codice: string;
  /** Parte da solo (collegandosi o salvando). */
  attivo: boolean;
}

export interface ScriptsFile {
  versione: 1;
  script: UserScript[];
}

export const emptyScripts = (): ScriptsFile => ({ versione: 1, script: [] });

export function newScriptId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Oltre questa dimensione un file non è uno script da importare (di solito è il file sbagliato). */
export const MAX_IMPORT_BYTES = 256 * 1024;

/**
 * Script nuovo dal contenuto di un file `.js`. Il nome è quello del file senza estensione; se c'è
 * già uno script con quel nome si aggiunge " (2)", " (3)"…: un'importazione non ne sostituisce mai
 * uno esistente. Spento: parte solo se lo accendi tu.
 */
export function scriptFromFile(
  fileName: string,
  testo: string,
  existingNames: readonly string[],
): UserScript {
  const base =
    fileName
      .replace(/^.*[\\/]/, '')
      .replace(/\.(?:m?js|txt)$/i, '')
      .trim() || 'Script importato';
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  let nome = base;
  for (let n = 2; taken.has(nome.toLowerCase()); n++) nome = `${base} (${n})`;
  // senza l'eventuale BOM iniziale e con i fine riga del sistema normalizzati
  const codice = testo.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return { id: newScriptId(), nome, codice, attivo: false };
}

/** Lettura tollerante di script.json. */
export function parseScripts(json: string | null): ScriptsFile {
  if (!json) return emptyScripts();
  const d = JSON.parse(json) as Partial<ScriptsFile>;
  const script: UserScript[] = [];
  for (const s of Array.isArray(d.script) ? d.script : []) {
    if (!s || typeof s.codice !== 'string') continue;
    script.push({
      id: typeof s.id === 'string' && s.id ? s.id : newScriptId(),
      nome: typeof s.nome === 'string' && s.nome.trim() ? s.nome.trim() : 'Script',
      codice: s.codice,
      attivo: s.attivo === true,
    });
  }
  return { versione: 1, script };
}

/** Il minimo di un Worker che serve all'host (nei test se ne usa uno finto). */
export interface WorkerLike {
  postMessage(m: unknown): void;
  terminate(): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: { message?: string }) => void) | null;
}

export interface ScriptHostDeps {
  createWorker(source: string): WorkerLike;
  /** Comandi mandati da uno script (l'host li scrive nell'output col nome dello script). */
  send(script: string, raw: string, quiet?: boolean): void;
  echo(script: string, text: string): void;
  /** Stato attuale (lo stesso dei prompt): allo script appena parte e con ogni comando tuo. */
  state?(): Record<string, unknown>;
  error(script: string, text: string): void;
  /** Un pannello di uno script è nato, è cambiato (stato) o è stato chiuso (null). */
  panel?(key: string, panel: ScriptPanelState | null): void;
  now(): number;
}

/** Oltre tanti comandi in così poco tempo lo script viene fermato (evita di inondare il MUD). */
export const MAX_COMMANDS = 40;
export const WINDOW_MS = 10_000;
/** Modelli che uno script può tenere in `hideLines`. */
const MAX_HIDE = 20;

interface Running {
  script: UserScript;
  worker: WorkerLike;
  /** Ora dei comandi recenti (limite). */
  sent: number[];
  commands: string[];
  /** Righe da nascondere dall'output (`nebbie.hideLines`). */
  hide: RegExp[];
}

interface KnownPanel {
  scriptId: string;
  panelId: string;
  state: ScriptPanelState;
  /** Ultimo contenuto inviato (per non ridisegnare se non cambia). */
  json: string;
}

export class ScriptHost {
  private running = new Map<string, Running>();
  /** Pannelli degli script: chiave `<idScript>:<idPannello>`. */
  private panels = new Map<string, KnownPanel>();
  /** Problemi dei pannelli già segnalati (una volta sola per script). */
  private reported = new Set<string>();
  onChange?: () => void;

  constructor(private readonly deps: ScriptHostDeps) {}

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  get runningIds(): string[] {
    return [...this.running.keys()];
  }

  /** Nomi degli script accesi (anche quelli provati e non salvati). */
  get runningScripts(): UserScript[] {
    return [...this.running.values()].map((r) => r.script);
  }

  start(script: UserScript): void {
    this.stop(script.id, false);
    let worker: WorkerLike;
    try {
      worker = this.deps.createWorker(workerSource(script.codice, this.deps.state?.()));
    } catch (e) {
      this.deps.error(script.nome, `non parte: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const r: Running = { script, worker, sent: [], commands: [], hide: [] };
    worker.onmessage = (ev) => this.message(r, ev.data as Record<string, unknown>);
    worker.onerror = (ev) => this.deps.error(script.nome, ev.message ?? 'errore');
    this.running.set(script.id, r);
    if (this.deps.state) worker.postMessage({ t: 'state', state: this.deps.state() });
    this.onChange?.();
  }

  stop(id: string, notify = true): void {
    const r = this.running.get(id);
    if (!r) return;
    r.worker.terminate();
    this.running.delete(id);
    this.deactivatePanels(id);
    if (notify) this.deps.echo(r.script.nome, 'fermato.');
    this.onChange?.();
  }

  stopAll(): void {
    for (const id of [...this.running.keys()]) this.stop(id, false);
  }

  /**
   * Clic su un pulsante di un pannello. Con `comando` lo manda l'host (compare nell'output col
   * nome dello script); con `id` lo gestisce `onClick` dello script. Vale solo se lo script è acceso.
   */
  panelClick(key: string, click: { comando?: string; id?: string }): void {
    const p = this.panels.get(key);
    const r = p && this.running.get(p.scriptId);
    if (!p || !r) return;
    if (click.comando) this.deps.send(r.script.nome, click.comando);
    else if (click.id !== undefined) {
      r.worker.postMessage({ t: 'panelClick', panel: p.panelId, id: click.id });
    }
  }

  /** Lo script si è fermato: i suoi pannelli restano, ma vuoti e segnati come fermi. */
  private deactivatePanels(scriptId: string): void {
    for (const [key, p] of this.panels) {
      if (p.scriptId !== scriptId) continue;
      p.state = { ...p.state, righe: [], attivo: false };
      p.json = '';
      this.deps.panel?.(key, p.state);
    }
  }

  private panelMessage(r: Running, m: Record<string, unknown>): void {
    const nome = r.script.nome;
    const panelId = String(m.id ?? '');
    if (!PANEL_ID.test(panelId)) {
      this.deps.error(nome, `pannello "${panelId.slice(0, 20)}": id non valido.`);
      return;
    }
    const key = `${r.script.id}:${panelId}`;
    if (m.t === 'panelClose') {
      if (this.panels.delete(key)) this.deps.panel?.(key, null);
      return;
    }
    const mine = [...this.panels.values()].filter((p) => p.scriptId === r.script.id).length;
    if (!this.panels.has(key) && mine >= MAX_PANELS_PER_SCRIPT) {
      this.deps.error(nome, `più di ${MAX_PANELS_PER_SCRIPT} pannelli: "${panelId}" ignorato.`);
      return;
    }
    const { righe, errori } = sanitizePanel(m.righe);
    for (const e of errori) {
      const once = `${key}|${e}`;
      if (this.reported.has(once)) continue;
      this.reported.add(once);
      this.deps.error(nome, `pannello "${panelId}": ${e}.`);
    }
    const titolo = String(m.titolo ?? panelId).slice(0, 40) || panelId;
    const json = JSON.stringify([titolo, righe]);
    const known = this.panels.get(key);
    if (known && known.json === json && known.state.attivo) return;
    const state: ScriptPanelState = { titolo, righe, attivo: true, script: nome };
    this.panels.set(key, { scriptId: r.script.id, panelId, state, json });
    this.deps.panel?.(key, state);
  }

  /** Una riga del MUD che uno script acceso ha chiesto di nascondere. */
  hides(text: string): boolean {
    for (const r of this.running.values()) if (r.hide.some((re) => re.test(text))) return true;
    return false;
  }

  private setHide(r: Running, raw: unknown): void {
    const list = Array.isArray(raw) ? raw : [];
    if (list.length > MAX_HIDE) {
      this.deps.error(
        r.script.nome,
        `hideLines: più di ${MAX_HIDE} modelli, gli altri sono ignorati.`,
      );
    }
    r.hide = [];
    for (const p of list.slice(0, MAX_HIDE)) {
      const source = typeof p?.source === 'string' ? p.source.slice(0, 300) : '';
      if (!source) continue;
      try {
        r.hide.push(
          new RegExp(source, typeof p.flags === 'string' ? p.flags.replace(/[^imsu]/g, '') : ''),
        );
      } catch {
        this.deps.error(r.script.nome, `hideLines: espressione non valida: ${source.slice(0, 40)}`);
      }
    }
  }

  /** Una riga completa del MUD. */
  line(text: string): void {
    this.broadcast({ t: 'line', text });
  }

  prompt(state: Record<string, unknown>): void {
    this.broadcast({ t: 'prompt', state });
  }

  event(name: string, data: unknown): void {
    this.broadcast({ t: 'event', name, data });
  }

  /** Un comando scritto dall'utente: se è di uno script lo gestisce lui (e non va al MUD). */
  command(word: string, args: string): boolean {
    const w = word.toLowerCase();
    let handled = false;
    for (const r of this.running.values()) {
      if (!r.commands.includes(w)) continue;
      r.worker.postMessage({ t: 'command', word: w, args, state: this.deps.state?.() });
      handled = true;
    }
    return handled;
  }

  private broadcast(m: unknown): void {
    for (const r of this.running.values()) r.worker.postMessage(m);
  }

  private message(r: Running, m: Record<string, unknown>): void {
    if (!this.running.has(r.script.id)) return;
    const nome = r.script.nome;
    if (m.t === 'send' && Array.isArray(m.cmds)) {
      const now = this.deps.now();
      r.sent = r.sent.filter((t) => now - t < WINDOW_MS);
      r.sent.push(...m.cmds.map(() => now));
      if (r.sent.length > MAX_COMMANDS) {
        this.deps.error(
          nome,
          `più di ${MAX_COMMANDS} comandi in ${WINDOW_MS / 1000} s: fermato per non inondare il MUD.`,
        );
        this.stop(r.script.id, false);
        return;
      }
      this.deps.send(nome, m.cmds.map(String).join(';'), m.quiet === true);
    } else if (m.t === 'hide') this.setHide(r, m.patterns);
    else if (m.t === 'echo') this.deps.echo(nome, String(m.text));
    else if (m.t === 'error') this.deps.error(nome, String(m.text));
    else if (m.t === 'commands' && Array.isArray(m.words)) {
      // Un comando appartiene a un solo script acceso: due che rispondono alla stessa parola
      // manderebbero i comandi due volte (successo davvero: tre copie dello stesso script).
      const words: string[] = [];
      for (const w of m.words.map(String)) {
        const owner = [...this.running.values()].find((o) => o !== r && o.commands.includes(w));
        if (owner)
          this.deps.error(
            nome,
            `il comando "${w}" è già dello script "${owner.script.nome}": ignorato.`,
          );
        else words.push(w);
      }
      r.commands = words;
    } else if (m.t === 'panel' || m.t === 'panelClose') this.panelMessage(r, m);
    else if (m.t === 'ready') this.deps.echo(nome, 'avviato.');
  }
}
