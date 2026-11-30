  // Live playtest over the DevTools Protocol: genuine key presses and mouse buttons, then assertions
  // against the running game state. Covers boot, move, jump, mine, place, pause/resume, collapse, win,
  // lose and restart. Serve the game first, then run: node tools/playtest.mjs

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
    const { result, exceptionDetails } = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  // Software WebGL manages only a handful of frames per second in headless Chromium. Input still
  // arrives as real key and mouse events; we then step the very update() the render loop calls, so
  // time-dependent behaviour (mining, collapse, win) can be asserted without waiting minutes.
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

  // Wipe whatever record an earlier local run left behind, so the persistence check starts clean.
  await run(`localStorage.removeItem('skyfall-keep-best-score'); window.__game.bestScore = null;`);

  record('boot: title screen visible', await run("!document.getElementById('screen-title').classList.contains('hidden')"));
  record('boot: no page faults', errors.length === 0, errors.join(' | '));

  // Page-side aiming helper, so every look direction is deterministic.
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
  // comes back the second jump is already spent and gravity has taken over. Step the same handler
  // path (queued action -> handleActions -> player.update) in a single call instead, which keeps the
  // assertion exact: one jump left after the first Space, none after the second, and still rising.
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

  // Hold the left button through a complete break to take out the turf straight ahead.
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

  // Fill the hole that was just made, from a safe distance away.
  // Stand beside the hole rather than on the house's corner post three blocks south: that older spot
  // was inside a wall, so the pickaxe aimed at the block the eye already occupied and no plank could
  // be spent. One block east keeps the hole in clear sight while the player stays on turf.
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

  // Bridge: drop a four-plank span out over the void, cross it with real input, and stay up.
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

  // Escape pauses, and Escape again resumes.
  await tap('Escape', 'Escape');
  record('pause: Escape opens pause', (await run('window.__game.mode')) === 'pause');
  await tap('Escape', 'Escape');
  record('pause: Escape resumes', (await run('window.__game.mode')) === 'play');

  // Collapse: push the timer forward and let the crumble advance for a few seconds.
  await run("window.__game.crumble.timer = 0.05; window.__game.time = 2;");
  await advance(4.5);
  const crumble = await run('({ collapsed: window.__game.crumble.collapsed, integrity: window.__game.world.integrity() })');
  record('crumble: edge blocks collapse and integrity falls', crumble.collapsed > 0 && crumble.integrity < 100, JSON.stringify(crumble));

  // Win: stand at the beacon with all five embers and press E.
  await run(`(() => { const g = window.__game; const b = g.world.beacon;
    for (const site of g.emberSites) g.breakBlock({ ...site, id: ${7} });
    g.syncHud();
    g.player.pos = [b.x + 0.5, b.y - 2, b.z + 2.5]; g.player.vel = [0,0,0]; })()`);
  const charged = await run(`(() => ({ embers: window.__game.embers,
    sitesTaken: window.__game.emberSites.every((site) => site.taken),
    label: document.getElementById('ember-count').textContent,
    lit: [...document.querySelectorAll('[data-ember]')].filter((pip) => pip.classList.contains('lit')).length }))()`);
  record('collect: all five middle-isle embers fill the HUD', charged.embers === 5 && charged.sitesTaken
    && charged.label === 'Embers 5/5' && charged.lit === 5, JSON.stringify(charged));
  await tap('KeyE', 'e');
  await advance(0.1);
  record('win: E at the beacon wins', (await run('window.__game.mode')) === 'end'
    && (await run("!document.getElementById('screen-end').classList.contains('hidden')")));
  record('win: card says Beacon lit', (await run("document.getElementById('end-kicker').textContent")) === 'Beacon lit');
  record('win: card records all five embers', (await run("document.getElementById('end-embers').textContent")) === '5/5');
  const winAwards = await run(`(() => {
    const g = window.__game;
    const rows = [...document.querySelectorAll('#score-breakdown .score-line')];
    const points = rows.map(row => Number(row.querySelector('.score-line__points').textContent.replaceAll(',', '')));
    const total = Number(document.getElementById('total-score').textContent.replaceAll(',', ''));
    return { title: document.getElementById('earned-title').textContent,
      subtitle: document.getElementById('earned-subtitle').textContent,
      visible: !document.getElementById('win-awards').hidden,
      rows: rows.length, total, sum: points.reduce((a, b) => a + b, 0),
      integrityPoints: points[1], integrity: Math.round(g.world.integrity()),
      best: document.getElementById('score-record').textContent,
      stored: Number(localStorage.getItem('skyfall-keep-best-score')),
      gameBest: g.bestScore };
  })()`);
  record('win: earned title and subtitle are shown', winAwards.visible && winAwards.title.length > 0
    && winAwards.subtitle.length > 0, JSON.stringify(winAwards));
  record('win: six score parts add to the displayed total', winAwards.rows === 6
    && winAwards.total > 0 && winAwards.sum === winAwards.total, JSON.stringify(winAwards));
  record('win: integrity score reflects the damaged keep at finish', winAwards.integrity < 100
    && winAwards.integrityPoints === winAwards.integrity * 20, JSON.stringify(winAwards));
  record('score record: first win is saved and marked NEW BEST SCORE', winAwards.best.startsWith('NEW BEST SCORE')
    && winAwards.stored === winAwards.total && winAwards.gameBest === winAwards.total, JSON.stringify(winAwards));

  // Restart clears the win and hands back every heart and ember.
  await run("document.getElementById('restart-btn').click()");
  await sleep(600);
  const again = await run('({ mode: window.__game.mode, integrity: Math.round(window.__game.world.integrity()), embers: window.__game.embers, hearts: window.__game.hearts, planks: window.__game.counts[0] })');
  record('restart: fresh keep', again.mode === 'play' && again.integrity === 100 && again.embers === 0
    && again.hearts === 3 && again.planks > 0, JSON.stringify(again));

  // A slower, damaged win has to keep the first record; New World then has to alter the real layout.
  await run(`(() => { const g = window.__game; const b = g.world.beacon;
    g.embers = 5; g.hearts = 1; g.time = 179; g.shock(20);
    g.player.pos = [b.x + 0.5, b.y - 2, b.z + 2.5]; g.player.vel = [0, 0, 0]; g.tryBeacon(); })()`);
  const lowerRun = await run(`(() => ({ best: document.getElementById('score-record').textContent,
    score: Number(document.getElementById('total-score').textContent.replaceAll(',', '')),
    saved: Number(localStorage.getItem('skyfall-keep-best-score')) }))()`);
  record('score record: a lower-quality win does not replace the saved best', lowerRun.score < winAwards.total
    && lowerRun.saved === winAwards.total && lowerRun.best === `Best score · ${winAwards.total.toLocaleString('en-US')}`,
    JSON.stringify(lowerRun));
  record('title: a close-call victory earns Last Ember',
    await run("document.getElementById('earned-title').textContent === 'Last Ember'"));
  for (const [integrity, hearts, time, expected] of [
    [70, 2, 150, 'Beacon Warden'], [100, 3, 90, 'Crown of Coals'],
  ]) {
    await run(`(() => { const g = window.__game; g.begin();
      g.shock(${integrity}); g.embers = 5; g.hearts = ${hearts}; g.time = ${time};
      const b = g.world.beacon; g.player.pos = [b.x + 0.5, b.y - 2, b.z + 2.5];
      g.tryBeacon(); })()`);
    record(`title: performance tier earns ${expected}`,
      (await run("document.getElementById('earned-title').textContent")) === expected);
  }
  const recordBeforeReload = await run('window.__game.bestScore');
  await rpc('Page.reload');
  for (let i = 0; i < 100; i += 1) {
    if (await run('Boolean(window.__game)')) break;
    await sleep(150);
  }
  record('score record: best survives a full page reload',
    (await run('window.__game.bestScore')) === recordBeforeReload);
  await run('window.__game.begin()');
  const oldWorld = await run(`(() => { const g = window.__game;
    return { seed: g.seed, layout: g.world.crustCells.map(c => [c.x, c.y, c.z, g.world.get(c.x, c.y, c.z)].join(':')).join('|') };
  })()`);
  await run("document.getElementById('new-world-btn').click()");
  await sleep(600);
  const newWorld = await run(`(() => { const g = window.__game;
    return { mode: g.mode, seed: g.seed,
      layout: g.world.crustCells.map(c => [c.x, c.y, c.z, g.world.get(c.x, c.y, c.z)].join(':')).join('|'),
      integrity: Math.round(g.world.integrity()), embers: g.embers, hearts: g.hearts,
      supported: g.world.isSolid(Math.floor(g.player.pos[0]), Math.floor(g.player.pos[1] - 1), Math.floor(g.player.pos[2])) };
  })()`);
  await advance(0.25);
  record('New World: new seed and generated layout start a playable fresh run', newWorld.mode === 'play'
    && newWorld.seed !== oldWorld.seed && newWorld.layout !== oldWorld.layout
    && newWorld.integrity === 100 && newWorld.embers === 0 && newWorld.hearts === 3 && newWorld.supported
    && (await run('window.__game.time > 0')), JSON.stringify({ ...newWorld, layout: '[changed]' }));

  // Collapse is still an instant loss, and restart brings back a fresh keep.
  await run(`(() => { const g = window.__game;
    for (const cell of g.world.crustCells) g.world.set(cell.x, cell.y, cell.z, 0);
  })()`);
  await advance(1 / 60);
  record('lose: island collapse ends the run immediately', (await run('window.__game.mode')) === 'end'
    && (await run('window.__game.outcome && window.__game.outcome.reason')) === 'collapse');
  record('lose: victory awards are hidden', await run("getComputedStyle(document.getElementById('win-awards')).display === 'none'"));
  await run("document.getElementById('restart-btn').click()");
  await sleep(500);
  record('restart after collapse: play again', (await run('window.__game.mode')) === 'play');

  // Each of three void falls costs one heart; every respawn lands on support with brief grace.
  const fall = async () => run(`(() => {
    const g = window.__game;
    g.player.pos[1] = 0.4;
    g.player.vel = [0, 0, 0];
    g.update(1 / 60);
    return {
      mode: g.mode,
      hearts: g.hearts,
      grace: g.respawnGrace,
      supported: g.world.isSolid(Math.floor(g.player.pos[0]), Math.floor(g.player.pos[1] - 1), Math.floor(g.player.pos[2])),
      outcome: g.outcome && g.outcome.reason,
    };
  })()`);
  const firstFall = await fall();
  record('void fall 1: one heart lost and respawn on solid ground', firstFall.mode === 'play'
    && firstFall.hearts === 2 && firstFall.grace > 0 && firstFall.supported, JSON.stringify(firstFall));
  const protectedFall = await fall();
  record('respawn grace: immediate repeat fall cannot spend another heart', protectedFall.mode === 'play'
    && protectedFall.hearts === 2 && protectedFall.supported, JSON.stringify(protectedFall));
  const heartHud = await run(`(() => ({ count: document.getElementById('heart-count').textContent,
    empty: document.querySelectorAll('[data-heart].empty').length,
    label: document.getElementById('hearts').getAttribute('aria-label') }))()`);
  record('hearts HUD: lost life is visibly empty and announced', heartHud.count === '2/3'
    && heartHud.empty === 1 && heartHud.label === '2 of 3 hearts remaining', JSON.stringify(heartHud));
  await advance(2.1);
  const secondFall = await fall();
  record('void fall 2: second heart lost and respawn on solid ground', secondFall.mode === 'play'
    && secondFall.hearts === 1 && secondFall.grace > 0 && secondFall.supported, JSON.stringify(secondFall));
  await advance(2.1);
  const thirdFall = await fall();
  record('void fall 3: final heart ends the run', thirdFall.mode === 'end'
    && thirdFall.hearts === 0 && thirdFall.outcome === 'void'
    && (await run("document.getElementById('end-kicker').textContent")) === 'You fell', JSON.stringify(thirdFall));

  // Restart once more after the three-heart loss, closing the loop.
  await run("document.getElementById('restart-btn').click()");
  await sleep(500);
  record('restart after void loss: play again', await run('window.__game.mode === "play" && window.__game.hearts === 3'));

  // Push the real update path through the waves, moving only the player to safety.
  const gentle = await run(`(() => { const g = window.__game;
    return { wave: g.wave, count: g.zombies.length,
      distance: Math.min(...g.zombies.map(z => z.spawnDistance)),
      health: g.zombies[0]?.maxHealth, speed: g.zombies[0]?.speed };
  })()`);
  record('wave 1: lone slow enemy spawns at least seven blocks away', gentle.wave === 1
    && gentle.count === 1 && gentle.distance >= 7 && gentle.health === 2 && gentle.speed < 1, JSON.stringify(gentle));
  await run(`window.__game.player.pos = [34.5, 19, 30.5]; window.__game.player.vel = [0,0,0]; window.__game.hurtCooldown=200;`);
  await advance(40.2);
  const wave2 = await run(`(() => { const g = window.__game; g.render(); return {
    wave: g.wave, count: g.zombies.length, hud: document.getElementById('tactical-hud').dataset.wave,
    banner: document.getElementById('banner').textContent,
    distances: g.zombies.filter(z => z.age < 1).map(z => Math.hypot(z.x-g.player.pos[0], z.z-g.player.pos[2])) };
  })()`);
  record('live escalation: wave 2, more enemies, HUD number and new-wave banner', wave2.wave === 2
    && wave2.count === 2 && wave2.hud === '2' && wave2.banner.includes('Wave 2')
    && wave2.distances.every(d => d >= 6.9), JSON.stringify(wave2));
  await advance(40.2);
  const wave3 = await run(`(() => { const g = window.__game; return { wave:g.wave,
    count:g.zombies.length, tougher:g.zombies.some(z => z.maxHealth > 2 && z.speed > 0.65) }; })()`);
  record('live escalation: wave 3 adds tougher enemies with bounded population', wave3.wave === 3
    && wave3.count <= 6 && wave3.tougher, JSON.stringify(wave3));

  // Fight a wave enemy using real mouse input; its damage has to stay visible after one strike.
  await run(`(() => { const g = window.__game; const z = g.zombies.find(z => z.maxHealth > 2);
    g.zombies = [z]; z.x=32.5; z.z=30.5; z.y=19; z.age=4; z.stun=0;
    g.player.pos=[30.5,19,30.5]; g.player.vel=[0,0,0]; g.slot=8; g.attackCooldown=0;
    const eye=g.player.eye(); g.player.yaw=Math.PI/2;
    g.player.pitch=Math.atan2(z.y+1-eye[1],2); g.syncHud();
  })()`);
  await mouseClick('left', 'mousePressed');
  await advance(0.05);
  await mouseClick('left', 'mouseReleased');
  const struck = await run('({health:window.__game.zombies[0]?.health, max:window.__game.zombies[0]?.maxHealth})');
  record('combat: real sword input drops enemy health by two', struck.health === 1 && struck.max === 3, JSON.stringify(struck));
  await run(`(() => { const g=window.__game, z=g.zombies[0]; z.x=31.5; z.z=30.5;
    z.stun=0; z.windup=0; g.hearts=3; g.hurtCooldown=0; g.respawnGrace=0; g.recovery=0; })()`);
  await advance(1.1);
  const hurt = await run('window.__game.hearts');
  await advance(0.6);
  const protectedHit = await run('window.__game.hearts');
  record('combat fairness: a hit costs one heart, overlapping hits share grace', hurt === 2 && protectedHit === 2,
    JSON.stringify({hurt, protectedHit}));
  await run(`window.__game.zombies[0].health=0;`);
  await advance(12.1);
  const recovered = await run(`(() => { const g=window.__game; g.render(); return {
    hearts:g.hearts, hud:document.getElementById('heart-count').textContent,
    bars:document.getElementById('tactical-hud').getAttribute('aria-label') }; })()`);
  record('recovery: hearts and character bar return together after a safe rest', recovered.hearts === 3
    && recovered.hud === '3/3' && recovered.bars.includes('health 3 of 3'), JSON.stringify(recovered));

  record('no runtime faults during the run', errors.length === 0, errors.slice(0, 4).join(' | '));

  socket.close();
  browser.kill();
  const bad = checks.filter((r) => !r.ok).length;
  console.log(`\n${checks.length - bad}/${checks.length} checks passed`);
  process.exitCode = bad ? 1 : 0;
