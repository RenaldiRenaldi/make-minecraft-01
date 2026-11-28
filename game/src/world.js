// The keep itself: a sparse voxel grid holding three sky islands, a pine-ish canopy, crystal embers
// on the middle isle, a beacon on the far isle and a haze of decorative islets. It also owns the
// keep's integrity — the share of the home and middle isles' top-layer blocks still standing — and
// the voxel raycast behind the pickaxe, the hammer and the block highlight.

import { BLOCKS, CHUNK, ID, ISLES, MINE, WORLD } from './config.js';
import { fbm2, forkRng, makeRng, valueNoise } from './random.js';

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
    this.torches = [];
    this.mine = null;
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

  /** Place a block, marking its chunk and every touching chunk for a mesh rebuild. */
  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return ID.AIR;
    const at = this.index(x, y, z);
    const previous = this.data[at];
    if (previous === id) return previous;
    this.data[at] = id;
    this.standingCache = null;
    this.markDirty(x, y, z);
    // A block on a chunk border also changes what its neighbour's mesh can see.
    if (x % CHUNK === 0) this.markDirty(x - 1, y, z);
    if (x % CHUNK === CHUNK - 1) this.markDirty(x + 1, y, z);
    if (y % CHUNK === 0) this.markDirty(x, y - 1, z);
    if (y % CHUNK === CHUNK - 1) this.markDirty(x, y + 1, z);
    if (z % CHUNK === 0) this.markDirty(x, y, z - 1);
    if (z % CHUNK === CHUNK - 1) this.markDirty(x, y, z + 1);
    return previous;
  }

  /** Write a cell during generation, with no dirty tracking. */
  raw(x, y, z, id) {
    if (!this.inside(x, y, z)) return;
    this.data[this.index(x, y, z)] = id;
  }

  generate() {
    for (const isle of Object.values(ISLES)) this.carveIsle(isle);
    this.buildHouse(ISLES.home);
    this.plantTree(ISLES.home.x + 5, ISLES.home.top + 1, ISLES.home.z - 1);
    this.scatterEmbers(ISLES.middle);
    this.buildBeacon(ISLES.beacon);
    this.buildLavaSea();
    this.scatterIslets();
    this.generateMine();
    this.collectCrust();
  }

  /**
   * The gold workings: a torch-lit tunnel driven through the rock under the home keep, with a
   * stair down from the turf. Ore sits in the walls, floor and roof, and the rock around the
   * tunnel is sealed, so the workings read as underground rather than as a hole punched through
   * the island.
   */
  generateMine() {
    const home = this.isles.find((isle) => isle.kind === 'home') ?? ISLES.home;
    const floor = MINE.floor;
    const roof = floor + MINE.height;
    const cx = Math.round(home.x);
    const cz = Math.round(home.z);
    const x0 = cx - MINE.west;
    const x1 = cx + MINE.east - 1;
    const z0 = cz - MINE.halfWidth;
    const z1 = cz + MINE.halfWidth;
    const carved = new Set();
    const dig = (x, y, z) => {
      if (!this.inside(x, y, z)) return;
      this.raw(x, y, z, ID.AIR);
      carved.add(keyOf(x, y, z));
    };

    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) {
        for (let y = floor; y < roof; y += 1) dig(x, y, z);
        // The floor is bedrock: a tunnel is no good with the void under the boards.
        if (!this.isSolid(x, floor - 1, z)) this.raw(x, floor - 1, z, ID.STONE);
      }
    }

    // A stair from the turf down to the tunnel, so the workings can be walked into and back out.
    const stairX0 = cx + 1;
    const stairX1 = cx + 3;
    for (let step = 0; step < MINE.steps; step += 1) {
      const z = z1 + MINE.steps - step;
      const y = floor + MINE.steps - 1 - step;
      for (let x = stairX0; x <= stairX1; x += 1) {
        for (let dy = 0; dy < MINE.height; dy += 1) dig(x, y + dy, z);
        if (!this.isSolid(x, y - 1, z)) this.raw(x, y - 1, z, ID.STONE);
      }
    }

    this.sealMine(carved, home);

    // Ore in the seam rock, in clusters: one glowing block reads as a stray, a seam reads as a
    // reason to swing the pickaxe.
    const rng = forkRng(this.seed, 'gold-mine');
    const shell = [];
    // The stair climbs through the far wall of the tunnel, so some shell cells are open air: ore
    // must never be dropped into a doorway the player has to walk through.
    const addShell = (x, y, z) => {
      if (carved.has(keyOf(x, y, z))) return;
      shell.push([x, y, z]);
    };
    for (let x = x0; x <= x1; x += 1) {
      for (let y = floor; y < roof; y += 1) {
        addShell(x, y, z0 - 1);
        addShell(x, y, z1 + 1);
      }
      addShell(x, floor - 1, cz);
      addShell(x, roof, cz);
    }
    for (let z = z0; z <= z1; z += 1) {
      for (let y = floor; y < roof; y += 1) addShell(x1 + 1, y, z);
    }
    for (let i = 0; i < MINE.seams; i += 1) {
      const [x, y, z] = shell[Math.floor(rng() * shell.length)];
      this.raw(x, y, z, ID.GOLD);
      if (rng() < 0.6) this.raw(x, y + (rng() < 0.5 ? 1 : -1), z, ID.GOLD);
    }
    // Dressed end wall: a tunnel should face rock, never the island's ragged rim, so any gap the
    // seal left at the face is filled before the ore goes in.
    for (let y = floor; y < roof; y += 1) {
      for (let z = z0 - 1; z <= z1 + 1; z += 1) {
        if (!this.isSolid(x1 + 1, y, z)) this.raw(x1 + 1, y, z, ID.STONE);
      }
    }

    // One fat, guaranteed seam in the end wall: the first thing a torch shows the player.
    for (const [y, z] of [[floor, cz], [floor + 1, cz], [floor + 1, cz - 1], [floor, cz + 1], [floor + 2, cz]]) {
      this.raw(x1 + 1, y, z, ID.GOLD);
    }

    // Wall torches, alternating sides: the only warm light down here besides the fire.
    this.torches = [];
    let side = -1;
    for (let x = x0 + 1; x <= x1; x += MINE.torchGap) {
      // The tunnel air runs from z0 to z1 + 1, so a bracket sits 0.16 in from the wall face it
      // hangs on instead of buried inside the rock.
      this.torches.push({
        x: x + 0.5,
        y: floor + MINE.height - 1.45,
        z: side < 0 ? z0 + 0.16 : z1 + 1 - 0.16,
        side,
      });
      side = -side;
    }

    this.mine = { x0, x1, z0, z1, floor, roof, cz };
  }

  /** Wall the workings in stone, so only the stair mouth opens to the sky. */
  sealMine(carved, home) {
    for (const key of carved) {
      const [x, y, z] = key.split(',').map(Number);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const ny = y + dy;
            if (ny >= home.top) continue;
            if (carved.has(keyOf(x + dx, ny, z + dz))) continue;
            const found = this.get(x + dx, ny, z + dz);
            if (found === ID.AIR) this.raw(x + dx, ny, z + dz, ID.STONE);
            // The shell is slate, not turf: left as found, the island's moss and grass bands show
            // through as bright green patches in a torch-lit tunnel, and the place changes climate.
            else if (found === ID.MOSS || found === ID.GRASS || found === ID.DIRT) {
              this.raw(x + dx, ny, z + dz, ID.STONE);
            }
          }
        }
      }
    }
  }

  /**
   * True when the camera is under rock rather than under sky. A canopy is no roof: leaves and bark
   * stop the count, so standing under the tree stays outdoors and stays bright.
   */
  undergroundAt(pos) {
    const x = Math.floor(pos[0]);
    const y = Math.floor(pos[1]);
    const z = Math.floor(pos[2]);
    let cover = 0;
    for (let dy = 2; dy <= 7; dy += 1) {
      const id = this.get(x, y + dy, z);
      const def = BLOCKS[id];
      if (!def || !def.solid) break;
      if (id === ID.LEAF || id === ID.BARK) break;
      cover += 1;
    }
    return cover >= 3;
  }

  /** The wall torches nearest a point, for the renderer's warm lights. */
  torchesNear(pos, max = 3) {
    return this.torches
      .map((torch) => ({ ...torch, dist: Math.hypot(torch.x - pos[0], torch.y - pos[1], torch.z - pos[2]) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, max);
  }

  /** A ragged, two-octave outline, so no island reads as a circle from above. */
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

        // The top layer decides the island's colour: pale stone for the beacon platform, moss
        // towards the rims and in random patches, turf everywhere else.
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

  /**
   * The little keep-house: pale stone walls with basalt corner posts, a plank roof, an open door
   * and amber windows that glow like embers. It is built from the same voxels as the island, so it
   * takes the same light, fog and shadows — and it stands on its own patch of bedrock, which is
   * why that patch never enters the crumble queue.
   */
  buildHouse(isle) {
    const cx = Math.round(isle.x) + 1;
    const cz = Math.round(isle.z) + 4;
    const x0 = cx - 1;
    const x1 = cx + 2;
    const z0 = cz - 1;
    const z1 = cz + 2;
    this.house = { x0, x1, z0, z1 };
    const base = isle.top + 1;

    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) {
        // Any cell the ragged outline left empty gets a stone footing, so the house never floats.
        if (!this.isSolid(x, isle.top, z)) this.raw(x, isle.top, z, ID.STONE);
        const edge = x === x0 || x === x1 || z === z0 || z === z1;
        if (!edge) continue;
        const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
        for (let dy = 0; dy < 3; dy += 1) {
          const y = base + dy;
          if (corner) this.raw(x, y, z, ID.BASALT);
          else if (dy === 2) this.raw(x, y, z, ID.PLANK);
          else this.raw(x, y, z, ID.PALE);
        }
      }
    }

    // Door on the south wall (it faces whoever walks up the keep), two ember-lit windows flanking.
    this.raw(cx, base, z0, ID.AIR);
    this.raw(cx, base + 1, z0, ID.AIR);
    this.raw(cx + 1, base + 1, z0, ID.WINDOW);
    for (const z of [z0 + 1, z0 + 2]) {
      this.raw(x0, base + 1, z, ID.WINDOW);
      this.raw(x1, base + 1, z, ID.WINDOW);
    }
    this.raw(cx, base + 1, z1, ID.WINDOW);

    // A stepped plank roof with one block of eaves, and a basalt chimney at the back corner.
    for (let x = x0 - 1; x <= x1 + 1; x += 1) {
      for (let z = z0 - 1; z <= z1 + 1; z += 1) this.raw(x, base + 3, z, ID.PLANK);
    }
    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) this.raw(x, base + 4, z, ID.PLANK);
    }
    for (let x = x0; x <= x1; x += 1) {
      for (let z = cz; z <= cz + 1; z += 1) this.raw(x, base + 4, z, ID.BASALT);
    }
    for (let dy = 3; dy <= 4; dy += 1) this.raw(x1, base + dy, z1 + 1, ID.BASALT);

    // Two plank flagstones at the door, so the way in reads from across the island.
    for (const x of [cx - 1, cx]) {
      if (this.get(x, isle.top, z0 - 1) !== ID.AIR) this.raw(x, isle.top, z0 - 1, ID.PLANK);
    }
  }

  /** The house's footing is bedrock, not turf: it is never part of the integrity count. */
  inHouse(x, z) {
    return Boolean(this.house)
      && x >= this.house.x0 && x <= this.house.x1
      && z >= this.house.z0 && z <= this.house.z1;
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

  /**
   * A slow sea of lava six blocks under the crossing to the beacon. It fills only empty sky, so
   * the islands hang above it and the bridge is the only way across.
   */
  buildLavaSea() {
    const cx = 49.5;
    const cz = 45.5;
    const r = 7.4;
    for (let y = 22; y >= 21; y -= 1) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
        for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z += 1) {
          if (Math.hypot(x - cx, z - cz) > r) continue;
          if (this.get(x, y, z) === ID.AIR) this.raw(x, y, z, ID.LAVA);
        }
      }
    }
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
      // One radius per islet, not one per cell: a decorative islet should be a small coherent disc
      // in the haze, not a speckled cloud of single blocks.
      const rad = r * (0.82 + rng() * 0.26);
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x += 1) {
        for (let z = Math.floor(cz - r - 1); z <= Math.ceil(cz + r + 1); z += 1) {
          const d = Math.hypot(x - cx, z - cz);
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

  /** Snapshot every top-layer cell of the home and middle isles: these are the blocks that fall. */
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
          if (isle.kind === 'home' && this.inHouse(x, z)) continue;
          const k = keyOf(x, isle.top, z);
          if (keys.has(k)) continue;
          keys.add(k);
          this.crustCells.push({ x, y: isle.top, z, isle: isle.kind });
        }
      }
    }
  }

  /**
   * Standing crust cells. The count is cached until a block changes: the HUD asks for the integrity
   * every frame, and only mining and collapses can move this number.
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
 * Amanatides & Woo voxel traversal: the first solid block along a ray, with the face normal crossed
 * to enter it. Used for the pickaxe, the hammer and the block highlight.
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
    // Step into whichever neighbouring cell plane the ray reaches first.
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
