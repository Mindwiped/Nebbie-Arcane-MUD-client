/** Lettore XML minimo per i file di Mudlet: elementi, attributi, testo, CDATA, commenti. */
export interface XmlNode {
  tag: string;
  attr: Record<string, string>;
  figli: XmlNode[];
  testo: string;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(s: string): string {
  const t = s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (tutto, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? tutto;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tutto;
  });
  // Mudlet scrive i caratteri di controllo (vietati in XML) come U+FFFC + simbolo U+2400…
  return t.replace(/\uFFFC([\u2400-\u241F])/g, (_, c: string) =>
    String.fromCharCode(c.charCodeAt(0) - 0x2400),
  );
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: '', attr: {}, figli: [], testo: '' };
  const stack = [root];
  const re =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gy;
  const src = xml.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) throw new Error(`XML non valido alla riga ${src.slice(0, at).split('\n').length}.`);
    at = re.lastIndex;
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.testo += m[1];
    else if (m[6] !== undefined) top.testo += decode(m[6]);
    else if (m[2] !== undefined) {
      if (stack.length < 2 || top.tag !== m[2])
        throw new Error(`XML non valido: </${m[2]}> chiude <${top.tag}>.`);
      stack.pop();
    } else if (m[3] !== undefined) {
      const n: XmlNode = { tag: m[3], attr: {}, figli: [], testo: '' };
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        n.attr[a[1]] = decode(a[2] ?? a[3]);
      top.figli.push(n);
      if (!m[5]) stack.push(n);
    }
  }
  if (stack.length > 1) throw new Error(`XML incompleto: manca </${stack[stack.length - 1].tag}>.`);
  if (root.figli.length !== 1) throw new Error('XML non valido: serve un solo elemento radice.');
  return root.figli[0];
}
