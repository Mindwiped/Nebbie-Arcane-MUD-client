import { describe, expect, it } from 'vitest';
import { MAX_COMMANDS, ScriptHost, parseScripts, scriptFromFile, type UserScript } from './scripts';
import { FakeWorker } from './fakeWorker';
import type { ScriptPanelState } from './panel';

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const sent: string[] = [];
  const out: string[] = [];
  const panels = new Map<string, ScriptPanelState>();
  let now = 0;
  const host = new ScriptHost({
    createWorker: (src) => new FakeWorker(src),
    send: (nome, raw) => sent.push(`${nome}: ${raw}`),
    echo: (nome, t) => out.push(`${nome}: ${t}`),
    error: (nome, t) => out.push(`ERRORE ${nome}: ${t}`),
    panel: (key, p) => (p ? panels.set(key, p) : panels.delete(key)),
    now: () => now,
    state: () => ({ nome: 'Rigel', hp: 500 }),
  });
  const script = (codice: string, nome = 'prova'): UserScript => ({
    id: nome,
    nome,
    codice,
    attivo: true,
  });
  return { host, sent, out, panels, script, advance: (ms: number) => (now += ms) };
}

describe('script utente', () => {
  it('onLine con RegExp e testo, send ed echo; ready all avvio', async () => {
    const { host, sent, out, script } = setup();
    host.start(
      script(`
        nebbie.onLine(/^(.+) ti dice '(.*)'/, (m) => nebbie.echo('da ' + m[1]));
        nebbie.onLine('ti manda a gambe', () => nebbie.send('stand'));
      `),
    );
    await flush();
    expect(out).toEqual(['prova: avviato.']);
    host.line("[Sirio] ti dice 'ciao'");
    host.line("Il troll ti manda a gambe all'aria.");
    await flush();
    expect(out).toContain('prova: da [Sirio]');
    expect(sent).toEqual(['prova: stand']);
  });

  it('onPrompt riceve lo stato; on per gli eventi; command per i comandi tuoi', async () => {
    const { host, sent, out, script } = setup();
    host.start(
      script(`
        nebbie.onPrompt((s) => { if (s.hp < s.hpMax / 3) nebbie.send('quaff rossa'); });
        nebbie.on('mobUcciso', (e) => nebbie.send('get all corpse'));
        nebbie.command('cura', (args) => nebbie.send('cast \\'cure light\\' ' + (args || 'me')));
      `),
    );
    await flush();
    host.prompt({ hp: 100, hpMax: 500 });
    host.event('mobUcciso', { nome: 'il goblin' });
    expect(host.command('cura', 'mirach')).toBe(true);
    expect(host.command('look', '')).toBe(false);
    await flush();
    expect(sent).toEqual([
      'prova: quaff rossa',
      'prova: get all corpse',
      "prova: cast 'cure light' mirach",
    ]);
    expect(out.filter((o) => o.startsWith('ERRORE'))).toEqual([]);
  });

  it('gli errori dello script si vedono e non lo fermano; errore di sintassi all avvio', async () => {
    const { host, out, script } = setup();
    host.start(script(`nebbie.onLine('x', () => { throw new Error('boom'); });`));
    await flush();
    host.line('x');
    await flush();
    expect(out.some((o) => o.includes('ERRORE prova: onLine: Error: boom'))).toBe(true);
    expect(host.isRunning('prova')).toBe(true);
    host.start(script(`nebbie.echo(nonEsiste);`, 'rotto'));
    await flush();
    expect(out.some((o) => o.startsWith('ERRORE rotto: avvio'))).toBe(true);
  });

  it('troppi comandi: lo script viene fermato', async () => {
    const { host, sent, out, script } = setup();
    host.start(
      script(`nebbie.onLine('via', () => { for (let i = 0; i < 50; i++) nebbie.send('n'); });`),
    );
    await flush();
    host.line('via');
    await flush();
    expect(sent.length).toBe(MAX_COMMANDS);
    expect(host.isRunning('prova')).toBe(false);
    expect(out.some((o) => o.includes('fermato per non inondare il MUD'))).toBe(true);
  });

  it('nello script non ci sono finestra, documento né Tauri', async () => {
    const { host, out, script } = setup();
    host.start(
      script(
        `nebbie.echo([typeof window, typeof document, typeof __TAURI_INTERNALS__].join(','));`,
      ),
    );
    await flush();
    expect(out).toContain('prova: undefined,undefined,undefined');
  });

  it('lettura tollerante di script.json', () => {
    const f = parseScripts(
      JSON.stringify({ script: [{ nome: ' A ', codice: 'x', attivo: true }, { nome: 'B' }, null] }),
    );
    expect(f.script).toHaveLength(1);
    expect(f.script[0]).toMatchObject({ nome: 'A', codice: 'x', attivo: true });
    expect(parseScripts(null).script).toEqual([]);
  });

  it('due script accesi non possono avere lo stesso comando (tre copie = tre cast)', async () => {
    const { host, sent, out, script } = setup();
    const code = "nebbie.command('cura', () => nebbie.send('cast'));";
    host.start(script(code, 'a'));
    await flush();
    host.start(script(code, 'b'));
    await flush();
    host.command('cura', '');
    await flush();
    expect(sent).toEqual(['a: cast']);
    expect(out.some((o) => o.includes('il comando "cura" è già dello script "a"'))).toBe(true);
  });

  it('lo stato è già disponibile mentre il codice dello script gira la prima volta', async () => {
    const { host, out, script } = setup();
    host.start(script(`nebbie.echo('nome=' + nebbie.state.nome + ' hp=' + nebbie.state.hp);`));
    await flush();
    expect(out).toContain('prova: nome=Rigel hp=500');
  });

  it('lo stato c è già all avvio e con ogni comando, anche senza prompt (bug: undefined)', async () => {
    const { host, sent, script } = setup();
    host.start(
      script(
        `nebbie.command('cura', (chi) => nebbie.send('cast x ' + (chi || nebbie.state.nome)));`,
      ),
    );
    await flush();
    host.command('cura', '');
    await flush();
    expect(sent).toEqual(['prova: cast x Rigel']);
  });

  describe('pannelli', () => {
    it('set crea il pannello con contenuto validato; onClick riceve l id del pulsante', async () => {
      const { host, sent, panels, script } = setup();
      host.start(
        script(`
          const p = nebbie.panel('gruppo', { titolo: 'Gruppo' });
          p.onClick((id) => nebbie.send('cast ' + id));
          p.set([['Rigel', { barra: 50 }, { pulsante: 'HEAL', id: 'he' }]]);
        `),
      );
      await flush();
      const st = panels.get('prova:gruppo');
      expect(st).toMatchObject({ titolo: 'Gruppo', attivo: true, script: 'prova' });
      expect(st?.righe[0].celle.map((c) => c.tipo)).toEqual(['testo', 'barra', 'pulsante']);
      host.panelClick('prova:gruppo', { id: 'he' });
      await flush();
      expect(sent).toEqual(['prova: cast he']);
    });

    it('il clic con comando lo manda l host, con il nome dello script nell eco', async () => {
      const { host, sent, script } = setup();
      host.start(script(`nebbie.panel('a').set([[{ pulsante: 'X', comando: "cast 'armor'" }]]);`));
      await flush();
      host.panelClick('prova:a', { comando: "cast 'armor'" });
      expect(sent).toEqual(["prova: cast 'armor'"]);
    });

    it('aggiornare con lo stesso contenuto non ridisegna', async () => {
      let n = 0;
      const host = new ScriptHost({
        createWorker: (src) => new FakeWorker(src),
        send: () => {},
        echo: () => {},
        error: () => {},
        panel: () => n++,
        now: () => 0,
      });
      host.start({
        id: 'p',
        nome: 'p',
        attivo: true,
        codice: `const p = nebbie.panel('a'); p.set(['x']); p.set(['x']); p.set(['y']);`,
      });
      await flush();
      expect(n).toBe(2);
    });

    it('se lo script si ferma il pannello resta, vuoto e segnato fermo; il clic non fa nulla', async () => {
      const { host, sent, panels, script } = setup();
      host.start(script(`nebbie.panel('a').set(['x', [{ pulsante: 'X', comando: 'look' }]]);`));
      await flush();
      host.stop('prova');
      expect(panels.get('prova:a')).toMatchObject({ attivo: false, righe: [] });
      host.panelClick('prova:a', { comando: 'look' });
      expect(sent).toEqual([]);
    });

    it('close toglie il pannello; id non valido o troppi pannelli sono errori', async () => {
      const { host, out, panels, script } = setup();
      host.start(
        script(`
          nebbie.panel('a').set(['x']);
          nebbie.panel('a').close();
          for (let i = 0; i < 10; i++) nebbie.panel('p' + i).set(['x']);
        `),
      );
      await flush();
      expect(panels.has('prova:a')).toBe(false);
      expect(panels.size).toBe(8);
      expect(out.some((o) => o.includes('più di 8 pannelli'))).toBe(true);
      host.start(script(`nebbie.panel('no no');`, 'b'));
      await flush();
      expect(out.some((o) => o.startsWith('ERRORE b:'))).toBe(true);
    });

    it('dati non semplici (funzioni) danno un errore dello script, non un crash', async () => {
      const { host, out, script } = setup();
      host.start(script(`nebbie.panel('a').set([{ testo: 'x', f: () => 1, g: 1n }]);`));
      await flush();
      expect(out.some((o) => o.startsWith('ERRORE prova:'))).toBe(true);
    });

    it('i problemi di contenuto si segnalano una volta sola', async () => {
      const { host, out, script } = setup();
      host.start(
        script(`
          const p = nebbie.panel('a');
          p.set([{ barra: 'x' }]); p.set([{ barra: 'x' }, 'y']);
        `),
      );
      await flush();
      expect(out.filter((o) => o.includes('una barra ha bisogno'))).toHaveLength(1);
    });
  });
});

describe('scriptFromFile (Importa file)', () => {
  it('nome dal file senza estensione, spento, senza BOM e con \\n', () => {
    const s = scriptFromFile('/home/mauro/oro.js', '\uFEFFa\r\nb\rc', []);
    expect(s).toMatchObject({ nome: 'oro', codice: 'a\nb\nc', attivo: false });
    expect(s.id).toBeTruthy();
    expect(scriptFromFile('C:\\x\\gruppo.MJS', '', []).nome).toBe('gruppo');
    expect(scriptFromFile('note.txt', '', []).nome).toBe('note');
  });

  it('non sostituisce uno script esistente: aggiunge (2), (3)…', () => {
    expect(scriptFromFile('oro.js', '', ['Oro']).nome).toBe('oro (2)');
    expect(scriptFromFile('oro.js', '', ['oro', 'oro (2)']).nome).toBe('oro (3)');
  });

  it('un file senza nome utile prende un nome di ripiego', () => {
    expect(scriptFromFile('.js', '', []).nome).toBe('Script importato');
  });
});
