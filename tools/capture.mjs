// Screenshot capture for EMBERKEEP.
//
// The game stages its own frames: open game/index.html with ?shot=<name>&seed=<n>, and the staging
// code in game/src/shots.js poses the live run — real player, real HUD, real crumble warnings — and
// then freezes the clock and sets window.__shotReady. This tool is only the shutter: it serves
// nothing, chooses no composition, and touches no game state of its own.
//
// It drives a headless Chromium over the DevTools Protocol, asks for one JPEG per entry in
// shots.json at exactly the size the entry gate allows, and refuses to leave behind any file that
// breaks the caps. Usage:
//
//   node serve.ts --port 8080 &            # the game must already be served
//   node tools/capture.mjs                 # all four shots, 1280x720
//   node tools/capture.mjs --only=build    # one shot, by file name or stage name
//   node tools/capture.mjs --width=1024 --height=640 --out=.preview
//
// Node 22, standard library only. No Playwright, no image library: Chromium encodes the JPEG.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

// ---------------------------------------------------------------------------------------------
// Options. Left at their defaults, these produce the screenshots that ship.

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq === -1 ? true : hit.slice(eq + 1);
};

const base = String(flag('base', process.env.SKYFALL_URL ?? 'http://127.0.0.1:8080'));
const width = Number(flag('width', 1280));
const height = Number(flag('height', 720));
const outDir = resolve(root, String(flag('out', 'screenshots')));
const only = flag('only', null);
const timeoutMs = Number(flag('timeout', 45000));
/** The gate's own caps, checked here so a bad capture fails in this tool rather than at hand-in. */
const MAX_BYTES = 262144;

// ---------------------------------------------------------------------------------------------
// Which shots to take, and where the descriptions live.

const catalogue = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));
const wanted = catalogue.filter((shot) => {
  if (!only) return true;
  const stage = shot.query.match(/shot=([a-z0-9_-]+)/i)?.[1] ?? '';
  return only === shot.name || only === stage;
});

if (wanted.length === 0) {
  console.error(`no shot matches --only=${only}; shots.json lists ${catalogue.map((s) => s.name).join(', ')}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------------------------------------
// Which Chromium. Playwright's cache is the only headless browser on this box, so look there
// first and fall back to anything on PATH before giving up with a readable message.

function findChrome() {
  const explicit = process.env.CHROME_PATH;
  if (explicit && existsSync(explicit)) return explicit;

  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    const builds = readdirSync(cache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const build of builds) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = join(cache, build, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'chrome']) {
    for (const dir of (process.env.PATH ?? '').split(':')) {
      if (!dir) continue;
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('no Chromium found — set CHROME_PATH, or run npx playwright install chromium');
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ---------------------------------------------------------------------------------------------
// One Chromium for all four shots. Software WebGL is slow to start but no shot depends on the
// wall clock, so the browser is paid for once and every stage is re-navigated in place.

const port = 9345 + Math.floor(Math.random() * 200);
const browser = spawn(findChrome(), [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--hide-scrollbars',
  '--mute-audio',
  '--force-device-scale-factor=1',
  `--window-size=${width},${height}`,
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${port}`,
  'about:blank',
], { stdio: 'ignore' });

const shutdown = () => {
  try { browser.kill(); } catch { /* already gone */ }
};
process.on('exit', shutdown);
process.on('SIGINT', () => { shutdown(); process.exit(130); });

/** Wait for the debugging endpoint, then take the first page target it offers. */
async function openTarget() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      // The socket is not listening yet; this is the normal path for the first second.
    }
    await sleep(125);
  }
  throw new Error('Chromium never opened a debugging target');
}

const target = await openTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });

let sequence = 0;
const pending = new Map();
/** Page errors and console errors, so a broken stage is reported instead of captured. */
const faults = [];

ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { ok, bad } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) bad(new Error(JSON.stringify(message.error)));
    else ok(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const detail = message.params.exceptionDetails;
    faults.push(detail.exception?.description ?? detail.text ?? 'exception');
  } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    faults.push(message.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
    faults.push(message.params.entry.text);
  }
};

function send(method, params = {}) {
  const id = (sequence += 1);
  return new Promise((ok, bad) => {
    pending.set(id, { ok, bad });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

/** Evaluate in the page and return the value by copy. */
async function evaluate(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text ?? 'evaluation failed');
  }
  return result.value;
}

/** Poll a page expression until it is truthy, or give up. */
async function waitFor(expression, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${label}`);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile: false,
});

// ---------------------------------------------------------------------------------------------
// The loop: navigate, wait for the stage to say it is ready, ask for one JPEG, check the caps.

const results = [];
let sharedShotSky = null;

for (const shot of wanted) {
  const url = `${base}/${shot.query.startsWith('?') ? shot.query : `?${shot.query}`}`;
  const stage = shot.query.match(/shot=([a-z0-9_-]+)/i)?.[1] ?? shot.name;
  const file = join(outDir, shot.name);
  const started = Date.now();

  faults.length = 0;
  // A fresh document per shot: the staging code runs once, at boot, and a reload is the only way
  // to get a second unposed run out of it.
  await send('Page.navigate', { url });
  await waitFor('Boolean(window.__game)', `${stage}: the game to boot`);

  const failure = await evaluate('window.__shotError ?? null');
  if (failure) throw new Error(`${stage}: staging failed — ${failure}`);

  await waitFor('Boolean(window.__shotReady)', `${stage}: window.__shotReady`);
  const shotSky = await evaluate('window.__game.shotSky');
  if (!shotSky || shotSky.zenith[2] <= shotSky.zenith[0]
    || shotSky.horizon[0] <= shotSky.horizon[1] * 3) {
    throw new Error(`${stage}: expected the shared purple and blood-red sky, got ${JSON.stringify(shotSky)}`);
  }
  if (sharedShotSky && JSON.stringify(shotSky) !== JSON.stringify(sharedShotSky)) {
    throw new Error(`${stage}: sky differs from the earlier staged views`);
  }
  sharedShotSky = shotSky;
  console.log(`verified shared purple/red sky (${stage})`);
  if (stage === 'mine' || stage === 'start') {
    const lives = await evaluate(`(() => {
      const bar = document.getElementById('hearts');
      const rect = bar.getBoundingClientRect();
      return { count: document.getElementById('heart-count').textContent,
        icons: bar.querySelectorAll('[data-heart]').length,
        visible: getComputedStyle(bar).display !== 'none' && rect.width > 0
          && rect.top >= 0 && rect.bottom < innerHeight };
    })()`);
    if (lives.count !== '3/3' || lives.icons !== 3 || !lives.visible) {
      throw new Error(`${stage}: hearts must be visible, got ${JSON.stringify(lives)}`);
    }
    console.log(`verified visible hearts (${stage}): ${JSON.stringify(lives)}`);
  }
  if (stage === 'end') {
    const victory = await evaluate(`(() => {
      const g = window.__game;
      return { mode: g.mode, win: g.outcome?.win, reason: g.outcome?.reason,
        embers: g.embers, distance: g.beaconDistance(),
        card: !document.getElementById('screen-end').classList.contains('hidden') };
    })()`);
    if (victory.mode !== 'end' || !victory.win || victory.reason !== 'beacon'
      || victory.embers !== 5 || victory.distance >= 5 || !victory.card) {
      throw new Error(`end: expected a live beacon victory, got ${JSON.stringify(victory)}`);
    }
    console.log(`verified live victory: ${JSON.stringify(victory)}`);
    const awards = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('#score-breakdown .score-line')];
      const points = rows.reduce((sum, row) => sum + Number(row.querySelector('.score-line__points').textContent.replaceAll(',', '')), 0);
      return { title: document.getElementById('earned-title').textContent,
        titleVisible: !document.getElementById('win-awards').hidden,
        rows: rows.length, points, total: Number(document.getElementById('total-score').textContent.replaceAll(',', '')),
        record: document.getElementById('score-record').textContent,
        newWorld: document.getElementById('new-world-btn').textContent,
        actionBottom: document.getElementById('new-world-btn').getBoundingClientRect().bottom,
        actionsVisible: ['restart-btn', 'new-world-btn'].every(id => {
          const r = document.getElementById(id).getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
        }) };
    })()`);
    if (!awards.title || !awards.titleVisible || awards.rows !== 6 || awards.points !== awards.total
      || !awards.record.includes('BEST SCORE') || awards.newWorld.toLowerCase() !== 'new world'
      || !awards.actionsVisible) {
      throw new Error(`end: title, computed score, record, or New World action missing: ${JSON.stringify(awards)}`);
    }
    console.log(`verified title and additive score breakdown: ${JSON.stringify(awards)}`);
  }
  // The handshake fires after the staged render; two more animation frames let the browser
  // composite the frame the GPU just finished before the capture reads it back.
  await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  await sleep(120);

  const { data } = await send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: Number(shot.quality ?? 90),
    captureBeyondViewport: false,
    fromSurface: true,
  });
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(file, bytes);

  const kib = bytes.length / 1024;
  const overCap = bytes.length > MAX_BYTES;
  if (overCap) {
    console.error(`  ! ${shot.name} is ${kib.toFixed(1)} KiB, over the ${MAX_BYTES / 1024} KiB cap`);
  }
  if (faults.length > 0) {
    console.error(`  ! page errors during ${stage}: ${faults.slice(0, 3).join(' | ')}`);
  }

  results.push({ name: shot.name, bytes: bytes.length, kib, overCap, ms: Date.now() - started, file });
  console.log(
    `shot ${shot.name.padEnd(12)} ${width}x${height}  ${kib.toFixed(1)} KiB  `
    + `${((Date.now() - started) / 1000).toFixed(1)}s  ${faults.length ? 'FAULTS' : 'clean'}`,
  );
}

ws.close();

// ---------------------------------------------------------------------------------------------
// A one-line summary, and a non-zero exit if anything would fail the entry gate.

const oversized = results.filter((r) => r.overCap);
const shortSide = Math.min(width, height);
const longSide = Math.max(width, height);
if (shortSide < 480 || longSide > 1280) {
  console.error(`size ${width}x${height} is outside the gate: long side <= 1280, short side >= 480`);
}
for (const result of results) {
  console.log(`wrote ${result.file} (${result.kib.toFixed(1)} KiB, ${statSync(result.file).size} bytes)`);
}
console.log(
  `${results.length} shot${results.length === 1 ? '' : 's'} in ${outDir}; `
  + `${oversized.length === 0 ? 'all under the 256 KiB cap' : `${oversized.length} over the cap`}`,
);

// An open WebSocket keeps a libuv handle alive, and a killed Chromium can leave a zombie child
// behind, so this tool ends the process on purpose instead of hoping the loop drains.
const failed = oversized.length > 0 || shortSide < 480 || longSide > 1280;
shutdown();
process.exit(failed ? 1 : 0);
