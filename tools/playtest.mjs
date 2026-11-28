// End-to-end playtest over the DevTools Protocol: real key presses and mouse buttons, then checks of
// the live game state. Covers start, move, jump, mine, place, pause/resume, collapse, win, lose and
// restart. Run the static server first, then: node tools/playtest.mjs

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = 9334;
const URL = process.env.SKYFALL_URL ?? 'http://127.0.0.1:8080/?seed=7';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const build = readdirSync(cache).filter((n) => n.startsWith('chromium-')).sort().reverse()
    .find((n) => existsSync(join(cache, n, 'chrome-linux64/chrome')));
  if (!build) throw new Error('no chromium');
  return join(cache, build, 'chrome-linux64/chrome');
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const proc = spawn(findChrome(), [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
  '--window-size=1280,720', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 80 && !target; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch { /* starting */ }
  if (!target) await sleep(150);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
const faults = [];
ws.onmessage = (event) => {
  const m = JSON.parse(event.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(JSON.stringify(m.error)));
    else resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    faults.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    faults.push(m.params.entry.text);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId; nextId += 1;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result.value;
};

// Software WebGL runs at a handful of frames per second in headless Chromium. Input still arrives
// as real key/mouse events, then we step the same game update() the render loop calls, so time-
// dependent behaviour (mining, collapse, win) can be asserted without waiting minutes.
const tick = async (seconds) => evaluate(`(() => { for (let i = 0; i < ${Math.ceil(seconds * 60)}; i += 1) window.__game.update(1 / 60); })()`);
const press = async (code, keyName) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
  await evaluate('window.__game.update(1 / 60)');
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
  await evaluate('window.__game.update(1 / 60)');
};
const key = async (code, keyName = code.replace('Key', '').toLowerCase()) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: code === 'Space' ? 32 : keyName.toUpperCase().charCodeAt(0) });
  await sleep(60);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
  await sleep(60);
};
const hold = async (code, ms, seconds) => {
  const keyName = code.replace('Key', '').toLowerCase();
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
  await tick(seconds);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
  await tick(0.1);
};
const mouse = async (button, type) => send('Input.dispatchMouseEvent', {
  type, x: 640, y: 360, button, buttons: type === 'mousePressed' ? (button === 'left' ? 1 : 2) : 0, clickCount: 1,
});

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL });
for (let i = 0; i < 100; i += 1) {
  if (await evaluate('Boolean(window.__game)')) break;
  await sleep(150);
}
await sleep(700);

check('boot: title screen visible', await evaluate("!document.getElementById('screen-title').classList.contains('hidden')"));
check('boot: no page faults', faults.length === 0, faults.join(' | '));

// Aim helper installed in the page for deterministic looking.
await evaluate(`window.__aim = (x, y, z) => {
  const g = window.__game; const e = g.player.eye();
  const dx = x + 0.5 - e[0], dy = y + 0.5 - e[1], dz = z + 0.5 - e[2];
  g.player.yaw = Math.atan2(dx, -dz);
  g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
};`);

await evaluate("window.__keys = []; addEventListener('keydown', (e) => window.__keys.push(e.code))");
await evaluate("document.getElementById('play-btn').click()");
await sleep(500);
console.log('boot state', await evaluate('({ mode: window.__game.mode, time: window.__game.time, locked: window.__game.input.locked, hidden: document.hidden })'));
check('start: mode is play', (await evaluate('window.__game.mode')) === 'play');
check('start: integrity 100%', (await evaluate('Math.round(window.__game.world.integrity())')) === 100);

const before = await evaluate('window.__game.player.pos.slice()');
await hold('KeyW', 500, 1.0);
const after = await evaluate('window.__game.player.pos.slice()');
check('move: W changes position', Math.hypot(after[0] - before[0], after[2] - before[2]) > 0.5,
  `moved ${Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(2)}`);

// The live render loop keeps stepping the game between protocol calls, so by the time a velocity
// is read back the second jump has already been spent and gravity has taken over. Step the same
// handler path (queued action -> handleActions -> player.update) in one call instead, which makes
// the assertion exact: one jump left after the first Space, none after the second, and rising.
const jumpState = await evaluate(`(() => {
  const g = window.__game;
  g.player.spawn();
  g.player.grounded = true;
  g.update(1 / 60);
  g.input.actions.push('Space');
  g.update(1 / 60);
  const first = { jumps: g.player.jumpsLeft, vy: g.player.vel[1] };
  g.input.actions.push('Space');
  g.update(1 / 60);
  return { first, jumps: g.player.jumpsLeft, vy: g.player.vel[1] };
})()`);
check('jump: a second Space in mid-air spends the other jump and pushes up',
  jumpState.first.jumps === 1 && jumpState.jumps === 0 && jumpState.vy > 5, JSON.stringify(jumpState));
await tick(0.6);

// Mine the turf directly ahead, holding LMB for a full break.
const mined = await evaluate(`(() => {
  const g = window.__game;
  g.player.pos = [28.5, 27, 32.5]; g.player.vel = [0,0,0]; g.player.grounded = true;
  window.__aim(28, 26, 29);
  g.hit = null;
  const hit = g.target();
  return { hit, block: hit ? g.world.get(hit.x, hit.y, hit.z) : 0, before: g.counts.slice() };
})()`);
await evaluate('window.__game.update(1 / 60)');
await mouse('left', 'mousePressed');
await tick(0.8);
await mouse('left', 'mouseReleased');
await tick(0.1);
const mineAfter = await evaluate(`(() => { const g = window.__game; const h = ${JSON.stringify(mined.hit)}; return { air: g.world.get(h.x, h.y, h.z) === 0, counts: g.counts.slice() }; })()`);
check('mine: targeted block removed', mined.block !== 0 && mineAfter.air, JSON.stringify(mined.hit));
check('mine: bag gained a block', mineAfter.counts.some((n, i) => n > mined.before[i]));

// Place a block into the hole we just mined, from a safe distance.
// Stand beside the hole, not on the house's corner post three blocks south of it: the old spot was
// inside a wall, so the pickaxe target was the block the eye was already in and no plank could
// ever be spent. One block east keeps the hole in clear line of sight and keeps the player on turf.
await evaluate(`(() => {
  const g = window.__game;
  const h = ${JSON.stringify(mined.hit)};
  g.slot = 0;
  g.player.pos = [h.x + 1.5, 27, h.z + 0.5];
  g.player.vel = [0, 0, 0];
  g.player.grounded = true;
  window.__aim(h.x, h.y - 1, h.z);
})()`);
await evaluate('window.__game.update(1 / 60)');
const placeTarget = await evaluate('window.__game.target()');
const planksBefore = await evaluate('window.__game.counts[0]');
await mouse('right', 'mousePressed');
await tick(0.1);
await mouse('right', 'mouseReleased');
await tick(0.1);
const placed = await evaluate(`(() => { const g = window.__game; const h = ${JSON.stringify(placeTarget)};
  const cell = h ? [h.x + h.normal[0], h.y + h.normal[1], h.z + h.normal[2]] : [0, 0, 0];
  return { planks: g.counts[0], solid: g.world.isSolid(cell[0], cell[1], cell[2]), cell }; })()`);
check('place: a plank was spent and landed', placed.solid && placed.planks === planksBefore - 1, JSON.stringify(placed));

// Bridge: lay a four-plank span into the void, walk it with real input, and stay above the void.
const bridgeStart = await evaluate(`(() => {
  const g = window.__game;
  for (let x = 35; x <= 39; x += 1) g.debugBlock(x, 26, 30, 6);
  g.player.pos = [34.5, 27, 30.5]; g.player.vel = [0, 0, 0]; g.player.grounded = true;
  g.player.yaw = Math.PI / 2; g.player.pitch = -0.1;
  return g.player.pos.slice();
})()`);
await hold('KeyW', 500, 1.1);
const bridgeEnd = await evaluate('window.__game.player.pos.slice()');
check('bridge: walk across placed planks without falling',
  bridgeEnd[0] > bridgeStart[0] + 2 && bridgeEnd[1] > 25,
  `${bridgeStart[0].toFixed(1)} -> ${bridgeEnd[0].toFixed(1)} at y ${bridgeEnd[1].toFixed(1)}`);

// Escape pauses, Escape resumes.
await press('Escape', 'Escape');
check('pause: Escape opens pause', (await evaluate('window.__game.mode')) === 'pause');
await press('Escape', 'Escape');
check('pause: Escape resumes', (await evaluate('window.__game.mode')) === 'play');

// Collapse: force the clock and let the crumble run for a few seconds.
await evaluate("window.__game.crumble.timer = 0.05; window.__game.time = 2;");
await tick(4.5);
const collapse = await evaluate('({ collapsed: window.__game.crumble.collapsed, integrity: window.__game.world.integrity() })');
check('crumble: edge blocks collapse and integrity falls', collapse.collapsed > 0 && collapse.integrity < 100, JSON.stringify(collapse));

// Win: stand at the beacon with three embers and press E.
await evaluate(`(() => { const g = window.__game; const b = g.world.beacon;
  g.embers = 3; g.player.pos = [b.x + 0.5, b.y - 2, b.z + 2.5]; g.player.vel = [0,0,0]; })()`);
await press('KeyE', 'e');
await tick(0.1);
check('win: E at the beacon wins', (await evaluate('window.__game.mode')) === 'end'
  && (await evaluate('!document.getElementById(\"screen-end\").classList.contains(\"hidden\")')));
check('win: card says Beacon lit', (await evaluate("document.getElementById('end-kicker').textContent")) === 'Beacon lit');

// Restart resets the run.
await evaluate("document.getElementById('restart-btn').click()");
await sleep(600);
const restarted = await evaluate('({ mode: window.__game.mode, integrity: Math.round(window.__game.world.integrity()), embers: window.__game.embers, planks: window.__game.counts[0] })');
check('restart: fresh keep', restarted.mode === 'play' && restarted.integrity === 100 && restarted.embers === 0 && restarted.planks > 0, JSON.stringify(restarted));

// Lose by falling into the void.
await evaluate('window.__game.player.pos[1] = 0.4;');
await tick(0.1);
check('lose: falling into the void ends the run', (await evaluate('window.__game.mode')) === 'end'
  && (await evaluate('window.__game.outcome && window.__game.outcome.reason')) === 'void');
check('lose: card says you fell', (await evaluate("document.getElementById('end-kicker').textContent")) === 'You fell');

// Restart again to prove the loop closes.
await evaluate("document.getElementById('restart-btn').click()");
await sleep(500);
check('restart after loss: play again', (await evaluate('window.__game.mode')) === 'play');

check('no runtime faults during the run', faults.length === 0, faults.slice(0, 4).join(' | '));

ws.close();
proc.kill();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
