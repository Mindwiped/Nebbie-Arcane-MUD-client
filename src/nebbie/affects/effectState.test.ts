import { describe, expect, it } from 'vitest';
import { TICK_MS, type AffectTimer } from './affectTimers';
import { effectState, type EffectContext } from './effectState';

const NOW = 1_000_000;
const timer = (nome: string, inTicks: number): AffectTimer => ({
  nome,
  fine: NOW + inTicks * TICK_MS,
  fonte: 'att',
  avviso: false,
});
const ctx = (p: Partial<EffectContext> = {}): EffectContext => ({
  flags: undefined,
  timers: [],
  attLetto: false,
  now: NOW,
  ...p,
});

describe('effectState', () => {
  it('senza dati: ignoto', () => {
    expect(effectState('armor', ctx())).toEqual({ stato: 'ignoto' });
    expect(effectState('', ctx())).toEqual({ stato: 'ignoto' });
  });

  it('timer: attivo con i tick che restano (arrotondati per eccesso, almeno 1)', () => {
    const c = ctx({ timers: [timer('armor', 2.5), timer('bless', 0.1), timer('aid', -1)] });
    expect(effectState('armor', c)).toEqual({ stato: 'attivo', tick: 3 });
    expect(effectState('bless', c)).toEqual({ stato: 'attivo', tick: 1 });
    // oltre la fine prevista resta attivo finché non arriva il messaggio di fine
    expect(effectState('aid', c)).toEqual({ stato: 'attivo', tick: 1 });
  });

  it('i nomi si confrontano senza badare a maiuscole e spazi', () => {
    expect(effectState('  Armor ', ctx({ timers: [timer('armor', 1)] })).stato).toBe('attivo');
  });

  it('lettere del prompt: attivo, e in scadenza se minuscola', () => {
    const flags = [
      { lettera: 'S', incantesimo: 'sanctuary', inScadenza: false },
      { lettera: 'T', incantesimo: 'true sight', inScadenza: true },
    ];
    expect(effectState('sanctuary', ctx({ flags })).stato).toBe('attivo');
    expect(effectState('true sight', ctx({ flags })).stato).toBe('inScadenza');
  });

  it('spento solo se si sa: att letto, oppure lettera nel prompt che non mostra l effetto', () => {
    expect(effectState('armor', ctx({ attLetto: true })).stato).toBe('spento');
    // il prompt mostra gli effetti ma non c'è S: sanctuary è spento
    expect(effectState('sanctuary', ctx({ flags: [] })).stato).toBe('spento');
    // armor non ha una lettera: il prompt da solo non basta per dirlo
    expect(effectState('armor', ctx({ flags: [] })).stato).toBe('ignoto');
    // il prompt non mostra gli effetti: non si sa
    expect(effectState('sanctuary', ctx({ flags: undefined })).stato).toBe('ignoto');
  });

  it('le lettere vincono sui timer ma il tick resta quello del timer', () => {
    const flags = [{ lettera: 'S', incantesimo: 'sanctuary', inScadenza: true }];
    expect(effectState('sanctuary', ctx({ flags, timers: [timer('sanctuary', 1)] }))).toEqual({
      stato: 'inScadenza',
      tick: 1,
    });
  });
});
