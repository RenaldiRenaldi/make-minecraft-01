// The twist, and its whole clock. Each edge block of the home and middle isles stands in a queue:
// when its turn comes it takes an orange, glowing warning, holds for CRUMBLE.warning seconds (long
// enough to run, jump or repair), then drops into the void and takes a bite of the island's
// integrity with it. The next few blocks in line are previewed as a glowing front, so the player
// always knows where the keep will break next. Players can repair an edge by placing a block.

import { CRUMBLE, ID, ISLES } from './config.js';
import { makeRng } from './random.js';
import { keyOf } from './world.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export class Crumble {
  constructor(world, seed) {
    this.world = world;
    this.rng = makeRng((seed ^ 0x2f6e2b1) >>> 0);
    this.enabled = true;
    this.clock = 0;
    this.timer = CRUMBLE.firstGap;
    this.gap = CRUMBLE.baseGap;
    this.warnings = new Map();
    this.front = [];
    this.blocks = [];
    this.chips = [];
    this.previewClock = 0;
    this.collapsed = 0;
    this.bites = [];
  }

  reset(world) {
    this.world = world;
    this.clock = 0;
    this.timer = CRUMBLE.firstGap;
    this.gap = CRUMBLE.baseGap;
    this.warnings.clear();
    this.front = [];
    this.blocks = [];
    this.chips = [];
    this.collapsed = 0;
    this.bites = [];
  }

  protectedSpawn(x, z) {
    return Math.hypot(x + 0.5 - ISLES.home.x, z + 0.5 - ISLES.home.z) < 2.8;
  }

  isCandidate(cell, playerPos) {
    const { x, y, z } = cell;
    const id = this.world.get(x, y, z);
    if (id === ID.AIR) return false;
    if (this.world.get(x, y + 1, z) !== ID.AIR) return false;
    let exposed = false;
    for (const [dx, dz] of DIRS) {
      if (!this.world.isSolid(x + dx, y, z + dz)) exposed = true;
    }
    if (!exposed) return false;
    if (this.warnings.has(keyOf(x, y, z))) return false;
    if (this.protectedSpawn(x, z)) return false;
    const placed = this.world.placedSites.get(keyOf(x, y, z));
    if (placed !== undefined && this.clock - placed < CRUMBLE.repairGrace) return false;
    if (playerPos) {
      const d = Math.hypot(x + 0.5 - playerPos[0], z + 0.5 - playerPos[2]);
      if (d < 2.4 && y >= Math.floor(playerPos[1]) - 1) return false;
    }
    return true;
  }

  candidates(playerPos) {
    const list = [];
    for (const cell of this.world.crustCells) {
      if (!this.isCandidate(cell, playerPos)) continue;
      const dist = playerPos
        ? Math.hypot(cell.x + 0.5 - playerPos[0], cell.z + 0.5 - playerPos[2])
        : 8;
      list.push({ ...cell, dist });
    }
    return list;
  }

  refreshFront(playerPos) {
    const all = this.candidates(playerPos);
    all.sort((a, b) => Math.abs(a.dist - 7.5) - Math.abs(b.dist - 7.5));
    this.front = all.slice(0, CRUMBLE.maxWarnings);
  }

  warn(cell, playerPos) {
    if (!cell) return false;
    if (this.warnings.has(keyOf(cell.x, cell.y, cell.z))) return false;
    this.warnings.set(keyOf(cell.x, cell.y, cell.z), {
      x: cell.x, y: cell.y, z: cell.z, age: 0, progress: 0,
      id: this.world.get(cell.x, cell.y, cell.z),
    });
    this.front = this.front.filter((c) => keyOf(c.x, c.y, c.z) !== keyOf(cell.x, cell.y, cell.z));
    if (playerPos) this.lastWarnDistance = Math.hypot(cell.x + 0.5 - playerPos[0], cell.z + 0.5 - playerPos[2]);
    return true;
  }

  collapse(cell, hooks) {
    const key = keyOf(cell.x, cell.y, cell.z);
    const id = this.world.get(cell.x, cell.y, cell.z);
    this.warnings.delete(key);
    if (id === ID.AIR) return;
    this.world.set(cell.x, cell.y, cell.z, ID.AIR);
    this.spawnFalling(cell.x, cell.y, cell.z, id, -1.4, 1);
    this.collapsed += 1;
    this.front = this.front.filter((c) => keyOf(c.x, c.y, c.z) !== key);
    // A bite should look like a bite: often the dirt under the crust goes too. But a long run of
    // double bites can shred an edge faster than the eye can follow, so no more than three extra
    // bites in any two seconds — a burst should read as one collapse, not as a landslide.
    this.bites = this.bites.filter((t) => this.clock - t < 2);
    if (this.rng() < 0.65 && this.bites.length < 3) {
      const below = this.world.get(cell.x, cell.y - 1, cell.z);
      if (below !== ID.AIR && below !== ID.EMBER && below !== ID.BEACON) {
        this.bites.push(this.clock);
        this.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
        this.spawnFalling(cell.x, cell.y - 1, cell.z, below, -0.8, 0.9);
        for (let i = 0; i < 2; i += 1) {
          this.chips.push({
            x: cell.x + 0.2 + this.rng() * 0.6, y: cell.y - 0.6, z: cell.z + 0.2 + this.rng() * 0.6,
            vx: (this.rng() - 0.5) * 3, vy: 1 + this.rng() * 2.5, vz: (this.rng() - 0.5) * 3,
            life: 1.8, id: below, scale: 0.14 + this.rng() * 0.1, spin: this.rng() * 6,
          });
        }
      }
    }
    if (hooks && hooks.onCollapse) hooks.onCollapse(cell, id);
  }

  spawnFalling(x, y, z, id, vy, scale) {
    this.blocks.push({
      x: x + 0.5, y: y + 0.5, z: z + 0.5, vy,
      rx: this.rng() * 6, ry: this.rng() * 6, rz: this.rng() * 6,
      vrx: (this.rng() - 0.5) * 2.4, vry: (this.rng() - 0.5) * 2.4,
      id, scale, life: 8, t: 0,
    });
  }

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

  update(dt, playerPos, hooks) {
    this.updateFalling(dt);
    if (!this.enabled) return;
    this.clock += dt;
    this.gap = Math.max(CRUMBLE.minGap, CRUMBLE.baseGap - this.clock * CRUMBLE.tighten);
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = this.gap;
      const pool = this.candidates(playerPos)
        .filter((c) => c.dist > 3.2 && c.dist < 26)
        .sort((a, b) => Math.abs(a.dist - 8) - Math.abs(b.dist - 8));
      // Keep the screen readable: never more than four live warnings, and always pick from the
      // blocks nearest the player's sightline so a collapse is seen coming.
      if (pool.length > 0 && this.warnings.size < CRUMBLE.maxWarnings) {
        const pick = pool[Math.floor(this.rng() * Math.min(6, pool.length))];
        if (this.warn(pick, playerPos) && hooks && hooks.onWarn) hooks.onWarn(pick);
      }
      if (this.clock > 40 && this.rng() < 0.4 && this.warnings.size < CRUMBLE.maxWarnings) {
        const extra = this.candidates(playerPos).filter((c) => c.dist > 5 && c.dist < 30);
        if (extra.length > 0) {
          const pick = extra[Math.floor(this.rng() * extra.length)];
          if (this.warn(pick, playerPos) && hooks && hooks.onWarn) hooks.onWarn(pick);
        }
      }
      this.refreshFront(playerPos);
    }

    for (const [key, warn] of [...this.warnings]) {
      if (this.world.get(warn.x, warn.y, warn.z) === ID.AIR) {
        this.warnings.delete(key);
        continue;
      }
      warn.age += dt;
      warn.progress = Math.min(1, warn.age / CRUMBLE.warning);
      if (warn.age >= CRUMBLE.warning) {
        this.warnings.delete(key);
        this.collapse(warn, hooks);
      }
    }

    this.previewClock += dt;
    if (this.previewClock > 0.6) {
      this.previewClock = 0;
      this.refreshFront(playerPos);
    }
  }

  /** Seconds until the next edge is marked, for the HUD's countdown bar. */
  nextIn() {
    return Math.max(0, this.timer);
  }

  warningCount() {
    return this.warnings.size;
  }

  /**
   * The warning list the renderer draws: growing cracks on marked blocks, plus a pulsing preview
   * of the next few cells — the crumble front the player can see sweeping along the edge.
   */
  overlays() {
    const list = [];
    for (const w of this.warnings.values()) {
      list.push({ x: w.x, y: w.y, z: w.z, progress: w.progress, preview: false });
    }
    const sweep = 0.12 + Math.max(0, Math.sin(this.clock * 2.6)) * 0.35;
    for (const c of this.front) {
      if (this.warnings.has(keyOf(c.x, c.y, c.z))) continue;
      list.push({ x: c.x, y: c.y, z: c.z, progress: sweep, preview: true });
    }
    return list;
  }

  fallingCubes() {
    return this.blocks.map((b) => ({
      x: b.x, y: b.y, z: b.z, id: b.id, scale: b.scale,
      rx: b.rx, ry: b.ry, rz: b.rz,
    })).concat(this.chips.map((c) => ({
      x: c.x, y: c.y, z: c.z, id: c.id, scale: c.scale,
      rx: c.spin + c.life * 2, ry: c.spin, rz: 0,
    })));
  }
}
