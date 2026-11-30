// Screenshot staging. A stage poses the live run — real player, HUD, crumble warnings and falling
// blocks — then freezes the clock so the capture is stable: `?shot=title` is the poster over the
// keep, `mine` the hero action frame at the underground gold face, `start` the first look at the
// breaking island, and `end` the lose card once the last turf has gone.

import { ID, ISLES } from './config.js';
import { SKY_DUSK } from './atmosphere.js';
import { keyOf, raycast } from './world.js';
import { lookAt, mat4, multiply, perspective } from './math3d.js';

/** Scratch matrices for a headless projection of a staged cell onto the camera. */
const scratch = { view: mat4(), proj: mat4(), vp: mat4() };

/** Project a world point into 1280x720 CSS pixels from the player's current eye. */
function screenOf(game, point) {
  const eye = game.player.eye();
  const look = game.player.lookDir();
  const aspect = (window.innerWidth || 1280) / Math.max(1, window.innerHeight || 720);
  lookAt(scratch.view, eye, [eye[0] + look[0], eye[1] + look[1], eye[2] + look[2]], [0, 1, 0]);
  perspective(scratch.proj, 1.32, aspect, 0.08, 600);
  multiply(scratch.vp, scratch.proj, scratch.view);
  const vp = scratch.vp;
  const x = point[0], y = point[1], z = point[2];
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (cw <= 0.01) return null;
  return {
    x: (cx / cw * 0.5 + 0.5) * 1280,
    y: (1 - (cy / cw * 0.5 + 0.5)) * 720,
    depth: cw,
  };
}

/** Is the camera's line of sight to a point clear (no solid in the way)? */
function canSee(game, to) {
  const eye = game.player.eye();
  const dx = to[0] - eye[0], dy = to[1] - eye[1], dz = to[2] - eye[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const hit = raycast(game.world, eye, [dx / len, dy / len, dz / len], len + 1.4);
  return !hit || hit.distance >= len - 1.4;
}

/**
 * Pick crust cells the camera actually sees, near a given point, so the staged cracks land on the
 * rim that is in the frame instead of on a block the island's own rock hides.
 */
function glowingEdge(game, nearX, nearZ, limit) {
  const eye = game.player.eye();
  return game.world.crustCells
    .filter((cell) => game.world.get(cell.x, cell.y, cell.z) !== ID.AIR
      && game.world.get(cell.x, cell.y + 1, cell.z) === ID.AIR
      && Math.hypot(cell.x + 0.5 - nearX, cell.z + 0.5 - nearZ) < 6.5)
    .map((cell) => {
      const centre = [cell.x + 0.5, cell.y + 0.5, cell.z + 0.5];
      const scr = screenOf(game, centre);
      if (!scr) return null;
      const dist = Math.hypot(centre[0] - eye[0], centre[1] - eye[1], centre[2] - eye[2]);
      return { cell, scr, dist };
    })
    .filter((r) => r && canSee(game, [r.cell.x + 0.5, r.cell.y + 0.5, r.cell.z + 0.5])
      && r.scr.x > 110 && r.scr.x < 520 && r.scr.y > 340 && r.scr.y < 580)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, limit)
    .map((r) => r.cell);
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const unit = (v) => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
};

/**
 * The sky direction under a point of the frame, given as NDC (-1..1 in x and y). Each stage can put
 * the moon where its composition has room, instead of one fixed corner that half the shots miss.
 */
function moonBehind(dir, x, y) {
  const right = unit(cross(dir, [0, 1, 0]));
  const up = cross(right, dir);
  const aspect = (window.innerWidth || 1280) / Math.max(1, window.innerHeight || 720);
  const half = Math.tan(1.32 / 2);
  return unit([
    dir[0] + right[0] * half * aspect * x + up[0] * half * y,
    dir[1] + right[1] * half * aspect * x + up[1] * half * y,
    dir[2] + right[2] * half * aspect * x + up[2] * half * y,
  ]);
}

/** Turn the player's head so its eye looks at a world point. */
const facePoint = (player, point) => {
  const eye = player.eye();
  const offX = point[0] - eye[0];
  const offY = point[1] - eye[1];
  const offZ = point[2] - eye[2];
  player.yaw = Math.atan2(offX, -offZ);
  player.pitch = Math.atan2(offY, Math.hypot(offX, offZ));
};

/** Crack crust cells that really sit in the camera's view, so no shot hides its warnings. */
function markWarnings(game, count = 3, progress = 0.7, maxDist = 8, minDot = 0.72) {
  const eye = game.player.eye();
  const look = game.player.lookDir();
  const picked = game.world.crustCells
    .filter((cell) => game.world.get(cell.x, cell.y, cell.z) !== ID.AIR)
    .map((cell) => {
      const toX = cell.x + 0.5 - eye[0];
      const toY = cell.y + 0.5 - eye[1];
      const toZ = cell.z + 0.5 - eye[2];
      const dist = Math.hypot(toX, toY, toZ);
      const dot = (toX * look[0] + toY * look[1] + toZ * look[2]) / (dist || 1);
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
function isleAxis() {
  const home = ISLES.home;
  const across = ISLES.middle.x - home.x;
  const along = ISLES.middle.z - home.z;
  const span = Math.hypot(across, along);
  return { ux: across / span, uz: along / span, rx: -along / span, rz: across / span };
}

const SHOTS = {
  title(game) {
    // The title card over a live establishing shot of the keep: the poster carries the name, and
    // the island behind it is already turning.
    game.titleTime = 0;
    game.updateTitleCamera();
    game.pig.x = 27.4;
    game.pig.z = 29.6;
    game.pig.yaw = -2.7;
    game.pig.targetX = 27.4;
    game.pig.targetZ = 29.6;
    game.pig.speed = 0;

    // The cover carries the twist too: the east rim — the one edge the poster leaves in view, at
    // the right of the frame — is already giving way. The bite is cut out of the real crust, its
    // neighbours are cracked orange and the pieces are tumbling into the void beside it.
    const top = ISLES.home.top;
    const bite = [[35, 33], [35, 32], [35, 31], [34, 32], [35, 30]];
    for (const [x, z] of bite) {
      game.world.set(x, top, z, ID.AIR);
      game.world.set(x, top - 1, z, ID.AIR);
    }
    // Turf-coloured pieces: the cubes are spawned from the block they were, so the rubble reads as
    // the keep's own green edge tumbling against the void instead of as anonymous brown dirt.
    const pieces = [
      { x: 35, y: top - 3, z: 32, id: ID.MOSS },
      { x: 35, y: top - 5, z: 31, id: ID.GRASS },
      { x: 34, y: top - 4, z: 33, id: ID.GRASS },
      { x: 34, y: top - 6, z: 32, id: ID.MOSS },
      { x: 35, y: top - 8, z: 33, id: ID.GRASS },
      { x: 34, y: top - 9, z: 31, id: ID.MOSS },
    ];
    for (const piece of pieces) game.world.set(piece.x, piece.y, piece.z, piece.id);
    game.debugFall(pieces);
    // Chunks read at thumbnail size, not only on a 1280px display.
    for (const cube of game.crumble.blocks) cube.scale = 1.3;
    game.debugWarn([[34, 34], [34, 33], [33, 35], [34, 31], [33, 31], [34, 35], [34, 34], [34, 30]]
      .map(([x, z]) => ({ x, y: top, z })), 1);
    // The moon hangs over the right shoulder of the poster, clear of the name and the island.
    game.shotMoon = moonBehind(game.camera.dir, 0.44, 0.66);
  },
  mine(game) {
    // Underground at the gold face: torch light on the rock, the pickaxe buried in a seam, and the
    // mine's last shift still burning where the ore runs richest.
    const seam = { x: 34, y: 20, z: 30 };
    // Far enough back that both figures stand head to toe above the hotbar, which is as close as the
    // tunnel allows before their boots drop behind it.
    const px = 28.2;
    const pz = 30.6;
    game.teleport(px, pz, 0, 0, game.world.mine.floor);
    // Two sides of the tunnel, one figure each: the burning miner against the left wall and the
    // zombie against the right, with open air between them so neither blocks the other.
    game.setMiner(31.6, 29.55, Math.atan2(px - 31.6, pz - 29.55));
    game.setZombie(31.5, 31.35, Math.atan2(px - 31.5, pz - 31.35));

    // The roof has given way. The island the keep stands on has been bitten right through above the
    // gold face, so the bright purple starry sky is open to the tunnel and a shaft of it falls on
    // the miner. The vent reaches past the tunnel's east wall, which puts real sky — not another
    // rock face — at the top of the frame: everything from the roof up to the turf is gone.
    const home = ISLES.home;
    const roofY = game.world.mine.roof;
    // A solid core first: everything above the gold face, from just in front of the camera past the
    // tunnel's east end, so the opening is wide enough to be the sky rather than a slot. The camera's
    // own column is left alone, which keeps the frame in cave light instead of switching to day.
    for (let x = 29; x <= 37; x += 1) {
      for (let z = 28; z <= 32; z += 1) {
        for (let y = roofY; y <= home.top + 2; y += 1) game.world.set(x, y, z, ID.AIR);
      }
    }
    // Then a ragged fringe, stepped down and bitten by two cheap sines, so the tear reads as torn
    // rock instead of a cut rectangle.
    for (let x = 29; x <= 39; x += 1) {
      for (let z = 26; z <= 34; z += 1) {
        if (x >= 29 && x <= 37 && z >= 28 && z <= 32) continue;
        const notch = Math.sin(x * 2.1 + z * 1.3) * 0.8 + Math.sin(z * 3.1 - x * 0.7) * 0.6;
        if (notch < 0.2) continue;
        const top = home.top + 1 - Math.round(notch * 1.3);
        for (let y = roofY; y <= top; y += 1) game.world.set(x, y, z, ID.AIR);
      }
    }
    // One violet column down the shaft and one violet light at its foot: starlight, not a second
    // beacon, so it stays dimmer and colder than the beam outside.
    game.shotShaft = { x: 32.4, y: game.world.mine.floor, z: 30.4, height: 7.6, width: 0.62, alpha: 0.45 };
    game.shotLight = { x: 32.4, y: 24.2, z: 30.4, range: 9.5, color: [0.52, 0.36, 0.95] };

    // The island overhead is still crumbling, and the HUD keeps telling that story down here.
    game.shock(72, 6, [{ x: px, z: pz, r: 3 }]);
    game.embers = 2;
    game.gold = 6;
    // The hand carries the sword, so the highlighted slot is the sword's own: index 8 of HOTBAR.
    game.slot = 8;
    game.time = 44;
    game.crumble.collapsed = 9;
    game.crumble.front = [];
    game.crumble.warnings.clear();

    // The keep above is still giving way: molten cracks around the lip of the vent and three chunks
    // of stone and dirt caught mid-fall in the open air, so the twist reads even underground.
    const lip = [];
    for (const [x, z] of [[29, 28], [29, 30], [29, 32], [31, 25], [34, 25], [36, 25], [38, 30], [33, 35]]) {
      if (game.world.get(x, roofY, z) !== ID.AIR) lip.push({ x, y: roofY, z });
    }
    game.debugWarn(lip.slice(0, 4), 1);
    // Both chunks fall at the rim, out of the middle of the vent, so the purple stays in the frame.
    game.debugFall([
      { x: 31.2, y: 24.2, z: 29.2, id: ID.STONE },
      { x: 35.4, y: 23.2, z: 31.8, id: ID.STONE },
      { x: 33.4, y: 21.6, z: 28.7, id: ID.DIRT },
    ]);
    // Chunks read at thumbnail size, not only on a 1280px display.
    for (const cube of game.crumble.blocks) cube.scale = 1.3;

    // Square on to the seam, then drive the pickaxe into its middle. The head tilts up so the torn
    // roof and its falling rock stay in frame above the figures, with the shaft between them.
    facePoint(game.player, [seam.x + 0.5, seam.y + 0.5, seam.z + 0.5]);
    game.player.pitch += 0.22;
    game.hit = { x: seam.x, y: seam.y, z: seam.z, id: ID.GOLD, normal: [-1, 0, 0] };
    game.mining = { key: keyOf(seam.x, seam.y, seam.z), progress: 0.84, stage: 3, id: ID.GOLD, cooldown: 0 };
    game.spawnDebris(seam.x, seam.y + 0.5, seam.z, ID.GOLD, 10, false);
    game.shotToast = '+1 Gold Ore';
    // Trim the busy HUD for the mine shot: the stats strip and the controls card are non-essential
    // here, so the frame reads cleanly at 512px. Integrity, beacon, gold (toast) and hotbar stay.
    const statsCard = document.querySelector('.stats');
    if (statsCard) statsCard.style.display = 'none';
    const hintCard = document.getElementById('hint');
    if (hintCard) hintCard.style.display = 'none';
    // syncHud paints the held item from the slot, so the highlighted SWORD slot and the cyan sword
    // in the hand are one decision rather than two.
    game.syncHud();
    // Freeze the held sword mid-swing, so the shot reads as a strike and not a pose.
    game.hud.el.held.classList.add('swing');
    // Up the vent, where the torn roof opens: the moon shows in the one patch of sky down here.
    game.shotMoon = moonBehind(game.player.lookDir(), 0.02, 0.5);
  },

  build(game) {
    // Another place and a brighter hour: out on the middle isle's plank span toward the beacon,
    // setting the last plank down, with the beam dead ahead and the void underneath.
    const beacon = game.world.beacon;
    const home = ISLES.home;
    const from = { x: ISLES.middle.x, z: ISLES.middle.z };
    const reach = Math.hypot(beacon.x - from.x, beacon.z - from.z);
    const ux = (beacon.x - from.x) / reach;
    const uz = (beacon.z - from.z) / reach;
    game.shock(80, 5, [{ x: from.x, z: from.z, r: 4.2 }, { x: home.x, z: home.z, r: 6 }]);
    game.embers = 3;
    game.slot = 0;
    game.counts[0] = 4;
    game.time = 88;
    game.repaired = 11;

    // The span: a one-wide plank deck from the middle isle's rim out toward the beacon.
    const deckY = ISLES.middle.top;
    const startD = ISLES.middle.r + 0.6;
    for (let d = startD; d <= startD + 5; d += 1) {
      const x = Math.round(from.x + ux * d);
      const z = Math.round(from.z + uz * d);
      if (game.world.get(x, deckY, z) === ID.AIR) game.debugBlock(x, deckY, z, ID.PLANK);
    }
    // The plank just set down: a fresh burst of sawdust at the deck's far tip.
    const tipX = from.x + ux * (startD + 5);
    const tipZ = from.z + uz * (startD + 5);
    game.spawnDebris(tipX, deckY + 0.6, tipZ, ID.PLANK, 8, false);
    game.debugFall([
      { x: Math.round(tipX) - 1, y: deckY - 2, z: Math.round(tipZ) },
      { x: Math.round(tipX) + 1, y: deckY - 4, z: Math.round(tipZ) + 1 },
    ]);
    for (const cube of game.crumble.blocks) cube.scale = 0.6;

    // Stand at the near end of the deck, so it recedes to the beam with the void on both sides.
    const px = from.x + ux * (startD + 0.4);
    const pz = from.z + uz * (startD + 0.4);
    game.teleport(px, pz, Math.atan2(ux, -uz), -0.08, deckY + 1);
    facePoint(game.player, [beacon.x + 0.5, ISLES.beacon.top + 4, beacon.z + 0.5]);
    game.player.pitch = -0.15;
    markWarnings(game, 4, 0.85, 18, 0.3);
    game.crumble.front = game.world.crustCells.filter((c) => c.isle === 'middle'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - from.x, c.z - from.z) < 4.2).slice(0, 2);
    game.syncHud();
  },

  start(game) {
    game.embers = 1;
    // The hand carries the pickaxe, so the highlighted slot is the pickaxe's own: index 7 of HOTBAR.
    game.slot = 7;
    game.time = 38;
    game.crumble.collapsed = 12;
    game.repaired = 6;

    const home = ISLES.home;
    isleAxis();
    // Stand on the north-west rim looking south-east: the house to the right, the tree to the left,
    // the pig between them, and the open gap and beacon beam in the middle distance.
    const px = 24.5;
    const pz = 23.5;
    const yaw = Math.atan2(ISLES.middle.x - px, -(ISLES.middle.z - pz));
    game.teleport(px, pz, yaw, -0.2, home.top + 1);
    game.setPig(27.4, 29.6, -2.70);
    game.debugBlock(Math.floor(px), home.top, Math.floor(pz), ID.GRASS);
    game.debugBlock(Math.floor(px), home.top - 1, Math.floor(pz), ID.DIRT);

    // Most of the fall has already happened: keep the footing around the camera, the house, the
    // tree and the pig, and let the rest of the turf go, so the integrity bar tells the story.
    game.shock(70, 8, [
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
      for (let drop = 0; drop <= 2; drop += 1) game.world.set(cell.x, cell.y - drop, cell.z, ID.AIR);
    }

    facePoint(game.player, [ISLES.middle.x + 0.5, ISLES.middle.top + 3.4, ISLES.middle.z + 0.5]);
    game.player.pitch = -0.05;

    // Bright molten cracks on the rim cells the camera actually sees around the broken edge: five
    // marks at full heat, so the twist reads as a glowing cluster against the void rather than a
    // scratch on one or two blocks.
    const marks = glowingEdge(game, biteX, biteZ, 5);
    game.debugWarn(marks, 1);
    const rim = game.world.crustCells.filter((c) => c.isle === 'home'
      && game.world.get(c.x, c.y, c.z) !== ID.AIR
      && Math.hypot(c.x - biteX, c.z - biteZ) < 3.4
      && !game.world.inHouse(c.x, c.z)
      && !game.crumble.warnings.has(keyOf(c.x, c.y, c.z)));
    game.crumble.front = rim.slice(0, 3);

    // Blocks caught mid-fall: turf-coloured chunks stepping down through the void that is open to
    // the left of the rim, at heights 26, 25 and 23 — low ones placed here are only visible once
    // they are well clear of the island, because the rim itself hides everything under its lip.
    // They hang outside the silhouette, so the rubble reads as the keep's own edge tumbling away
    // rather than as terrain that happens to be in the frame.
    const fall = [
      { x: 40, y: 26, z: 22, id: ID.GRASS },
      { x: 40, y: 25, z: 23, id: ID.DIRT },
      { x: 39, y: 23, z: 21, id: ID.GRASS },
    ];
    // Every cell was checked to be open air from this eye before it went in, so nothing is spawned
    // inside the rock and no terrain has to be carved away to make room for a falling block.
    game.debugFall(fall);
    // Bigger than life for the hero frame: the falling chunks have to read from across the island.
    for (const cube of game.crumble.blocks) cube.scale = 1.4;
    game.spawnDebris(biteX, home.top - 0.5, biteZ, ID.DIRT, 9, false);
    for (const p of game.particles) {
      p.vx *= 0.35;
      p.vy *= 0.35;
      p.vz *= 0.35;
    }

    game.syncHud();
    // Clear of both HUD cards, in the open sky over the beacon-side half of the scene.
    game.shotMoon = moonBehind(game.player.lookDir(), 0.36, 0.72);
  },

  end(game) {
    // The keep fell: integrity at zero, the end card reads the consequence. The run is finished
    // before the frame is dressed, so the card's numbers stay the run's own.
    game.shock(0, 2, []);
    game.embers = 0;
    game.time = 97;
    game.repaired = 18;
    game.crumble.collapsed = 60;
    game.finish(false, 'collapse');

    const world = game.world;
    const home = ISLES.home;

    // The tree went with the turf it stood on. Left behind, its trunk ended in mid-air and read as a
    // bug, so the end frame has no tree at all.
    for (let x = 28; x <= 38; x += 1) {
      for (let z = 24; z <= 34; z += 1) {
        for (let y = home.top; y <= home.top + 8; y += 1) {
          const id = world.get(x, y, z);
          if (id === ID.BARK || id === ID.LEAF) world.set(x, y, z, ID.AIR);
        }
      }
    }

    // The half of the keep still standing: a ragged crescent of turf in the north-west and the
    // house's own headland, with the soil under both put back so nothing floats over the void.
    const survives = (x, z) => {
      const wobble = Math.sin(x * 1.7 + 1.3) * 1.7 + Math.sin(z * 2.1 - 0.4) * 1.5;
      if (x + z < home.x + home.z + 4.2 + wobble) return true;
      return Math.hypot(x - 29.5, z - 34.2) < 3.3;
    };
    for (const cell of world.crustCells) {
      if (cell.isle !== 'home') continue;
      const { x, z } = cell;
      const top = cell.y;
      if (!survives(x, z) || world.get(x, top, z) !== ID.AIR) continue;
      const mossy = Math.sin(x * 0.9 + z * 1.7) > 0.4;
      game.debugBlock(x, top, z, mossy ? ID.MOSS : ID.GRASS);
      if (world.get(x, top - 1, z) === ID.AIR) game.debugBlock(x, top - 1, z, ID.DIRT);
      if (world.get(x, top - 2, z) === ID.AIR) game.debugBlock(x, top - 2, z, ID.STONE);
    }

    // The middle isle gets its garden back so the embers keep their glow: the landmark the eye
    // follows out across the void.
    for (const cell of world.crustCells) {
      if (cell.isle !== 'middle') continue;
      if (world.get(cell.x, cell.y, cell.z) === ID.AIR) game.debugBlock(cell.x, cell.y, cell.z, ID.GRASS);
      if (world.get(cell.x, cell.y - 1, cell.z) === ID.AIR) game.debugBlock(cell.x, cell.y - 1, cell.z, ID.DIRT);
    }

    // A watchtower on its own floating rock, out over the void on the left: a second structure, a
    // silhouette with depth, and a light of its own so the empty side of the frame has a subject.
    const rockX = 40;
    const rockZ = 3;
    const rockY = 30;
    for (let x = rockX - 4; x <= rockX + 4; x += 1) {
      for (let z = rockZ - 4; z <= rockZ + 4; z += 1) {
        const spread = Math.hypot(x - rockX, z - rockZ);
        const rim = 2.7 + Math.sin(x * 2.3 + z * 1.7) * 0.5;
        if (spread > rim) continue;
        game.debugBlock(x, rockY, z, spread > rim - 0.9 ? ID.MOSS : ID.GRASS);
        const depth = 1 + Math.round((1 - spread / rim) * 3.2);
        for (let dy = 1; dy <= depth; dy += 1) {
          game.debugBlock(x, rockY - dy, z, dy === depth ? ID.DEEP : ID.STONE);
        }
      }
    }
    // The tower: a banded slate shaft with a doorway and a window facing the keep, a watch floor on
    // top and four merlons around it, one of them fallen. The ember burns in the middle of them.
    for (let y = rockY + 1; y <= rockY + 6; y += 1) {
      const band = (y - rockY) % 3 === 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          if (Math.abs(dx) !== 1 && Math.abs(dz) !== 1) continue;
          game.debugBlock(rockX + dx, y, rockZ + dz, band ? ID.PALE : ID.BASALT);
        }
      }
    }
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) game.debugBlock(rockX + dx, rockY + 7, rockZ + dz, ID.STONE);
    }
    for (const [dx, dz] of [[1, -1], [-1, 1], [1, 1]]) {
      game.debugBlock(rockX + dx, rockY + 8, rockZ + dz, ID.PALE);
    }
    game.debugBlock(rockX, rockY + 8, rockZ, ID.EMBER);
    game.debugBlock(rockX, rockY + 1, rockZ + 1, ID.AIR);
    game.debugBlock(rockX, rockY + 2, rockZ + 1, ID.AIR);
    game.debugBlock(rockX + 1, rockY + 4, rockZ, ID.AIR);

    // A far sky rock, no bigger than a sail on the horizon, so the left of the frame has depth.
    for (let x = 52; x <= 60; x += 1) {
      for (let z = 0; z <= 8; z += 1) {
        const spread = Math.hypot(x - 56, z - 4);
        const rim = 1.7 + Math.sin(x * 1.9 - z * 2.2) * 0.4;
        if (spread > rim) continue;
        game.debugBlock(x, 40, z, spread > rim - 0.7 ? ID.MOSS : ID.GRASS);
        for (let dy = 1; dy <= 1 + Math.round((1 - spread / rim) * 2.2); dy += 1) {
          game.debugBlock(x, 40 - dy, z, dy === 1 ? ID.STONE : ID.DEEP);
        }
      }
    }

    // The rim is still giving way: molten cracks on the blocks the camera sees, and turf tumbling
    // into the void under them.
    const cracks = [
      { x: 25, y: home.top, z: 27 },
      { x: 26, y: home.top, z: 26 },
      { x: 24, y: home.top, z: 28 },
      { x: 27, y: home.top, z: 25 },
    ].filter((cell) => world.get(cell.x, cell.y, cell.z) !== ID.AIR);
    game.debugWarn(cracks, 1);
    // The pieces the fall is still shaking loose, out over the void under the near rim.
    game.debugFall([
      { x: 31, y: 22.8, z: 29, id: ID.GRASS },
      { x: 32, y: 20.6, z: 30.5, id: ID.DIRT },
      { x: 30, y: 18.4, z: 28.5, id: ID.MOSS },
      { x: 34, y: 21.8, z: 33, id: ID.STONE },
      { x: 36.5, y: 24.6, z: 6, id: ID.STONE },
    ]);
    for (const cube of game.crumble.blocks) cube.scale = 1.2;

    // Small and already leaving, so the pig is a detail on the turf rather than the subject.
    game.setPig(31, 27, 2.35);

    // High over the north-west rim, looking down the island at the house, the middle isle and the
    // beacon, with the void and the watchtower rock owning the left of the frame.
    game.teleport(12, 10.5, 1.92, -0.31, 33.92);
    game.crumble.front = [];
    game.shotSky = { ...SKY_DUSK };
    game.shotMoon = moonBehind(game.player.lookDir(), 0.45, 0.58);
    game.syncHud();
  },
};

export async function stageShot(game, name) {
  game.hud.silent = true;
  if (name === 'title') {
    game.mode = 'title';
    game.hud.showTitle(game.best);
    game.hud.setHudVisible(false);
  } else {
    game.begin();
  }
  game.freeze();
  game.hud.el.held.classList.remove('swing', 'place');
  game.hud.el.toasts.innerHTML = '';
  // Starting a run announces itself, and a composed shot must not catch that banner mid-fade.
  clearTimeout(game.hud.bannerTimer);
  game.hud.el.banner.classList.remove('on');
  game.hud.prompt(null);
  const stage = SHOTS[name];
  if (stage) stage(game);
  // Three frames: one to rebuild the dirty chunks, one to upload them, one to settle the HUD.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // The pickup note is raised only now: software WebGL can spend seconds uploading chunks, and a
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
