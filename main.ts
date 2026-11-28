// SKYFALL KEEP — make-minecraft-01 entry hand-in (Node 22, standard library only).
// game/ holds the whole game as static files (index.html + ES modules, no network request);
// this program copies game/ and screenshots/ beside this file into the output directory and
// writes dossier.json with make.fun's vendored dossier library, plus the scorer's own caps.
//
// Play it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

if (!existsSync(join(here, 'game', 'index.html'))) {
  throw new Error('game/index.html is missing: the hand-in needs the game folder beside main.ts');
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const shots = existsSync(join(here, 'screenshots')) ? readdirSync(join(here, 'screenshots')) : [];
const covers = shots.filter((name) => /\.(png|jpe?g)$/i.test(name));
if (covers.length < 3 || covers.length > 4) {
  console.warn(`screenshots/: ${covers.length} images (the entry wants 3 or 4 real renders)`);
}
for (const name of covers) {
  const bytes = statSync(join(here, 'screenshots', name)).size;
  if (bytes > 262144) console.warn(`screenshots/${name}: ${(bytes / 1024).toFixed(0)} KiB is over the 256 KiB cap`);
}

// The gate also caps the entry page itself at 1 MiB, separately from the game/ folder total.
const indexBytes = statSync(join(here, 'game', 'index.html')).size;
if (indexBytes > 1048576) console.warn(`game/index.html: ${(indexBytes / 1024).toFixed(0)} KiB is over the 1 MiB cap`);

// The rest of the scorer's caps: 993 entries and 48 MiB beneath game/. Measuring here is cheap and
// a stray artefact is far cheaper to drop now than to lose the entry to in the grader.
function measure(path: string): { files: number; bytes: number } {
  const stats = statSync(path);
  if (stats.isFile()) return { files: 1, bytes: stats.size };
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(path)) {
    const child = measure(join(path, entry));
    files += child.files;
    bytes += child.bytes;
  }
  return { files, bytes };
}

const gameSize = measure(join(here, 'game'));
if (gameSize.files > 993) console.warn(`game/: ${gameSize.files} entries is over the 993 cap`);
if (gameSize.bytes > 50331648) {
  console.warn(`game/: ${(gameSize.bytes / 1048576).toFixed(1)} MiB is over the 48 MiB cap`);
}
console.log(
  `hand-in: game/ ${gameSize.files} entries / ${(gameSize.bytes / 1024).toFixed(0)} KiB, `
  + `${covers.length} screenshot${covers.length === 1 ? '' : 's'}`,
);

// The scorer's caps (reference/gate.json): 4 screenshots at most, 256 KiB each, under 993
// files and 48 MiB beneath game/, and no path under game/ longer than 1000 bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);
