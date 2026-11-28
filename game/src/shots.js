// Screenshot staging. Each stage poses the live run — the real player, HUD, crumble warnings and
// falling blocks — then freezes the clock so the capture is stable: `?shot=mine` is the hero action
// frame at the underground gold face, `build` the plank span toward the beacon, `start` the first
// look at the keep, and `end` the lit-beacon win card.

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

/** Crack the crust cells that really sit in the camera's view, so a shot never hides them. */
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

/** The unit direction from the home keep to the middle isle, and its right-hand normal. */
function route() {
  const home = ISLES.home;
  const dx = ISLES.middle.x - home.x;
  const dz = ISLES.middle.z - home.z;
  const len = Math.hypot(dx, dz);
  return { ux: dx / len, uz: dz / len, rx: -dz / len, rz: dx / len };
}

const stages = {
  mine(game) {
    // Underground at the gold face: torch light on the rock, the pickaxe buried in a seam, and the
    // mine's last shift still burning where the ore runs richest.
    const seam = { x: 34, y: 20, z: 30 };
    // Close to the fire but still within reach of the seam: the burning man frames the shot, and
    // the gold he was working has to stay past him rather than under his feet.
    const px = 29.6;
    const pz = 30.5;
    game.teleport(px, pz, 0, 0, game.world.mine.floor);
    // The island overhead is still crumbling, and the HUD keeps telling that story down here.
    game.shock(72, 6, [{ x: px, z: pz, r: 3 }]);
    game.embers = 2;
    game.gold = 6;
    game.slot = 2;
    game.counts[2] = 14;
    game.time = 44;
    game.crumble.collapsed = 9;
    game.crumble.front = [];
    game.crumble.warnings.clear();

    // Square on to the seam, then the pickaxe is driven into the middle of it.
    aim(game.player, [seam.x + 0.5, seam.y + 0.5, seam.z + 0.5]);
    game.hit = { x: seam.x, y: seam.y, z: seam.z, id: ID.GOLD, normal: [-1, 0, 0] };
    game.mining = { key: keyOf(seam.x, seam.y, seam.z), progress: 0.84, stage: 3, id: ID.GOLD, cooldown: 0 };
    game.spawnDebris(seam.x, seam.y + 0.5, seam.z, ID.GOLD, 10, false);
    game.shotToast = '+1 Gold Ore';
    // Freeze the held pickaxe mid-strike, so the shot reads as a swing and not a pose.
    game.hud.el.held.classList.add('swing');
    game.syncHud();
  },

  build(game) {
    // Another place and a brighter hour: out on the middle isle's plank span toward the beacon,
    // setting the last plank down, with the beam dead ahead and the void underneath.
    const beacon = game.world.beacon;
    const home = ISLES.home;
    const from = { x: ISLES.middle.x, z: ISLES.middle.z };
    const dx = beacon.x - from.x;
    const dz = beacon.z - from.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    game.shock(80, 5, [{ x: from.x, z: from.z, r: 4.2 }, { x: home.x, z: home.z, r: 6 }]);
    game.embers = 3;
    game.slot = 0;
    game.counts[0] = 4;
    game.time = 88;
    game.repaired = 11;

    // The span: a one-wide plank deck running from the middle isle's rim out toward the beacon.
    const y = ISLES.middle.top;
    const startD = ISLES.middle.r + 0.6;
    for (let d = startD; d <= startD + 5; d += 1) {
      const x = Math.round(from.x + ux * d);
      const z = Math.round(from.z + uz * d);
      if (game.world.get(x, y, z) === ID.AIR) game.debugBlock(x, y, z, ID.PLANK);
    }
    // The plank just set down: a fresh burst of sawdust at the far tip of the deck.
    const tipX = from.x + ux * (startD + 5);
    const tipZ = from.z + uz * (startD + 5);
    game.spawnDebris(tipX, y + 0.6, tipZ, ID.PLANK, 8, false);

    // Stand at the near end of the deck, so it recedes to the beam with the void on both sides.
    const px = from.x + ux * (startD + 0.4);
    const pz = from.z + uz * (startD + 0.4);
    game.teleport(px, pz, Math.atan2(ux, -uz), -0.08, y + 1);
    aim(game.player, [beacon.x + 0.5, ISLES.beacon.top + 4, beacon.z + 0.5]);
    game.player.pitch = -0.15;
    warnVisible(game, 0, 0.7, 18, 0.35);
    game.crumble.front = game.world.crustCells.filter((c) => c.isle === 'middle'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - from.x, c.z - from.z) < 4.2).slice(0, 2);
    game.syncHud();
  },

  start(game) {
    game.embers = 1;
    game.slot = 0;
    game.time = 38;
    game.crumble.collapsed = 12;
    game.repaired = 6;

    const home = ISLES.home;
    const { ux, uz, rx, rz } = route();
    // Stand on the north-west rim looking south-east: the house to the right, the tree to the
    // left, the pig between them, and the open gap and beacon beam in the middle distance.
    const px = 24.5;
    const pz = 23.5;
    const yaw = Math.atan2(ISLES.middle.x - px, -(ISLES.middle.z - pz));
    game.teleport(px, pz, yaw, -0.2, home.top + 1);
    game.setPig(27.4, 29.6, -2.70);
    game.debugBlock(Math.floor(px), home.top, Math.floor(pz), ID.GRASS);
    game.debugBlock(Math.floor(px), home.top - 1, Math.floor(pz), ID.DIRT);

    // Most of the fall has already happened: keep the footing around the camera, the house, the
    // tree and the pig, and let the rest of the turf go, so the integrity bar tells the story.
    game.shock(56, 8, [
      { x: px, z: pz, r: 4 },
      { x: home.x + 1, z: home.z + 4, r: 4.6 },
      { x: home.x + 5, z: home.z - 1, r: 2.4 },
    ]);

    // A deep notch torn out of the rim on the near left, so the frame shows the island's edge
    // dropping into the void rather than a bald patch of turf.
    const biteX = home.x + 5.5;
    const biteZ = home.z - 4.5;
    for (const cell of game.world.crustCells) {
      if (cell.isle !== 'home' || game.world.inHouse(cell.x, cell.z)) continue;
      if (Math.hypot(cell.x - biteX, cell.z - biteZ) > 1.9) continue;
      if (Math.hypot(cell.x + 0.5 - px, cell.z + 0.5 - pz) < 2.6) continue;
      for (let dy = 0; dy <= 2; dy += 1) game.world.set(cell.x, cell.y - dy, cell.z, ID.AIR);
    }

    aim(game.player, [ISLES.middle.x + 0.5, ISLES.middle.top + 3.4, ISLES.middle.z + 0.5]);
    game.player.pitch = -0.14;

    // Cracked blocks framing the bite, plus the preview front just behind them. Grass only, so the
    // orange fractures sit on turquoise instead of reading as bare dirt.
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
      return dist > 4 && dist < 13 && dot > 0.55;
    }).sort((a, b) => Math.hypot(a.x - biteX, a.z - biteZ) - Math.hypot(b.x - biteX, b.z - biteZ))
      .slice(0, 3);
    game.debugWarn(front, 1);
    const rim = game.world.crustCells.filter((c) => c.isle === 'home'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - biteX, c.z - biteZ) < 3.4
      && !game.world.inHouse(c.x, c.z)
      && !game.crumble.warnings.has(keyOf(c.x, c.y, c.z)));
    game.crumble.front = rim.slice(0, 3);

    // Blocks already on their way down, small and tumbling beyond the broken lip.
    game.debugFall([
      { x: Math.round(biteX) - 1, y: home.top - 2, z: Math.round(biteZ) },
      { x: Math.round(biteX) + 1, y: home.top - 3, z: Math.round(biteZ) + 1 },
      { x: Math.round(biteX), y: home.top - 5, z: Math.round(biteZ) - 1 },
    ]);
    for (const cube of game.crumble.blocks) cube.scale = 0.62;
    game.spawnDebris(biteX, home.top - 0.5, biteZ, ID.DIRT, 9, false);
    for (const p of game.particles) { p.vx *= 0.35; p.vy *= 0.35; p.vz *= 0.35; }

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
  game.hud.el.held.classList.remove('swing', 'place');
  game.hud.el.toasts.innerHTML = '';
  // Starting a run announces itself, and a composed shot must not catch that banner mid-fade.
  clearTimeout(game.hud.bannerTimer);
  game.hud.el.banner.classList.remove('on');
  game.hud.prompt(null);
  const stage = stages[name];
  if (stage) stage(game);
  // Three frames: one to rebuild the dirty chunks, one to upload them, one to settle the HUD.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // A pickup note is raised only now: software WebGL can spend seconds uploading chunks, and a
  // toast raised before that wait would fade out before the camera ever saw it.
  if (game.shotToast) {
    game.hud.silent = false;
    game.hud.toast(game.shotToast, '');
    game.hud.silent = true;
    game.shotToast = '';
  }
  game.syncHud();
  game.render();
}
