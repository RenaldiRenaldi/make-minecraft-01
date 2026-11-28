// The twist, and the clock that drives it.
//
// Every turf cell on the home and middle isles stands in a queue. When a cell's turn comes it takes
// an orange fracture and holds it for CRUMBLE.warning seconds — long enough to run, jump or drop a
// block on it — and then it tears away and falls into the void, taking a bite of the keep's
// integrity with it. The next few cells in line show a faint preview sweep, so the player can read
// where the keep is about to fail instead of losing the island to a surprise.
//
// The queue is deliberately biased. Cells are picked near the player, in the half of the island
// they are facing, and slightly further out than the last wound, so the erosion reads as one edge
// being eaten away rather than as blocks disappearing at random behind the camera.
//
// Repairing is the counter-play: a block placed by the player is safe for CRUMBLE.repairGrace
// seconds, and placing a block on a marked cell cancels the warning immediately.

import { CRUMBLE, ID, ISLES } from './config.js';
import { makeRng } from './random.js';
import { keyOf } from './world.js';

/** The four in-plane neighbours, used to decide whether a cell is on the rim. */
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Never let the fall list grow without bound, however long a run lasts. */
const FALL_LIMIT = 64;
const CHIP_LIMIT = 96;

export class Crumble {
  constructor(world, seed) {
    this.world = world;
    // Its own stream, so a change to world generation cannot reshuffle the collapse order and a
    // staged screenshot is reproducible for a given seed.
    this.rng = makeRng((seed ^ 0x2f6e2b1) >>> 0);
    this.enabled = true;
    this.reset(world);
  }

  /** Clear the clock and everything in the air; called on every restart. */
  reset(world) {
    this.world = world;
    this.clock = 0;
    this.timer = CRUMBLE.firstGap;
    this.gap = CRUMBLE.baseGap;
    /** Marked cells, keyed by position, holding their age and the block they will drop. */
    this.warnings = new Map();
    /** The preview sweep: cells that will be marked soon, drawn faintly. */
    this.front = [];
    /** Blocks tumbling into the void, and the small chips thrown off by a bite. */
    this.blocks = [];
    this.chips = [];
    this.collapsed = 0;
    /** Timestamps of the recent extra bites, so one collapse cannot become a landslide. */
    this.bites = [];
    this.previewClock = 0;
    /** Where the last block came away, so the next warning can follow the wound outward. */
    this.lastWound = null;
  }

  /**
   * The spawn pad is never eaten: the player must always have somewhere to land on the first
   * frame of a run, and a keep that opens by dropping the ground under the camera is not a twist,
   * it is a bug the player cannot see.
   */
  protectedSpawn(x, z) {
    return Math.hypot(x + 0.5 - ISLES.home.x, z + 0.5 - ISLES.home.z) < 2.8;
  }

  /**
   * Can this cell be marked? It has to be a live turf block with open sky above, on the rim of its
   * island, not already marked, not freshly repaired, and not under the player's feet.
   */
  isCandidate(cell, playerPos) {
    const { x, y, z } = cell;
    if (this.world.get(x, y, z) === ID.AIR) return false;
    // A block with something on top of it is covered ground, not an edge.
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
    if (this.protectedSpawn(x, z)) return false;

    // A repair has to mean something: twelve seconds of safety, then it is fair game again.
    const placedAt = this.world.placedSites.get(key);
    if (placedAt !== undefined && this.clock - placedAt < CRUMBLE.repairGrace) return false;

    if (playerPos) {
      const reach = Math.hypot(x + 0.5 - playerPos[0], z + 0.5 - playerPos[2]);
      // Never directly underfoot, and never on the row the player's feet are standing in.
      if (reach < 2.4 && y >= Math.floor(playerPos[1]) - 1) return false;
    }
    return true;
  }

  /** Every markable rim cell, with its distance from the player for the picker to sort on. */
  candidates(playerPos) {
    const list = [];
    for (const cell of this.world.crustCells) {
      if (!this.isCandidate(cell, playerPos)) continue;
      const dist = playerPos
        ? Math.hypot(cell.x + 0.5 - playerPos[0], cell.z + 0.5 - playerPos[2])
        : 7.5;
      list.push({ x: cell.x, y: cell.y, z: cell.z, dist, isle: cell.isle });
    }
    return list;
  }

  /**
   * Rebuild the preview sweep. Preview cells are rim cells seven-ish blocks away — the ring the
   * player is most likely to be looking at — so the sweep sits on the visible edge of the island
   * rather than on a rim half a screen behind them.
   */
  refreshFront(playerPos) {
    const pool = this.candidates(playerPos);
    pool.sort((a, b) => Math.abs(a.dist - 7.5) - Math.abs(b.dist - 7.5));
    this.front = pool.slice(0, CRUMBLE.maxWarnings);
  }

  /** Put a cell on the firing line. Returns false if it could not be marked. */
  warn(cell, playerPos) {
    if (!cell) return false;
    const key = keyOf(cell.x, cell.y, cell.z);
    if (this.warnings.has(key)) return false;
    const id = this.world.get(cell.x, cell.y, cell.z);
    if (id === ID.AIR) return false;
    this.warnings.set(key, { x: cell.x, y: cell.y, z: cell.z, age: 0, progress: 0, id });
    this.front = this.front.filter((c) => keyOf(c.x, c.y, c.z) !== key);
    return true;
  }

  /**
   * The block gives way. The cell itself always goes; often the soil under it goes too, which is
   * what turns a clean hole into a bitten edge — but at most three extra bites in any two seconds,
   * so a burst of damage still reads as one collapse.
   */
  collapse(cell, hooks) {
    const key = keyOf(cell.x, cell.y, cell.z);
    const id = this.world.get(cell.x, cell.y, cell.z);
    this.warnings.delete(key);
    this.front = this.front.filter((c) => keyOf(c.x, c.y, c.z) !== key);
    if (id === ID.AIR) return;

    this.world.set(cell.x, cell.y, cell.z, ID.AIR);
    this.spawnFalling(cell.x, cell.y, cell.z, id, -1.4, 1);
    this.collapsed += 1;
    this.lastWound = { x: cell.x, z: cell.z };

    this.bites = this.bites.filter((stamp) => this.clock - stamp < 2);
    if (this.rng() < 0.65 && this.bites.length < 3) {
      const under = this.world.get(cell.x, cell.y - 1, cell.z);
      // Ember and beacon cores are load-bearing goal pieces; the soil around them may fall, they
      // may not, or the middle isle could lose the thing the player was sent to collect.
      const keep = under === ID.AIR || under === ID.EMBER || under === ID.BEACON;
      if (!keep) {
        this.bites.push(this.clock);
        this.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
        this.spawnFalling(cell.x, cell.y - 1, cell.z, under, -0.8, 0.9);
        this.throwChips(cell, under, 2);
      }
    }

    if (hooks && hooks.onCollapse) hooks.onCollapse(cell, id);
  }

  /** Small fragments thrown up and out of a fresh bite; they fall faster than the blocks do. */
  throwChips(cell, id, count) {
    for (let i = 0; i < count; i += 1) {
      if (this.chips.length >= CHIP_LIMIT) return;
      this.chips.push({
        x: cell.x + 0.2 + this.rng() * 0.6,
        y: cell.y - 0.6,
        z: cell.z + 0.2 + this.rng() * 0.6,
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

  /** A whole block on its way down: it keeps a little sideways drift so a fall is never a lift. */
  spawnFalling(x, y, z, id, vy, scale) {
    if (this.blocks.length >= FALL_LIMIT) this.blocks.shift();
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

  /** Integrate the falling blocks and chips. They are gone once they are well below the void. */
  updateFalling(dt) {
    for (let i = this.blocks.length - 1; i >= 0; i -= 1) {
      const b = this.blocks[i];
      b.vy -= 16 * dt;
      b.y += b.vy * dt;
      b.x += Math.sin(b.ry) * 0.05 * dt;
      b.rx += b.vrx * dt;
      b.ry += b.vry * dt;
      b.t += dt;
      if (b.y < -6) this.blocks.splice(i, 1);
    }
    for (let i = this.chips.length - 1; i >= 0; i -= 1) {
      const c = this.chips[i];
      c.life -= dt;
      c.vy -= 18 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      if (c.life <= 0 || c.y < -4) this.chips.splice(i, 1);
    }
  }

  /**
   * Score a candidate as the next warning. Lower is better: near, but not on, the player; in front
   * of them rather than behind; and a touch further out than the last wound, so the bite spreads
   * along the rim the player is already watching instead of teleporting across the island.
   */
  score(cell, playerPos, look) {
    // Prefer the ring at about eight blocks: close enough to be legible, far enough to be fair.
    let s = Math.abs(cell.dist - 8);
    if (look) {
      const dx = cell.x + 0.5 - playerPos[0];
      const dz = cell.z + 0.5 - playerPos[2];
      const len = Math.hypot(dx, dz) || 1;
      const facing = (dx * look[0] + dz * look[2]) / len;
      // A cell behind the player is still legal, just four times less likely to be chosen.
      s += (1 - facing) * 6;
    }
    if (this.lastWound) {
      const spread = Math.hypot(cell.x - this.lastWound.x, cell.z - this.lastWound.z);
      s += Math.abs(spread - 2.4);
    }
    return s;
  }

  /** Pick the next cell to mark, weighted by score, from a short list of the best candidates. */
  pick(playerPos, look, minDist, maxDist) {
    const pool = this.candidates(playerPos).filter((c) => c.dist > minDist && c.dist < maxDist);
    if (pool.length === 0) return null;
    pool.sort((a, b) => this.score(a, playerPos, look) - this.score(b, playerPos, look));
    const shortlist = pool.slice(0, Math.min(6, pool.length));
    return shortlist[Math.floor(this.rng() * shortlist.length)];
  }

  /**
   * One step of the clock. `hooks.onWarn` and `hooks.onCollapse` let the game add sound and shake
   * without this file knowing what a speaker or a camera is.
   */
  update(dt, playerPos, hooks = {}) {
    this.updateFalling(dt);
    if (!this.enabled) return;

    this.clock += dt;
    // The keep tightens as it dies: the gap shrinks linearly from baseGap to minGap.
    this.gap = Math.max(CRUMBLE.minGap, CRUMBLE.baseGap - this.clock * CRUMBLE.tighten);

    const look = hooks.look ?? null;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = this.gap;
      if (this.warnings.size < CRUMBLE.maxWarnings) {
        const next = this.pick(playerPos, look, 3.2, 26);
        if (next && this.warn(next, playerPos) && hooks.onWarn) hooks.onWarn(next);
      }
      // Past forty seconds the island is failing on two fronts, not one. The cap on live marks is
      // what keeps the screen readable, so the extra mark only lands when there is room for it.
      if (this.clock > 40 && this.rng() < 0.4 && this.warnings.size < CRUMBLE.maxWarnings) {
        const extra = this.pick(playerPos, look, 5, 30);
        if (extra && this.warn(extra, playerPos) && hooks.onWarn) hooks.onWarn(extra);
      }
      this.refreshFront(playerPos);
    }

    // Age the marks. A mark whose block was mined, or replaced, is dropped without a collapse.
    for (const [key, mark] of [...this.warnings]) {
      if (this.world.get(mark.x, mark.y, mark.z) === ID.AIR) {
        this.warnings.delete(key);
        continue;
      }
      mark.age += dt;
      mark.progress = Math.min(1, mark.age / CRUMBLE.warning);
      if (mark.age >= CRUMBLE.warning) {
        this.warnings.delete(key);
        this.collapse(mark, hooks);
      }
    }

    this.previewClock += dt;
    if (this.previewClock > 0.6) {
      this.previewClock = 0;
      this.refreshFront(playerPos);
    }
  }

  /** Seconds until the next rim block is marked, for the HUD's countdown bar. */
  nextIn() {
    return Math.max(0, this.timer);
  }

  /** How many blocks are visibly cracking right now. */
  warningCount() {
    return this.warnings.size;
  }

  /**
   * What the renderer draws on the blocks themselves: a growing, glowing crack for every mark,
   * plus a softly pulsing preview of the cells that are next in line. Progress is the crack stage,
   * in the renderer's own 0..1 range.
   */
  overlays() {
    const list = [];
    for (const mark of this.warnings.values()) {
      list.push({ x: mark.x, y: mark.y, z: mark.z, progress: mark.progress, preview: false });
    }
    // The preview breathes rather than grows: it is a warning of a warning, and a preview that
    // filled up like a real mark would make the edge look twice as urgent as it is.
    const breathe = 0.12 + Math.max(0, Math.sin(this.clock * 2.6)) * 0.35;
    for (const cell of this.front) {
      if (this.warnings.has(keyOf(cell.x, cell.y, cell.z))) continue;
      list.push({ x: cell.x, y: cell.y, z: cell.z, progress: breathe, preview: true });
    }
    return list;
  }

  /** The cubes the renderer draws in the air: falling blocks plus their chips. */
  fallingCubes() {
    const cubes = this.blocks.map((b) => ({
      x: b.x, y: b.y, z: b.z, id: b.id, scale: b.scale,
      rx: b.rx, ry: b.ry, rz: b.rz,
    }));
    for (const chip of this.chips) {
      cubes.push({
        x: chip.x, y: chip.y, z: chip.z, id: chip.id,
        // Chips shrink as they die, so the spray thins out instead of stopping abruptly.
        scale: chip.scale * Math.min(1, chip.life),
        rx: chip.spin + chip.life * 2,
        ry: chip.spin,
        rz: 0,
      });
    }
    return cubes;
  }
}
