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

  function locateChrome() {
    const cache = join(homedir(), '.cache', 'ms-playwright');
    const build = readdirSync(cache).filter((n) => n.startsWith('chromium-')).sort().reverse()
      .find((n) => existsSync(join(cache, n, 'chrome-linux64/chrome')));
    if (!build) throw new Error('no chromium');
    return join(cache, build, 'chrome-linux64/chrome');
  }

  const checks = [];
  function record(name, ok, detail = '') {
    checks.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  }

  const browser = spawn(locateChrome(), [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
    '--window-size=1280,720', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    `--remote-debugging-port=${PORT}`, 'about:blank',
  ], { stdio: 'ignore' });

  let page = null;
  for (let i = 0; i < 80 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page');
    } catch { /* starting */ }
    if (!page) await sleep(150);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  let seq = 1;
  const requests = new Map();
  const errors = [];
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && requests.has(m.id)) {
      const { resolve, reject } = requests.get(m.id);
      requests.delete(m.id);
      if (m.error) reject(new Error(JSON.stringify(m.error)));
      else resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push(m.params.entry.text);
    }
  };
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = seq; seq += 1;
    requests.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async (expression) => {
    const { result } = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return result.value;
  };

  // Software WebGL runs at a handful of frames per second in headless Chromium. Input still arrives
  // as real key/mouse events, then we step the same game update() the render loop calls, so time-
  // dependent behaviour (mining, collapse, win) can be asserted without waiting minutes.
  const advance = async (seconds) => run(`(() => { for (let i = 0; i < ${Math.ceil(seconds * 60)}; i += 1) window.__game.update(1 / 60); })()`);
  const tap = async (code, keyName) => {
    await rpc('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
    await run('window.__game.update(1 / 60)');
    await rpc('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
    await run('window.__game.update(1 / 60)');
  };
  const keystroke = async (code, keyName = code.replace('Key', '').toLowerCase()) => {
    await rpc('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName, windowsVirtualKeyCode: code === 'Space' ? 32 : keyName.toUpperCase().charCodeAt(0) });
    await sleep(60);
    await rpc('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
    await sleep(60);
  };
  const holdKey = async (code, ms, seconds) => {
    const keyName = code.replace('Key', '').toLowerCase();
    await rpc('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
    await advance(seconds);
    await rpc('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
    await advance(0.1);
  };
  const mouseClick = async (button, type) => rpc('Input.dispatchMouseEvent', {
    type, x: 640, y: 360, button, buttons: type === 'mousePressed' ? (button === 'left' ? 1 : 2) : 0, clickCount: 1,
  });

  await rpc('Page.enable');
  await rpc('Runtime.enable');
  await rpc('Log.enable');
  await rpc('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await rpc('Page.navigate', { url: URL });
  for (let i = 0; i < 100; i += 1) {
    if (await run('Boolean(window.__game)')) break;
    await sleep(150);
  }
  await sleep(700);

  record('boot: title screen visible', await run("!document.getElementById('screen-title').classList.contains('hidden')"));
  record('boot: no page faults', errors.length === 0, errors.join(' | '));

  // Aim helper installed in the page for deterministic looking.
  await run(`window.__aim = (x, y, z) => {
    const g = window.__game; const e = g.player.eye();
    const dx = x + 0.5 - e[0], dy = y + 0.5 - e[1], dz = z + 0.5 - e[2];
    g.player.yaw = Math.atan2(dx, -dz);
    g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };`);

  await run("window.__keys = []; addEventListener('keydown', (e) => window.__keys.push(e.code))");
  await run("document.getElementById('play-btn').click()");
  await sleep(500);
  console.log('boot state', await run('({ mode: window.__game.mode, time: window.__game.time, locked: window.__game.input.locked, hidden: document.hidden })'));
  record('start: mode is play', (await run('window.__game.mode')) === 'play');
  record('start: integrity 100%', (await run('Math.round(window.__game.world.integrity())')) === 100);
  record('no-buy run: starts with untouched gold and upgrades', await run(`(() => {
    const g = window.__game;
    return g.gold === 0 && Object.values(g.upgrades).every((bought) => !bought)
      && g.swiftPickRemaining === 0;
  })()`));

  const before = await run('window.__game.player.pos.slice()');
  await holdKey('KeyW', 500, 1.0);
  const after = await run('window.__game.player.pos.slice()');
  record('move: W changes position', Math.hypot(after[0] - before[0], after[2] - before[2]) > 0.5,
    `moved ${Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(2)}`);

  // The live render loop keeps stepping the game between protocol calls, so by the time a velocity
  // is read back the second jump has already been spent and gravity has taken over. Step the same
  // handler path (queued action -> handleActions -> player.update) in one call instead, which makes
  // the assertion exact: one jump left after the first Space, none after the second, and rising.
  const jump = await run(`(() => {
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
  record('jump: a second Space in mid-air spends the other jump and pushes up',
    jump.first.jumps === 1 && jump.jumps === 0 && jump.vy > 5, JSON.stringify(jump));
  await advance(0.6);

  // Mine the turf directly ahead, holding LMB for a full break.
  const dig = await run(`(() => {
    const g = window.__game;
    g.player.pos = [28.5, 27, 32.5]; g.player.vel = [0,0,0]; g.player.grounded = true;
    window.__aim(28, 26, 29);
    g.hit = null;
    const hit = g.target();
    return { hit, block: hit ? g.world.get(hit.x, hit.y, hit.z) : 0, before: g.counts.slice() };
  })()`);
  await run('window.__game.update(1 / 60)');
  await mouseClick('left', 'mousePressed');
  await advance(0.8);
  await mouseClick('left', 'mouseReleased');
  await advance(0.1);
  const mineAfter = await run(`(() => { const g = window.__game; const h = ${JSON.stringify(dig.hit)}; return { air: g.world.get(h.x, h.y, h.z) === 0, counts: g.counts.slice() }; })()`);
  record('mine: targeted block removed', dig.block !== 0 && mineAfter.air, JSON.stringify(dig.hit));
  record('mine: bag gained a block', mineAfter.counts.some((n, i) => n > dig.before[i]));

  // Place a block into the hole we just mined, from a safe distance.
  // Stand beside the hole, not on the house's corner post three blocks south of it: the old spot was
  // inside a wall, so the pickaxe target was the block the eye was already in and no plank could
  // ever be spent. One block east keeps the hole in clear line of sight and keeps the player on turf.
  await run(`(() => {
    const g = window.__game;
    const h = ${JSON.stringify(dig.hit)};
    g.slot = 0;
    g.player.pos = [h.x + 1.5, 27, h.z + 0.5];
    g.player.vel = [0, 0, 0];
    g.player.grounded = true;
    window.__aim(h.x, h.y - 1, h.z);
  })()`);
  await run('window.__game.update(1 / 60)');
  const place = await run('window.__game.target()');
  const planks0 = await run('window.__game.counts[0]');
  await mouseClick('right', 'mousePressed');
  await advance(0.1);
  await mouseClick('right', 'mouseReleased');
  await advance(0.1);
  const placement = await run(`(() => { const g = window.__game; const h = ${JSON.stringify(place)};
    const cell = h ? [h.x + h.normal[0], h.y + h.normal[1], h.z + h.normal[2]] : [0, 0, 0];
    return { planks: g.counts[0], solid: g.world.isSolid(cell[0], cell[1], cell[2]), cell }; })()`);
  record('place: a plank was spent and landed', placement.solid && placement.planks === planks0 - 1, JSON.stringify(placement));

  // Bridge: lay a four-plank span into the void, walk it with real input, and stay above the void.
  const bridgeStart = await run(`(() => {
    const g = window.__game;
    for (let x = 35; x <= 39; x += 1) g.debugBlock(x, 26, 30, 6);
    g.player.pos = [34.5, 27, 30.5]; g.player.vel = [0, 0, 0]; g.player.grounded = true;
    g.player.yaw = Math.PI / 2; g.player.pitch = -0.1;
    return g.player.pos.slice();
  })()`);
  await holdKey('KeyW', 500, 1.1);
  const bridgeEnd = await run('window.__game.player.pos.slice()');
  record('bridge: walk across placed planks without falling',
    bridgeEnd[0] > bridgeStart[0] + 2 && bridgeEnd[1] > 25,
    `${bridgeStart[0].toFixed(1)} -> ${bridgeEnd[0].toFixed(1)} at y ${bridgeEnd[1].toFixed(1)}`);

  // Escape pauses, Escape resumes.
  await tap('Escape', 'Escape');
  record('pause: Escape opens pause', (await run('window.__game.mode')) === 'pause');
  await tap('Escape', 'Escape');
  record('pause: Escape resumes', (await run('window.__game.mode')) === 'play');

  // Collapse: force the clock and let the crumble run for a few seconds.
  await run("window.__game.crumble.timer = 0.05; window.__game.time = 2;");
  await advance(4.5);
  const crumble = await run('({ collapsed: window.__game.crumble.collapsed, integrity: window.__game.world.integrity() })');
  record('crumble: edge blocks collapse and integrity falls', crumble.collapsed > 0 && crumble.integrity < 100, JSON.stringify(crumble));

  // Win: stand at the beacon with three embers and press E.
  await run(`(() => { const g = window.__game; const b = g.world.beacon;
    g.embers = 3; g.player.pos = [b.x + 0.5, b.y - 2, b.z + 2.5]; g.player.vel = [0,0,0]; })()`);
  await tap('KeyE', 'e');
  await advance(0.1);
  record('win: E at the beacon wins', (await run('window.__game.mode')) === 'end'
    && (await run("!document.getElementById('screen-end').classList.contains('hidden')")));
  record('win: card says Beacon lit', (await run("document.getElementById('end-kicker').textContent")) === 'Beacon lit');

  // Restart resets the run.
  await run("document.getElementById('restart-btn').click()");
  await sleep(600);
  const again = await run('({ mode: window.__game.mode, integrity: Math.round(window.__game.world.integrity()), embers: window.__game.embers, planks: window.__game.counts[0] })');
  record('restart: fresh keep', again.mode === 'play' && again.integrity === 100 && again.embers === 0 && again.planks > 0, JSON.stringify(again));

  // Lose by falling into the void.
  await run('window.__game.player.pos[1] = 0.4;');
  await advance(0.1);
  record('lose: falling into the void ends the run', (await run('window.__game.mode')) === 'end'
    && (await run('window.__game.outcome && window.__game.outcome.reason')) === 'void');
  record('lose: card says you fell', (await run("document.getElementById('end-kicker').textContent")) === 'You fell');

  // Restart again to prove the loop closes.
  await run("document.getElementById('restart-btn').click()");
  await sleep(500);
  record('restart after loss: play again', (await run('window.__game.mode')) === 'play');

  record('no runtime faults during the run', errors.length === 0, errors.slice(0, 4).join(' | '));

  socket.close();
  browser.kill();
  const bad = checks.filter((r) => !r.ok).length;
  console.log(`\n${checks.length - bad}/${checks.length} checks passed`);
  process.exitCode = bad ? 1 : 0;
