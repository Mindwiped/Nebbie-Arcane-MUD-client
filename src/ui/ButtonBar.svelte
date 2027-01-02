<script lang="ts">
  import { keyLabel } from './platform';
  import type { ActionButton } from '../core/buttons/model';
  import type { SessionState } from '../core/session';
  import { effectState, type EffectResult } from '../nebbie/affects/effectState';

  /** Barra pulsanti: un clic (o la scorciatoia) manda il comando del pulsante. */
  let {
    buttons,
    onpress,
    onedit,
    sessionState,
  }: {
    buttons: ActionButton[];
    onpress: (b: ActionButton) => void;
    onedit: () => void;
    /** Stato della sessione: serve ai pulsanti che seguono un incantesimo. */
    sessionState?: SessionState;
  } = $props();

  // i tick che restano cambiano piano: basta ricalcolarli ogni tanto
  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 5000);
    return () => clearInterval(t);
  });

  /** Stato dell'incantesimo seguito da un pulsante (undefined se non ne segue nessuno). */
  function fx(b: ActionButton): EffectResult | undefined {
    if (!b.effetto || !sessionState) return undefined;
    return effectState(b.effetto, {
      flags: sessionState.affetti,
      timers: sessionState.timers,
      attLetto: sessionState.att !== undefined,
      now,
    });
  }

  const STATO_COLORE = {
    attivo: 'var(--c-green)',
    inScadenza: 'var(--c-gold)',
    spento: 'var(--c-red)',
  } as const;

  const STATO_TESTO = {
    attivo: 'attivo',
    inScadenza: 'sta per finire',
    spento: 'non attivo',
    ignoto: 'stato non noto (premi att)',
  } as const;

  /** Testo chiaro o scuro a seconda dello sfondo scelto. */
  function textOn(bg: string): string {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(bg.trim());
    if (!m) return '';
    const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.55 ? '#111' : '#fff';
  }

  function style(b: ActionButton): string {
    const r = fx(b);
    if (r && r.stato !== 'ignoto') {
      const c = STATO_COLORE[r.stato];
      return `background:${c};border-color:${c};color:#10141a`;
    }
    if (!b.colore) return '';
    return `background:${b.colore};border-color:${b.colore};color:${textOn(b.colore)}`;
  }

  function shortcutLabel(t: string): string {
    return keyLabel(t);
  }
</script>

<div class="button-bar" role="toolbar" aria-label="Pulsanti">
  {#each buttons as b (b.id)}
    {@const r = fx(b)}
    <button
      style={style(b)}
      title={r ? `${b.comando} · ${b.effetto}: ${STATO_TESTO[r.stato]}` : b.comando}
      onclick={() => onpress(b)}
    >
      {b.etichetta}{#if r?.tick}
        <span class="tick">{r.tick}</span>{/if}
      {#if b.tasto}<kbd>{shortcutLabel(b.tasto)}</kbd>{/if}
    </button>
  {/each}
  <button class="edit" title="Modifica i pulsanti" onclick={onedit}>
    {buttons.length ? '✎' : '+ Pulsanti'}
  </button>
</div>

<style>
  .button-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 5px 12px;
    border-top: 1px solid var(--border);
    background: var(--bg-panel);
  }
  button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    font-size: 12px;
  }
  .tick {
    padding: 0 4px;
    border-radius: 3px;
    background: #0003;
    font-size: 11px;
  }
  kbd {
    padding: 0 4px;
    border-radius: 3px;
    background: #0004;
    font-family: var(--font-mono);
    font-size: 10px;
    opacity: 0.8;
  }
  .edit {
    margin-left: auto;
    border-color: transparent;
    background: none;
    color: var(--text-dim);
  }
</style>
