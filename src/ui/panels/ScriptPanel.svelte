<script lang="ts">
  import type { Session, SessionState } from '../../core/session';
  import { colorCss, textOn, type PanelCell } from '../../core/scripts/panel';

  /**
   * Pannello creato da uno script (`nebbie.panel`): disegna righe di testo, barre e pulsanti
   * descritti con dati. Nessun HTML dello script arriva qui: il contenuto è già validato.
   */
  let {
    session,
    sessionState,
    chiave,
  }: { session: Session; sessionState: SessionState; chiave: string } = $props();

  const panel = $derived(sessionState.pannelliScript[chiave]);

  function press(c: Extract<PanelCell, { tipo: 'pulsante' }>) {
    if (!c.attivo) return;
    session.scripts.panelClick(chiave, { comando: c.comando, id: c.id });
  }
</script>

<div class="panel">
  {#if !panel}
    <p class="empty">Questo pannello appartiene a uno script che non è acceso.</p>
  {:else if !panel.attivo}
    <p class="empty">Lo script "{panel.script}" è fermo.</p>
  {:else if panel.righe.length === 0}
    <p class="empty">Vuoto.</p>
  {:else}
    {#each panel.righe as riga, i (i)}
      <div class="row">
        {#each riga.celle as c, j (j)}
          {#if c.tipo === 'testo'}
            <span
              class="t"
              class:forte={c.forte}
              class:dim={c.dim}
              style:color={colorCss(c.colore)}
              title={c.titolo}>{c.testo}</span
            >
          {:else if c.tipo === 'barra'}
            <span class="bar" title={c.titolo}>
              <span
                class="fill"
                style:width="{Math.round(c.valore * 100)}%"
                style:background={colorCss(c.colore) ?? 'var(--accent)'}
              ></span>
              {#if c.testo}<span class="lbl">{c.testo}</span>{/if}
            </span>
          {:else}
            <button
              type="button"
              class="btn"
              disabled={!c.attivo}
              style:background={colorCss(c.colore)}
              style:color={textOn(c.colore)}
              title={c.titolo ?? c.comando}
              onclick={() => press(c)}>{c.testo}</button
            >
          {/if}
        {/each}
      </div>
    {/each}
  {/if}
</div>

<style>
  .panel {
    padding: 6px 8px;
    overflow: auto;
    height: 100%;
    font-size: 12px;
    box-sizing: border-box;
  }
  .empty {
    color: var(--text-dim);
    margin: 4px 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    margin-bottom: 3px;
  }
  /* riga vuota di uno script: serve da spaziatura */
  .row:empty {
    min-height: 6px;
  }
  .t.forte {
    font-weight: 600;
  }
  .t.dim {
    color: var(--text-dim);
  }
  .bar {
    position: relative;
    flex: 1 1 60px;
    min-width: 40px;
    height: 14px;
    border: 1px solid var(--border);
    border-radius: 3px;
    background: var(--bg-sunken);
    overflow: hidden;
  }
  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    opacity: 0.85;
  }
  .lbl {
    position: relative;
    display: block;
    text-align: center;
    line-height: 12px;
    font-size: 11px;
    color: var(--text);
    text-shadow: 0 0 2px #000;
  }
  .btn {
    padding: 1px 7px;
    border: 1px solid var(--border);
    border-radius: 3px;
    background: var(--bg-panel);
    color: var(--text);
    font-size: 11px;
    cursor: pointer;
  }
  .btn:hover:not(:disabled) {
    border-color: var(--accent);
  }
  .btn:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
