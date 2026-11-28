// All of SKYFALL KEEP's art is drawn here, in code, one 32px tile at a time: teal turf, amber
// loam, slate stone, warm bridge planks, glowing embers and the beacon's cyan core. Nothing is
// loaded from disk or the network. The atlas is 8 tiles by 4 tiles; the cloud sprite is separate.

import { TILE } from './config.js';
import { hashSeed, makeRng } from './random.js';

const SIZE = 32;
const COLS = 8;
const ROWS = 4;
const UV_MEMO = new Map();

function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function speckle(ctx, ox, oy, rng, colors, count, maxSize = 2) {
  for (let i = 0; i < count; i += 1) {
    const x = ox + Math.floor(rng() * SIZE);
    const y = oy + Math.floor(rng() * SIZE);
    const w = 1 + Math.floor(rng() * maxSize);
    const h = 1 + Math.floor(rng() * maxSize);
    ctx.fillStyle = pick(rng, colors);
    ctx.fillRect(x, y, w, h);
  }
}

function base(ctx, ox, oy, color) {
  ctx.fillStyle = color;
  ctx.fillRect(ox, oy, SIZE, SIZE);
}

/** A one-pixel bevel gives every block a crisp seam at 512px without an outline shader. */
function bevel(ctx, ox, oy) {
  ctx.fillStyle = 'rgba(255, 246, 225, 0.10)';
  ctx.fillRect(ox, oy, SIZE, 1);
  ctx.fillRect(ox, oy, 1, SIZE);
  ctx.fillStyle = 'rgba(6, 14, 20, 0.18)';
  ctx.fillRect(ox, oy + SIZE - 1, SIZE, 1);
  ctx.fillRect(ox + SIZE - 1, oy, 1, SIZE);
}

function grassTop(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#33b39a');
  speckle(ctx, ox, oy, rng, ['#2a9c86', '#45cbb0', '#298f7d', '#5adcc1'], 120, 2);
  for (let i = 0; i < 14; i += 1) {
    ctx.fillStyle = '#1f7d6e';
    ctx.fillRect(ox + Math.floor(rng() * 32), oy + Math.floor(rng() * 32), 2, 1);
  }
}

function grassSide(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#b9814c');
  speckle(ctx, ox, oy, rng, ['#a06f3f', '#cf9560', '#8f6136'], 90, 2);
  for (let x = 0; x < SIZE; x += 1) {
    const lip = 5 + Math.floor(rng() * 5);
    ctx.fillStyle = x % 7 === 0 ? '#2a9c86' : '#35b39c';
    ctx.fillRect(ox + x, oy, 1, lip);
    ctx.fillStyle = '#1f7d6e';
    ctx.fillRect(ox + x, oy + lip - 1, 1, 1);
  }
  ctx.fillStyle = '#49c9ad';
  ctx.fillRect(ox, oy, SIZE, 1);
}

function dirt(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#bb8450');
  speckle(ctx, ox, oy, rng, ['#a7713f', '#cd9661', '#94653a', '#d9a771'], 150, 2);
  for (let i = 0; i < 8; i += 1) {
    const x = ox + Math.floor(rng() * 30);
    const y = oy + Math.floor(rng() * 30);
    ctx.fillStyle = '#7d5735';
    ctx.fillRect(x, y, 2, 2);
    ctx.fillStyle = '#d9a770';
    ctx.fillRect(x, y, 1, 1);
  }
}

function stone(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#728591');
  for (let i = 0; i < 9; i += 1) {
    const x = ox + Math.floor(rng() * 26);
    const y = oy + Math.floor(rng() * 26);
    ctx.fillStyle = pick(rng, ['#7f939f', '#667985', '#8a9da8']);
    ctx.fillRect(x, y, 4 + Math.floor(rng() * 5), 3 + Math.floor(rng() * 4));
  }
  speckle(ctx, ox, oy, rng, ['#5b6d78', '#93a5af', '#6b7d89'], 60, 2);
  ctx.fillStyle = '#4f606a';
  ctx.fillRect(ox + 4, oy + 20, 9, 1);
  ctx.fillRect(ox + 13, oy + 20, 1, 4);
}

function deep(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#475764');
  speckle(ctx, ox, oy, rng, ['#3a4853', '#556675', '#31404b', '#5d6f7c'], 120, 3);
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = '#38605f';
    ctx.fillRect(ox + Math.floor(rng() * 30), oy + Math.floor(rng() * 30), 2, 1);
  }
}

function moss(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#3f8d7d');
  for (let i = 0; i < 10; i += 1) {
    const x = ox + Math.floor(rng() * 27);
    const y = oy + Math.floor(rng() * 27);
    ctx.fillStyle = pick(rng, ['#2f7265', '#4aa48f', '#356f66']);
    ctx.fillRect(x, y, 4 + Math.floor(rng() * 4), 3 + Math.floor(rng() * 4));
  }
  speckle(ctx, ox, oy, rng, ['#59bda5', '#276456', '#6bcbb2'], 50, 2);
}

function plank(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#d6a568');
  for (let band = 0; band < 4; band += 1) {
    const y = oy + band * 8;
    ctx.fillStyle = band % 2 === 0 ? '#caa06a' : '#d9ab6f';
    ctx.fillRect(ox, y, SIZE, 8);
    ctx.fillStyle = '#a8773f';
    ctx.fillRect(ox, y + 7, SIZE, 1);
    ctx.fillStyle = '#b98a52';
    ctx.fillRect(ox, y + 1, SIZE, 1);
    ctx.fillStyle = '#8f6435';
    const seam = (band * 11 + 6) % 28;
    ctx.fillRect(ox + seam, y, 1, 7);
    ctx.fillStyle = '#6d4b2a';
    ctx.fillRect(ox + seam + 2, y + 3, 1, 1);
  }
  speckle(ctx, ox, oy, rng, ['#e2b67c', '#c08d52'], 26, 1);
}

function ember(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#c9752f');
  speckle(ctx, ox, oy, rng, ['#9d5725', '#e08a3a', '#b4642a'], 60, 3);
  ctx.strokeStyle = '#ffd98e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ox + 2, oy + 8);
  ctx.lineTo(ox + 12, oy + 14);
  ctx.lineTo(ox + 8, oy + 23);
  ctx.lineTo(ox + 19, oy + 29);
  ctx.moveTo(ox + 22, oy + 2);
  ctx.lineTo(ox + 17, oy + 12);
  ctx.lineTo(ox + 26, oy + 18);
  ctx.lineTo(ox + 23, oy + 30);
  ctx.stroke();
  const glow = ctx.createRadialGradient(ox + 16, oy + 16, 1, ox + 16, oy + 16, 12);
  glow.addColorStop(0, 'rgba(255, 245, 205, 0.95)');
  glow.addColorStop(0.5, 'rgba(255, 196, 100, 0.45)');
  glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(ox, oy, SIZE, SIZE);
}

function beacon(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#3fb5c9');
  speckle(ctx, ox, oy, rng, ['#2f93a8', '#5fd3e2', '#287f95'], 40, 3);
  const core = ctx.createRadialGradient(ox + 16, oy + 16, 1, ox + 16, oy + 16, 15);
  core.addColorStop(0, '#f2ffff');
  core.addColorStop(0.35, '#a9f7ff');
  core.addColorStop(1, 'rgba(90, 232, 250, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(ox, oy, SIZE, SIZE);
  ctx.strokeStyle = 'rgba(220, 255, 255, 0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox + 16, oy + 3);
  ctx.lineTo(ox + 22, oy + 16);
  ctx.lineTo(ox + 16, oy + 29);
  ctx.lineTo(ox + 10, oy + 16);
  ctx.closePath();
  ctx.stroke();
}

function bark(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#8a5a3b');
  for (let i = 0; i < 9; i += 1) {
    const x = ox + Math.floor(rng() * 30);
    ctx.fillStyle = pick(rng, ['#6f462c', '#a16b45', '#5a3823']);
    ctx.fillRect(x, oy, 2 + Math.floor(rng() * 2), SIZE);
  }
  speckle(ctx, ox, oy, rng, ['#b07a4f', '#4e2f1d'], 40, 2);
  ctx.fillStyle = '#4e2f1d';
  ctx.fillRect(ox + 12, oy + 12, 4, 3);
}

function leaf(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#2f9c85');
  for (let i = 0; i < 26; i += 1) {
    ctx.fillStyle = pick(rng, ['#237a6a', '#3fb499', '#1c655a', '#52c7a9']);
    ctx.fillRect(ox + Math.floor(rng() * 32), oy + Math.floor(rng() * 32), 2 + Math.floor(rng() * 3), 2 + Math.floor(rng() * 3));
  }
  for (let i = 0; i < 6; i += 1) {
    ctx.fillStyle = '#17534b';
    ctx.fillRect(ox + Math.floor(rng() * 30), oy + Math.floor(rng() * 30), 3, 2);
  }
}

function basalt(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#3e4a58');
  speckle(ctx, ox, oy, rng, ['#2b3540', '#55647a', '#323d49', '#66788c'], 130, 3);
  ctx.fillStyle = '#232c36';
  ctx.fillRect(ox + 6, oy + 6, 7, 1);
  ctx.fillRect(ox + 20, oy + 18, 6, 1);
}

function pale(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#b9c6c8');
  speckle(ctx, ox, oy, rng, ['#a5b4b7', '#cbd8d9', '#93a4a8'], 100, 2);
  ctx.fillStyle = '#8fa1a5';
  ctx.fillRect(ox + 10, oy + 10, 12, 1);
  ctx.fillRect(ox + 10, oy + 10, 1, 7);
}

function crack(ctx, ox, oy, rng) {
  // Transparent overlay: molten orange fractures that climb in from the edges.
  ctx.clearRect(ox, oy, SIZE, SIZE);
  const lines = [
    [[0, 6], [7, 9], [11, 15], [16, 16]],
    [[32, 9], [24, 12], [20, 17], [16, 16]],
    [[5, 32], [8, 24], [12, 19], [16, 16]],
    [[27, 32], [24, 25], [20, 20], [16, 16]],
    [[16, 0], [15, 7], [17, 11], [16, 16]],
  ];
  ctx.lineCap = 'round';
  for (const line of lines) {
    ctx.strokeStyle = 'rgba(196, 44, 8, 1)';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    line.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(ox + x, oy + y) : ctx.lineTo(ox + x, oy + y)));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 174, 86, 1)';
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 240, 195, 0.95)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  // A tight ember in the middle of the fracture, not a wash over the whole face.
  const glow = ctx.createRadialGradient(ox + 16, oy + 16, 0.5, ox + 16, oy + 16, 8);
  glow.addColorStop(0, 'rgba(255, 210, 140, 0.7)');
  glow.addColorStop(0.45, 'rgba(255, 116, 38, 0.4)');
  glow.addColorStop(1, 'rgba(255, 90, 30, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(ox, oy, SIZE, SIZE);
  speckle(ctx, ox, oy, rng, ['#ffcf8a', '#ff7a3d'], 8, 1);
}

function glowTile(ctx, ox, oy) {
  const g = ctx.createRadialGradient(ox + 16, oy + 16, 1, ox + 16, oy + 16, 16);
  g.addColorStop(0, 'rgba(255, 235, 190, 0.9)');
  g.addColorStop(1, 'rgba(255, 180, 90, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(ox, oy, SIZE, SIZE);
}

function pebble(ctx, ox, oy, rng) {
  base(ctx, ox, oy, '#7d8b91');
  speckle(ctx, ox, oy, rng, ['#69777d', '#93a1a6', '#586469'], 60, 2);
  for (let i = 0; i < 9; i += 1) {
    const x = ox + Math.floor(rng() * 28);
    const y = oy + Math.floor(rng() * 28);
    ctx.fillStyle = i % 2 ? '#a9b6b8' : '#5b676c';
    ctx.beginPath();
    ctx.ellipse(x, y, 2, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw one cloud puff field on its own transparent canvas. */
function cloudSprite() {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 80;
  const ctx = c.getContext('2d');
  const rng = makeRng(hashSeed('skyfall-clouds'));
  const puffs = [
    [42, 46, 30], [66, 38, 26], [88, 44, 28], [112, 46, 22], [58, 52, 24], [94, 54, 22],
  ];
  for (const [x, y, r] of puffs) {
    const g = ctx.createRadialGradient(x, y - 4, 2, x, y, r);
    g.addColorStop(0, 'rgba(255, 250, 240, 0.95)');
    g.addColorStop(0.55, 'rgba(255, 243, 226, 0.62)');
    g.addColorStop(1, 'rgba(255, 235, 214, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r - 8, r * 2, r * 2 + 8);
  }
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 120; i += 1) {
    ctx.fillStyle = `rgba(255, 250, 245, ${0.05 + rng() * 0.08})`;
    ctx.fillRect(rng() * 160, rng() * 70, 2, 2);
  }
  return c;
}

export function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = COLS * SIZE;
  canvas.height = ROWS * SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const drawers = {
    [TILE.GRASS_TOP]: grassTop,
    [TILE.GRASS_SIDE]: grassSide,
    [TILE.DIRT]: dirt,
    [TILE.STONE]: stone,
    [TILE.DEEP]: deep,
    [TILE.MOSS]: moss,
    [TILE.PLANK]: plank,
    [TILE.EMBER]: ember,
    [TILE.BEACON]: beacon,
    [TILE.BARK]: bark,
    [TILE.LEAF]: leaf,
    [TILE.BASALT]: basalt,
    [TILE.PALE]: pale,
    [TILE.CRACK]: crack,
    [TILE.GLOW]: glowTile,
    [TILE.PEBBLE]: pebble,
  };

  for (const [indexText, draw] of Object.entries(drawers)) {
    const index = Number(indexText);
    const ox = (index % COLS) * SIZE;
    const oy = Math.floor(index / COLS) * SIZE;
    const rng = makeRng(hashSeed(`skyfall-tile-${index}`));
    if (index === TILE.CRACK) {
      ctx.clearRect(ox, oy, SIZE, SIZE);
      crack(ctx, ox, oy, rng);
    } else if (index === TILE.GLOW) {
      glowTile(ctx, ox, oy);
    } else if (index === TILE.BEACON) {
      beacon(ctx, ox, oy, rng);
    } else {
      draw(ctx, ox, oy, rng);
      bevel(ctx, ox, oy);
    }
  }

  // A crisp 32px tile canvas per index, for the HUD's block icons and the held item.
  const tiles = [];
  for (let i = 0; i < COLS * ROWS; i += 1) {
    const t = document.createElement('canvas');
    t.width = SIZE;
    t.height = SIZE;
    const tc = t.getContext('2d');
    tc.imageSmoothingEnabled = false;
    tc.drawImage(canvas, (i % COLS) * SIZE, Math.floor(i / COLS) * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
    tiles.push(t);
  }

  return { canvas, tiles, cloud: cloudSprite(), size: SIZE, cols: COLS, rows: ROWS };
}

/** The UV rectangle of one atlas tile, with a tiny inset so nearest sampling cannot bleed. */
export function tileUv(index, cols = COLS, rows = ROWS) {
  // Meshing asks for the same handful of tiles thousands of times per rebuild; memoise them.
  const key = `${index}:${cols}:${rows}`;
  const cached = UV_MEMO.get(key);
  if (cached) return cached;
  const inset = 0.0015;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const u0 = col / cols + inset;
  const u1 = (col + 1) / cols - inset;
  const v0 = 1 - (row + 1) / rows + inset;
  const v1 = 1 - row / rows - inset;
  const uv = { u0, u1, v0, v1 };
  UV_MEMO.set(key, uv);
  return uv;
}
