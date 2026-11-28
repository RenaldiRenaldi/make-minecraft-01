// Zero-dependency screenshot tool: launches the bundled Playwright Chromium with remote debugging,
// drives it over the DevTools Protocol with Node's built-in WebSocket, and saves the four staged
// shots from game/screenshots query strings. Usage: node tools/capture.mjs [--only=start]

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = 9333;
const BASE = process.env.SKYFALL_URL ?? 'http://127.0.0.1:8080/';
const shots = JSON.parse(readFileSync(new URL('../shots.json', import.meta.url), 'utf8'));
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice(7) : null;
const evalArg = process.argv.find((a) => a.startsWith('--eval='));
const probe = evalArg ? evalArg.slice(7) : null;
const urlArg = process.argv.find((a) => a.startsWith('--url='));
const outArg = process.argv.find((a) => a.startsWith('--out='));

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) throw new Error('no Playwright Chromium found');
  const builds = readdirSync(cache)
    .filter((name) => name.startsWith('chromium-'))
    .sort()
    .reverse();
  for (const build of builds) {
    for (const leaf of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const candidate = join(cache, build, leaf);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('no Chromium executable found');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const chrome = findChrome();
  const proc = spawn(chrome, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    '--window-size=1280,720',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    `--remote-debugging-port=${PORT}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {
      // Chrome is still starting.
    }
    await sleep(150);
  }
  if (!target) throw new Error('Chromium did not expose a page target');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP socket failed'));
  });

  let nextId = 1;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const d = message.params.exceptionDetails;
      errors.push(d.exception?.description ?? d.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      errors.push(message.params.entry.text);
    }
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });

  mkdirSync(new URL('../screenshots', import.meta.url), { recursive: true });

  // One-off capture of any URL (title screen, pause card) for visual review.
  if (urlArg) {
    await send('Page.navigate', { url: urlArg.slice(6) });
    for (let i = 0; i < 100; i += 1) {
      await sleep(150);
      try {
        const r = await send('Runtime.evaluate', { expression: 'Boolean(window.__ready)', returnByValue: true });
        if (r.result.value) break;
      } catch { /* loading */ }
    }
    await sleep(600);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: true });
    const file = outArg ? outArg.slice(6) : '/tmp/skyfall-shot.jpg';
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`${file}: saved`);
    ws.close();
    proc.kill();
    return;
  }

  for (const shot of shots) {
    if (only && !shot.name.includes(only)) continue;
    errors.length = 0;
    await send('Page.navigate', { url: `${BASE}${shot.query}` });
    let ready = false;
    for (let i = 0; i < 120; i += 1) {
      await sleep(200);
      try {
        const result = await send('Runtime.evaluate', {
          expression: 'window.__shotReady ? "ready" : (window.__shotError || "")',
          returnByValue: true,
        });
        const value = result.result.value;
        if (value === 'ready') { ready = true; break; }
        if (value) throw new Error(`staging failed: ${value}`);
      } catch (error) {
        if (String(error.message).startsWith('staging failed')) throw error;
      }
    }
    if (!ready) throw new Error(`${shot.name}: timed out waiting for __shotReady`);
    if (probe) {
      const result = await send('Runtime.evaluate', { expression: probe, returnByValue: true, awaitPromise: true });
      console.log(JSON.stringify(result.result.value, null, 2));
      break;
    }
    await sleep(250);
    const { data } = await send('Page.captureScreenshot', {
      format: 'jpeg', quality: shot.quality ?? 90, fromSurface: true, captureBeyondViewport: false,
    });
    const file = new URL(`../screenshots/${shot.name}`, import.meta.url);
    const bytes = Buffer.from(data, 'base64');
    writeFileSync(file, bytes);
    // The entry's caps: 256 KiB each, and a real 1280x720 render rather than a scaled placeholder.
    if (bytes.length > 262144) console.warn(`  ${shot.name}: ${(bytes.length / 1024).toFixed(0)} KiB exceeds the 256 KiB cap`);
    console.log(`${shot.name}: saved (${(bytes.length / 1024).toFixed(0)} KiB)`);
    if (errors.length) console.log(`  page errors:\n   - ${errors.slice(0, 8).join('\n   - ')}`);
  }

  ws.close();
  proc.kill();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
