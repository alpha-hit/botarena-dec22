// BotArena — entry program (Node 22, standard library only).
// The app is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html plus its ES modules, no library,
// no network, no build step). This program hands it in: it copies game/ and
// screenshots/ from beside this file to /output and writes
// /output/dossier.json, the summary the judge reads, with the vendored
// make.fun library (vendor/makefun-game.ts, copied unchanged).
//
// Open it locally with `node serve.ts`, then http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fail loudly, before copying anything, if the entry beside this file is
// not the shape the brief asks for: game/index.html at the root of game/
// and 3 to 4 screenshots, each at most 256 KiB. The dossier caps below
// refuse the same things, but naming the missing piece here is clearer
// than a scorer refusal after the copy. This only reads; the bytes
// written to /output are unchanged, so both grader runs stay identical.
const gameIndex = join(here, 'game', 'index.html');
if (!existsSync(gameIndex)) {
  console.error('main.ts: game/index.html is missing beside main.ts; nothing written.');
  process.exit(1);
}
const screenshotNames = existsSync(join(here, 'screenshots'))
  ? readdirSync(join(here, 'screenshots')).filter((name) => !name.startsWith('.')).sort()
  : [];
if (screenshotNames.length < 3 || screenshotNames.length > 4) {
  console.error('main.ts: expected 3 to 4 screenshots, found ' + screenshotNames.length + '; nothing written.');
  process.exit(1);
}
for (const name of screenshotNames) {
  const bytes = statSync(join(here, 'screenshots', name)).size;
  if (bytes > 262144) {
    console.error('main.ts: screenshot ' + name + ' is ' + bytes + ' bytes, over the 256 KiB cap; nothing written.');
    process.exit(1);
  }
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: only text_max_bytes shapes the dossier bytes; the
// others refuse an entry the scorer would refuse (more than 4 screenshots
// or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('BotArena: game/, ' + screenshotNames.length +
    ' screenshots (' + screenshotNames.join(', ') + ') and dossier.json written to ' + out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('main.ts: no dossier.json written: buildDossier refuses this entry: ' + err.message);
  process.exitCode = 1;
}
