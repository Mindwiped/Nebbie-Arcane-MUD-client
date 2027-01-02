<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Session, SessionState } from '../../core/session';
  import { CHAT_KINDS, type ChatKind, type ChatMessage } from '../../nebbie/chat/chat';

  /**
   * Pannello Messaggi (richiesta del 2026-12-20): copia di quello che dicono i giocatori, così
   * in dimensione il gruppo non si perde tra i colpi del combattimento. Caselle per tipo (gruppo
   * e tell accesi di partenza), lo scorrimento segue i messaggi nuovi solo se sei in fondo.
   */
  let { session, sessionState }: { session: Session; sessionState: SessionState } = $props();

  const KEY = 'nebbie.messaggi.filtri';
  const DEFAULT: Record<ChatKind, boolean> = {
    gruppo: true,
    tell: true,
    mess: true,
    stanza: false,
    grida: false,
  };

  function loadFilters(): Record<ChatKind, boolean> {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<
        Record<ChatKind, boolean>
      > | null;
      return { ...DEFAULT, ...(d ?? {}) };
    } catch {
      return { ...DEFAULT };
    }
  }

  let filtri = $state(loadFilters());
  let el = $state<HTMLDivElement>();
  let inFondo = $state(true);
  /** Ultimo messaggio visto (per il contatore dei nuovi quando sei salito a rileggere). */
  let visto = $state(0);

  const visibili = $derived(sessionState.chat.filter((m) => filtri[m.tipo]));
  const nuovi = $derived(inFondo ? 0 : visibili.filter((m) => m.id > visto).length);

  function toggle(t: ChatKind) {
    filtri[t] = !filtri[t];
    try {
      localStorage.setItem(KEY, JSON.stringify(filtri));
    } catch {
      // senza localStorage le caselle valgono solo fino alla chiusura
    }
  }

  function onScroll() {
    if (!el) return;
    inFondo = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (inFondo) visto = visibili.at(-1)?.id ?? 0;
  }

  function giu() {
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    inFondo = true;
    visto = visibili.at(-1)?.id ?? 0;
  }

  // messaggi nuovi: si scende solo se eri già in fondo
  $effect(() => {
    const ultimo = visibili.at(-1)?.id;
    if (ultimo === undefined || !untrack(() => inFondo)) return;
    void tick().then(() => {
      if (el) el.scrollTop = el.scrollHeight;
      visto = ultimo;
    });
  });

  function ora(ms: number): string {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function chi(m: ChatMessage): string {
    return m.mio && m.a ? `Tu → ${m.a}` : m.da;
  }

  const SIGLA: Record<ChatKind, string> = {
    gruppo: 'G',
    tell: 'T',
    mess: 'M',
    stanza: 'S',
    grida: '!',
  };
</script>

<div class="panel">
  <div class="top">
    {#each CHAT_KINDS as k (k.tipo)}
      <label class="kind {k.tipo}">
        <input type="checkbox" checked={filtri[k.tipo]} onchange={() => toggle(k.tipo)} />
        {k.nome}
      </label>
    {/each}
    <span class="spacer"></span>
    <button
      onclick={() => session.clearChat()}
      disabled={!sessionState.chat.length}
      title="Svuota il pannello (l'output non cambia)">Pulisci</button
    >
  </div>

  <div class="list" bind:this={el} onscroll={onScroll}>
    {#each visibili as m (m.id)}
      <div class="msg {m.tipo}" class:mio={m.mio}>
        <span class="time">{ora(m.at)}</span>
        <span class="tag" title={CHAT_KINDS.find((k) => k.tipo === m.tipo)?.nome}
          >{SIGLA[m.tipo]}</span
        >
        <span class="who">{chi(m)}</span>
        <span class="text">{m.testo}</span>
      </div>
    {:else}
      <p class="dim">
        {sessionState.chat.length
          ? 'Nessun messaggio dei tipi scelti.'
          : 'Qui compaiono i messaggi del gruppo e i tell, anche durante il combattimento.'}
      </p>
    {/each}
  </div>

  {#if nuovi > 0}
    <button class="new" onclick={giu}>↓ {nuovi} {nuovi === 1 ? 'nuovo' : 'nuovi'}</button>
  {/if}
</div>

<style>
  .panel {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    font-size: 13px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    font-size: 12px;
  }
  .kind {
    display: flex;
    align-items: center;
    gap: 3px;
    cursor: pointer;
  }
  .spacer {
    flex: 1;
  }
  button {
    padding: 1px 8px;
    font-size: 12px;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 10px 8px;
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .msg {
    display: flex;
    gap: 6px;
    align-items: baseline;
    padding: 1px 0;
    line-height: 1.4;
  }
  .time {
    color: var(--text-dim);
    font-size: 11px;
    flex: none;
  }
  .tag {
    flex: none;
    width: 14px;
    text-align: center;
    border-radius: 3px;
    font-size: 10px;
    font-weight: 700;
  }
  .who {
    flex: none;
    font-weight: 700;
  }
  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .mio .who {
    opacity: 0.75;
  }
  .gruppo .tag,
  .kind.gruppo {
    color: var(--c-green);
  }
  .gruppo .who {
    color: var(--c-green);
  }
  .tell .tag,
  .kind.tell,
  .tell .who {
    color: var(--tag-purple-fg);
  }
  .mess .tag,
  .kind.mess,
  .mess .who {
    color: var(--c-red);
  }
  .stanza .tag,
  .kind.stanza,
  .stanza .who {
    color: var(--c-blue);
  }
  .grida .tag,
  .kind.grida,
  .grida .who {
    color: var(--c-gold);
  }
  .dim {
    color: var(--text-dim);
    font-family: var(--font-ui);
    margin: 6px 0;
  }
  .new {
    position: absolute;
    right: 14px;
    bottom: 10px;
    padding: 3px 10px;
    border-radius: 12px;
    border: 1px solid var(--c-green);
    background: var(--bg-panel);
    color: var(--c-green);
    box-shadow: 0 4px 12px #0008;
  }
</style>
