// Screenshot staging. Each entry poses the live run — real player, real HUD, real crumble warnings,
// real falling blocks — then freezes the clock so the capture is stable. `?shot=start` is the hero
// action frame, `play` a mining close-up, `build` the bridge to the beacon, `end` the win card.

import { ID, ISLES } from './config.js';
import { keyOf } from './world.js';

const aim = (player, target) => {
  const eye = player.eye();
  const dx = target[0] - eye[0];
  const dy = target[1] - eye[1];
  const dz = target[2] - eye[2];
  player.yaw = Math.atan2(dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
};

/** Crack the crust cells that are actually inside the camera frustum, so a shot never hides them. */
function warnVisible(game, count = 3, progress = 0.7, maxDist = 8, minDot = 0.72) {
  const eye = game.player.eye();
  const dir = game.player.lookDir();
  const picked = game.world.crustCells
    .filter((c) => game.world.get(c.x, c.y, c.z) !== ID.AIR)
    .map((cell) => {
      const dx = cell.x + 0.5 - eye[0];
      const dy = cell.y + 0.5 - eye[1];
      const dz = cell.z + 0.5 - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      const dot = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / (dist || 1);
      return { cell, dist, dot };
    })
    .filter((c) => c.dist > 1.4 && c.dist < maxDist && c.dot > minDot)
    .sort((a, b) => b.dot - a.dot)
    .slice(0, count)
    .map((c) => c.cell);
  game.debugWarn(picked, progress);
  return picked;
}

const stages = {
  start(game) {
    game.embers = 1;
    game.slot = 0;
    game.time = 38;
    game.crumble.collapsed = 12;
    game.repaired = 6;

    const home = ISLES.home;
    const dx = ISLES.middle.x - home.x;
    const dz = ISLES.middle.z - home.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const px = home.x + ux * 4.4;
    const pz = home.z + uz * 4.4;
    const yaw = Math.atan2(ux, -uz);
    game.teleport(px, pz, yaw, -0.2, home.top + 1);
    game.debugBlock(Math.floor(px), home.top, Math.floor(pz), ID.GRASS);
    game.debugBlock(Math.floor(px), home.top - 1, Math.floor(pz), ID.DIRT);

    // Damage the keep away from the shot's sightline: integrity falls, the view stays framed.
    // Crust cells behind and beside the camera go first, never the ember blocks.
    const eye = game.player.eye();
    for (const cell of game.world.crustCells) {
      if (game.world.integrity() <= 53) break;
      const fx = cell.x + 0.5 - eye[0];
      const fz = cell.z + 0.5 - eye[2];
      const d = Math.hypot(fx, fz) || 1;
      const dot = (fx / d) * ux + (fz / d) * uz;
      if (dot > 0.05 || d < 4) continue;
      if (game.world.get(cell.x, cell.y, cell.z) === ID.AIR) continue;
      game.world.set(cell.x, cell.y, cell.z, ID.AIR);
    }

    // A bite in the near edge, four blocks out, so the void shows under the cracked lip.
    const biteX = px + ux * 4.6;
    const biteZ = pz + uz * 4.6;
    for (const cell of game.world.crustCells) {
      if (cell.isle !== 'home') continue;
      if (Math.hypot(cell.x - biteX, cell.z - biteZ) > 1.9) continue;
      if (Math.hypot(cell.x + 0.5 - px, cell.z + 0.5 - pz) < 2.2) continue;
      game.world.set(cell.x, cell.y, cell.z, ID.AIR);
      if (Math.random() < 0.5) game.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
    }

    aim(game.player, [ISLES.middle.x + 0.5, ISLES.middle.top + 3.4, ISLES.middle.z + 0.5]);
    game.player.pitch = -0.32;

    // Cracked blocks framing the bite, plus the preview front just behind them. Grass only, so the
    // orange fractures sit on turquoise rather than reading as bare dirt.
    const eye2 = game.player.eye();
    const look = game.player.lookDir();
    const front = game.world.crustCells.filter((c) => {
      const id = game.world.get(c.x, c.y, c.z);
      if (id !== ID.GRASS && id !== ID.MOSS) return false;
      const fx = c.x + 0.5 - eye2[0];
      const fy = c.y + 0.5 - eye2[1];
      const fz = c.z + 0.5 - eye2[2];
      const dist = Math.hypot(fx, fy, fz);
      const dot = (fx * look[0] + fy * look[1] + fz * look[2]) / (dist || 1);
      return dist > 3.2 && dist < 7.2 && dot > 0.55;
    }).sort((a, b) => Math.abs(Math.hypot(a.x - px, a.z - pz) - 4.6) - Math.abs(Math.hypot(b.x - px, b.z - pz) - 4.6))
      .slice(0, 3);
    game.debugWarn(front, 1);
    const rim = game.world.crustCells.filter((c) => c.isle === 'home'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - biteX, c.z - biteZ) < 3.4
      && !game.crumble.warnings.has(keyOf(c.x, c.y, c.z)));
    game.crumble.front = rim.slice(0, 3);

    // Blocks already on their way down, small and tumbling beyond the broken lip.
    game.debugFall([
      { x: biteX - 1, y: home.top - 2, z: biteZ },
      { x: biteX + 1, y: home.top - 3, z: biteZ + 1 },
      { x: biteX, y: home.top - 5, z: biteZ - 1 },
    ]);
    for (const cube of game.crumble.blocks) cube.scale = 0.62;
    game.spawnDebris(biteX, home.top - 0.5, biteZ, ID.DIRT, 9, false);
    for (const p of game.particles) { p.vx *= 0.35; p.vy *= 0.35; p.vz *= 0.35; }

    game.syncHud();
  },

  play(game) {
    // Mine the turf at the home edge, with the middle isle and its embers across the gap.
    const home = ISLES.home;
    const dx = ISLES.middle.x - home.x;
    const dz = ISLES.middle.z - home.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const px = home.x + ux * 3.4;
    const pz = home.z + uz * 3.4;
    game.shock(45, 8, [{ x: px, z: pz, r: 4.5 }]);
    game.embers = 1;
    game.slot = 2;
    game.time = 64;
    game.debugBlock(Math.floor(px), home.top, Math.floor(pz), ID.GRASS);
    game.debugBlock(Math.floor(px), home.top - 1, Math.floor(pz), ID.DIRT);
    game.teleport(px, pz, 0, -0.4, home.top + 1);

    // The block under the pickaxe: three crack stages already burned into it.
    const tx = Math.floor(px + ux * 2.8);
    const tz = Math.floor(pz + uz * 2.8);
    game.debugBlock(tx, home.top, tz, ID.GRASS);
    const target = { x: tx, y: home.top, z: tz, id: ID.GRASS, normal: [0, 1, 0] };
    aim(game.player, [tx + 0.5, home.top + 0.9, tz + 0.5]);
    game.hit = target;
    game.mining = { key: keyOf(tx, home.top, tz), progress: 0.72, stage: 2, id: ID.GRASS, cooldown: 0 };
    game.spawnDebris(tx, home.top + 0.7, tz, ID.DIRT, 7, false);
    warnVisible(game, 3, 0.5, 9, 0.5);
    game.syncHud();
  },

  build(game) {
    const beacon = game.world.beacon;
    const from = { x: ISLES.middle.x, z: ISLES.middle.z };
    const ux = (beacon.x - from.x) / Math.hypot(beacon.x - from.x, beacon.z - from.z);
    const uz = (beacon.z - from.z) / Math.hypot(beacon.x - from.x, beacon.z - from.z);
    game.shock(41, 5, [{ x: from.x, z: from.z, r: 6 }]);
    game.embers = 3;
    game.slot = 0;
    game.counts[0] = 5;
    game.time = 88;
    game.repaired = 11;

    // A two-wide plank walkway starting at the middle isle's edge, ending short of the beacon isle.
    const y = ISLES.middle.top;
    const startD = ISLES.middle.r + 1.0;
    for (let d = startD; d <= startD + 5; d += 1) {
      const x = Math.round(from.x + ux * d);
      const z = Math.round(from.z + uz * d);
      if (game.world.get(x, y, z) === ID.AIR) game.debugBlock(x, y, z, ID.PLANK);
    }
    // Stand back on the middle isle's turf, so the walkway is seen as a deck leading into the void.
    const sx = from.x + ux * (startD - 1.8);
    const sz = from.z + uz * (startD - 1.8);
    game.teleport(sx, sz, Math.atan2(ux, -uz), -0.18, y + 1);
    aim(game.player, [beacon.x + 0.5, ISLES.beacon.top + 3, beacon.z + 0.5]);
    game.player.pitch = -0.2;
    warnVisible(game, 2, 0.7, 10, 0.5);
    const behind = game.world.crustCells.filter((c) => c.isle === 'middle'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - from.x, c.z - from.z) < 4.5
      && !game.crumble.warnings.has(keyOf(c.x, c.y, c.z))).slice(0, 2);
    game.crumble.front = behind;
    game.syncHud();
  },

  end(game) {
    game.shock(71, 2);
    game.embers = 3;
    game.time = 97;
    game.repaired = 18;
    game.crumble.collapsed = 34;
    game.syncHud();
    game.finish(true, 'beacon');
  },
};

export async function stageShot(game, name) {
  game.hud.silent = true;
  game.begin();
  game.freeze();
  game.hud.el.toasts.innerHTML = '';
  game.hud.prompt(null);
  const stage = stages[name];
  if (stage) stage(game);
  // Three frames: one to rebuild dirty chunks, one to upload, one to settle the HUD.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  game.syncHud();
  game.render();
}
