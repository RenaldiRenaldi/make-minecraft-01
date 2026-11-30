// Entry point: build the atlas, the WebGL renderer, the HUD, input, audio and the run, then hand the
// clock to requestAnimationFrame. ?seed= picks the keep and ?shot= poses one of the four captures,
// flagging the page once that frame is complete.

import { createAtlas } from './textures.js';
import { parseSeed } from './random.js';
import { Renderer } from './renderer.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { Game } from './game.js';
import { stageShot } from './shots.js';

const query = new URLSearchParams(location.search);
const seed = parseSeed(query.get('seed'));
const shot = query.get('shot');

const canvas = document.getElementById('scene');

/** Put a plain message over the page when the game cannot start at all. */
function showFailure(message) {
  const panel = document.createElement('div');
  panel.className = 'noscript';
  panel.textContent = message;
  document.body.append(panel);
}

let game = null;
try {
  const atlas = createAtlas();
  const renderer = new Renderer(canvas, atlas);
  const hud = new Hud(atlas);
  const input = new Input(canvas);
  const sfx = new Sfx();
  game = new Game({ canvas, renderer, hud, input, sfx, seed });

  // Exposed for the capture tool and the scripted playtest.
  window.__game = game;
  window.__atlas = atlas;
  window.__renderer = renderer;

  // A lost GL context should say so, not freeze on the last sky it managed to draw.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    showFailure('The graphics context was lost. Reload the page to rebuild the keep.');
  });
} catch (error) {
  console.error(error);
  showFailure(`EMBERKEEP could not start: ${error.message}`);
}

if (game) {
  let previous = performance.now();
  let drawn = 0;

  const frame = (now) => {
    // Clamp the step, so a tab woken from a pause cannot teleport the player through the island.
    const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
    previous = now;

    // A hidden tab keeps firing animation frames; skipping them saves the GPU — except during a
    // staged capture, whose readiness handshake needs real frames to run.
    if (!shot && document.hidden) {
      requestAnimationFrame(frame);
      return;
    }

    game.update(dt);
    game.render();
    drawn += 1;
    if (drawn === 2) window.__ready = true;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (shot) {
    // Pose after the first real frame, once the initial chunk uploads have finished.
    requestAnimationFrame(() => {
      stageShot(game, shot)
        .then(() => {
          drawn = Math.max(drawn, 8);
          window.__shotReady = true;
        })
        .catch((error) => {
          console.error(error);
          window.__shotError = String(error && error.message ? error.message : error);
        });
    });
  }

  window.addEventListener('resize', () => {
    // The title poster covers the canvas, so its own layout pass can resize later.
    if (game.mode === 'title') return;
    game.renderer.resize(window.innerWidth, window.innerHeight);
  });
}
