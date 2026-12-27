<script lang="ts">
  import type { Session, SessionState } from '../../core/session';
  import type { GearList } from '../../nebbie/gear/model';
  import { compare, isStorage } from '../../nebbie/gear/plan';
  import { parseStat, type PieceTotal } from '../../nebbie/gear/totals';
  import { findRelic, statLine } from '../../nebbie/relics/reliquiario';

  /**
   * Pannello Equipaggiamento (SPECIFICA 5.3): set con confronto e un clic per indossarli,
   * cosa hai addosso con la condizione, inventario e contenitori, riparazione dal fabbro.
   * In alto (richiesta del 2026-12-07) il set indossato con il controllo dell'ultimo `eq`, e il
   * totale di DAM e SP dei pezzi addosso (valori scritti a mano accanto a ogni pezzo).
   */
  let { session, sessionState }: { session: Session; sessionState: SessionState } = $props();

  let newSet = $state('');
  let openSet = $state<string | undefined>();
  /** Oggetto di cui si sta modificando la parola chiave, e il testo scritto. */
  let editKey = $state<string | undefined>();
  let keyText = $state('');
  let keyErr = $state('');

  const g = $derived(sessionState.gear);
  // La configurazione non è reattiva: si rilegge quando cambia lo stato del vestiario.
  const sets = $derived.by(() => {
    void sessionState.gear;
    const cfg = session.gear.cfg;
    const worn = g?.modello.addosso.righe ?? [];
    return Object.keys(cfg.sets)
      .sort()
      .map((nome) => ({
        nome,
        pezzi: cfg.sets[nome],
        diff: compare(cfg.sets[nome], worn, cfg),
      }));
  });
  const busy = $derived(
    sessionState.sequence !== undefined && sessionState.sequence.stato !== 'fermo',
  );
  const letto = $derived(g?.modello.addosso.letto !== undefined);
  /** Nome del set da mostrare: l'ultimo indossato con eqset, o quello riconosciuto nell'eq. */
  const setName = $derived(g?.indossato ?? g?.attuale);
  /** Campo DAM/SP con un valore non valido (nome + campo). */
  let statErr = $state<string | undefined>();

  function statsOf(nome: string): PieceTotal | undefined {
    return g?.totali.righe.find((r) => r.nome === nome);
  }

  function storage(nome: string): boolean {
    void sessionState.gear;
    return isStorage(nome, session.gear.cfg);
  }

  /** Valore scritto a mano in un campo DAM o SP (vuoto = torna quello dell'identify). */
  function setStat(nome: string, campo: 'dam' | 'sp', testo: string) {
    const v = parseStat(testo);
    if (v === null) {
      statErr = `${nome}|${campo}`;
      return;
    }
    statErr = undefined;
    const cur = session.gear.cfg.valori[nome] ?? {};
    session.gear.setStats(nome, { ...cur, [campo]: v });
  }

  function manual(nome: string, campo: 'dam' | 'sp'): string {
    void sessionState.gear;
    const v = session.gear.cfg.valori[nome]?.[campo];
    return v === undefined ? '' : String(v);
  }

  function hint(r: PieceTotal | undefined, campo: 'dam' | 'sp'): string {
    return r?.fonte === 'reliquiario' && r[campo] !== undefined ? String(r[campo]) : '';
  }

  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

  function age(l: GearList | undefined): string {
    if (!l?.letto) return 'mai letto';
    const s = Math.round((Date.now() - l.letto) / 1000);
    const t = s < 60 ? 'adesso' : s < 3600 ? `${Math.round(s / 60)} min fa` : "più di un'ora fa";
    return l.toccato ? `${t}, poi cambiato` : t;
  }

  /** Statistiche dal Reliquiario (se acceso e se l'oggetto è stato identificato). */
  function relic(nome: string): string {
    void sessionState.relics.versione;
    if (!sessionState.relics.cartella) return '';
    const o = findRelic(session.relics.db, nome);
    return o ? statLine(o) || 'identificato, nessuna statistica' : 'non nel Reliquiario';
  }

  function cond(c?: string): string {
    if (!c) return '';
    if (c === 'in condizioni eccellenti') return 'ok';
    if (/buon|graffi|ammacc/.test(c)) return 'mid';
    return 'bad';
  }

  function saveCurrent() {
    const n = newSet.trim().toLowerCase();
    if (!n || /\s/.test(n)) return;
    session.gear.saveSet(n);
    newSet = '';
  }

  function keyOf(nome: string) {
    void sessionState.gear;
    return session.gear.keyOf(nome);
  }

  function startKey(nome: string) {
    editKey = nome;
    keyText = session.gear.keyOf(nome).parola;
    keyErr = '';
  }

  function saveKey() {
    if (!editKey) return;
    const err = session.gear.setKey(editKey, keyText);
    if (err) keyErr = err;
    else editKey = undefined;
  }

  function keyKeys(e: KeyboardEvent) {
    if (e.key === 'Enter') saveKey();
    else if (e.key === 'Escape') editKey = undefined;
  }

  function focus(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  function del(nome: string) {
    if (confirm(`Eliminare il set "${nome}"?`)) session.gear.deleteSet(nome);
  }
</script>

<div class="panel">
  <div class="top">
    <!-- il set indossato è nel riquadro grande qui sotto -->
    <span class="current"></span>
    {#if g?.fabbro}<span class="smith" title="C'è il fabbro nella stanza">🔨 fabbro</span>{/if}
    <button disabled={busy} onclick={() => session.gear.refresh()} title="Rilegge eq e inventario"
      >Aggiorna</button
    >
    {#if g && g.daRiparare > 0}
      <button
        class:primary={g.fabbro}
        disabled={busy}
        onclick={() => session.gear.repair()}
        title={g.fabbro ? 'Ripara i pezzi rovinati' : 'Nessun fabbro qui'}
        >Ripara ({g.daRiparare})</button
      >
    {/if}
  </div>

  <div class="banner" class:ok={setName && !g?.diverso} class:warn={setName && g?.diverso}>
    <div class="who">
      <small>set indossato</small>
      {#if setName}
        <span class="big-name">{setName}</span>
        {#if !letto}
          <small>eq non ancora letto</small>
        {:else if g?.diverso}
          <span class="state warn" title="L'ultimo eq non corrisponde al set"
            >⚠ eq diverso dal set</span
          >
          {#if g.diverso.mancano.length}
            <small class="diff">non addosso: {g.diverso.mancano.join(', ')}</small>
          {/if}
          {#if g.diverso.inPiu.length}
            <small class="diff">in più: {g.diverso.inPiu.join(', ')}</small>
          {/if}
        {:else}
          <span class="state ok">✓ coerente con l'eq</span>
        {/if}
      {:else}
        <span class="big-name none">nessuno</span>
        {#if g?.vicino}<small>vicino a <b>{g.vicino}</b> ({g.distanza} diversi)</small>{/if}
      {/if}
    </div>
    <div class="tot" title="Somma dei valori dei pezzi che hai addosso">
      <small>DAM</small><span class="num">{signed(g?.totali.dam ?? 0)}</span>
    </div>
    <div class="tot" title="Somma dei valori dei pezzi che hai addosso">
      <small>SP</small><span class="num">{signed(g?.totali.sp ?? 0)}</span>
    </div>
  </div>
  {#if letto && g && g.totali.senza > 0}
    <p class="dim senza">
      {g.totali.senza} pezzi senza DAM/SP: scrivili nella tabella Addosso (si ricordano per ogni oggetto).
    </p>
  {/if}

  <div class="body">
    <section>
      <h4>Set</h4>
      {#each sets as s (s.nome)}
        {@const worn = letto && s.diff.mancano.length === 0 && s.diff.inPiu.length === 0}
        <div class="set" class:worn>
          <button
            class="set-name"
            onclick={() => (openSet = openSet === s.nome ? undefined : s.nome)}
          >
            <span class="arrow">{openSet === s.nome ? '▾' : '▸'}</span>
            {s.nome}
            <small>
              {#if !letto}{s.pezzi.length} pezzi
              {:else if worn}indossato
              {:else}{s.diff.mancano.length} da mettere, {s.diff.inPiu.length} da togliere{/if}
            </small>
          </button>
          <button
            disabled={busy || worn}
            class="primary"
            onclick={() => session.gear.change(s.nome)}>Indossa</button
          >
          <button disabled={busy} onclick={() => session.gear.change(s.nome, { prova: true })}
            >Prova</button
          >
        </div>
        {#if openSet === s.nome}
          <ul class="pieces">
            {#each s.pezzi as p, i (p.nome + i)}
              {@const k = keyOf(p.nome)}
              <li class:missing={letto && s.diff.mancano.includes(p.nome)}>
                <span class="slot">{p.slot ?? ''}</span>
                <span class="name">{p.nome}</span>
                {#if editKey === p.nome}
                  <input
                    class="key-input"
                    bind:value={keyText}
                    onkeydown={keyKeys}
                    use:focus
                    spellcheck="false"
                    aria-label="Parola chiave di {p.nome}"
                    title="Vuota = torna quella scelta dal client"
                  />
                  <button class="primary small" onclick={saveKey}>Salva</button>
                  <button class="small" onclick={() => (editKey = undefined)}>Annulla</button>
                {:else}
                  <code
                    class="key"
                    class:manual={k.manuale}
                    title={k.manuale
                      ? 'Parola chiave scritta a mano'
                      : 'Parola chiave scelta dal client'}>{k.parola}</code
                  >
                  <button
                    class="x"
                    title="Modifica la parola chiave"
                    aria-label="Modifica la parola chiave di {p.nome}"
                    onclick={() => startKey(p.nome)}>✎</button
                  >
                {/if}
                <button
                  class="x"
                  title="Togli dal set"
                  onclick={() => session.gear.removePiece(s.nome, i)}>✕</button
                >
              </li>
            {/each}
            {#if editKey && keyErr && s.pezzi.some((p) => p.nome === editKey)}
              <li class="key-err">{keyErr}</li>
            {/if}
            {#if letto && s.diff.inPiu.length}
              <li class="extra">in più addosso: {s.diff.inPiu.join(', ')}</li>
            {/if}
            <li><button class="link" onclick={() => del(s.nome)}>Elimina il set</button></li>
          </ul>
        {/if}
      {:else}
        <p class="dim">Nessun set. Indossa quello che vuoi e salvalo qui sotto.</p>
      {/each}
      <div class="save">
        <input bind:value={newSet} placeholder="nome del set (una parola)" spellcheck="false" />
        <button disabled={busy || !newSet.trim() || /\s/.test(newSet.trim())} onclick={saveCurrent}
          >Salva quello che indosso</button
        >
      </div>
    </section>

    <section>
      <h4>Addosso <small>{age(g?.modello.addosso)}</small></h4>
      {#if g?.modello.addosso.righe.length}
        <table>
          <thead>
            <tr>
              <th></th>
              <th></th>
              <th></th>
              <th class="stat" title="Danno dato dal pezzo (scritto a mano)">DAM</th>
              <th class="stat" title="Spell power dato dal pezzo (scritto a mano)">SP</th>
            </tr>
          </thead>
          <tbody>
            {#each g.modello.addosso.righe as r, i (r.nome + i)}
              {@const t = statsOf(r.nome)}
              <tr>
                <td class="slot">{r.slot ?? '?'}</td>
                <td title={relic(r.nome)}>{r.nome}</td>
                <td class="cond {cond(r.condizione)}" title={r.condizione ?? ''}
                  >{r.condizione ? r.condizione.replace(/^in condizioni /, '') : ''}</td
                >
                {#if storage(r.nome)}
                  <td></td><td></td>
                {:else}
                  {#each ['dam', 'sp'] as const as campo (campo)}
                    <td class="stat">
                      <input
                        class="stat-input"
                        class:err={statErr === `${r.nome}|${campo}`}
                        value={manual(r.nome, campo)}
                        placeholder={hint(t, campo)}
                        inputmode="numeric"
                        spellcheck="false"
                        aria-label="{campo.toUpperCase()} di {r.nome}"
                        title={hint(t, campo)
                          ? `Dall'identify: ${hint(t, campo)}. Scrivi un numero per cambiarlo.`
                          : 'Numero intero (vuoto = nessuno)'}
                        onchange={(e) => setStat(r.nome, campo, e.currentTarget.value)}
                        onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      />
                    </td>
                  {/each}
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p class="dim">Scrivi eq o premi Aggiorna.</p>
      {/if}
    </section>

    <section>
      <h4>Inventario <small>{age(g?.modello.inventario)}</small></h4>
      {#if g?.modello.inventario.righe.length}
        <ul class="items">
          {#each g.modello.inventario.righe as r, i (r.nome + i)}
            <li title={relic(r.nome)}>{r.nome}{r.quantita > 1 ? ` ×${r.quantita}` : ''}</li>
          {/each}
        </ul>
      {:else}
        <p class="dim">{g?.modello.inventario.letto ? 'Vuoto.' : 'Non ancora letto.'}</p>
      {/if}
    </section>

    {#each Object.entries(g?.modello.contenitori ?? {}) as [nome, l] (nome)}
      <section>
        <h4>{nome} <small>{age(l)}</small></h4>
        <ul class="items">
          {#each l.righe as r, i (r.nome + i)}
            <li>{r.nome}{r.quantita > 1 ? ` ×${r.quantita}` : ''}</li>
          {:else}
            <li class="dim">Vuoto.</li>
          {/each}
        </ul>
      </section>
    {/each}
    <p class="dim help">
      <button onclick={() => session.gear.askContainers()}>Contenitori…</button>
      Parole chiave e posti dei singoli oggetti: <code>eqset aiuto</code>.
    </p>
  </div>
</div>

<style>
  .panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    font-size: 13px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
  }
  .current {
    flex: 1;
    min-width: 0;
  }
  .banner {
    display: flex;
    align-items: stretch;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    border-left: 4px solid var(--border);
  }
  .banner.ok {
    border-left-color: var(--c-green);
  }
  .banner.warn {
    border-left-color: var(--c-gold);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .big-name {
    font-size: 20px;
    font-weight: 700;
    color: var(--c-gold);
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .big-name.none {
    color: var(--text-dim);
    font-weight: 500;
  }
  .state {
    font-size: 12px;
  }
  .state.ok {
    color: var(--c-green);
  }
  .state.warn {
    color: var(--c-gold);
  }
  .diff {
    color: var(--c-gold);
  }
  .tot {
    min-width: 64px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-input, transparent);
  }
  .tot .num {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.1;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .senza {
    padding: 2px 10px 0;
  }
  th.stat {
    color: var(--text-dim);
    font-size: 10px;
    font-weight: 500;
    text-align: center;
  }
  td.stat {
    width: 42px;
    padding-right: 2px;
  }
  .stat-input {
    width: 40px;
    padding: 0 3px;
    font-size: 12px;
    text-align: right;
  }
  .stat-input.err {
    border-color: var(--c-red);
    color: var(--c-red);
  }
  .smith {
    color: var(--c-gold);
    font-size: 12px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 10px 10px;
  }
  section {
    margin-top: 8px;
  }
  h4 {
    margin: 0 0 4px;
    color: var(--c-blue);
    font-weight: 500;
  }
  h4 small,
  small,
  .dim {
    color: var(--text-dim);
    font-size: 11px;
    font-weight: 400;
  }
  .dim {
    margin: 2px 0;
  }
  .set {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 0;
  }
  .set-name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 6px;
    border: 0;
    background: none;
    text-align: left;
    padding: 2px 0;
  }
  .set.worn .set-name {
    color: var(--c-green);
  }
  .arrow {
    width: 10px;
    color: var(--text-dim);
  }
  button {
    padding: 1px 8px;
    font-size: 12px;
  }
  .pieces {
    margin: 0 0 6px 16px;
    padding: 0;
    list-style: none;
    font-size: 12px;
  }
  .pieces li {
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 1px 0;
  }
  .pieces li.missing .name {
    color: var(--c-gold);
  }
  .extra {
    color: var(--text-dim);
  }
  .slot {
    color: var(--text-dim);
    min-width: 110px;
    font-size: 11px;
  }
  .name {
    flex: 1;
  }
  .x {
    border: 0;
    background: none;
    color: var(--text-dim);
    padding: 0 4px;
  }
  .key {
    font-size: 11px;
    color: var(--text-dim);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 0 4px;
  }
  .key.manual {
    color: var(--c-blue);
    border-color: var(--c-blue);
  }
  .key-input {
    width: 110px;
    font-size: 12px;
    padding: 1px 4px;
  }
  .small {
    font-size: 11px;
    padding: 1px 6px;
  }
  .key-err {
    color: var(--c-red);
  }
  .link {
    border: 0;
    background: none;
    color: var(--text-dim);
    text-decoration: underline;
    padding: 0;
  }
  .save {
    display: flex;
    gap: 6px;
    margin-top: 6px;
  }
  .save input {
    flex: 1;
    min-width: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  td {
    padding: 1px 4px 1px 0;
    vertical-align: top;
  }
  td.slot {
    white-space: nowrap;
  }
  .cond {
    white-space: nowrap;
    font-size: 11px;
  }
  .cond.ok {
    color: var(--c-green);
  }
  .cond.mid {
    color: var(--c-gold);
  }
  .cond.bad {
    color: var(--c-red);
  }
  .items {
    margin: 0;
    padding-left: 16px;
    font-size: 12px;
  }
  .help {
    margin-top: 12px;
  }
</style>
