// Every knob SKYFALL KEEP has, in one place: the voxel grid, the player's body and movement, the
// crumble clock, the atlas tile each block face draws, the build slots and the palette. One block
// is one unit of length and one second is one second, so a number can be read straight off the file.

export const STEP = 1 / 60;

/** The voxel grid: y points up and the void opens below y = 0. */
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
  /** How long a cracked, glowing edge block stands before it drops. */
  warning: 2.4,
  /** The first collapse waits a little longer, so a fresh keep gives the player a look around. */
  firstGap: 1.8,
  /** Gap between collapses at the start of a run, and the tightest it ever becomes. */
  baseGap: 1.75,
  minGap: 0.68,
  /** Every second of the run shortens that gap by this much. */
  tighten: 0.0065,
  /** Integrity (%) where dusk turns to danger, and where the alarm starts. */
  duskAt: 60,
  danger: 30,
  /** Never more edge blocks than this glow at once, so the screen stays readable. */
  maxWarnings: 4,
  /** A block the player placed is safe from the crumble for this long, so repairs hold. */
  repairGrace: 12,
  /** Falling below this height costs one heart. */
  voidY: 1.5,
};

// The route wants a bridge from home out to the middle isle and a longer one on to the beacon,
// plus repairs. 22 planks leaves room for one mistake without handing over the whole crossing.
export const START = { planks: 22, dirt: 8, stone: 6 };
export const BEACON_EMBERS = 5;
export const HEARTS = 3;
export const RESPAWN_GRACE = 2;
export const BEST_KEY = 'skyfall-keep-best';
export const BEST_SCORE_KEY = 'skyfall-keep-best-score';

/** One-time gold purchases. Their keys stay clear of movement and the numbered build bar. */
export const UPGRADES = [
  { id: 'reinforce', label: 'Reinforce', key: 'Z', cost: 6, effect: 'Restore 15% integrity' },
  { id: 'swiftPick', label: 'Swift Pick', key: 'X', cost: 12, effect: 'Mine 2× faster · 20s' },
  { id: 'steadyGround', label: 'Steady Ground', key: 'C', cost: 18, effect: 'Delay next edge fall · 2.4s' },
];

/** Mining is a short hold with visible crack stages rather than an instant pop; placing is instant. */
export const MINE_TIME = 0.42;
export const MINE_REPEAT = 0.16;
export const PLACE_REPEAT = 0.2;

/** How near the beacon base the player must stand to light it, and when the hints appear. */
export const BEACON_RANGE = 3.4;
export const HINT_SECONDS = 30;

/** Tile indices in the texture atlas: eight columns by four rows of 32px tiles. */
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
  ZOMBIE_SKIN: 27,
  ZOMBIE_SHIRT: 28,
  ZOMBIE_PANTS: 29,
  ZOMBIE_EYE: 30,
  ZOMBIE_MOUTH: 31,
};

/** The ids the grid stores. Anything from PIG down is a prop and never enters the world array. */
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
  ZOMBIE_SKIN: 24,
  ZOMBIE_SHIRT: 25,
  ZOMBIE_PANTS: 26,
  PICKAXE: 27,
  SWORD: 28,
  ZOMBIE_EYE: 29,
  ZOMBIE_MOUTH: 30,
};

/**
 * The gold workings under the home keep: a tunnel three blocks high cut through the rock, a stair
 * down from the turf so the player walks in rather than drops in, and torches along the walls. Each
 * figure is measured from the island top, so moving the grid cannot strand the mine.
 */
export const MINE = {
  /** Floor row of the tunnel: the player stands on the block beneath it. */
  floor: TOP - 7,
  /** Walkable height; the row above is the roof. */
  height: 3,
  /** How far west and east of the keep's centre the tunnel runs, and its half width. */
  west: 5,
  east: 6,
  halfWidth: 1,
  /** Steps from the turf down to the tunnel floor. */
  steps: 7,
  /** Gold seams set into the walls, the floor and the roof. */
  seams: 18,
  /** Blocks between wall torches. */
  torchGap: 3,
};

/**
 * Every block kind: its label, the atlas tile its top, side and bottom faces draw, whether it glows,
 * whether it is solid, and what mining it yields. A drop of 0 marks a collectible instead — embers
 * charge the beacon, and the beacon core itself cannot be broken.
 */
export const BLOCKS = {
  [ID.ZOMBIE_EYE]: {
    name: 'Ember eyes', top: TILE.ZOMBIE_EYE, side: TILE.ZOMBIE_EYE, bottom: TILE.ZOMBIE_EYE,
    solid: false, glow: 1, drop: 0,
  },
  [ID.ZOMBIE_MOUTH]: {
    name: 'Ashwalker sockets', top: TILE.ZOMBIE_MOUTH, side: TILE.ZOMBIE_MOUTH, bottom: TILE.ZOMBIE_MOUTH,
    solid: false, glow: 0, drop: 0,
  },
  [ID.GRASS]: {
    name: 'Turf', top: TILE.GRASS_TOP, side: TILE.GRASS_SIDE, bottom: TILE.DIRT,
    solid: true, glow: 0, drop: ID.DIRT,
  },
  [ID.DIRT]: {
    name: 'Loam', top: TILE.DIRT, side: TILE.DIRT, bottom: TILE.DIRT,
    solid: true, glow: 0, drop: ID.DIRT,
  },
  [ID.STONE]: {
    name: 'Slate', top: TILE.STONE, side: TILE.STONE, bottom: TILE.STONE,
    solid: true, glow: 0, drop: ID.STONE,
  },
  [ID.DEEP]: {
    name: 'Deep Slate', top: TILE.DEEP, side: TILE.DEEP, bottom: TILE.DEEP,
    solid: true, glow: 0, drop: ID.BASALT,
  },
  [ID.MOSS]: {
    name: 'Moss Stone', top: TILE.MOSS, side: TILE.MOSS, bottom: TILE.MOSS,
    solid: true, glow: 0, drop: ID.MOSS,
  },
  [ID.PLANK]: {
    name: 'Bridge Plank', top: TILE.PLANK, side: TILE.PLANK, bottom: TILE.PLANK,
    solid: true, glow: 0, drop: ID.PLANK,
  },
  [ID.EMBER]: {
    name: 'Ember', top: TILE.EMBER, side: TILE.EMBER, bottom: TILE.EMBER,
    solid: true, glow: 1, drop: 0,
  },
  [ID.BEACON]: {
    name: 'Beacon Core', top: TILE.BEACON, side: TILE.BEACON, bottom: TILE.BEACON,
    solid: true, glow: 1, drop: 0,
  },
  [ID.BARK]: {
    name: 'Bark', top: TILE.BARK, side: TILE.BARK, bottom: TILE.BARK,
    solid: true, glow: 0, drop: ID.BARK,
  },
  [ID.LEAF]: {
    name: 'Canopy', top: TILE.LEAF, side: TILE.LEAF, bottom: TILE.LEAF,
    solid: true, glow: 0, drop: ID.LEAF,
  },
  [ID.BASALT]: {
    name: 'Basalt', top: TILE.BASALT, side: TILE.BASALT, bottom: TILE.BASALT,
    solid: true, glow: 0, drop: ID.BASALT,
  },
  [ID.PALE]: {
    name: 'Pale Stone', top: TILE.PALE, side: TILE.PALE, bottom: TILE.PALE,
    solid: true, glow: 0, drop: ID.STONE,
  },
  [ID.WINDOW]: {
    name: 'Window', top: TILE.WINDOW, side: TILE.WINDOW, bottom: TILE.WINDOW,
    solid: true, glow: 1, drop: 0,
  },
  [ID.LAVA]: {
    name: 'Lava', top: TILE.LAVA, side: TILE.LAVA, bottom: TILE.LAVA,
    solid: true, glow: 1, drop: 0,
  },
  // Gold ore is collectible currency and never a build block, so it stays out of the hotbar: its
  // drop is 0 and game.js tallies it on its own. Torches are scenery too and never stored in the grid.
  [ID.GOLD]: {
    name: 'Gold Ore', top: TILE.GOLD, side: TILE.GOLD, bottom: TILE.GOLD,
    solid: true, glow: 0, drop: 0,
  },
  [ID.TORCH]: {
    name: 'Torch', top: TILE.TORCH, side: TILE.TORCH, bottom: TILE.TORCH,
    solid: false, glow: 1, drop: 0,
  },
  // The miner's body and his flames are prop blocks as well: never in the grid, never solid, and
  // drawn as scaled cubes by the same cube renderer that draws the falling blocks.
  [ID.FIRE]: {
    name: 'Flame', top: TILE.FIRE, side: TILE.FIRE, bottom: TILE.FIRE,
    solid: false, glow: 1, drop: 0,
  },
  [ID.SKIN]: {
    name: 'Skin', top: TILE.SKIN, side: TILE.SKIN, bottom: TILE.SKIN,
    solid: false, glow: 0, drop: 0,
  },
  [ID.TUNIC]: {
    name: 'Work Tunic', top: TILE.TUNIC, side: TILE.TUNIC, bottom: TILE.TUNIC,
    solid: false, glow: 0, drop: 0,
  },
  [ID.FACE]: {
    name: 'Sooted Face', top: TILE.FACE, side: TILE.FACE, bottom: TILE.FACE,
    solid: false, glow: 0, drop: 0,
  },
  [ID.ZOMBIE_SKIN]: {
    name: 'Zombie Skin', top: TILE.ZOMBIE_SKIN, side: TILE.ZOMBIE_SKIN, bottom: TILE.ZOMBIE_SKIN,
    solid: false, glow: 0, drop: 0,
  },
  [ID.ZOMBIE_SHIRT]: {
    name: 'Zombie Shirt', top: TILE.ZOMBIE_SHIRT, side: TILE.ZOMBIE_SHIRT, bottom: TILE.ZOMBIE_SHIRT,
    solid: false, glow: 0, drop: 0,
  },
  [ID.ZOMBIE_PANTS]: {
    name: 'Zombie Pants', top: TILE.ZOMBIE_PANTS, side: TILE.ZOMBIE_PANTS, bottom: TILE.ZOMBIE_PANTS,
    solid: false, glow: 0, drop: 0,
  },
  // The pig is never in the grid either; these kinds only let one cube renderer draw its blocky
  // body, snout and eyes out of the same atlas as the world.
  [ID.PIG]: {
    name: 'Pig', top: TILE.PIG, side: TILE.PIG, bottom: TILE.PIG,
    solid: false, glow: 0, drop: 0,
  },
  [ID.PIG_SNOUT]: {
    name: 'Pig Snout', top: TILE.PIG_SNOUT, side: TILE.PIG_SNOUT, bottom: TILE.PIG_SNOUT,
    solid: false, glow: 0, drop: 0,
  },
  [ID.PIG_EYE]: {
    name: 'Pig Eye', top: TILE.PIG_EYE, side: TILE.PIG_EYE, bottom: TILE.PIG_EYE,
    solid: false, glow: 0, drop: 0,
  },
  [ID.PICKAXE]: {
    name: 'Pickaxe', top: 0, side: 0, bottom: 0,
    solid: false, glow: 0, drop: 0,
  },
  [ID.SWORD]: {
    name: 'Sword', top: 0, side: 0, bottom: 0,
    solid: false, glow: 0, drop: 0,
  },
};

/** The player's build slots, in hotbar order (keys 1-9): seven blocks, then the two tools. */
export const HOTBAR = [ID.PLANK, ID.DIRT, ID.STONE, ID.MOSS, ID.BARK, ID.LEAF, ID.BASALT, ID.PICKAXE, ID.SWORD];

/** The keep's three islands and the small decorative islets around them. */
export const ISLES = {
  // Home carries the tree, the house and the pig, and the staging cameras want room to stand behind
  // them, so it is the widest of the three.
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
