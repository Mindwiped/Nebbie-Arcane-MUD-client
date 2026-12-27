import { describe, expect, it } from 'vitest';
import {
  attackerFrom,
  AutoTarget,
  mobKeyword,
  opponentFrom,
  parseCast,
  parseTargetFile,
  serializeTargetFile,
} from './autoTarget';

function make() {
  let t = 1000;
  const saved: string[][] = [];
  const infos: string[] = [];
  const a = new AutoTarget({
    now: () => t,
    save: (s) => saved.push(s),
    info: (x) => infos.push(x),
  });
  return { a, saved, infos, tick: (ms: number) => (t += ms) };
}

describe('bersaglio automatico (log reale del 2026-12-19)', () => {
  it('righe di combattimento: il mob che colpisci o manchi', () => {
    expect(opponentFrom('Colpisci un unicorno sul corpo annientandolo! [86]')).toBe('un unicorno');
    expect(opponentFrom("Colpisci l'orco guardia sulla testa ferendolo. [12]")).toBe(
      "l'orco guardia",
    );
    expect(opponentFrom('Colpisci il corvo di caverna sul corpo sbriciolandolo! [81]')).toBe(
      'il corvo di caverna',
    );
    expect(opponentFrom('Manchi il diavolo a catena. [0]')).toBe('il diavolo a catena');
    expect(opponentFrom('Un unicorno ti colpisce sul corpo. [-8]')).toBeUndefined();
    expect(mobKeyword("l'orco guardia")).toBe('orco');
    expect(mobKeyword('il corvo di caverna')).toBe('corvo');
    expect(mobKeyword("Grmalko l'Esploratore")).toBe('grmalko');
    // nomi veri del log del 2026-12-18
    expect(mobKeyword('una formica guerriera')).toBe('formica');
    expect(mobKeyword('Irham')).toBe('irham');
    expect(mobKeyword('a vampire')).toBe('vampire');
    expect(mobKeyword('the medusa')).toBe('medusa');
    expect(mobKeyword('Unga, la grassa cuoca')).toBe('unga');
    expect(mobKeyword('il Comandante, Gran Paladino di Myst')).toBe('comandante');
    expect(
      opponentFrom('Colpisci il gigante di pietra dietro la schiena annientandolo! [120]'),
    ).toBe('il gigante di pietra');
    expect(opponentFrom('Colpisci Nghor con la palla di fuoco avvolgendolo! [60]')).toBe('Nghor');
  });

  it('cast con e senza bersaglio', () => {
    expect(parseCast("cast 'disintegrate'")).toEqual({ nome: 'disintegrate', arg: '' });
    expect(parseCast("cast 'disintegrate' unic")).toEqual({ nome: 'disintegrate', arg: 'unic' });
    expect(parseCast('kill unic')).toBeNull();
  });

  it('in combattimento aggiunge il mob a disintegrate, non agli altri incantesimi', () => {
    const { a } = make();
    a.combat(true);
    a.line('Colpisci un unicorno sul corpo annientandolo! [86]');
    expect(a.rewrite("cast 'disintegrate'")).toBe("cast 'disintegrate' unicorno");
    expect(a.rewrite("cast 'disintegrate' altro")).toBe("cast 'disintegrate' altro");
    expect(a.rewrite("cast 'stone skin'")).toBe("cast 'stone skin'");
    a.combat(false);
    expect(a.rewrite("cast 'disintegrate'")).toBe("cast 'disintegrate'");
  });

  it('il bersaglio scritto da te vince su quello delle righe', () => {
    const { a, tick } = make();
    a.sent("cast 'disintegrate' unic");
    tick(3000);
    a.combat(true);
    a.line('Colpisci un unicorno sul corpo annientandolo! [86]');
    expect(a.rewrite("cast 'disintegrate'")).toBe("cast 'disintegrate' unic");
    // un buff con bersaglio non cambia il nemico
    a.sent("cast 'armor' rig");
    expect(a.opponent).toBe('unic');
  });

  it('non impara e non rimanda: gli altri incantesimi restano come li scrivi', () => {
    const { a, saved } = make();
    a.combat(true);
    a.line("Manchi l'orco flagellatore. [0]");
    for (const c of ["cast 'dispel magic'", "cast 'magic missile'", "cast 'chain lightning'"]) {
      a.sent(c);
      a.line("Su chi vorresti lanciare l'incantesimo?");
      expect(a.rewrite(c)).toBe(c);
    }
    expect(saved).toHaveLength(0);
  });

  it('mob diversi con la stessa prima parola: la parola che li distingue (log del 19-26 dicembre)', () => {
    const { a, infos } = make();
    const cast = () => a.rewrite("cast 'disintegrate'");
    a.combat(true);
    a.line("Colpisci l'elementale di terra sul corpo annientandolo! [86]");
    expect(cast()).toBe("cast 'disintegrate' elementale");
    // nella stanza lo stesso mob è descritto con altre parole: non è un altro
    a.line('Un elementale fatto di roccia si muove qui.');
    expect(cast()).toBe("cast 'disintegrate' elementale");
    a.line("L'elementale di fuoco arriva da nord.");
    a.line("Altair frusta l'elementale di fuoco con estrema forza sul corpo. [28]");
    expect(cast()).toBe("cast 'disintegrate' terra");
    // il MUD non conosce la parola: dopo due rifiuti non si insiste e si avvisa una volta
    a.line("Non c'e' nessuno con quel nome qui.");
    expect(cast()).toBe("cast 'disintegrate' terra");
    a.line("Non c'e' nessuno con quel nome qui.");
    expect(cast()).toBe("cast 'disintegrate'");
    cast();
    expect(infos).toHaveLength(1);
    // morto l'altro, basta di nuovo la prima parola
    a.line("L'elementale di fuoco is dead! R.I.P.");
    expect(cast()).toBe("cast 'disintegrate' elementale");
  });

  it('nessuna parola distintiva: il comando resta com è', () => {
    const { a, infos } = make();
    a.combat(true);
    a.line('Manchi il diavolo. [0]');
    a.line('Il diavolo a catena arriva da ovest.');
    expect(a.rewrite("cast 'disintegrate'")).toBe("cast 'disintegrate'");
    expect(infos[0]).toContain('scrivi tu il bersaglio');
  });

  it('il mob muore a combattimento aperto: passa a chi ti attacca, poi a chi colpisci', () => {
    const { a } = make();
    a.sent('kill unic');
    a.combat(true);
    a.line('Colpisci un unicorno sul corpo annientandolo! [86]');
    a.line("Una formica guardia d'elite ti manca. [0]");
    expect(a.opponent).toBe('unic');
    a.line('Un unicorno is dead! R.I.P.');
    expect(a.opponent).toBe('formica');
    a.line('Manchi la vedova nera. [0]');
    expect(a.opponent).toBe('vedova');
  });

  it('un bersaglio scritto molto prima del combattimento non vale', () => {
    const { a, tick } = make();
    a.sent('kill guardia');
    tick(60000);
    a.combat(true);
    expect(a.opponent).toBeUndefined();
    a.line('Colpisci un unicorno sul corpo annientandolo! [86]');
    expect(a.opponent).toBe('unicorno');
  });

  it('log del 2026-12-19 11:33: combattimento cominciato dalla formica, cast senza bersaglio', () => {
    const { a } = make();
    expect(
      attackerFrom(
        "Una formica guardia d'elite ti punge molto duramente sul polso sinistro. [-23]",
      ),
    ).toBe("Una formica guardia d'elite");
    expect(attackerFrom("Una formica guardia d'elite ti manca. [0]")).toBe(
      "Una formica guardia d'elite",
    );
    expect(attackerFrom('Un tuareg velato ti passa accanto [2]')).toBeUndefined();
    expect(attackerFrom('Un grosso lupo nero ti osserva famelico.')).toBeUndefined();
    expect(
      attackerFrom(
        "Con un calcio la leonessa madre ti sposta di fianco, per un attimo perdi l'equilibrio. [-6]",
      ),
    ).toBeUndefined();
    a.line("Una formica guardia d'elite ti punge molto duramente sul polso sinistro. [-23]");
    a.combat(true);
    expect(a.rewrite("cast 'disintegrate'")).toBe("cast 'disintegrate' formica");
  });

  it('comando bersagli e file', () => {
    const { a, saved } = make();
    expect(a.command('')).toContain('disintegrate');
    expect(a.command('via disintegrate')).toContain('tolto');
    expect(saved.at(-1)).toEqual([]);
    expect(a.command('aggiungi acid blast')).toContain('acid blast');
    expect(saved.at(-1)).toEqual(['acid blast']);
    expect(parseTargetFile(serializeTargetFile(['disintegrate']))).toEqual(['disintegrate']);
    // la versione 1 aveva imparato incantesimi che non lo vogliono
    expect(parseTargetFile('{"versione":1,"incantesimi":["dispel magic"]}')).toBeUndefined();
    a.load(undefined);
    expect(a.list).toEqual(['disintegrate']);
  });
});
