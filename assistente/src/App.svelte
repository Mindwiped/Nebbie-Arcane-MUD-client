<script lang="ts">
  import { onMount } from 'svelte';
  import { GLOBAL } from '../../src/core/automation/model';
  import { DEFAULT_TABLE, parseSpellFile } from '../../src/nebbie/spells/abbreviations';
  import {
    backend,
    errorText,
    type ClientData,
    type LastImport,
    type MudletProfile,
  } from './backend';
  import { buildImport, importable, type ImportResult } from './importa';
  import Prova from './Prova.svelte';
  import { readMudlet } from './mudlet';
  import { translate, type Status, type Translation } from './translate';
  import Voce from './Voce.svelte';

  type Passo = 'inizio' | 'revisione' | 'riepilogo' | 'fatto';
  type Riga = { id: number; t: Translation; scelta: boolean };

  const STATI: { id: Status; nome: string; spiega: string }[] = [
    { id: 'pronto', nome: 'Pronti', spiega: 'Tradotti: fanno le stesse cose che in Mudlet.' },
    {
      id: 'rivedere',
      nome: 'Da rivedere',
      spiega: 'Non si traducono con certezza. Leggi il motivo e, se ti servono, scrivili tu.',
    },
    {
      id: 'esiste',
      nome: 'Già nel client',
      spiega: 'Il client lo fa già da solo. Importali solo se preferisci la tua versione.',
    },
    { id: 'no', nome: 'Non servono', spiega: 'Vuoti, o utili solo a Mudlet.' },
  ];

  let passo = $state<Passo>('inizio');
  let errore = $state('');
  let occupato = $state(false);
  let profili = $state<MudletProfile[]>([]);
  let dati = $state.raw<ClientData | null>(null);
  let ultima = $state<LastImport | null>(null);
  let clientAperto = $state(false);
  let sorgente = $state('');
  let righe = $state<Riga[]>([]);
  let filtro = $state<Status>('pronto');
  let cerca = $state('');
  let ambito = $state(GLOBAL);
  let esito = $state.raw<ImportResult | null>(null);
  let confermaAnnulla = $state(false);

  const personaggi = $derived.by((): { id: string; nome: string }[] => {
    try {
      const d = JSON.parse(dati?.profili ?? '{}') as { profili?: { id: string; nome: string }[] };
      return Array.isArray(d.profili) ? d.profili : [];
    } catch {
      return [];
    }
  });
  const conta = $derived(
    Object.fromEntries(STATI.map((s) => [s.id, righe.filter((r) => r.t.stato === s.id).length])),
  );
  const scelte = $derived(righe.filter((r) => r.scelta && importable(r.t)).map((r) => r.t));
  const visibili = $derived.by(() => {
    const q = cerca.trim().toLowerCase();
    return righe.filter(
      ({ t }) =>
        t.stato === filtro &&
        (!q ||
          [t.voce.nome, t.voce.codice, t.voce.comando, ...t.voce.pattern.map((p) => p.testo)]
            .join('\n')
            .toLowerCase()
            .includes(q)),
    );
  });
  /** Per cartella di Mudlet, nell'ordine del profilo. */
  const cartelle = $derived.by(() => {
    const out: { nome: string; voci: Riga[] }[] = [];
    for (const r of visibili) {
      const nome = [r.t.voce.pacchetto, ...r.t.voce.cartelle]
        .filter((x, i, a) => x && a.indexOf(x) === i)
        .join(' › ');
      const c = out.find((x) => x.nome === nome);
      if (c) c.voci.push(r);
      else out.push({ nome, voci: [r] });
    }
    return out;
  });
  const sceglibili = $derived(visibili.filter((r) => importable(r.t)));
  const anteprima = $derived.by((): { r?: ImportResult; errore?: string } => {
    if (passo !== 'riepilogo' || !dati) return {};
    try {
      return { r: buildImport($state.snapshot(scelte) as Translation[], dati, ambito) };
    } catch (e) {
      return { errore: errorText(e) };
    }
  });

  async function run(f: () => Promise<void>) {
    errore = '';
    occupato = true;
    try {
      await f();
    } catch (e) {
      errore = errorText(e);
    } finally {
      occupato = false;
    }
  }

  async function refresh() {
    dati = await backend.clientData();
    [ultima, clientAperto] = await Promise.all([backend.last(), backend.clientRunning()]);
  }

  onMount(() => {
    void run(async () => {
      profili = await backend.profiles();
      await refresh();
    });
    // il client si chiude mentre l'assistente è aperto: l'avviso deve sparire da solo
    const t = setInterval(() => {
      backend.clientRunning().then(
        (x) => (clientAperto = x),
        () => {},
      );
    }, 2000);
    return () => clearInterval(t);
  });

  const apri = (percorso: string, nome: string) =>
    run(async () => {
      const xml = await backend.readMudlet(percorso);
      await refresh();
      let spells = DEFAULT_TABLE;
      try {
        if (dati?.abbreviazioni) spells = parseSpellFile(dati.abbreviazioni);
      } catch {
        /* file rovinato: si confronta con la tabella predefinita */
      }
      const ts = translate(xml.flatMap(readMudlet), spells);
      if (!ts.length) throw new Error('Qui dentro non ci sono alias, trigger, timer o tasti.');
      righe = ts.map((t, id) => ({ id, t, scelta: t.stato === 'pronto' && t.voce.attivo }));
      filtro = STATI.find((s) => ts.some((t) => t.stato === s.id))?.id ?? 'pronto';
      sorgente = nome;
      cerca = '';
      passo = 'revisione';
    });

  const scegliFile = () =>
    run(async () => {
      const p = await backend.chooseFile();
      if (p) await apri(p, p.split(/[\\/]/).at(-1) ?? p);
    });

  const importa = () =>
    run(async () => {
      if (!dati || !anteprima.r) return;
      const r = anteprima.r;
      await backend.save(r.file, dati);
      esito = r;
      passo = 'fatto';
      await refresh();
    });

  const annulla = (forza: boolean) =>
    run(async () => {
      if (!forza && ultima?.cambiati.length) {
        confermaAnnulla = true;
        return;
      }
      await backend.undo(forza);
      confermaAnnulla = false;
      esito = null;
      passo = 'inizio';
      await refresh();
    });

  const quando = (ms: number) =>
    new Date(ms).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
  const elenco = (a: ImportResult['aggiunti']) =>
    [
      [a.alias, 'alias', 'alias'],
      [a.trigger, 'trigger', 'trigger'],
      [a.pulsanti, 'pulsante', 'pulsanti'],
      [a.script, 'script', 'script'],
    ]
      .filter(([n]) => n)
      .map(([n, uno, piu]) => `${n} ${n === 1 ? uno : piu}`)
      .join(', ');
</script>

<div class="app">
  <header>
    <h1>Assistente Mudlet</h1>
    <ol>
      {#each [['inizio', 'Profilo'], ['revisione', 'Revisione'], ['riepilogo', 'Importazione'], ['fatto', 'Fatto']] as [id, nome] (id)}
        <li aria-current={passo === id ? 'step' : undefined}>{nome}</li>
      {/each}
    </ol>
  </header>

  {#if errore}<p class="errore" role="alert">{errore}</p>{/if}
  {#if clientAperto && passo !== 'fatto'}
    <p class="avviso">
      Nebbie Client è aperto. Puoi guardare e scegliere, ma per importare va chiuso.
    </p>
  {/if}

  <main>
    {#if passo === 'inizio'}
      <section class="stretta">
        <p>
          Porta alias, trigger, tasti e timer da Mudlet a Nebbie Client. I file di Mudlet si leggono
          soltanto; nome utente e password non vengono guardati.
        </p>
        <h2>Profili trovati su questo computer</h2>
        {#each profili as p (p.percorso)}
          <button
            class="profilo"
            disabled={occupato || !dati}
            onclick={() => apri(p.percorso, p.nome)}
          >
            <strong>{p.nome}</strong><span>salvato {quando(p.modificato)}</span>
          </button>
        {:else}
          <p class="tenue">Nessuno. Puoi aprire un file esportato da Mudlet.</p>
        {/each}
        <button disabled={occupato || !dati} onclick={scegliFile}
          >Apri un file .xml o .mpackage…</button
        >
        {#if ultima}
          <h2>Ultima importazione</h2>
          <p>
            {ultima.quando}
            <button disabled={occupato || clientAperto} onclick={() => annulla(false)}
              >Annulla</button
            >
          </p>
        {/if}
      </section>
    {:else if passo === 'revisione'}
      <nav>
        {#each STATI as s (s.id)}
          <button aria-pressed={filtro === s.id} onclick={() => (filtro = s.id)}>
            {s.nome} <b>{conta[s.id]}</b>
          </button>
        {/each}
        <input
          type="search"
          placeholder="Cerca"
          aria-label="Cerca tra le voci"
          bind:value={cerca}
        />
      </nav>
      <p class="tenue spiega">
        {STATI.find((s) => s.id === filtro)?.spiega}
        {#if sceglibili.length}
          <button class="link" onclick={() => sceglibili.forEach((r) => (r.scelta = true))}>
            Scegli tutti
          </button>
          <button class="link" onclick={() => sceglibili.forEach((r) => (r.scelta = false))}>
            Nessuno
          </button>
        {/if}
      </p>
      <div class="lista">
        {#each cartelle as { nome, voci } (nome)}
          <h3>{nome || 'Senza cartella'}</h3>
          {#each voci as r (r.id)}
            <Voce bind:t={r.t} bind:scelta={r.scelta} />
          {/each}
        {:else}
          <p class="tenue">Niente qui{cerca ? ' con questa ricerca' : ''}.</p>
        {/each}
      </div>
      <Prova {scelte} />
    {:else if passo === 'riepilogo'}
      <section class="stretta">
        <h2>Per chi valgono</h2>
        <select bind:value={ambito} aria-label="Per chi valgono alias, trigger e pulsanti">
          <option value={GLOBAL}>Tutti i personaggi</option>
          {#each personaggi as p (p.id)}<option value={p.id}>Solo {p.nome}</option>{/each}
        </select>
        {#if scelte.some((t) => t.script.length)}
          <p class="tenue">Gli script (i timer di Mudlet) valgono sempre per tutti.</p>
        {/if}
        {#if anteprima.errore}<p class="errore">{anteprima.errore}</p>{/if}
        {#if anteprima.r}
          <h2>Cosa viene aggiunto</h2>
          <p>{elenco(anteprima.r.aggiunti) || 'Niente: è già tutto nel client.'}</p>
          <p class="tenue">
            Quello che hai già non cambia. I trigger che mandano comandi e i timer arrivano spenti:
            si accendono da Automazioni e da Script. Dopo l'importazione puoi annullare tutto da
            qui.
          </p>
          {#if anteprima.r.note.length}
            <h2>Da sapere</h2>
            <ul>
              {#each anteprima.r.note as n, i (i)}<li>{n}</li>{/each}
            </ul>
          {/if}
        {/if}
      </section>
    {:else}
      <section class="stretta">
        <h2>Importazione riuscita</h2>
        <p>Aggiunti: {esito ? elenco(esito.aggiunti) : ''}.</p>
        <p>
          Apri Nebbie Client: li trovi in Automazioni, nei gruppi che cominciano con «Mudlet», e li
          modifichi come tutti gli altri. Quando hai finito puoi cancellare questo assistente:
          quello che hai importato resta.
        </p>
      </section>
    {/if}
  </main>

  <footer>
    {#if passo === 'revisione'}
      <button onclick={() => (passo = 'inizio')}>Indietro</button>
      <span class="tenue">{sorgente} · {scelte.length} scelti</span>
      <button class="primary" disabled={!scelte.length} onclick={() => (passo = 'riepilogo')}>
        Continua
      </button>
    {:else if passo === 'riepilogo'}
      <button onclick={() => (passo = 'revisione')}>Indietro</button>
      <span></span>
      <button
        class="primary"
        disabled={occupato || clientAperto || !Object.keys(anteprima.r?.file ?? {}).length}
        onclick={importa}
      >
        {clientAperto ? 'Chiudi prima Nebbie Client' : 'Importa'}
      </button>
    {:else if passo === 'fatto'}
      <button disabled={occupato || clientAperto} onclick={() => annulla(false)}>
        Annulla l'importazione
      </button>
      <span></span>
      <button onclick={() => (passo = 'inizio')}>Un altro profilo</button>
    {/if}
  </footer>

  {#if confermaAnnulla}
    <div class="velo">
      <div role="alertdialog" aria-modal="true" aria-labelledby="titolo-annulla">
        <h2 id="titolo-annulla">Annullare perdendo le modifiche?</h2>
        <p>
          Dopo l'importazione hai cambiato {ultima?.cambiati.join(', ')} nel client. Annullando perdi
          anche quelle modifiche.
        </p>
        <p class="azioni">
          <button onclick={() => (confermaAnnulla = false)}>Lascia tutto com'è</button>
          <button class="pericolo" disabled={occupato} onclick={() => annulla(true)}>
            Annulla e perdi le modifiche
          </button>
        </p>
      </div>
    </div>
  {/if}
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header,
  footer {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 20px;
    border-bottom: 1px solid var(--border);
  }
  footer {
    justify-content: space-between;
    border: 0;
    border-top: 1px solid var(--border);
  }
  footer:empty {
    display: none;
  }
  h1 {
    margin: 0;
    font-size: 16px;
  }
  h2 {
    margin: 22px 0 8px;
    font-size: 15px;
  }
  h3 {
    margin: 16px 0 6px;
    font-size: 13px;
    color: var(--text-dim);
  }
  ol {
    display: flex;
    gap: 18px;
    margin: 0 0 0 auto;
    padding: 0;
    list-style: none;
    color: var(--text-dim);
  }
  li[aria-current] {
    color: var(--text);
    font-weight: 600;
  }
  main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 20px;
    overflow: auto;
  }
  .stretta {
    max-width: 640px;
    padding-bottom: 20px;
    line-height: 1.5;
  }
  .profilo {
    display: flex;
    justify-content: space-between;
    width: 100%;
    margin-bottom: 8px;
    padding: 10px 14px;
  }
  .profilo span,
  .tenue {
    color: var(--text-dim);
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 12px 0 0;
  }
  nav button[aria-pressed='true'] {
    border-color: var(--sel-border);
    background: var(--sel-bg);
  }
  nav input {
    margin-left: auto;
  }
  .spiega {
    margin: 8px 0;
  }
  .lista {
    flex: 1;
    min-height: 120px;
    overflow: auto;
  }
  .link {
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--accent);
  }
  .errore,
  .avviso {
    margin: 0;
    padding: 8px 20px;
  }
  .errore {
    background: var(--err-bg);
    color: var(--err-text);
  }
  .avviso {
    background: var(--gold-box-bg);
    color: var(--gold-box-fg);
  }
  .velo {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #0009;
  }
  .velo > div {
    max-width: 440px;
    padding: 4px 22px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg-panel);
  }
  .azioni {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .pericolo {
    border-color: var(--danger-border);
    color: var(--danger-text);
  }
</style>
