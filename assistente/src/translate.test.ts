import { describe, expect, it } from 'vitest';
import { AutomationEngine } from '../../src/core/automation/engine';
import { emptyAutomation, triggerRegex } from '../../src/core/automation/model';
import { translateLua } from './lua';
import { readMudlet } from './mudlet';
import { aliasPattern, toJs } from './regex';
import { shortcut, translate } from './translate';
import { parseXml } from './xml';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pack = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE MudletPackage>\n<MudletPackage version="1.001">${body}</MudletPackage>`;
const alias = (nome: string, regex: string, script: string, command = '') =>
  `<Alias isActive="yes" isFolder="no"><name>${nome}</name><script>${esc(script)}</script><command>${esc(command)}</command><packageName></packageName><regex>${esc(regex)}</regex></Alias>`;
const trigger = (nome: string, pats: [string, number][], script: string, attr = '', dentro = '') =>
  `<Trigger isActive="yes" isFolder="no" ${attr}><name>${nome}</name><script>${esc(script)}</script><mCommand></mCommand><packageName></packageName><mFgColor>#ff0000</mFgColor><regexCodeList>${pats.map((p) => `<string>${esc(p[0])}</string>`).join('')}</regexCodeList><regexCodePropertyList>${pats.map((p) => `<integer>${p[1]}</integer>`).join('')}</regexCodePropertyList>${dentro}</Trigger>`;
const aliases = (b: string) => translate(readMudlet(pack(`<AliasPackage>${b}</AliasPackage>`)));
const triggers = (b: string) =>
  translate(readMudlet(pack(`<TriggerPackage>${b}</TriggerPackage>`)));

function type(ts: ReturnType<typeof aliases>, cmd: string) {
  const f = emptyAutomation();
  f.alias = ts.flatMap((t) => t.alias).map((a) => ({ ...a, gruppo: f.gruppi[0].id }));
  const e = new AutomationEngine();
  e.load(f, undefined);
  return e.expand(cmd);
}

describe('lettura dei file di Mudlet', () => {
  it('entità, CDATA, a capo e caratteri di controllo', () => {
    const n = parseXml(
      '<a x="1 &lt; 2"><b>è &amp; &#232;\r\nk</b><c><![CDATA[<x>]]></c><d/>\uFFFC\u241B</a>',
    );
    expect(n.attr.x).toBe('1 < 2');
    expect(n.figli.map((f) => f.testo)).toEqual(['è & è\nk', '<x>', '']);
    expect(n.testo).toBe('\x1b');
  });
  it('file rovinato o di altro tipo: errore chiaro', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/<\/a> chiude <b>/);
    expect(() => parseXml('<a>')).toThrow(/manca <\/a>/);
    expect(() => readMudlet('<altro/>')).toThrow('Non è un file di Mudlet.');
  });
  it('cartelle, pacchetto, spento ereditato; i dati di connessione non si leggono', () => {
    const items = readMudlet(
      pack(
        `<HostPackage><Host><name>x</name><login>segreto</login><pass>segreto</pass></Host></HostPackage><AliasPackage><AliasGroup isActive="no" isFolder="yes"><name>G</name><packageName>pk</packageName>${alias('a', '^a$', 'send("b")')}</AliasGroup></AliasPackage><TimerPackage><Timer isActive="yes"><name>t</name><script>send("x")</script><time>00:01:02.500</time></Timer></TimerPackage>`,
      ),
    );
    expect(items[0]).toMatchObject({ nome: 'a', cartelle: ['G'], pacchetto: 'pk', attivo: false });
    expect(items[1]).toMatchObject({ tipo: 'timer', ogni: 62500 });
    expect(JSON.stringify(items)).not.toContain('segreto');
  });
});

describe('regex', () => {
  const same = (pcre: string, si: string[], non: string[]) => {
    const re = new RegExp(toJs(pcre).js, 'u');
    for (const s of si) expect(s).toMatch(re);
    for (const s of non) expect(s).not.toMatch(re);
  };
  it('sintassi che JavaScript con il flag u rifiuta', () => {
    same("^all(?:\\'|’)aria\\!\\-$", ["all'aria!-"], ['allaria!-']);
    same('^a{b}$', ['a{b}'], ['ab']);
    same('^[\\w-.]+$', ['a-.'], ['+']);
    same('^[[:alpha:]]+\\h\\Qa.b\\E$', ['è a.b'], ['1 a.b', 'a axb']);
    same('^[]a]+$', [']a'], ['b']);
  });
  it('(?i) e gruppi con nome', () => {
    same('(?i)^kill [a-c]x$', ['KILL Bx', 'kill ax'], ['kill dx']);
    expect(toJs('(?P<chi>\\w+) (\\d)').nomi).toEqual({ chi: 1 });
  });
  it('quello che non esiste in JavaScript si rifiuta', () => {
    for (const r of ['a++', 'a{,3}', '(?>a)', '(?R)', '\\Ka', '(?m)a', '(a'])
      expect(() => toJs(r)).toThrow();
  });
  it("le ancore mancanti si aggiungono, perché il client àncora sempre l'alias", () => {
    expect(aliasPattern(toJs('^k (.+)$'))).toEqual({ pattern: '^k (.+)$', intero: true });
    expect(aliasPattern(toJs('^k')).pattern).toBe('^k.*$');
    const alt = new RegExp(aliasPattern(toJs('^a$|^b$')).pattern, 'u');
    expect(['a', 'b', 'ab'].map((x) => alt.test(x))).toEqual([true, true, false]);
  });
});

describe('Lua semplice', () => {
  const cmds = (s: string, nomi = {}) => translateLua(s, nomi).comandi.map((c) => c.testo);
  it('argomento facoltativo, in tutti i modi in cui lo si scrive', () => {
    const atteso = ["cast 'fly' $1"];
    expect(
      cmds('if matches[2] then send("cast \'fly\' " .. matches[2]) else send("cast \'fly\'") end'),
    ).toEqual(atteso);
    expect(cmds('local t = matches[2] or ""\nsend("cast \'fly\' " .. t)')).toEqual(atteso);
    expect(
      cmds(
        'if matches[2] and matches[2] ~= "" then\nsend("cast \'fly\' "..matches[2])\nreturn\nend\nsend("cast \'fly\'")',
      ),
    ).toEqual(atteso);
  });
  it('più comandi, `;` di Mudlet, testi lunghi, commenti', () => {
    expect(cmds('send("a;;b") -- due\nsendAll([[c]], "d;e", false)')).toEqual([
      'a',
      'b',
      'c',
      'd\\;e',
    ]);
  });
  it('gruppi con nome, nome del personaggio, riga nascosta e colorata', () => {
    expect(cmds('send("k " .. matches.chi)', { chi: 2 })).toEqual(['k $2']);
    const r = translateLua(
      'local n = pgnome or getCharacterName()\nif n and n ~= "" then send("cast \'armor\' "..n) else cecho("no") end',
    );
    expect(r.comandi[0].testo).toBe("cast 'armor' {pg}");
    expect(translateLua('selectCurrentLine() fg("light_blue") deleteLine()')).toMatchObject({
      colore: 'lightblue',
      nascondi: true,
    });
  });
  it('nel dubbio rifiuta', () => {
    for (const s of [
      'if matches[2] == "x" then send("a") else send("b") end',
      'if matches[2] then send("a") else send("b") end',
      'for i=1,3 do send("n") end',
      'tempTimer(2, [[send("a")]])',
      'if acceso then send("a") end',
      'conta = 1 send("a")',
      'send("a" .. gold)',
      'send("a" .. matches[2] + 1)',
      'send(string.upper(matches[2]))',
      'function f() end',
      'send("$1")',
      'send("a"',
    ])
      expect(() => translateLua(s), s).toThrow();
  });
});

describe('traduzione', () => {
  it('alias: stessi comandi con e senza argomento', () => {
    const t = aliases(
      alias(
        'b',
        '^bs(?: (.+))?$',
        'if matches[2] then send("backstab " .. matches[2]) else send("backstab") end',
      ),
    );
    expect(t[0].stato).toBe('pronto');
    expect(type(t, 'bs orco')).toEqual(['backstab orco']);
    expect(type(t, 'bs')).toEqual(['backstab']);
    expect(type(t, 'bsx')).toBeNull();
  });
  it("bersaglio predefinito: due alias, uno con l'argomento e uno senza", () => {
    for (const code of [
      'local t = matches[2]\nif t == nil or t == "" then t = "me" end\nsend("cura " .. t)',
      'send("cura " .. (matches[2] or "me"))',
      'if matches[2] then send("cura " .. matches[2]) else send("cura me") end',
      'if matches[2] == "" then send("cura me") else return send("cura " .. matches[2]) end',
    ]) {
      const t = aliases(alias('c', '^cu(?: (.+))?$', code));
      expect(t[0].alias, code).toHaveLength(2);
      expect([type(t, 'cu'), type(t, 'cu bob')], code).toEqual([['cura me'], ['cura bob']]);
    }
    const solo = aliases(
      alias('c', '^cu(?: (.+))?$', 'if matches[2] then send("cura " .. matches[2]) end'),
    );
    expect([type(solo, 'cu'), type(solo, 'cu bob')]).toEqual([null, ['cura bob']]);
    expect(
      aliases(alias('c', '^cu ?(.*)$', 'send("cura " .. (matches[2] or "me"))'))[0].stato,
    ).toBe('rivedere');
  });
  it('più variabili insieme', () => {
    const t = aliases(
      alias(
        'd',
        '^da (\\w+) (\\w+)$',
        'local a, b = matches[2], matches[3]\nsend("give " .. b .. " " .. a)',
      ),
    );
    expect(type(t, 'da orco spada')).toEqual(['give spada orco']);
  });
  it('abbreviazione che il client ha già', () => {
    const t = aliases(
      alias('mm', '^mm(?: (.+))?$', 'send("cast \'magic missile\' " .. (matches[2] or ""))'),
    );
    expect(t[0].stato).toBe('esiste');
    expect(t[0].alias).toHaveLength(1);
  });
  it('alias che si richiamerebbe da solo, e alias richiamato da un altro', () => {
    const t = aliases(
      alias('k', '^kill (.+)$', 'send("kill " .. matches[2])\nsend("bash")') +
        alias('b', '^botta$', 'send("bs orco")') +
        alias('bs', '^bs (.+)$', 'send("backstab " .. matches[2])'),
    );
    expect(t.map((x) => x.stato)).toEqual(['rivedere', 'pronto', 'pronto']);
    expect(t[1].note[0]).toContain('passa anche dall\'alias "bs"');
  });
  it('campo comando senza codice', () => {
    expect(type(aliases(alias('x', '^x$', '', 'n;;e')), 'x')).toEqual(['n', 'e']);
  });
  it('trigger: tipi di pattern, più pattern, spento se manda comandi', () => {
    const t = triggers(
      trigger(
        'p',
        [
          ['Hai fame.', 0],
          ['Hai sete', 2],
          ['Fine.', 3],
        ],
        'send("mangia")',
      ) +
        trigger('c', [['oro', 0]], 'selectString("oro",1) fg("yellow")') +
        trigger(
          'g',
          [
            ['^(\\w+) urla$', 1],
            ['^(\\w+) grida$', 1],
          ],
          'send("guarda " .. matches[2])',
        ),
    );
    expect(t.map((x) => x.stato)).toEqual(['pronto', 'pronto', 'pronto']);
    const re = triggerRegex(t[0].trigger[0]);
    expect(
      ['Uff. Hai fame.', 'Hai sete ora', 'x Hai sete', 'Fine.', 'Fine. x'].map((x) => re.test(x)),
    ).toEqual([true, true, false, true, false]);
    expect(t.map((x) => x.trigger[0].attivo)).toEqual([false, true, false]);
    expect(t[2].trigger).toHaveLength(2);
  });
  it('trigger dentro altri trigger, su più righe o a colori: da rivedere', () => {
    const t = triggers(
      trigger('fuori', [['a', 0]], 'send("x")', '', trigger('dentro', [['b', 0]], 'send("y")')) +
        trigger(
          'righe',
          [
            ['a', 0],
            ['b', 0],
          ],
          'send("x")',
          'isMultiline="yes"',
        ) +
        trigger('colore', [['1,2', 6]], 'send("x")'),
    );
    expect(t.map((x) => x.stato)).toEqual(['pronto', 'rivedere', 'rivedere', 'rivedere']);
    expect(t[1].motivo).toContain('"fuori"');
  });
  it('tasti e timer', () => {
    expect([shortcut(16777271, 0), shortcut(0x31, 0x08000000), shortcut(0x31, 0x20000000)]).toEqual(
      ['F8', 'Alt+1', ''],
    );
    const t = translate(
      readMudlet(
        pack(
          `<TimerPackage><Timer isActive="yes"><name>salva</name><script>send("save")</script><time>00:05:00.000</time></Timer></TimerPackage><KeyPackage><Key isActive="yes"><name>fuggi</name><script>send("flee")</script><keyCode>16777264</keyCode><keyModifier>0</keyModifier></Key></KeyPackage>`,
        ),
      ),
    );
    expect(t[0].script[0].codice).toContain('nebbie.every(300000');
    expect(t[0].script[0].attivo).toBe(false);
    expect(t[1].pulsanti[0]).toMatchObject({ etichetta: 'fuggi', comando: 'flee', tasto: 'F1' });
  });
});
