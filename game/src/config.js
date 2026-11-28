// Every tuning number of SKYFALL KEEP lives here: the voxel grid, block kinds and the tile each
// face draws, the player's body and movement, the crumble clock, and the palette. One block is
// one unit of length, one second is one second.

export const STEP = 1 / 60;

/** The voxel grid. y points up; the void begins below y = 0. */
export const WORLD = { sx: 96, sy: 64, sz: 96 };
export const CHUNK = 16;
export const TOP = 26;

export const PLAYER = {
  radius: 0.3,
  height: 1.74,
  eye: 1.58,
  walk: 4.4,
  sprint: 6.1,
  accel: 26,
  airAccel: 9,
  jump: 8.1,
  secondJump: 7.2,
  gravity: 23,
  reach: 5.8,
  stepUp: 0.56,
  lookSpeed: 0.0021,
};

export const CRUMBLE = {
  /** Seconds a glowing, cracked edge block stands before it drops. */
  warning: 2.4,
  /** The first collapse comes a little later than the rest, so a fresh keep gives you a moment. */
  firstGap: 1.8,
  /** Gap between collapses at the start, and the fastest it ever gets. */
  baseGap: 1.75,
  minGap: 0.68,
  /** The gap tightens by this many seconds for every second the run lasts. */
  tighten: 0.0065,
  /** Island integrity (%) where the sky turns from dusk to danger, and where the alarm starts. */
  duskAt: 60,
  danger: 30,
  /** Never more than this many edge blocks are marked at once, so the screen stays readable. */
  maxWarnings: 4,
  /** Seconds a player-placed block is safe from crumbling, so repairs hold. */
  repairGrace: 12,
  /** A fall this far below the islands is fatal. */
  voidY: 1.5,
};

// The route needs a bridge home -> middle isle and a longer one middle -> beacon, then repairs.
// 22 planks leaves room for a mistake without handing the player the whole crossing for free.
export const START = { planks: 22, dirt: 8, stone: 6 };
export const BEACON_EMBERS = 3;
export const BEST_KEY = 'skyfall-keep-best';

/** Mining is a short hold with visible crack stages, not an instant pop; placing is instant. */
export const MINE_TIME = 0.42;
export const MINE_REPEAT = 0.16;
export const PLACE_REPEAT = 0.2;

/** How close to the beacon base the player must stand to light it, and when prompts appear. */
export const BEACON_RANGE = 3.4;
export const HINT_SECONDS = 30;

/** Tile indices in the texture atlas (8 columns x 4 rows of 32px tiles). */
export const TILE = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  DEEP: 4,
  MOSS: 5,
  PLANK: 6,
  EMBER: 7,
  BEACON: 8,
  BARK: 9,
  LEAF: 10,
  BASALT: 11,
  PALE: 12,
  CRACK: 13,
  GLOW: 14,
  PEBBLE: 15,
  PIG: 16,
  PIG_SNOUT: 17,
  PIG_EYE: 18,
  WINDOW: 19,
  LAVA: 20,
  GOLD: 21,
  TORCH: 22,
  FIRE: 23,
  SKIN: 24,
  TUNIC: 25,
  FACE: 26,
};

export const ID = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  DEEP: 4,
  MOSS: 5,
  PLANK: 6,
  EMBER: 7,
  BEACON: 8,
  BARK: 9,
  LEAF: 10,
  BASALT: 11,
  PALE: 12,
  PIG: 13,
  PIG_SNOUT: 14,
  PIG_EYE: 15,
  WINDOW: 16,
  LAVA: 17,
  GOLD: 18,
  TORCH: 19,
  FIRE: 20,
  SKIN: 21,
  TUNIC: 22,
  FACE: 23,
};

/**
 * The gold workings under the home keep: a three-high tunnel cut through the rock, with a stair
 * down from the turf so the mine is a place the player can walk into, and torch light on the walls.
 * Everything here is derived from the island top, so the grid can move without stranding the mine.
 */
export const MINE = {
  /** Floor row of the tunnel: the player stands on the block below it. */
  floor: TOP - 7,
  /** Walkable height; the next row up is the roof. */
  height: 3,
  /** How far east and west of the keep's centre the tunnel runs, and how wide it is each side. */
  west: 5,
  east: 6,
  halfWidth: 1,
  /** Steps from the turf down to the tunnel floor. */
  steps: 7,
  /** Gold seams embedded in the tunnel walls, floor and roof. */
  seams: 18,
  /** Spacing between wall torches, in blocks. */
  torchGap: 3,
};

/**
 * Each block kind: its label, the atlas tile on its top/side/bottom faces, whether it glows,
 * whether it is solid, and what a player gets for mining one. A drop of 0 means the block is a
 * collectible instead (embers charge the beacon; the beacon core itself cannot be broken).
 */
export const BLOCKS = {
  [ID.GRASS]: { name: 'Turf', top: TILE.GRASS_TOP, side: TILE.GRASS_SIDE, bottom: TILE.DIRT, solid: true, glow: 0, drop: ID.DIRT },
  [ID.DIRT]: { name: 'Loam', top: TILE.DIRT, side: TILE.DIRT, bottom: TILE.DIRT, solid: true, glow: 0, drop: ID.DIRT },
  [ID.STONE]: { name: 'Slate', top: TILE.STONE, side: TILE.STONE, bottom: TILE.STONE, solid: true, glow: 0, drop: ID.STONE },
  [ID.DEEP]: { name: 'Deep Slate', top: TILE.DEEP, side: TILE.DEEP, bottom: TILE.DEEP, solid: true, glow: 0, drop: ID.BASALT },
  [ID.MOSS]: { name: 'Moss Stone', top: TILE.MOSS, side: TILE.MOSS, bottom: TILE.MOSS, solid: true, glow: 0, drop: ID.MOSS },
  [ID.PLANK]: { name: 'Bridge Plank', top: TILE.PLANK, side: TILE.PLANK, bottom: TILE.PLANK, solid: true, glow: 0, drop: ID.PLANK },
  [ID.EMBER]: { name: 'Ember', top: TILE.EMBER, side: TILE.EMBER, bottom: TILE.EMBER, solid: true, glow: 1, drop: 0 },
  [ID.BEACON]: { name: 'Beacon Core', top: TILE.BEACON, side: TILE.BEACON, bottom: TILE.BEACON, solid: true, glow: 1, drop: 0 },
  [ID.BARK]: { name: 'Bark', top: TILE.BARK, side: TILE.BARK, bottom: TILE.BARK, solid: true, glow: 0, drop: ID.BARK },
  [ID.LEAF]: { name: 'Canopy', top: TILE.LEAF, side: TILE.LEAF, bottom: TILE.LEAF, solid: true, glow: 0, drop: ID.LEAF },
  [ID.BASALT]: { name: 'Basalt', top: TILE.BASALT, side: TILE.BASALT, bottom: TILE.BASALT, solid: true, glow: 0, drop: ID.BASALT },
  [ID.PALE]: { name: 'Pale Stone', top: TILE.PALE, side: TILE.PALE, bottom: TILE.PALE, solid: true, glow: 0, drop: ID.STONE },
  [ID.WINDOW]: { name: 'Window', top: TILE.WINDOW, side: TILE.WINDOW, bottom: TILE.WINDOW, solid: true, glow: 1, drop: 0 },
  [ID.LAVA]: { name: 'Lava', top: TILE.LAVA, side: TILE.LAVA, bottom: TILE.LAVA, solid: true, glow: 1, drop: 0 },
  // Gold ore is a collectible, not a build block: it never enters the hotbar, so its drop is 0 and
  // game.js counts it separately. Torches are scenery only and are never stored in the voxel grid.
  [ID.GOLD]: { name: 'Gold Ore', top: TILE.GOLD, side: TILE.GOLD, bottom: TILE.GOLD, solid: true, glow: 0, drop: 0 },
  [ID.TORCH]: { name: 'Torch', top: TILE.TORCH, side: TILE.TORCH, bottom: TILE.TORCH, solid: false, glow: 1, drop: 0 },
  // The miner's body parts and his flames are prop blocks too: never in the grid, never solid,
  // drawn as scaled cubes by the one cube renderer that also draws falling blocks.
  [ID.FIRE]: { name: 'Flame', top: TILE.FIRE, side: TILE.FIRE, bottom: TILE.FIRE, solid: false, glow: 1, drop: 0 },
  [ID.SKIN]: { name: 'Skin', top: TILE.SKIN, side: TILE.SKIN, bottom: TILE.SKIN, solid: false, glow: 0, drop: 0 },
  [ID.TUNIC]: { name: 'Work Tunic', top: TILE.TUNIC, side: TILE.TUNIC, bottom: TILE.TUNIC, solid: false, glow: 0, drop: 0 },
  [ID.FACE]: { name: 'Sooted Face', top: TILE.FACE, side: TILE.FACE, bottom: TILE.FACE, solid: false, glow: 0, drop: 0 },
  // The pig is never stored in the voxel grid; these kinds exist only so one cube renderer can
  // draw its blocky body, snout and eyes with the same atlas as the world.
  [ID.PIG]: { name: 'Pig', top: TILE.PIG, side: TILE.PIG, bottom: TILE.PIG, solid: false, glow: 0, drop: 0 },
  [ID.PIG_SNOUT]: { name: 'Pig Snout', top: TILE.PIG_SNOUT, side: TILE.PIG_SNOUT, bottom: TILE.PIG_SNOUT, solid: false, glow: 0, drop: 0 },
  [ID.PIG_EYE]: { name: 'Pig Eye', top: TILE.PIG_EYE, side: TILE.PIG_EYE, bottom: TILE.PIG_EYE, solid: false, glow: 0, drop: 0 },
};

/** The player's seven build slots, in hotbar order (keys 1-7). */
export const HOTBAR = [ID.PLANK, ID.DIRT, ID.STONE, ID.MOSS, ID.BARK, ID.LEAF, ID.BASALT];

/** The keep's three islands and the little decorative islets around them. */
export const ISLES = {
  // The home keep carries the tree, the house and the pig, and the staging cameras need room to
  // stand behind them, so it is the widest of the three isles.
  home: { x: 28, z: 30, r: 9, top: TOP, kind: 'home' },
  middle: { x: 42, z: 40, r: 3.7, top: TOP + 1, kind: 'middle' },
  beacon: { x: 56, z: 50, r: 5.4, top: TOP + 2, kind: 'beacon' },
};

export const PALETTE = {
  turquoise: '#3fd0b6',
  turquoiseDeep: '#218a7b',
  amber: '#ffb45c',
  amberDeep: '#c1783b',
  cream: '#ffeccd',
  danger: '#ff5a47',
  ink: '#0a1520',
};
