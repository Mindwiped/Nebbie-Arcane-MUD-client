#!/usr/bin/env node
// Genera src/nebbie/parser/fineIncantesimiServer.json dai messaggi di fine incantesimo del server.
//
// Uso:  node tools/genera-fine-incantesimi.mjs [cartella src del server]
//       (predefinita: ../nebbieserver/src)
//
// Legge `constants.cpp` (spell_wear_off_msg = "è finito", spell_wear_off_soon_msg = "sta per
// finire") e `autoenums.cpp` (nomi degli incantesimi: indice N del commento = spells[N-1]).
// Le frasi sono quelle viste dal giocatore a cui l'incantesimo finisce, senza i codici colore.
// Non si legge nessun database: solo il codice sorgente.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] ?? join(radice, '..', 'nebbieserver', 'src'));
const uscita = join(radice, 'src', 'nebbie', 'parser', 'fineIncantesimiServer.json');

const costanti = readFileSync(join(src, 'constants.cpp'), 'utf-8');
const enums = readFileSync(join(src, 'autoenums.cpp'), 'utf-8');

/** Corpo di un array C (`const char* nome[] = { … };`). */
function corpo(testo, nome) {
  const i = testo.indexOf(`${nome}[] = {`);
  if (i < 0) throw new Error(`Array non trovato: ${nome}`);
  const fine = testo.indexOf('\n};', i);
  return testo.slice(i, fine);
}

// Nomi: `const char* spells[] = { "armor", /* 1 */ … }` (l'indice 0 è "armor" = spell 1).
const nomi = [...corpo(enums, 'const char* spells').matchAll(/^\s*"([^"]*)"/gm)].map((m) => m[1]);

function tabella(nome, avviso) {
  const righe = [];
  const re = /\/\*\s*(\d+)\s+(?:SPELL|SKILL)_\w+\s*\*\/\s*"((?:[^"\\]|\\.)*)"/g;
  for (const m of corpo(costanti, nome).matchAll(re)) {
    const incantesimo = nomi[Number(m[1]) - 1];
    const testo = m[2]
      .replace(/\$c\d{4}/g, '')
      .replace(/\\"/g, '"')
      .trim();
    // "!Teleport!" = nessun messaggio; `$` = nome di altri (non è un messaggio per chi lo subisce)
    if (!incantesimo || !testo || testo.startsWith('!') || testo.includes('$')) continue;
    righe.push({ testo, incantesimo, ...(avviso ? { avviso: true } : {}) });
  }
  return righe;
}

const tutte = [
  ...tabella('spell_wear_off_msg', false),
  ...tabella('spell_wear_off_soon_msg', true),
];
// Una frase che vale per più incantesimi (es. "Le tue dimensioni tornano normali.") non dice quale
// è finito: attribuirla a uno solo farebbe ricastare quello sbagliato. Si escludono.
const chi = new Map();
for (const e of tutte) {
  const k = `${e.avviso ? 'A' : 'F'}|${e.testo}`;
  (chi.get(k) ?? chi.set(k, new Set()).get(k)).add(e.incantesimo);
}
const elenco = tutte.filter((e) => chi.get(`${e.avviso ? 'A' : 'F'}|${e.testo}`).size === 1);
const ambigui = tutte.length - elenco.length;
const file = {
  _nota:
    'Generato da tools/genera-fine-incantesimi.mjs dal sorgente del server (constants.cpp, ' +
    'autoenums.cpp). Non modificare a mano: rigenerare quando il server cambia. Frasi senza ' +
    'codici colore; `avviso` = sta per finire.',
  fine: elenco,
};
writeFileSync(uscita, JSON.stringify(file, null, 2) + '\n');
console.log(
  `${elenco.length} messaggi (${elenco.filter((e) => e.avviso).length} avvisi), ` +
    `${ambigui} esclusi perché validi per più incantesimi → ${uscita}`,
);
