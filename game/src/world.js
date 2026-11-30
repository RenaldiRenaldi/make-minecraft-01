// The keep itself: a sparse voxel grid holding three sky islands, a pine-ish canopy, crystal embers
// on the middle isle, a beacon on the far isle and a haze of decorative islets. It also owns the
// keep's integrity — the share of the home and middle isles' top-layer blocks still standing — and
// the voxel raycast behind the pickaxe, the hammer and the block highlight.

import { BLOCKS, CHUNK, ID, ISLES, MINE, WORLD } from './config.js';
import { fbm2, forkRng, makeRng, valueNoise } from './random.js';

export const keyOf = (x, y, z) => `${x},${y},${z}`;

function isWood(id) {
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

  offset(x, y, z) {
    return x + this.sx * (z + this.sz * y);
  }

  inside(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return ID.AIR;
    return this.data[this.offset(x, y, z)];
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
    const slot = this.offset(x, y, z);
    const previous = this.data[slot];
    if (previous === id) return previous;
    this.data[slot] = id;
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
    this.data[this.offset(x, y, z)] = id;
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
   * The gold workings: a torch-lit tunnel driven through the rock under the home keep, with a stair
   * down from the turf. Ore sits in the walls, floor and roof, and the rock around the tunnel is
   * sealed, so the workings read as underground rather than as a hole punched through the island.
   */
  generateMine() {
    const home = this.isles.find((isle) => isle.kind === 'home') ?? ISLES.home;
    const floorY = MINE.floor;
    const roofY = floorY + MINE.height;
    const centreX = Math.round(home.x);
    const centreZ = Math.round(home.z);
    const west = centreX - MINE.west;
    const east = centreX + MINE.east - 1;
    const nearZ = centreZ - MINE.halfWidth;
    const farZ = centreZ + MINE.halfWidth;
    const carved = new Set();
    const hollow = (x, y, z) => {
      if (!this.inside(x, y, z)) return;
      this.raw(x, y, z, ID.AIR);
      carved.add(keyOf(x, y, z));
    };

    for (let x = west; x <= east; x += 1) {
      for (let z = nearZ; z <= farZ; z += 1) {
        for (let y = floorY; y < roofY; y += 1) hollow(x, y, z);
        // The floor is bedrock: a tunnel is no good with the void under the boards.
        if (!this.isSolid(x, floorY - 1, z)) this.raw(x, floorY - 1, z, ID.STONE);
      }
    }

    // A stair from the turf down to the tunnel, so the workings can be walked into and back out.
    const stairWest = centreX + 1;
    const stairEast = centreX + 3;
    for (let step = 0; step < MINE.steps; step += 1) {
      const z = farZ + MINE.steps - step;
      const y = floorY + MINE.steps - 1 - step;
      for (let x = stairWest; x <= stairEast; x += 1) {
        for (let dy = 0; dy < MINE.height; dy += 1) hollow(x, y + dy, z);
        if (!this.isSolid(x, y - 1, z)) this.raw(x, y - 1, z, ID.STONE);
      }
    }

    this.sealMine(carved, home);

    // Ore in the seam rock, in clusters: one glowing block reads as a stray, a seam reads as a
    // reason to swing the pickaxe.
    const oreRng = forkRng(this.seed, 'gold-mine');
    const shell = [];
    // The stair climbs through the far wall of the tunnel, so some shell cells are open air: ore
    // must never be dropped into a doorway the player has to walk through.
    const addShell = (x, y, z) => {
      if (carved.has(keyOf(x, y, z))) return;
      shell.push([x, y, z]);
    };
    for (let x = west; x <= east; x += 1) {
      for (let y = floorY; y < roofY; y += 1) {
        addShell(x, y, nearZ - 1);
        addShell(x, y, farZ + 1);
      }
      addShell(x, floorY - 1, centreZ);
      addShell(x, roofY, centreZ);
    }
    for (let z = nearZ; z <= farZ; z += 1) {
      for (let y = floorY; y < roofY; y += 1) addShell(east + 1, y, z);
    }
    for (let seam = 0; seam < MINE.seams; seam += 1) {
      const [x, y, z] = shell[Math.floor(oreRng() * shell.length)];
      this.raw(x, y, z, ID.GOLD);
      if (oreRng() < 0.6) this.raw(x, y + (oreRng() < 0.5 ? 1 : -1), z, ID.GOLD);
    }
    // Dressed end wall: a tunnel should face rock, never the island's ragged rim, so any gap the
    // seal left at the face is filled before the ore goes in.
    for (let y = floorY; y < roofY; y += 1) {
      for (let z = nearZ - 1; z <= farZ + 1; z += 1) {
        if (!this.isSolid(east + 1, y, z)) this.raw(east + 1, y, z, ID.STONE);
      }
    }

    // One fat, guaranteed seam in the end wall: the first thing a torch shows the player.
    for (const [y, z] of [[floorY, centreZ], [floorY + 1, centreZ], [floorY + 1, centreZ - 1], [floorY, centreZ + 1], [floorY + 2, centreZ]]) {
      this.raw(east + 1, y, z, ID.GOLD);
    }

    // Wall torches, alternating sides: the only warm light down here besides the fire.
    this.torches = [];
    let side = -1;
    for (let x = west + 1; x <= east; x += MINE.torchGap) {
      // The tunnel air runs from nearZ to farZ + 1, so a bracket sits 0.16 in from the wall face it
      // hangs on instead of buried inside the rock.
      this.torches.push({
        x: x + 0.5,
        y: floorY + MINE.height - 1.45,
        z: side < 0 ? nearZ + 0.16 : farZ + 1 - 0.16,
        side,
      });
      side = -side;
    }

    this.mine = { x0: west, x1: east, z0: nearZ, z1: farZ, floor: floorY, roof: roofY, cz: centreZ };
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
      const block = BLOCKS[id];
      if (!block || !block.solid) break;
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
    const reach = isle.r;
    const west = Math.floor(isle.x - reach - 3);
    const east = Math.ceil(isle.x + reach + 3);
    const near = Math.floor(isle.z - reach - 3);
    const far = Math.ceil(isle.z + reach + 3);
    isle.startY = isle.top;
    for (let x = west; x <= east; x += 1) {
      for (let z = near; z <= far; z += 1) {
        const dx = x - isle.x;
        const dz = z - isle.z;
        const dist = Math.hypot(dx, dz);
        const rim = this.radiusAt(isle, x, z);
        if (dist > rim) continue;
        const inward = 1 - dist / rim;
        const wobble = this.noise(x * 0.24 + 4.2, z * 0.24 + 9.3);
        const depth = 2 + Math.round(Math.pow(inward, 0.72) * (8 + reach * 0.35) + wobble * 2.2);

        // The top layer decides the island's colour: pale stone for the beacon platform, moss
        // towards the rims and in random patches, turf everywhere else.
        let top = ID.GRASS;
        if (isle.kind === 'beacon') {
          top = dist < 2.4 ? ID.PALE : ID.GRASS;
        } else if (inward < 0.16 && this.rng() < 0.5) {
          top = ID.MOSS;
        } else if (this.rng() < 0.045) {
          top = ID.MOSS;
        }
        this.raw(x, isle.top, z, top);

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
   * The little keep-house: pale stone walls with basalt corner posts, a plank roof, an open door and
   * amber windows that glow like embers. It is built from the same voxels as the island, so it takes
   * the same light, fog and shadows — and it stands on its own patch of bedrock, which is why that
   * patch never enters the crumble queue.
   */
  buildHouse(isle) {
    const centreX = Math.round(isle.x) + 1;
    const centreZ = Math.round(isle.z) + 4;
    const west = centreX - 1;
    const east = centreX + 2;
    const near = centreZ - 1;
    const far = centreZ + 2;
    this.house = { x0: west, x1: east, z0: near, z1: far };
    const base = isle.top + 1;

    for (let x = west; x <= east; x += 1) {
      for (let z = near; z <= far; z += 1) {
        // Any cell the ragged outline left empty gets a stone footing, so the house never floats.
        if (!this.isSolid(x, isle.top, z)) this.raw(x, isle.top, z, ID.STONE);
        const onEdge = x === west || x === east || z === near || z === far;
        if (!onEdge) continue;
        const cornerPost = (x === west || x === east) && (z === near || z === far);
        for (let dy = 0; dy < 3; dy += 1) {
          const y = base + dy;
          if (cornerPost) this.raw(x, y, z, ID.BASALT);
          else if (dy === 2) this.raw(x, y, z, ID.PLANK);
          else this.raw(x, y, z, ID.PALE);
        }
      }
    }

    // Door on the south wall (it faces whoever walks up the keep), two ember-lit windows flanking.
    this.raw(centreX, base, near, ID.AIR);
    this.raw(centreX, base + 1, near, ID.AIR);
    this.raw(centreX + 1, base + 1, near, ID.WINDOW);
    for (const z of [near + 1, near + 2]) {
      this.raw(west, base + 1, z, ID.WINDOW);
      this.raw(east, base + 1, z, ID.WINDOW);
    }
    this.raw(centreX, base + 1, far, ID.WINDOW);

    // A stepped plank roof with one block of eaves, and a basalt chimney at the back corner.
    for (let x = west - 1; x <= east + 1; x += 1) {
      for (let z = near - 1; z <= far + 1; z += 1) this.raw(x, base + 3, z, ID.PLANK);
    }
    for (let x = west; x <= east; x += 1) {
      for (let z = near; z <= far; z += 1) this.raw(x, base + 4, z, ID.PLANK);
    }
    for (let x = west; x <= east; x += 1) {
      for (let z = centreZ; z <= centreZ + 1; z += 1) this.raw(x, base + 4, z, ID.BASALT);
    }
    for (let dy = 3; dy <= 4; dy += 1) this.raw(east, base + dy, far + 1, ID.BASALT);

    // Two plank flagstones at the door, so the way in reads from across the island.
    for (const x of [centreX - 1, centreX]) {
      if (this.get(x, isle.top, near - 1) !== ID.AIR) this.raw(x, isle.top, near - 1, ID.PLANK);
    }
  }

  /** The house's footing is bedrock, not turf: it is never part of the integrity count. */
  inHouse(x, z) {
    return Boolean(this.house)
      && x >= this.house.x0 && x <= this.house.x1
      && z >= this.house.z0 && z <= this.house.z1;
  }

  plantTree(x, y, z) {
    const trunk = 5;
    for (let i = 0; i < trunk; i += 1) this.raw(x, y + i, z, ID.BARK);
    const crownY = y + trunk - 1;
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        for (let dy = 0; dy <= 2; dy += 1) {
          const spread = Math.abs(dx) + Math.abs(dz) + dy;
          if (spread > 4) continue;
          if (dx === 0 && dz === 0 && dy < 2) continue;
          const bx = x + dx;
          const by = crownY + dy - 1;
          const bz = z + dz;
          if (this.get(bx, by, bz) === ID.AIR) this.raw(bx, by, bz, ID.LEAF);
        }
      }
    }
    this.raw(x, y + trunk, z, ID.LEAF);
    this.raw(x + 1, y + trunk - 2, z + 1, ID.LEAF);
  }

  scatterEmbers(isle) {
    const spots = [
      [isle.x - 1, isle.z - 1],
      [isle.x + 2, isle.z],
      [isle.x, isle.z + 2],
      [isle.x - 2, isle.z - 1],
      [isle.x + 1, isle.z - 2],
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
    const centreX = Math.round(isle.x);
    const centreZ = Math.round(isle.z);
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        if (Math.abs(dx) + Math.abs(dz) > 3) continue;
        this.raw(centreX + dx, isle.top, centreZ + dz, ID.PALE);
      }
    }
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        this.raw(centreX + dx, isle.top + 1, centreZ + dz, ID.PALE);
      }
    }
    this.raw(centreX, isle.top + 2, centreZ, ID.PALE);
    this.raw(centreX, isle.top + 3, centreZ, ID.BEACON);
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      this.raw(centreX + dx, isle.top + 1, centreZ + dz, ID.MOSS);
      this.raw(centreX + dx, isle.top + 2, centreZ + dz, ID.PALE);
    }
    isle.beaconCell = { x: centreX, y: isle.top + 3, z: centreZ };
    isle.beaconBase = { x: centreX, y: isle.top + 1, z: centreZ };
  }

  /**
   * A slow sea of lava six blocks under the crossing to the beacon. It fills only empty sky, so the
   * islands hang above it and the bridge is the only way across.
   */
  buildLavaSea() {
    const centreX = 49.5;
    const centreZ = 45.5;
    const reach = 7.4;
    for (let y = 22; y >= 21; y -= 1) {
      for (let x = Math.floor(centreX - reach); x <= Math.ceil(centreX + reach); x += 1) {
        for (let z = Math.floor(centreZ - reach); z <= Math.ceil(centreZ + reach); z += 1) {
          if (Math.hypot(x - centreX, z - centreZ) > reach) continue;
          if (this.get(x, y, z) === ID.AIR) this.raw(x, y, z, ID.LAVA);
        }
      }
    }
  }

  scatterIslets() {
    const islandRng = makeRng(this.seed ^ 0x51ed2701);
    const spots = [
      [-26, -10, 12, 2.8], [22, -26, 38, 2.2], [-20, 30, 44, 3.2],
      [34, 18, 16, 2.0], [-38, 8, 28, 2.4], [6, -38, 52, 3.0],
    ];
    for (const [dx, dz, y, r] of spots) {
      const centreX = Math.round(ISLES.home.x + dx);
      const centreZ = Math.round(ISLES.home.z + dz);
      if (centreX < 4 || centreZ < 4 || centreX > this.sx - 5 || centreZ > this.sz - 5) continue;
      // One radius per islet, not one per cell: a decorative islet should be a small coherent disc
      // in the haze, not a speckled cloud of single blocks.
      const rim = r * (0.82 + islandRng() * 0.26);
      for (let x = Math.floor(centreX - r - 1); x <= Math.ceil(centreX + r + 1); x += 1) {
        for (let z = Math.floor(centreZ - r - 1); z <= Math.ceil(centreZ + r + 1); z += 1) {
          const dist = Math.hypot(x - centreX, z - centreZ);
          if (dist > rim) continue;
          const depth = 1 + Math.round(Math.pow(1 - dist / rim, 0.8) * (3 + islandRng() * 4));
          this.raw(x, y, z, islandRng() < 0.35 ? ID.MOSS : ID.GRASS);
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
      const seen = new Set();
      const reach = Math.ceil(isle.r) + 3;
      for (let x = Math.floor(isle.x - reach); x <= Math.ceil(isle.x + reach); x += 1) {
        for (let z = Math.floor(isle.z - reach); z <= Math.ceil(isle.z + reach); z += 1) {
          const id = this.get(x, isle.top, z);
          if (id === ID.AIR || isWood(id) || id === ID.EMBER || id === ID.BEACON) continue;
          if (isle.kind === 'home' && this.inHouse(x, z)) continue;
          const k = keyOf(x, isle.top, z);
          if (seen.has(k)) continue;
          seen.add(k);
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
    let standing = 0;
    for (const cell of this.crustCells) {
      const id = this.get(cell.x, cell.y, cell.z);
      if (id !== ID.AIR && !isWood(id)) standing += 1;
    }
    this.standingCache = standing;
    return standing;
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
  let nextX = dir[0] !== 0 ? ((stepX > 0 ? x + 1 - origin[0] : origin[0] - x) * invX) : Infinity;
  let nextY = dir[1] !== 0 ? ((stepY > 0 ? y + 1 - origin[1] : origin[1] - y) * invY) : Infinity;
  let nextZ = dir[2] !== 0 ? ((stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) * invZ) : Infinity;
  let normal = [0, 0, 0];
  let travelled = 0;
  for (let guard = 0; guard < 128; guard += 1) {
    if (world.isSolid(x, y, z)) {
      return { x, y, z, id: world.get(x, y, z), normal, distance: travelled };
    }
    // Step into whichever neighbouring cell plane the ray reaches first.
    if (nextX < nextY && nextX < nextZ) {
      x += stepX;
      travelled = nextX;
      nextX += invX;
      normal = [-stepX, 0, 0];
    } else if (nextY < nextZ) {
      y += stepY;
      travelled = nextY;
      nextY += invY;
      normal = [0, -stepY, 0];
    } else {
      z += stepZ;
      travelled = nextZ;
      nextZ += invZ;
      normal = [0, 0, -stepZ];
    }
    if (travelled > maxDist) return null;
  }
  return null;
}
