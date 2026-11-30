// EMBERKEEP — the hand-in entry point (Node 22+, standard library only).
//
// game/ holds the whole game as static files: index.html, its ES modules and a stylesheet, with no
// network request anywhere. This program copies game/ and screenshots/ from beside itself into the
// output folder, measures both against the scorer's caps, and writes dossier.json through make.fun's
// vendored dossier library.
//
// To play locally, run `node serve.ts` and open http://localhost:8080. Outside the grader's
// container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Reject a broken hand-in early: without the page there is no game to copy. */
function requireGame(): void {
  if (!existsSync(join(here, 'game', 'index.html'))) {
    throw new Error('game/index.html is missing: the hand-in needs the game folder beside main.ts');
  }
}

/** Recursively count the files and bytes under a path. */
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

requireGame();
mkdirSync(outputDir, { recursive: true });
cpSync(join(here, 'game'), join(outputDir, 'game'), { recursive: true });

// Screenshots are optional only in the sense that a copy failure must not silently pass; the
// scorer wants three or four of them, which is checked below.
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

const shotNames = existsSync(join(here, 'screenshots')) ? readdirSync(join(here, 'screenshots')) : [];
const covers = shotNames.filter((name) => /\.(png|jpe?g)$/i.test(name));
if (covers.length < 3 || covers.length > 4) {
  console.warn(`screenshots/: ${covers.length} images (the entry wants 3 or 4 real renders)`);
}
for (const name of covers) {
  const size = statSync(join(here, 'screenshots', name)).size;
  if (size > 262144) {
    console.warn(`screenshots/${name}: ${(size / 1024).toFixed(0)} KiB is over the 256 KiB cap`);
  }
}

// The entry page has its own 1 MiB ceiling, separate from the game/ folder total.
const pageBytes = statSync(join(here, 'game', 'index.html')).size;
if (pageBytes > 1048576) {
  console.warn(`game/index.html: ${(pageBytes / 1024).toFixed(0)} KiB is over the 1 MiB cap`);
}

// The rest of the gate's limits: 993 entries and 48 MiB under game/. Measuring here is cheap, and
// a stray artefact is far cheaper to drop now than to lose the entry to at grading time.
const gameSize = measure(join(here, 'game'));
if (gameSize.files > 993) {
  console.warn(`game/: ${gameSize.files} entries is over the 993 cap`);
}
if (gameSize.bytes > 50331648) {
  console.warn(`game/: ${(gameSize.bytes / 1048576).toFixed(1)} MiB is over the 48 MiB cap`);
}
console.log(
  `hand-in: game/ ${gameSize.files} entries / ${(gameSize.bytes / 1024).toFixed(0)} KiB, `
  + `${covers.length} screenshot${covers.length === 1 ? '' : 's'}`,
);

// These are the scorer's caps (reference/gate.json): at most four screenshots of 256 KiB each,
// under 993 files and 48 MiB beneath game/, and no path there longer than 1000 bytes.
writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);
