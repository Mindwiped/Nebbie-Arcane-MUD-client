<script lang="ts">
  import { tryOut } from './importa';
  import type { Translation } from './translate';

  let { scelte }: { scelte: Translation[] } = $props();
  let tipo = $state<'comando' | 'riga'>('comando');
  let testo = $state('');
  const esiti = $derived(testo.trim() ? tryOut(scelte, tipo, testo) : null);
</script>

<div class="prova">
  <select bind:value={tipo} aria-label="Cosa provare">
    <option value="comando">Se scrivo</option>
    <option value="riga">Se il MUD scrive</option>
  </select>
  <input
    bind:value={testo}
    spellcheck="false"
    aria-label="Testo da provare"
    placeholder={tipo === 'comando' ? 'bs orco' : 'Hai fame.'}
  />
  <output>
    {#if !esiti}
      Prova qui le voci scelte: al MUD non va niente.
    {:else if !esiti.length}
      Non scatta niente{tipo === 'comando' ? ': il comando va al MUD com’è' : ''}.
    {:else}
      {#each esiti as e, i (i)}
        <span>
          {#if e.nome}<b>{e.nome}</b>{/if}
          {#if e.comandi.length}manda <code>{e.comandi.join('; ')}</code>{/if}
          {e.extra}
        </span>
      {/each}
    {/if}
  </output>
</div>

<style>
  .prova {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 0;
    border-top: 1px solid var(--border);
  }
  input {
    flex: 0 1 280px;
    font-family: var(--font-mono);
  }
  output {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 4px 14px;
    min-width: 240px;
    color: var(--text-dim);
  }
  code {
    color: var(--text);
    font-family: var(--font-mono);
  }
  b {
    color: var(--text);
  }
</style>
