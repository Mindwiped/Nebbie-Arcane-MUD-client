import { describe, expect, it } from 'vitest';
import { ChatLog, MAX_MESSAGGI, parseChat } from './chat';

describe('messaggi dei giocatori (log reali di dicembre 2026)', () => {
  it('riconosce gruppo, tell, stanza e grida, tuoi e degli altri', () => {
    expect(parseChat("[Mirach] dice al gruppo 'chi manca?'")).toMatchObject({
      tipo: 'gruppo',
      da: 'Mirach',
      testo: 'chi manca?',
      mio: false,
      chiuso: true,
    });
    expect(parseChat("Tu dici al gruppo 'io ci sono'")).toMatchObject({
      tipo: 'gruppo',
      da: 'Tu',
      mio: true,
    });
    expect(parseChat("[Sirio Lucente] ti dice 'ciao'")).toMatchObject({
      tipo: 'tell',
      da: 'Sirio Lucente',
    });
    expect(parseChat("Tu dici a Antares 'sai chi sono?'")).toMatchObject({
      tipo: 'tell',
      a: 'Antares',
      testo: 'sai chi sono?',
    });
    expect(
      parseChat("[Pandora] ti manda il messaggio 'brao, ma lo hai rifatto da 0?'"),
    ).toMatchObject({
      tipo: 'mess',
      da: 'Pandora',
      mio: false,
      testo: 'brao, ma lo hai rifatto da 0?',
    });
    expect(parseChat("Mandi a Pandora il messaggio 'hola'")).toMatchObject({
      tipo: 'mess',
      da: 'Tu',
      a: 'Pandora',
      mio: true,
      testo: 'hola',
    });
    expect(parseChat("[Altair] vi dice 'andiamo?'")).toMatchObject({ tipo: 'stanza' });
    expect(parseChat("Tu dici 'sera'")).toMatchObject({ tipo: 'stanza', mio: true });
    expect(parseChat("[Mizar] grida 'rivo'")).toMatchObject({ tipo: 'grida', testo: 'rivo' });
    expect(parseChat("Tu gridi 'ciau'")).toMatchObject({ tipo: 'grida', mio: true });
    // apici dentro il messaggio
    expect(parseChat("[Deneb] grida 'ale''")?.testo).toBe("ale'");
  });

  it('i mob che parlano, le azioni e il resto non sono messaggi', () => {
    expect(parseChat("[una guardia di Myst] dice 'Greetings, noble sir!'")).toBeNull();
    expect(parseChat('[Mirach] alza la testa e grida forte')).toBeNull();
    expect(parseChat('Colpisci un unicorno sul corpo annientandolo! [86]')).toBeNull();
    expect(parseChat('Tu hai 18/100 STR, 18 INT, 18 WIS, 18 DEX, 14 CON, 18 CHR')).toBeNull();
  });

  it('un tell su più righe continua fino all apice (identify incollato)', () => {
    const c = new ChatLog();
    c.line("[Sirio Lucente] ti dice 'le cubitiere leggendarie hanno:", 1);
    c.line('', 1);
    c.line("Oggetto: 'avambraccia cubitiere', Tipo di Oggetto ARMOR", 1);
    c.line("    Ti puo' dare : MANA by 82'", 1);
    expect(c.line('Colpisci un unicorno sul corpo annientandolo! [86]', 2)).toBe(false);
    expect(c.messages).toHaveLength(1);
    expect(c.messages[0].testo).toBe(
      "le cubitiere leggendarie hanno:\n\nOggetto: 'avambraccia cubitiere', Tipo di Oggetto ARMOR\n    Ti puo' dare : MANA by 82",
    );
  });

  it('il prompt chiude un messaggio senza apice finale', () => {
    const c = new ChatLog();
    c.line("[Mirach] dice al gruppo 'senza fine", 1);
    c.prompt();
    expect(c.line("[Mizar] dice al gruppo 'ok'", 2)).toBe(true);
    expect(c.messages.map((m) => m.testo)).toEqual(['senza fine', 'ok']);
  });

  it('tiene solo gli ultimi messaggi, con id diversi', () => {
    const c = new ChatLog();
    for (let i = 0; i < MAX_MESSAGGI + 5; i++) c.line(`[A] dice al gruppo '${i}'`, i);
    expect(c.messages).toHaveLength(MAX_MESSAGGI);
    expect(c.messages[0].testo).toBe('5');
    expect(new Set(c.messages.map((m) => m.id)).size).toBe(MAX_MESSAGGI);
  });
});
