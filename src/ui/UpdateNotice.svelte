<script lang="ts">
  /** Striscia sotto la barra in alto quando su GitHub c'è una versione più nuova. */
  let {
    versione,
    onopen,
    onignore,
    onclose,
  }: {
    versione: string;
    onopen: () => void;
    /** Non avvisare più per questa versione. */
    onignore: () => void;
    /** Nascondi fino al prossimo avvio. */
    onclose: () => void;
  } = $props();
</script>

<div class="notice" role="status">
  <span>È uscita la versione <strong>{versione}</strong> di Nebbie Client.</span>
  <button onclick={onopen}>Vai al download</button>
  <button onclick={onignore}>Ignora questa versione</button>
  <button
    class="close"
    onclick={onclose}
    aria-label="Nascondi"
    title="Nascondi fino al prossimo avvio">✕</button
  >
</div>

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-bottom: 1px solid var(--sel-border);
    background: var(--sel-bg);
    font-size: 13px;
  }
  span {
    margin-right: auto;
  }
  .close {
    border: 0;
    background: none;
    color: var(--text-dim);
  }
</style>
