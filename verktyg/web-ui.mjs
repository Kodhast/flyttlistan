// Byter versionen av webbiblioteket web-ui (samma skript som i Husjakt).
//
//   node verktyg/web-ui.mjs v1.0.0                 # hämtar taggen från GitHub
//   node verktyg/web-ui.mjs v1.0.0 --fran ../web-ui  # tar filerna ur en lokal utcheckning av taggen
//
// Biblioteket ligger som en låst kopia i public/vendor/web-ui/. Inget byggsteg och
// inget npm-paket: appen ska gå att öppna och förstå som den står. Filerna skrivs
// oförändrade, och vilken tagg och commit de kom ifrån står i VERSION bredvid dem.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UT = path.join(ROT, 'public', 'vendor', 'web-ui');
const REPO = 'Kodhast/web-ui';

/** Bibliotekets filer: källan i web-ui och namnet i kopian. */
export const FILER = [
  ['src/tokens.css', 'tokens.css'],
  ['src/kh.css', 'kh.css'],
  ['src/kh.js', 'kh.js'],
  ['icons.svg', 'icons.svg'],
  ['LICENSE', 'LICENSE'],
];

/** Argumenten: taggen och eventuellt en lokal utcheckning. */
export function lasArgument(argv) {
  let tagg = null;
  let fran = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fran') fran = argv[++i] ?? null;
    else if (!tagg) tagg = argv[i];
  }
  if (!tagg || !/^v\d+\.\d+\.\d+$/.test(tagg)) {
    throw new Error('Ange en tagg som v1.0.0. En gren eller commit är ingen låst version.');
  }
  return { tagg, fran };
}

async function hamta(tagg, kalla) {
  const svar = await fetch(`https://raw.githubusercontent.com/${REPO}/${tagg}/${kalla}`);
  if (!svar.ok) throw new Error(`${kalla} i ${tagg}: GitHub svarade ${svar.status}`);
  return Buffer.from(await svar.arrayBuffer());
}

async function main() {
  const { tagg, fran } = lasArgument(process.argv.slice(2));
  let commit = null;
  if (fran) {
    // Utcheckningen ska stå på taggen, annars är kopian inte den version VERSION säger.
    const git = (...a) => execFileSync('git', ['-C', fran, ...a], { encoding: 'utf8' }).trim();
    commit = git('rev-parse', `${tagg}^{commit}`);
    if (git('rev-parse', 'HEAD') !== commit) throw new Error(`${fran} står inte på ${tagg}. Kör git checkout ${tagg} där först.`);
  } else {
    const svar = await fetch(`https://api.github.com/repos/${REPO}/commits/${tagg}`, { headers: { accept: 'application/vnd.github.sha' } });
    if (svar.ok) commit = (await svar.text()).trim();
  }
  await mkdir(UT, { recursive: true });
  for (const [kalla, namn] of FILER) {
    const innehall = fran ? await readFile(path.join(fran, kalla)) : await hamta(tagg, kalla);
    await writeFile(path.join(UT, namn), innehall);
  }
  await writeFile(path.join(UT, 'VERSION'), `${REPO} ${tagg}${commit ? ` ${commit}` : ''}\n`);
  console.log(`web-ui ${tagg} i public/vendor/web-ui/.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((fel) => {
    console.error(fel.message);
    process.exit(1);
  });
}
