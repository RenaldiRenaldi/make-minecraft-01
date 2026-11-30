  // The clock that eats the island.
  //
  // Home and middle isles wear a top layer of turf, and every cell of that layer can be picked.
  // A picked cell cracks orange and holds the crack for CRUMBLE.warning seconds — a breath to step
  // back, jump away, or drop a block on it — then tears free and falls. Cells just behind it in the
  // queue shimmer faintly, so a fall is telegraphed instead of sudden.
  //
  // The draw is deliberately lopsided: close to the player, inside the direction they gaze, and a
  // stride away from the previous wound. The island therefore erodes along one edge the player can
  // read, rather than dropping blocks behind the camera. The answer is the placed block: a repair is
  // safe for CRUMBLE.repairGrace seconds, and setting one on a marked cell clears the mark.

  import { CRUMBLE, ID, ISLES } from './config.js';
  import { makeRng } from './random.js';
  import { keyOf } from './world.js';

  /** Flat neighbours; a cell missing any of these sits on the rim. */
  const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  /** Ceilings for the two transient lists, so a long run cannot grow them forever. */
  const BLOCK_LIMIT = 64;
  const CHIP_LIMIT = 96;

  /** Planar distance from a cell to a point, measured to the cell's centre. */
  const planar = (x, z, at) => Math.hypot(x + 0.5 - at[0], z + 0.5 - at[2]);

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
      /** A one-use delay attached to the next warning when Steady Ground is bought. */
      this.nextCollapseDelay = 0;
      /** The cell that gave way last; the erosion walks outward from it. */
      this.lastWound = null;
    }

    /**
     * The spawn disc is exempt: a run's first frame must always have ground below the player. An
     * opening that drops the camera into the void is a bug wearing the twist's clothes.
     */
    nearSpawn(x, z) {
      return planar(x, z, [ISLES.home.x, 0, ISLES.home.z]) < 2.8;
    }

    /**
     * May this cell be marked? It has to stand with open sky, sit on the rim, carry no live mark and
     * no fresh repair, and stay out from below the player.
     */
    canMark(cell, at) {
      const { x, y, z } = cell;
      if (this.world.get(x, y, z) === ID.AIR) return false;
      if (this.world.get(x, y + 1, z) !== ID.AIR) return false;

      let hasRim = false;
      for (const [dx, dz] of NEIGHBORS) {
        if (!this.world.isSolid(x + dx, y, z + dz)) {
          hasRim = true;
          break;
        }
      }
      if (!hasRim) return false;

      const key = keyOf(x, y, z);
      if (this.warnings.has(key)) return false;
      if (this.nearSpawn(x, z)) return false;

      const repairedAt = this.world.placedSites.get(key);
      if (repairedAt !== undefined && this.clock - repairedAt < CRUMBLE.repairGrace) return false;

      if (at) {
        // Not underfoot, and not on the row the feet stand in.
        if (planar(x, z, at) < 2.4 && y >= Math.floor(at[1]) - 1) return false;
      }
      return true;
    }

    /** Every markable rim cell, with its distance from the player, ready to sort. */
    poolOf(at) {
      const picks = [];
      for (const cell of this.world.crustCells) {
        if (!this.canMark(cell, at)) continue;
        const distance = at ? planar(cell.x, cell.z, at) : 7.5;
        picks.push({ x: cell.x, y: cell.y, z: cell.z, dist: distance, isle: cell.isle });
      }
      return picks;
    }

    /**
     * Rebuild the preview ring: the rim cells about seven or eight blocks out, so the shimmer reads
     * as the near edge rather than as something behind the player.
     */
    rebuildFront(at) {
      const picks = this.poolOf(at);
      picks.sort((a, b) => Math.abs(a.dist - 7.5) - Math.abs(b.dist - 7.5));
      this.front = picks.slice(0, CRUMBLE.maxWarnings);
    }

    /** Put a cell on the firing line. False when it cannot be marked. */
    putMark(cell, at) {
      if (!cell) return false;
      const key = keyOf(cell.x, cell.y, cell.z);
      if (this.warnings.has(key)) return false;
      const id = this.world.get(cell.x, cell.y, cell.z);
      if (id === ID.AIR) return false;
      const delay = this.nextCollapseDelay;
      this.nextCollapseDelay = 0;
      this.warnings.set(key, { x: cell.x, y: cell.y, z: cell.z, age: 0, delay, progress: 0, id });
      this.front = this.front.filter((edge) => keyOf(edge.x, edge.y, edge.z) !== key);
      return true;
    }

    /**
     * The block gives way. The marked cell always goes; most of the time the soil below it goes too,
     * which is what turns a pinhole into a bitten edge. No more than three extra bites in two seconds
     * keeps a burst reading as one collapse instead of a landslide.
     */
    breakAway(cell, events) {
      const key = keyOf(cell.x, cell.y, cell.z);
      const id = this.world.get(cell.x, cell.y, cell.z);
      this.warnings.delete(key);
      this.front = this.front.filter((edge) => keyOf(edge.x, edge.y, edge.z) !== key);
      if (id === ID.AIR) return;

      this.world.set(cell.x, cell.y, cell.z, ID.AIR);
      this.spawnFalling(cell.x, cell.y, cell.z, id, -1.4, 1);
      this.collapsed += 1;
      this.lastWound = { x: cell.x, z: cell.z };

      this.bites = this.bites.filter((stamp) => this.clock - stamp < 2);
      if (this.rng() < 0.65 && this.bites.length < 3) {
        const below = this.world.get(cell.x, cell.y - 1, cell.z);
        // An ember or the beacon core is load-bearing: the soil around it may fall, it may not, or
        // the middle isle could lose the very thing the run is about.
        const held = below === ID.AIR || below === ID.EMBER || below === ID.BEACON;
        if (!held) {
          this.bites.push(this.clock);
          this.world.set(cell.x, cell.y - 1, cell.z, ID.AIR);
          this.spawnFalling(cell.x, cell.y - 1, cell.z, below, -0.8, 0.9);
          this.flingChips(cell, below, 2);
        }
      }

      if (events && events.onCollapse) events.onCollapse(cell, id);
    }

    /** Small fragments flung up out of a fresh bite; they outrun the block they came from. */
    flingChips(cell, id, count) {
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

    /** A whole block on the way down, with enough spin and drift that the fall never looks lifted. */
    spawnFalling(x, y, z, id, vy, scale) {
      if (this.blocks.length >= BLOCK_LIMIT) this.blocks.shift();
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
        const block = this.blocks[index];
        block.vy -= 16 * step;
        block.y += block.vy * step;
        block.x += Math.sin(block.ry) * 0.05 * step;
        block.rx += block.vrx * step;
        block.ry += block.vry * step;
        block.t += step;
        if (block.y < -6) this.blocks.splice(index, 1);
      }
      for (let index = this.chips.length - 1; index >= 0; index -= 1) {
        const chip = this.chips[index];
        chip.life -= step;
        chip.vy -= 18 * step;
        chip.x += chip.vx * step;
        chip.y += chip.vy * step;
        chip.z += chip.vz * step;
        if (chip.life <= 0 || chip.y < -4) this.chips.splice(index, 1);
      }
    }

    /**
     * Rank a cell for the next mark; lower wins. Near the eight-block ring, in front rather than
     * behind, and a step or two out from the last wound so the bite walks along the rim.
     */
    weight(cell, at, gaze) {
      let rank = Math.abs(cell.dist - 8);

      if (gaze) {
        const dx = cell.x + 0.5 - at[0];
        const dz = cell.z + 0.5 - at[2];
        const length = Math.hypot(dx, dz) || 1;
        const facing = (dx * gaze[0] + dz * gaze[2]) / length;
        // Behind the player is still allowed, just four times less likely.
        rank += (1 - facing) * 6;
      }

      if (this.lastWound) {
        const spread = Math.hypot(cell.x - this.lastWound.x, cell.z - this.lastWound.z);
        rank += Math.abs(spread - 2.4);
      }
      return rank;
    }

    /** Choose the next mark from the six best-ranked candidates with one weighted draw. */
    drawCell(at, gaze, minDist, maxDist) {
      const picks = this.poolOf(at).filter((cell) => cell.dist > minDist && cell.dist < maxDist);
      if (picks.length === 0) return null;
      picks.sort((a, b) => this.weight(a, at, gaze) - this.weight(b, at, gaze));
      const shortlist = picks.slice(0, Math.min(6, picks.length));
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
      for (const [key, mark] of [...this.warnings]) {
        if (this.world.get(mark.x, mark.y, mark.z) === ID.AIR) {
          this.warnings.delete(key);
          continue;
        }
        if (mark.delay > 0) mark.delay = Math.max(0, mark.delay - step);
        else mark.age += step;
        mark.progress = Math.min(1, mark.age / CRUMBLE.warning);
        if (mark.age >= CRUMBLE.warning) {
          this.warnings.delete(key);
          this.breakAway(mark, events);
        }
      }

      this.previewClock += step;
      if (this.previewClock > 0.6) {
        this.previewClock = 0;
        this.rebuildFront(at);
      }
    }

    /** Delay the most urgent existing edge, or carry the delay onto the next one if none is marked. */
    delayNextCollapse(seconds) {
      const next = [...this.warnings.values()].sort((a, b) => b.age - a.age)[0];
      if (next) next.delay = (next.delay ?? 0) + seconds;
      else this.nextCollapseDelay += seconds;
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
      for (const mark of this.warnings.values()) {
        list.push({ x: mark.x, y: mark.y, z: mark.z, progress: mark.progress, preview: false });
      }
      // The preview breathes instead of filling: a preview that grew like a real crack would make
      // the edge look twice as urgent as it is.
      const breathe = 0.12 + Math.max(0, Math.sin(this.clock * 2.6)) * 0.35;
      for (const cell of this.front) {
        if (this.warnings.has(keyOf(cell.x, cell.y, cell.z))) continue;
        list.push({ x: cell.x, y: cell.y, z: cell.z, progress: breathe, preview: true });
      }
      return list;
    }

    /** The cubes the renderer draws in the air: falling blocks and their chips. */
    fallingCubes() {
      const cubes = this.blocks.map((block) => ({
        x: block.x, y: block.y, z: block.z, id: block.id, scale: block.scale,
        rx: block.rx, ry: block.ry, rz: block.rz,
      }));
      for (const chip of this.chips) {
        cubes.push({
          x: chip.x, y: chip.y, z: chip.z, id: chip.id,
          // A shard shrinks as it dies, thinning the spray instead of cutting it off.
          scale: chip.scale * Math.min(1, chip.life),
          rx: chip.spin + chip.life * 2,
          ry: chip.spin,
          rz: 0,
        });
      }
      return cubes;
    }
  }
