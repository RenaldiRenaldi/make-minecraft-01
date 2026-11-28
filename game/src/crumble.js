// The clock that eats the island.
//
// The home and middle isles expose a top layer of turf; every one of those cells can be picked.
// A picked spot cracks orange and holds the crack for CRUMBLE.warning seconds — a breath in which
// to step back, jump away or drop a block on it — and when the time is up it tears free and falls.
// Cells just behind it in the queue shimmer faintly, so a fall is telegraphed instead of sudden.
//
// The draw is deliberately lopsided: close to the player, inside the direction they gaze, and a
// stride away from the previous wound. The island therefore erodes along one edge the player can
// read, rather than dropping blocks behind the camera. The answer is the placed block: a repair is
// safe for CRUMBLE.repairGrace seconds, and setting one on a marked cell clears the mark.

import { CRUMBLE, ID, ISLES } from './config.js';
import { makeRng } from './random.js';
import { keyOf } from './world.js';

/** Flat neighbours; a cell missing any of these is on the rim. */
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Ceilings for the two transient lists, so a long run cannot grow them forever. */
const BLOCK_CAP = 64;
const CHIP_CAP = 96;

/** Planar distance from a cell to a point, measured to the cell's centre. */
const sprawl = (x, z, at) => Math.hypot(x + 0.5 - at[0], z + 0.5 - at[2]);

export class Crumble {
  constructor(world, seed) {
    this.world = world;
    // Its own stream, so changing world generation cannot reorder the collapse, while a seed still
    // rebuilds exactly the same keep and the same falls.
    this.rng = makeRng((seed ^ 0x2f6e2b1) >>> 0);
    this.enabled = true;
    this.reset(world);
  }

  /** A fresh clock. Every restart calls this beside building a new world. */
  reset(world) {
    this.world = world;
    this.clock = 0;
    this.timer = CRUMBLE.firstGap;
    this.gap = CRUMBLE.baseGap;
    /** Live marks by cell key: {x, y, z, age, progress, id}. */
    this.warnings = new Map();
    /** The preview ring, the cells most likely to be marked next. */
    this.front = [];
    /** Tumbling blocks and the chips a bite throws. */
    this.blocks = [];
    this.chips = [];
    this.collapsed = 0;
    /** When recent extra bites landed, so a single fall cannot become a landslide. */
    this.bites = [];
    this.previewClock = 0;
    /** The cell that gave way last; the erosion walks outward from it. */
    this.lastWound = null;
  }

  /**
   * The spawn disc is exempt: a run's first frame must always have ground below the player. An
   * opening that drops the camera into the void is a bug wearing the twist's clothes.
   */
  nearSpawn(x, z) {
    return sprawl(x, z, [ISLES.home.x, 0, ISLES.home.z]) < 2.8;
  }

  /**
   * May this cell be marked? It has to stand with open sky, sit on the rim, carry no live mark and
   * no fresh repair, and stay out from below the player.
   */
  canMark(spot, at) {
    const { x, y, z } = spot;
    if (this.world.get(x, y, z) === ID.AIR) return false;
    if (this.world.get(x, y + 1, z) !== ID.AIR) return false;

    let rim = false;
    for (const [dx, dz] of SIDES) {
      if (!this.world.isSolid(x + dx, y, z + dz)) {
        rim = true;
        break;
      }
    }
    if (!rim) return false;

    const key = keyOf(x, y, z);
    if (this.warnings.has(key)) return false;
    if (this.nearSpawn(x, z)) return false;

    const repairedAt = this.world.placedSites.get(key);
    if (repairedAt !== undefined && this.clock - repairedAt < CRUMBLE.repairGrace) return false;

    if (at) {
      // Not underfoot, and not on the row the feet stand in.
      if (sprawl(x, z, at) < 2.4 && y >= Math.floor(at[1]) - 1) return false;
    }
    return true;
  }

  /** Every markable rim cell, with its distance from the player, ready to sort. */
  poolOf(at) {
    const bunch = [];
    for (const spot of this.world.crustCells) {
      if (!this.canMark(spot, at)) continue;
      const distance = at ? sprawl(spot.x, spot.z, at) : 7.5;
      bunch.push({ x: spot.x, y: spot.y, z: spot.z, dist: distance, isle: spot.isle });
    }
    return bunch;
  }

  /**
   * Rebuild the preview ring: the rim cells about seven or eight blocks out, so the shimmer reads
   * as the near edge rather than as something behind the player.
   */
  rebuildFront(at) {
    const bunch = this.poolOf(at);
    bunch.sort((a, b) => Math.abs(a.dist - 7.5) - Math.abs(b.dist - 7.5));
    this.front = bunch.slice(0, CRUMBLE.maxWarnings);
  }

  /** Put a cell on the firing line. False when it cannot be marked. */
  putMark(spot, at) {
    if (!spot) return false;
    const key = keyOf(spot.x, spot.y, spot.z);
    if (this.warnings.has(key)) return false;
    const id = this.world.get(spot.x, spot.y, spot.z);
    if (id === ID.AIR) return false;
    this.warnings.set(key, { x: spot.x, y: spot.y, z: spot.z, age: 0, progress: 0, id });
    this.front = this.front.filter((edge) => keyOf(edge.x, edge.y, edge.z) !== key);
    return true;
  }

  /**
   * The block gives way. The marked cell always goes; most of the time the soil below it goes too,
   * which is what turns a pinhole into a bitten edge. No more than three extra bites in two seconds
   * keeps a burst reading as one collapse instead of a landslide.
   */
  breakAway(spot, events) {
    const key = keyOf(spot.x, spot.y, spot.z);
    const id = this.world.get(spot.x, spot.y, spot.z);
    this.warnings.delete(key);
    this.front = this.front.filter((edge) => keyOf(edge.x, edge.y, edge.z) !== key);
    if (id === ID.AIR) return;

    this.world.set(spot.x, spot.y, spot.z, ID.AIR);
    this.spawnFalling(spot.x, spot.y, spot.z, id, -1.4, 1);
    this.collapsed += 1;
    this.lastWound = { x: spot.x, z: spot.z };

    this.bites = this.bites.filter((stamp) => this.clock - stamp < 2);
    if (this.rng() < 0.65 && this.bites.length < 3) {
      const below = this.world.get(spot.x, spot.y - 1, spot.z);
      // An ember or the beacon core is load-bearing: the soil around it may fall, it may not, or
      // the middle isle could lose the very thing the run is about.
      const held = below === ID.AIR || below === ID.EMBER || below === ID.BEACON;
      if (!held) {
        this.bites.push(this.clock);
        this.world.set(spot.x, spot.y - 1, spot.z, ID.AIR);
        this.spawnFalling(spot.x, spot.y - 1, spot.z, below, -0.8, 0.9);
        this.flingChips(spot, below, 2);
      }
    }

    if (events && events.onCollapse) events.onCollapse(spot, id);
  }

  /** Small fragments flung up out of a fresh bite; they outrun the block they came from. */
  flingChips(spot, id, count) {
    for (let i = 0; i < count; i += 1) {
      if (this.chips.length >= CHIP_CAP) return;
      this.chips.push({
        x: spot.x + 0.2 + this.rng() * 0.6,
        y: spot.y - 0.6,
        z: spot.z + 0.2 + this.rng() * 0.6,
        vx: (this.rng() - 0.5) * 3,
        vy: 1 + this.rng() * 2.5,
        vz: (this.rng() - 0.5) * 3,
        life: 1.8,
        id,
        scale: 0.14 + this.rng() * 0.1,
        spin: this.rng() * 6,
      });
    }
  }

  /** A whole block on the way down, with enough spin and drift that the fall never looks lifted. */
  spawnFalling(x, y, z, id, vy, scale) {
    if (this.blocks.length >= BLOCK_CAP) this.blocks.shift();
    this.blocks.push({
      x: x + 0.5,
      y: y + 0.5,
      z: z + 0.5,
      vy,
      rx: this.rng() * 6,
      ry: this.rng() * 6,
      rz: this.rng() * 6,
      vrx: (this.rng() - 0.5) * 2.4,
      vry: (this.rng() - 0.5) * 2.4,
      id,
      scale,
      life: 8,
      t: 0,
    });
  }

  /** Integrate blocks and chips; both are dropped once they are well below the islands. */
  driftCubes(step) {
    for (let index = this.blocks.length - 1; index >= 0; index -= 1) {
      const cube = this.blocks[index];
      cube.vy -= 16 * step;
      cube.y += cube.vy * step;
      cube.x += Math.sin(cube.ry) * 0.05 * step;
      cube.rx += cube.vrx * step;
      cube.ry += cube.vry * step;
      cube.t += step;
      if (cube.y < -6) this.blocks.splice(index, 1);
    }
    for (let index = this.chips.length - 1; index >= 0; index -= 1) {
      const shard = this.chips[index];
      shard.life -= step;
      shard.vy -= 18 * step;
      shard.x += shard.vx * step;
      shard.y += shard.vy * step;
      shard.z += shard.vz * step;
      if (shard.life <= 0 || shard.y < -4) this.chips.splice(index, 1);
    }
  }

  /**
   * Rank a cell for the next mark; lower wins. Near the eight-block ring, in front rather than
   * behind, and a step or two out from the last wound so the bite walks along the rim.
   */
  weight(spot, at, gaze) {
    let rank = Math.abs(spot.dist - 8);

    if (gaze) {
      const dx = spot.x + 0.5 - at[0];
      const dz = spot.z + 0.5 - at[2];
      const length = Math.hypot(dx, dz) || 1;
      const facing = (dx * gaze[0] + dz * gaze[2]) / length;
      // Behind the player is still allowed, just four times less likely.
      rank += (1 - facing) * 6;
    }

    if (this.lastWound) {
      const spread = Math.hypot(spot.x - this.lastWound.x, spot.z - this.lastWound.z);
      rank += Math.abs(spread - 2.4);
    }
    return rank;
  }

  /** Choose the next mark from the six best-ranked candidates with one weighted draw. */
  drawCell(at, gaze, minDist, maxDist) {
    const bunch = this.poolOf(at).filter((spot) => spot.dist > minDist && spot.dist < maxDist);
    if (bunch.length === 0) return null;
    bunch.sort((a, b) => this.weight(a, at, gaze) - this.weight(b, at, gaze));
    const shortlist = bunch.slice(0, Math.min(6, bunch.length));
    return shortlist[Math.floor(this.rng() * shortlist.length)];
  }

  /**
   * One tick. events.onWarn and events.onCollapse are how the game adds sound and shake without this
   * file knowing what a speaker or a camera is.
   */
  update(step, at, events = {}) {
    this.driftCubes(step);
    if (!this.enabled) return;

    this.clock += step;
    // The island tightens as it dies: the gap shrinks linearly towards minGap.
    this.gap = Math.max(CRUMBLE.minGap, CRUMBLE.baseGap - this.clock * CRUMBLE.tighten);

    const gaze = events.look ?? null;
    this.timer -= step;
    if (this.timer <= 0) {
      this.timer = this.gap;
      if (this.warnings.size < CRUMBLE.maxWarnings) {
        const next = this.drawCell(at, gaze, 3.2, 26);
        if (next && this.putMark(next, at) && events.onWarn) events.onWarn(next);
      }
      // Past forty seconds the keep fails on two fronts. The live-mark cap is what keeps the
      // screen readable, so the second front only opens when there is room for it.
      if (this.clock > 40 && this.rng() < 0.4 && this.warnings.size < CRUMBLE.maxWarnings) {
        const extra = this.drawCell(at, gaze, 5, 30);
        if (extra && this.putMark(extra, at) && events.onWarn) events.onWarn(extra);
      }
      this.rebuildFront(at);
    }

    // Age the marks. A mark whose block was mined or replaced simply disappears.
    for (const [key, scar] of [...this.warnings]) {
      if (this.world.get(scar.x, scar.y, scar.z) === ID.AIR) {
        this.warnings.delete(key);
        continue;
      }
      scar.age += step;
      scar.progress = Math.min(1, scar.age / CRUMBLE.warning);
      if (scar.age >= CRUMBLE.warning) {
        this.warnings.delete(key);
        this.breakAway(scar, events);
      }
    }

    this.previewClock += step;
    if (this.previewClock > 0.6) {
      this.previewClock = 0;
      this.rebuildFront(at);
    }
  }

  /** Seconds until the next rim spot is marked, for the HUD's countdown. */
  nextIn() {
    return Math.max(0, this.timer);
  }

  /** How many blocks are visibly cracking right now. */
  warningCount() {
    return this.warnings.size;
  }

  /**
   * What the renderer paints on the blocks: a growing glowing crack on each mark, plus a soft pulse
   * on the preview ring. progress is the crack stage in the renderer's 0..1 range.
   */
  overlays() {
    const list = [];
    for (const scar of this.warnings.values()) {
      list.push({ x: scar.x, y: scar.y, z: scar.z, progress: scar.progress, preview: false });
    }
    // The preview breathes instead of filling: a preview that grew like a real crack would make
    // the edge look twice as urgent as it is.
    const breathe = 0.12 + Math.max(0, Math.sin(this.clock * 2.6)) * 0.35;
    for (const spot of this.front) {
      if (this.warnings.has(keyOf(spot.x, spot.y, spot.z))) continue;
      list.push({ x: spot.x, y: spot.y, z: spot.z, progress: breathe, preview: true });
    }
    return list;
  }

  /** The cubes the renderer draws in the air: falling blocks and their chips. */
  fallingCubes() {
    const cubes = this.blocks.map((cube) => ({
      x: cube.x, y: cube.y, z: cube.z, id: cube.id, scale: cube.scale,
      rx: cube.rx, ry: cube.ry, rz: cube.rz,
    }));
    for (const shard of this.chips) {
      cubes.push({
        x: shard.x, y: shard.y, z: shard.z, id: shard.id,
        // A shard shrinks as it dies, thinning the spray instead of cutting it off.
        scale: shard.scale * Math.min(1, shard.life),
        rx: shard.spin + shard.life * 2,
        ry: shard.spin,
        rz: 0,
      });
    }
    return cubes;
  }
}
