// All of EMBERKEEP's art is painted here in code, one 32px tile at a time: teal turf, amber loam,
// slate, warm planks, glowing embers and the beacon's cyan core. Nothing comes from disk or the network.
// The atlas is eight tiles by four; the cloud owns a separate canvas, so the sky can drift a single
// sprite past the camera rather than a whole sheet.

import { TILE } from './config.js';
import { hashSeed, makeRng } from './random.js';

const TILE_PX = 32;
const COLUMNS = 8;
const ROWS = 4;
const UV_CACHE = new Map();

function choose(rand, palette) {
  return palette[Math.floor(rand() * palette.length) % palette.length];
}

function scatter(g, x0, y0, rand, palette, dots, maxSize = 2) {
  for (let i = 0; i < dots; i += 1) {
    const x = x0 + Math.floor(rand() * TILE_PX);
    const y = y0 + Math.floor(rand() * TILE_PX);
    const w = 1 + Math.floor(rand() * maxSize);
    const h = 1 + Math.floor(rand() * maxSize);
    g.fillStyle = choose(rand, palette);
    g.fillRect(x, y, w, h);
  }
}

function fill(g, x0, y0, colour) {
  g.fillStyle = colour;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
}

/** A one-pixel bevel gives each block a crisp seam at 512px without needing an outline shader. */
function bevelEdge(g, x0, y0) {
  g.fillStyle = 'rgba(255, 246, 225, 0.10)';
  g.fillRect(x0, y0, TILE_PX, 1);
  g.fillRect(x0, y0, 1, TILE_PX);
  g.fillStyle = 'rgba(6, 14, 20, 0.18)';
  g.fillRect(x0, y0 + TILE_PX - 1, TILE_PX, 1);
  g.fillRect(x0 + TILE_PX - 1, y0, 1, TILE_PX);
}

function paintGrassTop(g, x0, y0, rand) {
  fill(g, x0, y0, '#33b39a');
  // Broad clumps first, then a lighter salt-and-pepper. At 512px the turf has to read as turf rather
  // than as television static.
  for (let i = 0; i < 10; i += 1) {
    g.fillStyle = choose(rand, ['#2f9e88', '#3bbda4', '#2c9481']);
    g.fillRect(x0 + Math.floor(rand() * 29), y0 + Math.floor(rand() * 29), 3 + Math.floor(rand() * 3), 2 + Math.floor(rand() * 3));
  }
  scatter(g, x0, y0, rand, ['#2a9c86', '#45cbb0', '#298f7d', '#5adcc1'], 96, 2);
  for (let i = 0; i < 14; i += 1) {
    g.fillStyle = '#1f7d6e';
    g.fillRect(x0 + Math.floor(rand() * 32), y0 + Math.floor(rand() * 32), 2, 1);
  }
}

function paintGrassSide(g, x0, y0, rand) {
  fill(g, x0, y0, '#b9814c');
  scatter(g, x0, y0, rand, ['#a06f3f', '#cf9560', '#8f6136'], 90, 2);
  // A ragged turf lip hangs over the loam one column at a time, with a dark line beneath it.
  for (let x = 0; x < TILE_PX; x += 1) {
    const lip = 5 + Math.floor(rand() * 5);
    g.fillStyle = x % 7 === 0 ? '#2a9c86' : '#35b39c';
    g.fillRect(x0 + x, y0, 1, lip);
    g.fillStyle = '#1f7d6e';
    g.fillRect(x0 + x, y0 + lip - 1, 1, 1);
  }
  g.fillStyle = '#49c9ad';
  g.fillRect(x0, y0, TILE_PX, 1);
}

function paintDirt(g, x0, y0, rand) {
  fill(g, x0, y0, '#bb8450');
  scatter(g, x0, y0, rand, ['#a7713f', '#cd9661', '#94653a', '#d9a771'], 150, 2);
  for (let i = 0; i < 8; i += 1) {
    const x = x0 + Math.floor(rand() * 30);
    const y = y0 + Math.floor(rand() * 30);
    g.fillStyle = '#7d5735';
    g.fillRect(x, y, 2, 2);
    g.fillStyle = '#d9a770';
    g.fillRect(x, y, 1, 1);
  }
}

function paintStone(g, x0, y0, rand) {
  fill(g, x0, y0, '#728591');
  for (let i = 0; i < 9; i += 1) {
    const x = x0 + Math.floor(rand() * 26);
    const y = y0 + Math.floor(rand() * 26);
    g.fillStyle = choose(rand, ['#7f939f', '#667985', '#8a9da8']);
    g.fillRect(x, y, 4 + Math.floor(rand() * 5), 3 + Math.floor(rand() * 4));
  }
  scatter(g, x0, y0, rand, ['#5b6d78', '#93a5af', '#6b7d89'], 60, 2);
  // A single crack, with a right-angled branch.
  g.fillStyle = '#4f606a';
  g.fillRect(x0 + 4, y0 + 20, 9, 1);
  g.fillRect(x0 + 13, y0 + 20, 1, 4);
}

function paintDeep(g, x0, y0, rand) {
  fill(g, x0, y0, '#475764');
  scatter(g, x0, y0, rand, ['#3a4853', '#556675', '#31404b', '#5d6f7c'], 120, 3);
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle = '#38605f';
    g.fillRect(x0 + Math.floor(rand() * 30), y0 + Math.floor(rand() * 30), 2, 1);
  }
}

function paintMoss(g, x0, y0, rand) {
  fill(g, x0, y0, '#3f8d7d');
  for (let i = 0; i < 10; i += 1) {
    const x = x0 + Math.floor(rand() * 27);
    const y = y0 + Math.floor(rand() * 27);
    g.fillStyle = choose(rand, ['#2f7265', '#4aa48f', '#356f66']);
    g.fillRect(x, y, 4 + Math.floor(rand() * 4), 3 + Math.floor(rand() * 4));
  }
  scatter(g, x0, y0, rand, ['#59bda5', '#276456', '#6bcbb2'], 50, 2);
}

function paintPlank(g, x0, y0, rand) {
  fill(g, x0, y0, '#d6a568');
  // Four boards, alternating in tone, each with a dark joint under it, a highlight above and a nail.
  for (let board = 0; board < 4; board += 1) {
    const y = y0 + board * 8;
    g.fillStyle = board % 2 === 0 ? '#caa06a' : '#d9ab6f';
    g.fillRect(x0, y, TILE_PX, 8);
    g.fillStyle = '#a8773f';
    g.fillRect(x0, y + 7, TILE_PX, 1);
    g.fillStyle = '#b98a52';
    g.fillRect(x0, y + 1, TILE_PX, 1);
    g.fillStyle = '#8f6435';
    const joint = (board * 11 + 6) % 28;
    g.fillRect(x0 + joint, y, 1, 7);
    g.fillStyle = '#6d4b2a';
    g.fillRect(x0 + joint + 2, y + 3, 1, 1);
  }
  scatter(g, x0, y0, rand, ['#e2b67c', '#c08d52'], 26, 1);
}

function paintEmber(g, x0, y0, rand) {
  fill(g, x0, y0, '#c9752f');
  scatter(g, x0, y0, rand, ['#9d5725', '#e08a3a', '#b4642a'], 60, 3);
  // Two molten fractures run down the face, each stroked three times so it glows from within.
  g.strokeStyle = '#ffd98e';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x0 + 2, y0 + 8);
  g.lineTo(x0 + 12, y0 + 14);
  g.lineTo(x0 + 8, y0 + 23);
  g.lineTo(x0 + 19, y0 + 29);
  g.moveTo(x0 + 22, y0 + 2);
  g.lineTo(x0 + 17, y0 + 12);
  g.lineTo(x0 + 26, y0 + 18);
  g.lineTo(x0 + 23, y0 + 30);
  g.stroke();
  const halo = g.createRadialGradient(x0 + 16, y0 + 16, 1, x0 + 16, y0 + 16, 12);
  halo.addColorStop(0, 'rgba(255, 245, 205, 0.95)');
  halo.addColorStop(0.5, 'rgba(255, 196, 100, 0.45)');
  halo.addColorStop(1, 'rgba(255, 170, 60, 0)');
  g.fillStyle = halo;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
}

function paintBeacon(g, x0, y0, rand) {
  fill(g, x0, y0, '#3fb5c9');
  scatter(g, x0, y0, rand, ['#2f93a8', '#5fd3e2', '#287f95'], 40, 3);
  const core = g.createRadialGradient(x0 + 16, y0 + 16, 1, x0 + 16, y0 + 16, 15);
  core.addColorStop(0, '#f2ffff');
  core.addColorStop(0.35, '#a9f7ff');
  core.addColorStop(1, 'rgba(90, 232, 250, 0)');
  g.fillStyle = core;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
  // A thin diamond outline: the core must read as a crystal, not as a light bulb.
  g.strokeStyle = 'rgba(220, 255, 255, 0.85)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x0 + 16, y0 + 3);
  g.lineTo(x0 + 22, y0 + 16);
  g.lineTo(x0 + 16, y0 + 29);
  g.lineTo(x0 + 10, y0 + 16);
  g.closePath();
  g.stroke();
}

function paintBark(g, x0, y0, rand) {
  fill(g, x0, y0, '#8a5a3b');
  for (let i = 0; i < 9; i += 1) {
    const x = x0 + Math.floor(rand() * 30);
    g.fillStyle = choose(rand, ['#6f462c', '#a16b45', '#5a3823']);
    g.fillRect(x, y0, 2 + Math.floor(rand() * 2), TILE_PX);
  }
  scatter(g, x0, y0, rand, ['#b07a4f', '#4e2f1d'], 40, 2);
  g.fillStyle = '#4e2f1d';
  g.fillRect(x0 + 12, y0 + 12, 4, 3);
}

function paintLeaf(g, x0, y0, rand) {
  fill(g, x0, y0, '#2f9c85');
  for (let i = 0; i < 26; i += 1) {
    g.fillStyle = choose(rand, ['#237a6a', '#3fb499', '#1c655a', '#52c7a9']);
    g.fillRect(x0 + Math.floor(rand() * 32), y0 + Math.floor(rand() * 32), 2 + Math.floor(rand() * 3), 2 + Math.floor(rand() * 3));
  }
  for (let i = 0; i < 6; i += 1) {
    g.fillStyle = '#17534b';
    g.fillRect(x0 + Math.floor(rand() * 30), y0 + Math.floor(rand() * 30), 3, 2);
  }
}

function paintBasalt(g, x0, y0, rand) {
  fill(g, x0, y0, '#3e4a58');
  scatter(g, x0, y0, rand, ['#2b3540', '#55647a', '#323d49', '#66788c'], 130, 3);
  g.fillStyle = '#232c36';
  g.fillRect(x0 + 6, y0 + 6, 7, 1);
  g.fillRect(x0 + 20, y0 + 18, 6, 1);
}

function paintPale(g, x0, y0, rand) {
  fill(g, x0, y0, '#b9c6c8');
  scatter(g, x0, y0, rand, ['#a5b4b7', '#cbd8d9', '#93a4a8'], 100, 2);
  g.fillStyle = '#8fa1a5';
  g.fillRect(x0 + 10, y0 + 10, 12, 1);
  g.fillRect(x0 + 10, y0 + 10, 1, 7);
}

function paintCrack(g, x0, y0, rand) {
  // A transparent overlay: molten orange fractures climbing in from the tile edges.
  g.clearRect(x0, y0, TILE_PX, TILE_PX);
  const veins = [
    [[0, 6], [7, 9], [11, 15], [16, 16]],
    [[32, 9], [24, 12], [20, 17], [16, 16]],
    [[5, 32], [8, 24], [12, 19], [16, 16]],
    [[27, 32], [24, 25], [20, 20], [16, 16]],
    [[16, 0], [15, 7], [17, 11], [16, 16]],
  ];
  g.lineCap = 'round';
  for (const vein of veins) {
    g.strokeStyle = 'rgba(196, 44, 8, 1)';
    g.lineWidth = 3.4;
    g.beginPath();
    vein.forEach(([x, y], i) => (i === 0 ? g.moveTo(x0 + x, y0 + y) : g.lineTo(x0 + x, y0 + y)));
    g.stroke();
    g.strokeStyle = 'rgba(255, 174, 86, 1)';
    g.lineWidth = 1.7;
    g.stroke();
    g.strokeStyle = 'rgba(255, 240, 195, 0.95)';
    g.lineWidth = 0.7;
    g.stroke();
  }
  // A tight ember at the fracture's centre rather than a wash across the whole face.
  const halo = g.createRadialGradient(x0 + 16, y0 + 16, 0.5, x0 + 16, y0 + 16, 8);
  halo.addColorStop(0, 'rgba(255, 210, 140, 0.7)');
  halo.addColorStop(0.45, 'rgba(255, 116, 38, 0.4)');
  halo.addColorStop(1, 'rgba(255, 90, 30, 0)');
  g.fillStyle = halo;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
  scatter(g, x0, y0, rand, ['#ffcf8a', '#ff7a3d'], 8, 1);
}

function paintGlow(g, x0, y0) {
  const halo = g.createRadialGradient(x0 + 16, y0 + 16, 1, x0 + 16, y0 + 16, 16);
  halo.addColorStop(0, 'rgba(255, 235, 190, 0.9)');
  halo.addColorStop(1, 'rgba(255, 180, 90, 0)');
  g.fillStyle = halo;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
}

function paintPebble(g, x0, y0, rand) {
  fill(g, x0, y0, '#7d8b91');
  scatter(g, x0, y0, rand, ['#69777d', '#93a1a6', '#586469'], 60, 2);
  for (let i = 0; i < 9; i += 1) {
    const x = x0 + Math.floor(rand() * 28);
    const y = y0 + Math.floor(rand() * 28);
    g.fillStyle = i % 2 ? '#a9b6b8' : '#5b676c';
    g.beginPath();
    g.ellipse(x, y, 2, 1.4, 0, 0, Math.PI * 2);
    g.fill();
  }
}

function paintPig(g, x0, y0, rand) {
  // A muted rose hide rather than nursery pink: it has to sit in the same dusk as the turf.
  fill(g, x0, y0, '#c78b82');
  scatter(g, x0, y0, rand, ['#b87c74', '#d5a096', '#bd837a'], 70, 2);
  for (let i = 0; i < 6; i += 1) {
    g.fillStyle = 'rgba(122, 75, 71, 0.35)';
    g.fillRect(x0 + Math.floor(rand() * 29), y0 + Math.floor(rand() * 29), 3, 1);
  }
}

function paintSnout(g, x0, y0, rand) {
  fill(g, x0, y0, '#b1766e');
  scatter(g, x0, y0, rand, ['#a06a63', '#c08b81'], 48, 2);
  g.fillStyle = '#6f423e';
  g.fillRect(x0 + 9, y0 + 12, 4, 6);
  g.fillRect(x0 + 19, y0 + 12, 4, 6);
  g.fillStyle = 'rgba(255, 220, 210, 0.28)';
  g.fillRect(x0 + 8, y0 + 10, 16, 1);
}

function paintPigEye(g, x0, y0) {
  fill(g, x0, y0, '#2b2124');
  g.fillStyle = '#fff4e2';
  g.fillRect(x0 + 12, y0 + 11, 2, 2);
  g.fillStyle = 'rgba(255, 255, 255, 0.35)';
  g.fillRect(x0 + 11, y0 + 18, 1, 1);
}

function paintLava(g, x0, y0, rand) {
  // Molten rock: dark crust plates over a hot core, so it reads as lava and not as orange stone.
  fill(g, x0, y0, '#a82c0c');
  scatter(g, x0, y0, rand, ['#cf3f10', '#8f2208', '#e85a16'], 96, 3);
  for (let i = 0; i < 7; i += 1) {
    g.fillStyle = 'rgba(110, 24, 8, 0.75)';
    const x = x0 + Math.floor(rand() * 28);
    const y = y0 + Math.floor(rand() * 28);
    g.fillRect(x, y, 2 + Math.floor(rand() * 4), 1 + Math.floor(rand() * 2));
  }
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle = 'rgba(255, 170, 70, 0.85)';
    g.fillRect(x0 + Math.floor(rand() * 30), y0 + Math.floor(rand() * 30), 2, 1);
  }
  const halo = g.createRadialGradient(x0 + 16, y0 + 16, 1, x0 + 16, y0 + 16, 16);
  halo.addColorStop(0, 'rgba(255, 140, 60, 0.35)');
  halo.addColorStop(1, 'rgba(220, 80, 20, 0)');
  g.fillStyle = halo;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
}

function paintGold(g, x0, y0, rand) {
  // Dark working rock studded with fat, bright nuggets. At 512px the seams have to jump out of a
  // torch-lit tunnel, so the metal is nearly white at its core and deep amber at the edge.
  fill(g, x0, y0, '#4a4038');
  scatter(g, x0, y0, rand, ['#3d342d', '#584b40', '#332b25'], 90, 3);
  g.fillStyle = 'rgba(206, 208, 210, 0.18)';
  for (let i = 0; i < 5; i += 1) {
    g.fillRect(x0 + Math.floor(rand() * 28), y0 + Math.floor(rand() * 28), 3, 2);
  }
  for (let i = 0; i < 7; i += 1) {
    const x = x0 + 4 + Math.floor(rand() * 21);
    const y = y0 + 4 + Math.floor(rand() * 21);
    const r = 2 + Math.floor(rand() * 3);
    g.fillStyle = '#8a6512';
    g.beginPath();
    g.ellipse(x + 1, y + 1, r + 1, r, 0.3, 0, Math.PI * 2);
    g.fill();
    // Saturated yellow through the middle, deliberately cooler than amber: torchlight warms
    // everything it touches, so the metal has to start a shade cooler to still read as gold.
    g.fillStyle = '#ffd92e';
    g.beginPath();
    g.ellipse(x, y, r, r - 0.6, 0.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fffbe0';
    g.fillRect(x - 1, y - 2, 2, 2);
  }
}

function paintTorch(g, x0, y0, rand) {
  // A short torch cube seen from any side: a hot flame above a dark iron collar.
  fill(g, x0, y0, '#3a2a1c');
  scatter(g, x0, y0, rand, ['#2c2014', '#4b3623'], 40, 2);
  const flame = g.createRadialGradient(x0 + 16, y0 + 13, 1, x0 + 16, y0 + 15, 15);
  flame.addColorStop(0, '#fffbe6');
  flame.addColorStop(0.28, '#ffe07a');
  flame.addColorStop(0.6, '#ff9a2c');
  flame.addColorStop(1, 'rgba(214, 72, 12, 0)');
  g.fillStyle = flame;
  g.beginPath();
  g.ellipse(x0 + 16, y0 + 13, 11, 13, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e2d3bd';
  g.fillRect(x0 + 13, y0 + 22, 6, 2);
}

function paintFire(g, x0, y0, rand) {
  // Flame, not lava: vertical tongues of hot colour rising from a small hot root.
  fill(g, x0, y0, '#e2430c');
  for (let i = 0; i < 7; i += 1) {
    const x = x0 + 2 + Math.floor(rand() * 28);
    const h = 9 + Math.floor(rand() * 20);
    g.fillStyle = choose(rand, ['#ff7a1e', '#ffa63a', '#d33a08']);
    g.beginPath();
    g.moveTo(x, y0 + 32);
    g.quadraticCurveTo(x - 4, y0 + 32 - h * 0.6, x + 1, y0 + 32 - h);
    g.quadraticCurveTo(x + 5, y0 + 32 - h * 0.5, x + 4, y0 + 32);
    g.closePath();
    g.fill();
  }
  // A small hot root at the base, not a wash over the tile: a big core turns a flame cube into a
  // glowing blob and the fire stops reading as fire.
  const core = g.createRadialGradient(x0 + 16, y0 + 27, 1, x0 + 16, y0 + 27, 9);
  core.addColorStop(0, 'rgba(255, 249, 220, 0.75)');
  core.addColorStop(0.5, 'rgba(255, 196, 84, 0.35)');
  core.addColorStop(1, 'rgba(255, 120, 30, 0)');
  g.fillStyle = core;
  g.fillRect(x0, y0, TILE_PX, TILE_PX);
  // Cooler, darker tips at the top corners, so a stack of cubes reads as licking tongues.
  g.fillStyle = 'rgba(120, 24, 4, 0.35)';
  g.fillRect(x0, y0, TILE_PX, 5);
}

function paintSkin(g, x0, y0, rand) {
  // The same warm tan as the held hand, with soot and a scorch climbing from the collar.
  fill(g, x0, y0, '#c08a63');
  scatter(g, x0, y0, rand, ['#b47e58', '#cb9871', '#a9724e'], 70, 2);
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle = 'rgba(46, 26, 16, 0.35)';
    g.fillRect(x0 + Math.floor(rand() * 28), y0 + 20 + Math.floor(rand() * 10), 3 + Math.floor(rand() * 4), 2);
  }
}

function paintFace(g, x0, y0, rand) {
  // A miner's face: soot to the brow and eyes wide. At 512px in a dark tunnel this is what turns a
  // warm brown box into a man.
  fill(g, x0, y0, '#c08a63');
  scatter(g, x0, y0, rand, ['#b47e58', '#cb9871'], 40, 2);
  g.fillStyle = 'rgba(38, 24, 16, 0.72)';
  g.fillRect(x0, y0 + 20, TILE_PX, 12);
  g.fillStyle = 'rgba(24, 16, 12, 0.5)';
  g.fillRect(x0 + 2, y0 + 24, 10, 5);
  g.fillRect(x0 + 21, y0 + 25, 8, 4);
  // Brows, eyes and a set mouth: the three marks that read at any size.
  g.fillStyle = '#2b1a10';
  g.fillRect(x0 + 6, y0 + 12, 7, 2);
  g.fillRect(x0 + 19, y0 + 12, 7, 2);
  g.fillStyle = '#fff6e6';
  g.fillRect(x0 + 7, y0 + 15, 5, 4);
  g.fillRect(x0 + 20, y0 + 15, 5, 4);
  g.fillStyle = '#14100c';
  g.fillRect(x0 + 9, y0 + 16, 2, 3);
  g.fillRect(x0 + 22, y0 + 16, 2, 3);
  g.fillStyle = '#5d3326';
  g.fillRect(x0 + 12, y0 + 27, 9, 2);
  // Heat on the cheeks.
  g.fillStyle = 'rgba(255, 140, 60, 0.28)';
  g.fillRect(x0 + 3, y0 + 19, 6, 3);
  g.fillRect(x0 + 23, y0 + 19, 6, 3);
}

function paintTunic(g, x0, y0, rand) {
  // Work leather over a wool shirt, dark enough that the flames read against the body, not over it.
  fill(g, x0, y0, '#4a3a2c');
  scatter(g, x0, y0, rand, ['#3d2f23', '#564333', '#33271d'], 80, 3);
  g.fillStyle = '#2a2018';
  g.fillRect(x0, y0 + 12, TILE_PX, 2);
  g.fillStyle = '#6d5741';
  for (let i = 0; i < 5; i += 1) g.fillRect(x0 + 3 + i * 6, y0 + 14, 2, 1);
  g.fillStyle = 'rgba(255, 150, 60, 0.18)';
  g.fillRect(x0, y0 + 24, TILE_PX, TILE_PX - 24);
}

function paintZombieSkin(g, x0, y0, rand) {
  fill(g, x0, y0, '#887443');
  scatter(g, x0, y0, rand, ['#665333', '#9d8d57', '#58613a', '#756137'], 80, 2);
  for (let i = 0; i < 4; i += 1) {
    g.fillStyle = 'rgba(30, 40, 16, 0.35)';
    g.fillRect(x0 + Math.floor(rand() * 28), y0 + Math.floor(rand() * 28), 3, 2);
  }
}

function paintZombieShirt(g, x0, y0, rand) {
  fill(g, x0, y0, '#3f7a7a');
  scatter(g, x0, y0, rand, ['#356a6a', '#4a8a8a', '#2f5e5e'], 70, 3);
  g.fillStyle = 'rgba(16, 30, 32, 0.3)';
  for (let i = 0; i < 6; i += 1) g.fillRect(x0 + Math.floor(rand() * 28), y0 + Math.floor(rand() * 28), 4, 1);
}

function paintZombiePants(g, x0, y0, rand) {
  fill(g, x0, y0, '#2a3a5a');
  scatter(g, x0, y0, rand, ['#22304d', '#34466a', '#1c2640'], 70, 2);
}

function paintWindow(g, x0, y0) {
  fill(g, x0, y0, '#8a5a2b');
  g.fillStyle = '#e6ad63';
  g.fillRect(x0 + 2, y0 + 2, 28, 28);
  const halo = g.createRadialGradient(x0 + 16, y0 + 15, 1, x0 + 16, y0 + 15, 16);
  halo.addColorStop(0, 'rgba(255, 244, 202, 0.95)');
  halo.addColorStop(0.6, 'rgba(255, 208, 128, 0.35)');
  halo.addColorStop(1, 'rgba(255, 190, 100, 0)');
  g.fillStyle = halo;
  g.fillRect(x0 + 2, y0 + 2, 28, 28);
  // Muntins: one upright, one crossbar.
  g.fillStyle = '#7a4d25';
  g.fillRect(x0 + 14, y0 + 2, 3, 28);
  g.fillRect(x0 + 2, y0 + 14, 28, 3);
  g.fillStyle = 'rgba(255, 250, 225, 0.5)';
  g.fillRect(x0 + 5, y0 + 5, 7, 2);
}

/** One cloud puff field on a canvas of its own, transparent everywhere else. */
function cloudSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 80;
  const g = canvas.getContext('2d');
  const rand = makeRng(hashSeed('skyfall-clouds'));
  const puffs = [
    [42, 46, 30], [66, 38, 26], [88, 44, 28], [112, 46, 22], [58, 52, 24], [94, 54, 22],
  ];
  for (const [x, y, r] of puffs) {
    const halo = g.createRadialGradient(x, y - 4, 2, x, y, r);
    halo.addColorStop(0, 'rgba(255, 250, 240, 0.95)');
    halo.addColorStop(0.55, 'rgba(255, 243, 226, 0.62)');
    halo.addColorStop(1, 'rgba(255, 235, 214, 0)');
    g.fillStyle = halo;
    g.fillRect(x - r, y - r - 8, r * 2, r * 2 + 8);
  }
  // A little grain, clipped inside the puffs, so the cloud is not a flat gradient.
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 120; i += 1) {
    g.fillStyle = `rgba(255, 250, 245, ${0.05 + rand() * 0.08})`;
    g.fillRect(rand() * 160, rand() * 70, 2, 2);
  }
  return canvas;
}

export function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * TILE_PX;
  canvas.height = ROWS * TILE_PX;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;

  // In ascending tile order, the same order the atlas has always been painted in.
  const painters = [
    [TILE.GRASS_TOP, paintGrassTop],
    [TILE.GRASS_SIDE, paintGrassSide],
    [TILE.DIRT, paintDirt],
    [TILE.STONE, paintStone],
    [TILE.DEEP, paintDeep],
    [TILE.MOSS, paintMoss],
    [TILE.PLANK, paintPlank],
    [TILE.EMBER, paintEmber],
    [TILE.BEACON, paintBeacon],
    [TILE.BARK, paintBark],
    [TILE.LEAF, paintLeaf],
    [TILE.BASALT, paintBasalt],
    [TILE.PALE, paintPale],
    [TILE.CRACK, paintCrack],
    [TILE.GLOW, paintGlow],
    [TILE.PEBBLE, paintPebble],
    [TILE.PIG, paintPig],
    [TILE.PIG_SNOUT, paintSnout],
    [TILE.PIG_EYE, paintPigEye],
    [TILE.WINDOW, paintWindow],
    [TILE.LAVA, paintLava],
    [TILE.GOLD, paintGold],
    [TILE.TORCH, paintTorch],
    [TILE.FIRE, paintFire],
    [TILE.SKIN, paintSkin],
    [TILE.TUNIC, paintTunic],
    [TILE.FACE, paintFace],
    [TILE.ZOMBIE_SKIN, paintZombieSkin],
    [TILE.ZOMBIE_SHIRT, paintZombieShirt],
    [TILE.ZOMBIE_PANTS, paintZombiePants],
    [TILE.ZOMBIE_EYE, (g, x, y) => {
      fill(g, x, y, '#ff5a24');
      g.fillStyle = '#fff336'; g.fillRect(x + 3, y + 3, 26, 26);
      g.fillStyle = '#fff8c7'; g.fillRect(x + 6, y + 6, 20, 15);
    }],
    [TILE.ZOMBIE_MOUTH, (g, x, y) => fill(g, x, y, '#250e15')],
  ];

  for (const [index, paint] of painters) {
    const x0 = (index % COLUMNS) * TILE_PX;
    const y0 = Math.floor(index / COLUMNS) * TILE_PX;
    const rand = makeRng(hashSeed(`skyfall-tile-${index}`));
    // The overlay and glow tiles own their transparency, and the beacon core is never bevelled: a
    // bevel there would draw a seam straight across the crystal.
    if (index === TILE.CRACK) {
      g.clearRect(x0, y0, TILE_PX, TILE_PX);
      paintCrack(g, x0, y0, rand);
    } else if (index === TILE.GLOW) {
      paintGlow(g, x0, y0);
    } else if (index === TILE.BEACON) {
      paintBeacon(g, x0, y0, rand);
    } else {
      paint(g, x0, y0, rand);
      bevelEdge(g, x0, y0);
    }
  }

  // A crisp 32px canvas per index, for the HUD's block icons and the held item.
  const tiles = [];
  for (let i = 0; i < COLUMNS * ROWS; i += 1) {
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = TILE_PX;
    tileCanvas.height = TILE_PX;
    const tg = tileCanvas.getContext('2d');
    tg.imageSmoothingEnabled = false;
    tg.drawImage(canvas, (i % COLUMNS) * TILE_PX, Math.floor(i / COLUMNS) * TILE_PX, TILE_PX, TILE_PX, 0, 0, TILE_PX, TILE_PX);
    tiles.push(tileCanvas);
  }

  return { canvas, tiles, cloud: cloudSprite(), size: TILE_PX, cols: COLUMNS, rows: ROWS };
}

/** The UV rectangle of one atlas tile, inset a hair so nearest sampling cannot bleed. */
export function tileUv(index, cols = COLUMNS, rows = ROWS) {
  // Meshing asks for the same handful of tiles thousands of times per rebuild, so memoise.
  const key = `${index}:${cols}:${rows}`;
  const cached = UV_CACHE.get(key);
  if (cached) return cached;
  const inset = 0.0015;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const u0 = col / cols + inset;
  const u1 = (col + 1) / cols - inset;
  const v0 = 1 - (row + 1) / rows + inset;
  const v1 = 1 - row / rows - inset;
  const uv = { u0, u1, v0, v1 };
  UV_CACHE.set(key, uv);
  return uv;
}
