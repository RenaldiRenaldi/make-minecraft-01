// Boot: build the atlas, the WebGL renderer, the HUD, input, sound and the game, then run one
// requestAnimationFrame loop. `?seed=` picks a keep, `?shot=` stages one of the four captures and
// sets window.__shotReady when the frame is finished.

import { createAtlas } from './textures.js';
import { parseSeed } from './random.js';
import { Renderer } from './renderer.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { Game } from './game.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(location.search);
// ?seed=7 picks the screenshot keep; ?seed=glasskeep hashes a shareable named world.
const seed = parseSeed(params.get('seed'));
const shot = params.get('shot');

const canvas = document.getElementById('scene');
const fail = (message) => {
  const node = document.createElement('div');
  node.className = 'noscript';
  node.textContent = message;
  document.body.append(node);
};

let game = null;
try {
  const atlas = createAtlas();
  const renderer = new Renderer(canvas, atlas);
  const hud = new Hud(atlas);
  const input = new Input(canvas);
  const sfx = new Sfx();
  game = new Game({ canvas, renderer, hud, input, sfx, seed });
  window.__game = game;
  window.__atlas = atlas;
  window.__renderer = renderer;

  // A lost GL context (driver reset, tab evicted) should say so instead of showing a frozen sky.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    fail('The graphics context was lost. Reload the page to rebuild the keep.');
  });
} catch (error) {
  console.error(error);
  fail(`SKYFALL KEEP could not start: ${error.message}`);
}

if (game) {
  let last = performance.now();
  let frames = 0;

  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    // A hidden tab still gets animation frames. Skipping them stops a backgrounded keep from
    // burning a GPU for a scene nobody is looking at — but never skip a staged capture, whose
    // readiness handshake depends on frames actually running.
    if (!shot && document.hidden) {
      requestAnimationFrame(loop);
      return;
    }
    game.update(dt);
    game.render();
    frames += 1;
    if (frames === 2) window.__ready = true;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  if (shot) {
    // Staging is deterministic and runs after the first real frame, so chunk uploads are done.
    requestAnimationFrame(() => {
      stageShot(game, shot)
        .then(() => {
          frames = Math.max(frames, 8);
          window.__shotReady = true;
        })
        .catch((error) => {
          console.error(error);
          window.__shotError = String(error && error.message ? error.message : error);
        });
    });
  }

  window.addEventListener('resize', () => {
    if (game.mode === 'title') return;
    game.renderer.resize(window.innerWidth, window.innerHeight);
  });
}
