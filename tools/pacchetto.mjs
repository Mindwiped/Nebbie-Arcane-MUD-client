/**
 * Crea il pacchetto con la versione nel nome: «Nebbie Client 0.2.0».
 *
 *   npm run pacchetto            app per macOS (.dmg)
 *   npm run pacchetto:windows    Windows: versione solo nel titolo della finestra, perché
 *                                l'installatore riconosce gli aggiornamenti dal nome
 *
 * La versione si cambia solo in package.json (`npm version minor --no-git-tag-version`).
 * L'identificativo dell'app resta lo stesso: dati e password sono comuni a tutte le versioni.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFileSync(root + f, 'utf8');
const windows = process.argv.includes('--windows');

const { version } = JSON.parse(read('package.json'));
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
const name = `${conf.productName} ${version}`;
const dmgDir = `${root}src-tauri/target/release/bundle/dmg/`;
const dmg = `${dmgDir}${name}.dmg`;

// Due pacchetti diversi con lo stesso numero non si distinguerebbero più.
if (!windows && existsSync(dmg)) {
  console.error(
    `La versione ${version} è già stata creata:\n  ${dmg}\n` +
      'Aumenta il numero con: npm version minor --no-git-tag-version\n' +
      '(oppure togli quel file, se vuoi rifare la stessa versione)',
  );
  process.exit(1);
}

// Cargo ha una versione sua: la si tiene uguale (Cargo.lock si aggiorna da solo).
const cargo = read('src-tauri/Cargo.toml');
const synced = cargo.replace(/^version = ".*"$/m, `version = "${version}"`);
if (synced !== cargo) writeFileSync(`${root}src-tauri/Cargo.toml`, synced);

const override = {
  ...(windows ? {} : { productName: name }),
  app: { windows: conf.app.windows.map((w) => ({ ...w, title: name })) },
};
// Su Mac solo il .dmg: la copia dell'app lasciata nel progetto comparirebbe in Spotlight.
const target = windows
  ? ['--runner', 'cargo-xwin', '--target', 'x86_64-pc-windows-msvc', '--bundles', 'nsis']
  : ['--bundles', 'dmg'];
const r = spawnSync(
  `${root}node_modules/.bin/tauri`,
  ['build', '--config', JSON.stringify(override), ...target],
  {
    cwd: root,
    stdio: 'inherit',
    // Senza, nel programma resterebbe il percorso della cartella dell'utente.
    env: { ...process.env, RUSTFLAGS: `--remap-path-prefix=${homedir()}=~` },
  },
);
if (r.error) console.error(r.error.message);
if (r.status !== 0) process.exit(r.status ?? 1);

if (!windows) {
  // Tauri aggiunge la versione una seconda volta: «Nebbie Client 0.2.0_0.2.0_aarch64.dmg».
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  renameSync(`${dmgDir}${name}_${version}_${arch}.dmg`, dmg);
  console.log(`\nPronto: ${dmg}`);
}
