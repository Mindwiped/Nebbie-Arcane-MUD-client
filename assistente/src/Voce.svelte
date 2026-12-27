<script lang="ts">
  import { importable, problems } from './importa';
  import { canDraft, draft } from './manuale';
  import type { Translation } from './translate';

  let { t = $bindable(), scelta = $bindable() }: { t: Translation; scelta: boolean } = $props();
  let aperta = $state(false);

  const TIPI = {
    alias: 'alias',
    trigger: 'trigger',
    timer: 'timer',
    tasto: 'tasto',
    pulsante: 'pulsante',
    script: 'script',
  };
  const pronta = $derived(importable(t));
  const errori = $derived(problems(t));
  const ha = $derived(t.alias.length + t.trigger.length + t.pulsanti.length + t.script.length > 0);
  const breve = $derived(
    t.stato === 'rivedere' && !pronta
      ? t.motivo
      : t.alias[0]
        ? `${t.alias[0].pattern} → ${t.alias[0].azione}`
        : t.trigger[0]
          ? `${t.trigger[0].pattern} → ${t.trigger[0].comando || 'colore o riga nascosta'}`
          : t.pulsanti[0]
            ? `${t.pulsanti[0].tasto || 'pulsante'} → ${t.pulsanti[0].comando}`
            : t.motivo,
  );

  function scrivi() {
    draft(t);
    aperta = true;
  }
</script>

<article class:aperta>
  <div class="riga">
    <input
      type="checkbox"
      bind:checked={scelta}
      disabled={!pronta}
      aria-label={`Importa ${t.voce.nome}`}
    />
    <button class="testa" aria-expanded={aperta} onclick={() => (aperta = !aperta)}>
      <strong>{t.voce.nome || 'Senza nome'}</strong>
      <small>{TIPI[t.voce.tipo]}{t.voce.attivo ? '' : ', spento in Mudlet'}</small>
      <code>{breve}</code>
    </button>
  </div>
  {#if aperta}
    <div class="corpo">
      {#if t.motivo}<p>{t.motivo[0].toUpperCase() + t.motivo.slice(1)}.</p>{/if}
      {#if t.note.length}
        <ul>
          {#each t.note as n, i (i)}<li>{n}</li>{/each}
        </ul>
      {/if}
      <div class="due">
        <section>
          <h4>In Mudlet</h4>
          {#each t.voce.pattern as p, i (i)}<pre>{p.testo}</pre>{/each}
          {#if t.voce.comando}<pre>{t.voce.comando}</pre>{/if}
          {#if t.voce.codice}<pre class="codice">{t.voce.codice}</pre>{/if}
        </section>
        <section>
          <h4>Nel client</h4>
          {#each t.alias as a (a.id)}
            <label>Quando scrivi (regex) <input bind:value={a.pattern} spellcheck="false" /></label>
            <label>Manda <input bind:value={a.azione} spellcheck="false" /></label>
            <label class="spunta"><input type="checkbox" bind:checked={a.attivo} /> Acceso</label>
          {/each}
          {#each t.trigger as x (x.id)}
            <label>
              Quando arriva ({x.tipo === 'regex' ? 'regex' : 'testo'})
              <input bind:value={x.pattern} spellcheck="false" />
            </label>
            <label>Manda <input bind:value={x.comando} spellcheck="false" /></label>
            <label>Colore della riga <input bind:value={x.colore} spellcheck="false" /></label>
            <label class="spunta">
              <input type="checkbox" bind:checked={x.nascondi} /> Nascondi la riga
            </label>
            <label class="spunta"><input type="checkbox" bind:checked={x.attivo} /> Acceso</label>
          {/each}
          {#each t.pulsanti as b (b.id)}
            <label>Etichetta <input bind:value={b.etichetta} /></label>
            <label>Manda <input bind:value={b.comando} spellcheck="false" /></label>
          {/each}
          {#each t.script as s (s.id)}
            <label
              >Script <textarea rows="6" bind:value={s.codice} spellcheck="false"></textarea></label
            >
          {/each}
          {#if ha}
            {#each errori as e, i (i)}<p class="male">{e}</p>{/each}
          {:else if canDraft(t)}
            <p class="tenue">Puoi scrivere tu la versione per il client.</p>
            <button onclick={scrivi}>Scrivila tu</button>
          {:else}
            <p class="tenue">Niente da importare.</p>
          {/if}
        </section>
      </div>
    </div>
  {/if}
</article>

<style>
  article {
    border-bottom: 1px solid var(--border);
  }
  .riga {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .testa {
    display: flex;
    flex: 1;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
    padding: 7px 0;
    border: 0;
    background: none;
    text-align: left;
  }
  .testa strong {
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small,
  .tenue {
    color: var(--text-dim);
  }
  .testa code {
    flex: 1;
    overflow: hidden;
    color: var(--text-dim);
    font-family: var(--font-mono);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .corpo {
    padding: 0 0 14px 26px;
    line-height: 1.45;
  }
  .corpo p {
    margin: 4px 0 8px;
  }
  .due {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }
  .due section {
    min-width: 0;
  }
  h4 {
    margin: 6px 0;
    font-size: 13px;
  }
  pre {
    max-height: 260px;
    margin: 0 0 6px;
    padding: 6px 8px;
    overflow: auto;
    background: var(--bg-sunken);
    font-family: var(--font-mono);
    font-size: 12px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  label {
    display: block;
    margin-bottom: 8px;
    color: var(--text-dim);
  }
  label input:not([type='checkbox']),
  textarea {
    display: block;
    width: 100%;
    margin-top: 3px;
    font-family: var(--font-mono);
    font-size: 13px;
  }
  .spunta {
    color: var(--text);
  }
  .male {
    color: var(--c-red);
  }
</style>
