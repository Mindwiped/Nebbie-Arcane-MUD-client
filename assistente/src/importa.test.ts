import { describe, expect, it } from 'vitest';
import { AutomationEngine } from '../../src/core/automation/engine';
import { newAlias, newTrigger, parseAutomation } from '../../src/core/automation/model';
import { newButton, parseButtons } from '../../src/core/buttons/model';
import { buildImport, problems, tryOut, type ClientFiles } from './importa';
import type { Translation } from './translate';

const vuoto: ClientFiles = { automazioni: null, pulsanti: null, script: null };
const voce = (
  nome: string,
  cartella = 'Guerriero (3)',
  x: Partial<Translation> = {},
): Translation => ({
  voce: {
    tipo: 'alias',
    nome,
    cartelle: [cartella],
    pacchetto: '',
    attivo: true,
    codice: '',
    comando: '',
    pattern: [],
  },
  stato: 'pronto',
  motivo: '',
  note: [],
  alias: [],
  trigger: [],
  pulsanti: [],
  script: [],
  ...x,
});
const al = (nome: string, pattern: string, azione: string) =>
  voce(nome, undefined, { alias: [{ ...newAlias(''), nome, pattern, azione }] });

describe('importazione nei file del client', () => {
  it('gruppi per cartella, per il personaggio scelto; il client li esegue', () => {
    const r = buildImport(
      [al('bs', '^bs (.+)$', 'backstab $1'), al('k', '^k (.+)$', 'kill $1')],
      vuoto,
      'p1',
    );
    expect(r.aggiunti.alias).toBe(2);
    expect(Object.keys(r.file)).toEqual(['automazioni']);
    const f = parseAutomation(r.file.automazioni!);
    expect(f.gruppi.map((g) => [g.nome, g.ambito])).toEqual([
      ['Generale', 'globale'],
      ['Mudlet · Guerriero', 'p1'],
    ]);
    const e = new AutomationEngine();
    e.load(f, 'p1');
    expect(e.expand('bs orco')).toEqual(['backstab orco']);
    e.load(f, 'altro');
    expect(e.expand('bs orco')).toBeNull();
  });
  it('quello che c è resta identico; importare due volte non duplica', () => {
    const uno = buildImport([al('bs', '^bs (.+)$', 'backstab $1')], vuoto);
    const mio = JSON.parse(uno.file.automazioni!);
    const due = buildImport([al('bs', '^bs (.+)$', 'backstab $1'), al('n', '^zz$', 'n')], {
      ...vuoto,
      automazioni: uno.file.automazioni!,
    });
    const f = JSON.parse(due.file.automazioni!);
    expect(f.alias[0]).toEqual(mio.alias[0]);
    expect(f.alias).toHaveLength(2);
    expect(f.gruppi).toHaveLength(2);
    expect(due.note[0]).toContain("c'era già uguale");
    expect(
      buildImport([al('bs', '^bs (.+)$', 'backstab $1')], {
        ...vuoto,
        automazioni: uno.file.automazioni!,
      }).file,
    ).toEqual({});
  });
  it('avvisa se risponde prima un alias che hai già', () => {
    const uno = buildImport([al('mio', '^bs(?: (.+))?$', 'bash $1')], vuoto);
    const r = buildImport([al('bs', '^bs (.+)$', 'backstab $1')], {
      ...vuoto,
      automazioni: uno.file.automazioni!,
    });
    expect(r.note[0]).toContain('risponde prima il tuo "mio"');
  });
  it('tasto già usato: pulsante senza tasto', () => {
    const b = { ...newButton(), etichetta: 'Mio', comando: 'look', tasto: 'F1' };
    const r = buildImport(
      [voce('x', '', { pulsanti: [{ ...b, etichetta: 'Fuggi', comando: 'flee' }] })],
      { ...vuoto, pulsanti: JSON.stringify({ versione: 1, pulsanti: [b] }) },
    );
    expect(parseButtons(r.file.pulsanti!).pulsanti.map((x) => x.tasto)).toEqual(['F1', '']);
    expect(r.note[0]).toContain('senza tasto');
  });
  it('file rovinato o di una versione sconosciuta: non si tocca', () => {
    expect(() => buildImport([], { ...vuoto, automazioni: '{' })).toThrow(/danneggiato/);
    expect(() => buildImport([], { ...vuoto, script: '{"versione":2}' })).toThrow(
      /versione più nuova/,
    );
  });
  it('voce resa non valida dalle modifiche: saltata e detta', () => {
    const r = buildImport([al('x', '^(x$', 'n')], vuoto);
    expect(r.file).toEqual({});
    expect(r.note[0]).toContain('"x" saltato');
  });
  it('un alias che si richiama da solo non si importa finché non lo cambi', () => {
    const t = al('k', '^kill (.+)$', 'kill $1;bash');
    expect(problems(t)[0]).toContain('stesso riconosce');
    t.alias[0].pattern = '^kk (.+)$';
    expect(problems(t)).toEqual([]);
    expect(problems(al('g', '^guarda$', 'guarda'))).toEqual([]);
  });
  it('prova: comando e riga del MUD, anche con trigger che arriveranno spenti', () => {
    const t = voce('fame', '', {
      trigger: [
        {
          ...newTrigger(''),
          nome: 'fame',
          pattern: 'Hai fame',
          comando: 'mangia pane',
          colore: 'red',
          attivo: false,
        },
      ],
    });
    expect(tryOut([al('bs', '^bs (.+)$', 'backstab $1;w')], 'comando', 'bs orco')).toEqual([
      { nome: 'bs', comandi: ['backstab orco', 'w'], extra: '' },
    ]);
    expect(tryOut([t], 'riga', 'Hai fame.')).toEqual([
      { nome: 'fame', comandi: ['mangia pane'], extra: '' },
      { nome: '', comandi: [], extra: 'colore red' },
    ]);
    expect(tryOut([t], 'riga', 'niente')).toEqual([]);
  });
});
