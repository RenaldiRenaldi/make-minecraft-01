// The keep itself: a sparse voxel grid holding three sky islands, a pine-ish canopy, crystal
// embers on the middle isle and a beacon on the far isle, plus a scatter of decorative islets in
// the haze. It also owns the keep's integrity — the share of the home and middle isles' top-layer
// blocks that still exist — and the voxel raycast the player's pickaxe and hammer use.

import { BLOCKS, CHUNK, ID, ISLES, WORLD } from './config.js';
import { fbm2, makeRng, valueNoise } from './random.js';

export const keyOf = (x, y, z) => `${x},${y},${z}`;

function isTreeBlock(id) {
  return id === ID.BARK || id === ID.LEAF;
}

export class World {
  constructor(seed) {
    this.seed = seed;
    this.sx = WORLD.sx;
    this.sy = WORLD.sy;
    this.sz = WORLD.sz;
    this.data = new Uint8Array(this.sx * this.sy * this.sz);
    this.dirty = new Set();
    this.isles = [];
    this.crustCells = [];
    this.placedSites = new Map();
    this.standingCache = null;
    this.rng = makeRng(seed);
    this.noise = valueNoise(seed ^ 0x9e3779b9);
    this.generate();
    this.initialCrust = this.countCrust();
    this.beacon = this.findBeacon();
    this.middleEmbers = this.findEmbers();
  }

  index(x, y, z) {
    return x + this.sx * (z + this.sz * y);
  }

  inside(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return ID.AIR;
    return this.data[this.index(x, y, z)];
  }

  isSolid(x, y, z) {
    const id = this.get(x, y, z);
    return id !== ID.AIR && BLOCKS[id] !== undefined && BLOCKS[id].solid;
  }

  chunkKey(cx, cy, cz) {
    return `${cx},${cy},${cz}`;
  }

  markDirty(x, y, z) {
    const cx = Math.floor(x / CHUNK);
    const cy = Math.floor(y / CHUNK);
    const cz = Math.floor(z / CHUNK);
    this.dirty.add(this.chunkKey(cx, cy, cz));
  }

  /** Place a block, marking its chunk and any touching chunk for a mesh rebuild. */
  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return ID.AIR;
    const at = this.index(x, y, z);
    const previous = this.data[at];
    if (previous === id) return previous;
    this.data[at] = id;
    this.standingCache = null;
    this.markDirty(x, y, z);
    if (x % CHUNK === 0) this.markDirty(x - 1, y, z);
    if (x % CHUNK === CHUNK - 1) this.markDirty(x + 1, y, z);
    if (y % CHUNK === 0) this.markDirty(x, y - 1, z);
    if (y % CHUNK === CHUNK - 1) this.markDirty(x, y + 1, z);
    if (z % CHUNK === 0) this.markDirty(x, y, z - 1);
    if (z % CHUNK === CHUNK - 1) this.markDirty(x, y, z + 1);
    return previous;
  }

  /** Set without dirtying (generation only). */
  raw(x, y, z, id) {
    if (!this.inside(x, y, z)) return;
    this.data[this.index(x, y, z)] = id;
  }

  generate() {
    for (const isle of Object.values(ISLES)) this.carveIsle(isle);
    this.plantTree(ISLES.home.x + 2, ISLES.home.top + 1, ISLES.home.z - 3);
    this.scatterEmbers(ISLES.middle);
    this.buildBeacon(ISLES.beacon);
    this.scatterIslets();
    this.collectCrust();
  }

  /** A ragged, two-octave outline so no island reads as a circle from above. */
  radiusAt(isle, x, z) {
    const n = fbm2(this.noise, x * 0.22 + 13.7, z * 0.22 - 5.1);
    return isle.r * (0.86 + n * 0.16);
  }

  carveIsle(isle) {
    const r = isle.r;
    const minX = Math.floor(isle.x - r - 3);
    const maxX = Math.ceil(isle.x + r + 3);
    const minZ = Math.floor(isle.z - r - 3);
    const maxZ = Math.ceil(isle.z + r + 3);
    isle.startY = isle.top;
    for (let x = minX; x <= maxX; x += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const dx = x - isle.x;
        const dz = z - isle.z;
        const d = Math.hypot(dx, dz);
        const rad = this.radiusAt(isle, x, z);
        if (d > rad) continue;
        const t = 1 - d / rad;
        const wobble = this.noise(x * 0.24 + 4.2, z * 0.24 + 9.3);
        const depth = 2 + Math.round(Math.pow(t, 0.72) * (8 + r * 0.35) + wobble * 2.2);

        let topId = ID.GRASS;
        if (isle.kind === 'beacon') topId = d < 2.4 ? ID.PALE : ID.GRASS;
        else if (t < 0.16 && this.rng() < 0.5) topId = ID.MOSS;
        else if (this.rng() < 0.045) topId = ID.MOSS;
        this.raw(x, isle.top, z, topId);

        for (let dy = 1; dy <= depth; dy += 1) {
          const y = isle.top - dy;
          let id = ID.STONE;
          if (dy <= 2) id = ID.DIRT;
          else if (dy >= depth) id = ID.DEEP;
          else if (dy === depth - 1) id = ID.MOSS;
          else if (this.rng() < 0.07) id = ID.BASALT;
          this.raw(x, y, z, id);
        }
      }
    }
    this.isles.push(isle);
  }

  plantTree(x, y, z) {
    const height = 5;
    for (let i = 0; i < height; i += 1) this.raw(x, y + i, z, ID.BARK);
    const crownY = y + height - 1;
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        for (let dy = 0; dy <= 2; dy += 1) {
          const d = Math.abs(dx) + Math.abs(dz) + dy;
          if (d > 4) continue;
          if (dx === 0 && dz === 0 && dy < 2) continue;
          const bx = x + dx;
          const by = crownY + dy - 1;
          const bz = z + dz;
          if (this.get(bx, by, bz) === ID.AIR) this.raw(bx, by, bz, ID.LEAF);
        }
      }
    }
    this.raw(x, y + height, z, ID.LEAF);
    this.raw(x + 1, y + height - 2, z + 1, ID.LEAF);
  }

  scatterEmbers(isle) {
    const spots = [
      [isle.x - 1, isle.z - 1],
      [isle.x + 2, isle.z],
      [isle.x, isle.z + 2],
    ];
    for (const [x, z] of spots) {
      this.raw(Math.round(x), isle.top + 1, Math.round(z), ID.EMBER);
      this.raw(Math.round(x), isle.top, Math.round(z), ID.PALE);
    }
    // Two pale shards frame the embers, so the middle isle reads as a landmark in the haze.
    this.raw(Math.round(isle.x) - 2, isle.top + 1, Math.round(isle.z) + 1, ID.PALE);
    this.raw(Math.round(isle.x) - 2, isle.top + 2, Math.round(isle.z) + 1, ID.PALE);
    this.raw(Math.round(isle.x) + 3, isle.top + 1, Math.round(isle.z) - 1, ID.DEEP);
    isle.emberSpots = spots.map(([x, z]) => ({ x: Math.round(x), y: isle.top + 1, z: Math.round(z) }));
  }

  buildBeacon(isle) {
    const cx = Math.round(isle.x);
    const cz = Math.round(isle.z);
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        if (Math.abs(dx) + Math.abs(dz) > 3) continue;
        this.raw(cx + dx, isle.top, cz + dz, ID.PALE);
      }
    }
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        this.raw(cx + dx, isle.top + 1, cz + dz, ID.PALE);
      }
    }
    this.raw(cx, isle.top + 2, cz, ID.PALE);
    this.raw(cx, isle.top + 3, cz, ID.BEACON);
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      this.raw(cx + dx, isle.top + 1, cz + dz, ID.MOSS);
      this.raw(cx + dx, isle.top + 2, cz + dz, ID.PALE);
    }
    isle.beaconCell = { x: cx, y: isle.top + 3, z: cz };
    isle.beaconBase = { x: cx, y: isle.top + 1, z: cz };
  }

  scatterIslets() {
    const rng = makeRng(this.seed ^ 0x51ed2701);
    const spots = [
      [-26, -10, 12, 2.8], [22, -26, 38, 2.2], [-20, 30, 44, 3.2],
      [34, 18, 16, 2.0], [-38, 8, 28, 2.4], [6, -38, 52, 3.0],
    ];
    for (const [dx, dz, y, r] of spots) {
      const cx = Math.round(ISLES.home.x + dx);
      const cz = Math.round(ISLES.home.z + dz);
      if (cx < 4 || cz < 4 || cx > this.sx - 5 || cz > this.sz - 5) continue;
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x += 1) {
        for (let z = Math.floor(cz - r - 1); z <= Math.ceil(cz + r + 1); z += 1) {
          const d = Math.hypot(x - cx, z - cz);
          const rad = r * (0.8 + rng() * 0.3);
          if (d > rad) continue;
          const depth = 1 + Math.round(Math.pow(1 - d / rad, 0.8) * (3 + rng() * 4));
          this.raw(x, y, z, rng() < 0.35 ? ID.MOSS : ID.GRASS);
          for (let dy = 1; dy <= depth; dy += 1) {
            this.raw(x, y - dy, z, dy > depth - 2 ? ID.DEEP : ID.STONE);
          }
        }
      }
    }
  }

  collectCrust() {
    this.crustCells.length = 0;
    for (const isle of this.isles) {
      if (isle.kind === 'beacon') continue;
      const keys = new Set();
      const r = Math.ceil(isle.r) + 3;
      for (let x = Math.floor(isle.x - r); x <= Math.ceil(isle.x + r); x += 1) {
        for (let z = Math.floor(isle.z - r); z <= Math.ceil(isle.z + r); z += 1) {
          const id = this.get(x, isle.top, z);
          if (id === ID.AIR || isTreeBlock(id) || id === ID.EMBER || id === ID.BEACON) continue;
          const k = keyOf(x, isle.top, z);
          if (keys.has(k)) continue;
          keys.add(k);
          this.crustCells.push({ x, y: isle.top, z, isle: isle.kind });
        }
      }
    }
  }

  /**
   * Standing crust cells. The count is cached until a block changes: the HUD asks for integrity
   * every frame, but mining and collapses are the only things that can move this number.
   */
  countCrust() {
    if (this.standingCache !== null) return this.standingCache;
    let n = 0;
    for (const cell of this.crustCells) {
      const id = this.get(cell.x, cell.y, cell.z);
      if (id !== ID.AIR && !isTreeBlock(id)) n += 1;
    }
    this.standingCache = n;
    return n;
  }

  integrity() {
    if (!this.initialCrust) return 100;
    return Math.max(0, Math.min(100, (this.countCrust() / this.initialCrust) * 100));
  }

  findBeacon() {
    const isle = this.isles.find((i) => i.kind === 'beacon');
    return isle ? isle.beaconCell : { x: 56, y: 29, z: 50 };
  }

  findEmbers() {
    const isle = this.isles.find((i) => i.kind === 'middle');
    return isle && isle.emberSpots ? isle.emberSpots : [];
  }

  /** The island whose top layer holds a cell, if any (used by the repair toast and the HUD). */
  islandAtTop(x, z) {
    for (const isle of this.isles) {
      if (Math.hypot(x + 0.5 - isle.x, z + 0.5 - isle.z) <= isle.r + 2) return isle;
    }
    return null;
  }
}

/**
 * Amanatides & Woo voxel traversal: the first solid block along a ray, with the face normal that
 * was crossed to enter it. Used for the pickaxe, the hammer and the block highlight.
 */
export function raycast(world, origin, dir, maxDist = 6) {
  let x = Math.floor(origin[0]);
  let y = Math.floor(origin[1]);
  let z = Math.floor(origin[2]);
  const stepX = dir[0] > 0 ? 1 : -1;
  const stepY = dir[1] > 0 ? 1 : -1;
  const stepZ = dir[2] > 0 ? 1 : -1;
  const invX = dir[0] !== 0 ? Math.abs(1 / dir[0]) : Infinity;
  const invY = dir[1] !== 0 ? Math.abs(1 / dir[1]) : Infinity;
  const invZ = dir[2] !== 0 ? Math.abs(1 / dir[2]) : Infinity;
  let tMaxX = dir[0] !== 0 ? ((stepX > 0 ? x + 1 - origin[0] : origin[0] - x) * invX) : Infinity;
  let tMaxY = dir[1] !== 0 ? ((stepY > 0 ? y + 1 - origin[1] : origin[1] - y) * invY) : Infinity;
  let tMaxZ = dir[2] !== 0 ? ((stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) * invZ) : Infinity;
  let normal = [0, 0, 0];
  let t = 0;
  for (let guard = 0; guard < 128; guard += 1) {
    if (world.isSolid(x, y, z)) {
      return { x, y, z, id: world.get(x, y, z), normal, distance: t };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += invX;
      normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += invY;
      normal = [0, -stepY, 0];
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += invZ;
      normal = [0, 0, -stepZ];
    }
    if (t > maxDist) return null;
  }
  return null;
}
