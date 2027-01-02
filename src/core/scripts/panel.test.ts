import { describe, expect, it } from 'vitest';
import { MAX_CELLS, MAX_ROWS, colorCss, sanitizePanel, textOn } from './panel';

describe('sanitizePanel', () => {
  it('testo, barra e pulsante in una riga', () => {
    const { righe, errori } = sanitizePanel([
      [
        'Rigel',
        { barra: 73, colore: 'verde', testo: '73%' },
        { pulsante: 'HEAL', comando: "cast 'heal' rigel", colore: 'azzurro' },
      ],
    ]);
    expect(errori).toEqual([]);
    expect(righe).toHaveLength(1);
    expect(righe[0].celle[0]).toMatchObject({ tipo: 'testo', testo: 'Rigel' });
    expect(righe[0].celle[1]).toMatchObject({ tipo: 'barra', valore: 0.73, colore: 'verde' });
    expect(righe[0].celle[2]).toMatchObject({
      tipo: 'pulsante',
      testo: 'HEAL',
      comando: "cast 'heal' rigel",
      attivo: true,
    });
  });

  it('una cella sola o una stringa sola valgono come riga', () => {
    const { righe } = sanitizePanel(['uno', { testo: 'due', forte: true }]);
    expect(righe.map((r) => r.celle.length)).toEqual([1, 1]);
    expect(righe[1].celle[0]).toMatchObject({ testo: 'due', forte: true });
  });

  it('la barra si normalizza tra 0 e 1 con max', () => {
    const v = (barra: number, max?: number) =>
      (sanitizePanel([{ barra, max }]).righe[0].celle[0] as { valore: number }).valore;
    expect(v(50)).toBe(0.5);
    expect(v(30, 60)).toBe(0.5);
    expect(v(-5)).toBe(0);
    expect(v(500)).toBe(1);
  });

  it('scarta e segnala le celle sbagliate', () => {
    const { righe, errori } = sanitizePanel([
      [{ barra: 'abc' }, { pulsante: 'X' }, { boh: 1 }, null, { testo: 'ok', colore: 'rosa' }],
    ]);
    expect(righe[0].celle).toHaveLength(1);
    expect(righe[0].celle[0]).toMatchObject({ testo: 'ok' });
    expect(righe[0].celle[0]).not.toHaveProperty('colore', 'rosa');
    expect(errori.length).toBe(5);
  });

  it('un pulsante con id (per onClick) è valido senza comando', () => {
    const { righe, errori } = sanitizePanel([[{ pulsante: 'SANK', id: 'sank:rigel' }]]);
    expect(errori).toEqual([]);
    expect(righe[0].celle[0]).toMatchObject({ tipo: 'pulsante', id: 'sank:rigel' });
  });

  it('pulsante attivo:false resta non cliccabile', () => {
    const c = sanitizePanel([[{ pulsante: 'X', comando: 'y', attivo: false }]]).righe[0].celle[0];
    expect(c).toMatchObject({ attivo: false });
  });

  it('niente HTML né a capo: il testo resta testo', () => {
    const c = sanitizePanel(['<img src=x onerror=alert(1)>\nriga']).righe[0].celle[0];
    expect(c).toMatchObject({ testo: '<img src=x onerror=alert(1)> riga' });
  });

  it('limiti di righe, celle e lunghezza', () => {
    const many = Array.from({ length: MAX_ROWS + 5 }, (_, i) => `r${i}`);
    const r = sanitizePanel(many);
    expect(r.righe).toHaveLength(MAX_ROWS);
    expect(r.errori).toHaveLength(1);
    const wide = sanitizePanel([Array.from({ length: MAX_CELLS + 3 }, () => 'x')]);
    expect(wide.righe[0].celle).toHaveLength(MAX_CELLS);
    const long = sanitizePanel(['x'.repeat(1000)]).righe[0].celle[0] as { testo: string };
    expect(long.testo.length).toBe(200);
  });

  it('contenuto mancante = pannello vuoto', () => {
    expect(sanitizePanel(undefined).righe).toEqual([]);
    expect(sanitizePanel([]).righe).toEqual([]);
  });
});

describe('colorCss', () => {
  it('nomi della tavolozza ed esadecimali; il resto no', () => {
    expect(colorCss('verde')).toBe('var(--c-green)');
    expect(colorCss('#ff8800')).toBe('#ff8800');
    expect(colorCss('#f80')).toBe('#f80');
    expect(colorCss('red; background:url(x)')).toBeUndefined();
    expect(colorCss(undefined)).toBeUndefined();
  });

  it('un colore con CSS dentro non passa nemmeno dal sanitizzatore', () => {
    const { righe } = sanitizePanel([{ testo: 'a', colore: 'red; background:url(//evil)' }]);
    expect(righe[0].celle[0]).not.toHaveProperty('colore', expect.stringContaining('url'));
  });
});

describe('textOn', () => {
  it('testo scuro sui colori della tavolozza, secondo la luminosità sugli esadecimali', () => {
    for (const c of ['verde', 'rosso', 'giallo', 'azzurro', 'grigio', 'bianco', 'fucsia']) {
      expect(textOn(c), c).toBe('#10141a');
    }
    expect(textOn('#ffee00')).toBe('#10141a');
    expect(textOn('#fff')).toBe('#10141a');
    expect(textOn('#202020')).toBe('#f4f6f8');
    expect(textOn('#000')).toBe('#f4f6f8');
  });

  it('senza colore o con un colore non valido resta il testo del tema', () => {
    expect(textOn(undefined)).toBeUndefined();
    expect(textOn('rosa')).toBeUndefined();
  });
});
