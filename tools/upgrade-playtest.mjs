// A focused live-input check for the gold upgrades. Ore is granted by breaking real generated ore
// cells through Game.breakBlock(); purchases go in as keyboard events, and every effect is checked.
// Run node serve.ts first, then: node tools/upgrade-playtest.mjs

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = 9336;
const URL = process.env.SKYFALL_URL ?? 'http://127.0.0.1:8080/?seed=7';
const GOLD = 18;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function locateChrome() {
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const build = readdirSync(cache).filter((name) => name.startsWith('chromium-')).sort().reverse()
    .find((name) => existsSync(join(cache, name, 'chrome-linux64/chrome')));
  if (!build) throw new Error('no chromium');
  return join(cache, build, 'chrome-linux64/chrome');
}

const checks = [];
const record = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = spawn(locateChrome(), [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
  '--window-size=1280,720', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, 'about:blank',
], { stdio: 'ignore' });

let socket;
try {
  let page = null;
  for (let attempt = 0; attempt < 100 && !page; attempt += 1) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = pages.find((target) => target.type === 'page');
    } catch { /* Chromium is still starting. */ }
    if (!page) await sleep(120);
  }
  if (!page) throw new Error('Chromium did not open a page');

  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const errors = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description ?? 'page exception');
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      errors.push(message.params.entry.text);
    }
  };

  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    sequence += 1;
    pending.set(sequence, { resolve, reject });
    socket.send(JSON.stringify({ id: sequence, method, params }));
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await rpc('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const advance = async (seconds) => run(`(() => {
    for (let i = 0; i < ${Math.ceil(seconds * 60)}; i += 1) window.__game.update(1 / 60);
  })()`);
  const tap = async (code, key) => {
    await rpc('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
    await run('window.__game.update(1 / 60)');
    await rpc('Input.dispatchKeyEvent', { type: 'keyUp', code, key });
    await run('window.__game.update(1 / 60)');
  };
  const mouse = (type) => rpc('Input.dispatchMouseEvent', {
    type, x: 640, y: 360, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1,
  });
  const startFreshRun = async () => {
    await run("document.getElementById('restart-btn').click()");
    await sleep(250);
  };
  const collectOre = async (amount) => run(`(() => {
    const g = window.__game;
    let collected = 0;
    for (let y = 0; y < g.world.sy && collected < ${amount}; y += 1) {
      for (let z = 0; z < g.world.sz && collected < ${amount}; z += 1) {
        for (let x = 0; x < g.world.sx && collected < ${amount}; x += 1) {
          if (g.world.get(x, y, z) !== ${GOLD}) continue;
          g.breakBlock({ x, y, z, id: ${GOLD} });
          collected += 1;
        }
      }
    }
    return { collected, gold: g.gold };
  })()`);

  await rpc('Page.enable');
  await rpc('Runtime.enable');
  await rpc('Log.enable');
  await rpc('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await rpc('Page.navigate', { url: URL });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await run('Boolean(window.__game)')) break;
    await sleep(120);
  }
  await run(`window.__aim = (x, y, z) => {
    const g = window.__game; const eye = g.player.eye();
    const dx = x + 0.5 - eye[0], dy = y + 0.5 - eye[1], dz = z + 0.5 - eye[2];
    g.player.yaw = Math.atan2(dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };`);
  await run("document.getElementById('play-btn').click()");
  await sleep(250);
  record('boot: live run started', await run("window.__game.mode === 'play'"));

  // Mine the guaranteed gold face through the ordinary pickaxe input path.
  const goldTarget = await run(`(() => {
    const g = window.__game;
    g.player.pos = [34.5, 19, 30.5]; g.player.vel = [0, 0, 0]; g.player.grounded = true;
    window.__aim(35, 20, 30);
    const hit = g.target();
    return hit ? { x: hit.x, y: hit.y, z: hit.z, id: hit.id } : null;
  })()`);
  const goldBefore = await run('window.__game.gold');
  await mouse('mousePressed');
  await advance(0.55);
  await mouse('mouseReleased');
  await advance(0.05);
  const goldMine = await run(`(() => { const g = window.__game, h = ${JSON.stringify(goldTarget)};
    return { gold: g.gold, empty: h && g.world.get(h.x, h.y, h.z) === 0 };
  })()`);
  record('gold: mined seam pays spendable ore', Boolean(goldTarget && goldTarget.id === GOLD)
    && goldMine.gold === goldBefore + 1 && goldMine.empty, JSON.stringify({ target: goldTarget, result: goldMine }));

  // Reinforce: damage 40 turf cells, gather six generated ore blocks, then buy with the real Z key.
  await run(`(() => { const g = window.__game; let removed = 0;
    for (const cell of g.world.crustCells) {
      if (removed >= 40) break;
      if (g.world.get(cell.x, cell.y, cell.z) !== 0) { g.world.set(cell.x, cell.y, cell.z, 0); removed += 1; }
    }
    g.crumble.timer = 100;
  })()`);
  const reinforceOre = await collectOre(5);
  await run('window.__game.update(0)');
  const shopHud = await run(`(() => {
    const text = document.getElementById('upgrade-list').textContent;
    const toast = [...document.querySelectorAll('.toast')].map((item) => item.textContent).join(' ');
    return { costs: ['6g', '12g', '18g'].every((cost) => text.includes(cost)),
      hint: window.__game.upgradeHintShown && toast.includes('Enough gold for an upgrade'),
      gold: document.getElementById('gold-count').textContent };
  })()`);
  record('HUD: gold, all costs and first affordable-upgrade hint are visible',
    shopHud.costs && shopHud.hint && shopHud.gold === '6', JSON.stringify(shopHud));
  const integrityBefore = await run('window.__game.world.integrity()');
  await tap('KeyZ', 'z');
  const reinforce = await run(`(() => ({ gold: window.__game.gold, bought: window.__game.upgrades.reinforce,
    integrity: window.__game.world.integrity() }))()`);
  record('buy: Reinforce costs 6 and restores integrity', reinforceOre.collected >= 5
    && reinforce.gold === 0 && reinforce.bought && reinforce.integrity > integrityBefore + 14,
    JSON.stringify({ ore: reinforceOre, before: integrityBefore, after: reinforce }));

  // Swift Pick: a fresh run, a real generated-ore budget and the X hotkey, then mine an actual wall block.
  await startFreshRun();
  const swiftOre = await collectOre(12);
  const swiftTarget = await run(`(() => { const g = window.__game;
    g.player.pos = [34.5, 19, 30.5]; g.player.vel = [0, 0, 0]; g.player.grounded = true;
    g.world.set(35, 20, 30, 3); window.__aim(35, 20, 30);
    const hit = g.target(); return hit ? { x: hit.x, y: hit.y, z: hit.z, id: hit.id } : null;
  })()`);
  await tap('KeyX', 'x');
  const swiftActive = await run('window.__game.swiftPickRemaining');
  await mouse('mousePressed');
  await advance(0.24);
  await mouse('mouseReleased');
  const swift = await run(`(() => { const g = window.__game, h = ${JSON.stringify(swiftTarget)};
    return { gold: g.gold, bought: g.upgrades.swiftPick, active: g.swiftPickRemaining,
      mined: Boolean(h && g.world.get(h.x, h.y, h.z) === 0) };
  })()`);
  record('buy: Swift Pick costs 12 and mines twice as fast for 20s', swiftOre.collected >= 12
    && swift.gold === 1 && swift.bought && swiftActive >= 19 && swift.active > 19 && swift.mined,
    JSON.stringify({ ore: swiftOre, target: swiftTarget, after: swift }));

  // Steady Ground: an edge at 2.3/2.4 seconds must stay solid beyond its old fall time once C is pressed.
  await startFreshRun();
  const steadySetup = await run(`(() => { const g = window.__game;
    const cell = g.world.crustCells.find((candidate) => g.world.get(candidate.x, candidate.y, candidate.z) !== 0);
    g.crumble.timer = 100; g.crumble.putMark(cell, g.player.pos);
    const key = cell.x + ',' + cell.y + ',' + cell.z;
    const mark = g.crumble.warnings.get(key); mark.age = 2.3; mark.progress = 2.3 / 2.4;
    return { cell, key };
  })()`);
  const steadyOre = await collectOre(18);
  await tap('KeyC', 'c');
  const steadyStart = await run(`(() => { const g = window.__game;
    const mark = g.crumble.warnings.get(${JSON.stringify(steadySetup.key)});
    return { gold: g.gold, bought: g.upgrades.steadyGround, delay: mark && mark.delay };
  })()`);
  await advance(2.3);
  const stillStanding = await run(`(() => { const g = window.__game, c = ${JSON.stringify(steadySetup.cell)};
    return g.world.get(c.x, c.y, c.z) !== 0;
  })()`);
  record('buy: Steady Ground costs 18 and delays the next edge fall', steadyOre.collected >= 18
    && steadyStart.gold === 0 && steadyStart.bought && steadyStart.delay > 2.3 && stillStanding,
    JSON.stringify({ ore: steadyOre, purchase: steadyStart, edgeStillStanding: stillStanding }));

  record('upgrade run: no page or console faults', errors.length === 0, errors.slice(0, 4).join(' | '));
  socket.close();
  const failed = checks.filter((check) => !check.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} upgrade checks passed`);
  process.exitCode = failed ? 1 : 0;
} finally {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();
  browser.kill();
}
