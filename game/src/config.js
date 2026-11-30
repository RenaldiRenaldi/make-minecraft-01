// EMBERKEEP's tuning sheet. Every number the keep runs on lives here: the voxel grid, the body
// and stride, the crumble clock, the atlas tile behind each block face, the build bar and the palette.
// One block is one world unit and one second is one second, so the values read like plain prose.

export const STEP = 1 / 60;

/** Voxel grid dimensions. +y is up, and below y = 0 there is nothing but the void. */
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
  /** How long a cracked rim block glows before it falls. */
  warning: 2.4,
  /** The opening collapse is held back, so a new run can look around first. */
  firstGap: 1.8,
  /** Starting and floor values for the gap between collapses. */
  baseGap: 1.75,
  minGap: 0.68,
  /** Every second of play takes this much off the gap. */
  tighten: 0.0065,
  /** Integrity percentages: dusk begins, and the alarm starts. */
  duskAt: 60,
  danger: 30,
  /** At most this many rim blocks glow at once, which keeps the screen legible. */
  maxWarnings: 4,
  /** Player-placed blocks are spared by the crumble for this long. */
  repairGrace: 12,
  /** Drop below this height and a heart is lost. */
  voidY: 1.5,
};

// The crossing wants planks from home to the middle isle and on to the beacon, with a few spare for
// repairs. 22 is enough for one slip, and not for a careless bridge.
export const START = { planks: 22, dirt: 8, stone: 6 };
export const BEACON_EMBERS = 5;
export const HEARTS = 3;
export const RESPAWN_GRACE = 2;
export const BEST_KEY = 'skyfall-keep-best';
export const BEST_SCORE_KEY = 'skyfall-keep-best-score';

/** One-time gold purchases, keyed clear of WASD and the numbered build slots. */
export const UPGRADES = [
  { id: 'reinforce', label: 'Reinforce', key: 'Z', cost: 6, effect: 'Restore 15% integrity' },
  { id: 'swiftPick', label: 'Swift Pick', key: 'X', cost: 12, effect: 'Mine 2× faster · 20s' },
  { id: 'steadyGround', label: 'Steady Ground', key: 'C', cost: 18, effect: 'Delay next edge fall · 2.4s' },
];

/** A short mining hold with visible crack stages; placing a block is instant. */
export const MINE_TIME = 0.42;
export const MINE_REPEAT = 0.16;
export const PLACE_REPEAT = 0.2;

/** Beacon interaction radius, and how long the early hints stay up. */
export const BEACON_RANGE = 3.4;
export const HINT_SECONDS = 30;

/** Atlas tiles: eight columns by four rows of 32px squares. */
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

/** Stored grid ids. From PIG onward these are props and never enter the world array. */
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
 * Gold workings beneath the home keep. A three-high tunnel is driven through the rock, reached by a
 * stair from the turf and lit by wall torches. Every figure is an offset from the island top, so the
 * mine travels with the grid instead of being stranded by a change to TOP.
 */
export const MINE = {
  /** Tunnel floor row; the miner stands on the block below it. */
  floor: TOP - 7,
  /** Walkable height, with the next row up forming the roof. */
  height: 3,
  /** Tunnel extent west and east of the keep centre, plus half its width. */
  west: 5,
  east: 6,
  halfWidth: 1,
  /** Stair steps from turf down to tunnel level. */
  steps: 7,
  /** Gold seams embedded in the surrounding rock. */
  seams: 18,
  /** Distance between wall torches. */
  torchGap: 3,
};

const block = (name, top, side, bottom, solid, glow, drop) => ({ name, top, side, bottom, solid, glow, drop });

/**
 * Block catalogue. Each entry carries its label, the tile drawn on top/side/bottom, whether it is
 * solid, whether it glows, and what a broken block yields. A drop of 0 means "not a build block":
 * embers charge the beacon, and the beacon core itself is unbreakable.
 */
export const BLOCKS = {
  [ID.ZOMBIE_EYE]: block('Ember eyes', TILE.ZOMBIE_EYE, TILE.ZOMBIE_EYE, TILE.ZOMBIE_EYE, false, 1, 0),
  [ID.ZOMBIE_MOUTH]: block('Ashwalker sockets', TILE.ZOMBIE_MOUTH, TILE.ZOMBIE_MOUTH, TILE.ZOMBIE_MOUTH, false, 0, 0),
  [ID.GRASS]: block('Turf', TILE.GRASS_TOP, TILE.GRASS_SIDE, TILE.DIRT, true, 0, ID.DIRT),
  [ID.DIRT]: block('Loam', TILE.DIRT, TILE.DIRT, TILE.DIRT, true, 0, ID.DIRT),
  [ID.STONE]: block('Slate', TILE.STONE, TILE.STONE, TILE.STONE, true, 0, ID.STONE),
  [ID.DEEP]: block('Deep Slate', TILE.DEEP, TILE.DEEP, TILE.DEEP, true, 0, ID.BASALT),
  [ID.MOSS]: block('Moss Stone', TILE.MOSS, TILE.MOSS, TILE.MOSS, true, 0, ID.MOSS),
  [ID.PLANK]: block('Bridge Plank', TILE.PLANK, TILE.PLANK, TILE.PLANK, true, 0, ID.PLANK),
  [ID.EMBER]: block('Ember', TILE.EMBER, TILE.EMBER, TILE.EMBER, true, 1, 0),
  [ID.BEACON]: block('Beacon Core', TILE.BEACON, TILE.BEACON, TILE.BEACON, true, 1, 0),
  [ID.BARK]: block('Bark', TILE.BARK, TILE.BARK, TILE.BARK, true, 0, ID.BARK),
  [ID.LEAF]: block('Canopy', TILE.LEAF, TILE.LEAF, TILE.LEAF, true, 0, ID.LEAF),
  [ID.BASALT]: block('Basalt', TILE.BASALT, TILE.BASALT, TILE.BASALT, true, 0, ID.BASALT),
  [ID.PALE]: block('Pale Stone', TILE.PALE, TILE.PALE, TILE.PALE, true, 0, ID.STONE),
  [ID.WINDOW]: block('Window', TILE.WINDOW, TILE.WINDOW, TILE.WINDOW, true, 1, 0),
  [ID.LAVA]: block('Lava', TILE.LAVA, TILE.LAVA, TILE.LAVA, true, 1, 0),
  // Ore is currency, not masonry, and stays off the build bar. Its drop is 0 and the game tallies it
  // separately. Torches are scenery too, and never stored in the grid.
  [ID.GOLD]: block('Gold Ore', TILE.GOLD, TILE.GOLD, TILE.GOLD, true, 0, 0),
  [ID.TORCH]: block('Torch', TILE.TORCH, TILE.TORCH, TILE.TORCH, false, 1, 0),
  // The miner's body and flames are props: never stored, never solid, drawn as scaled cubes by the
  // same mesh cube renderer that handles falling blocks.
  [ID.FIRE]: block('Flame', TILE.FIRE, TILE.FIRE, TILE.FIRE, false, 1, 0),
  [ID.SKIN]: block('Skin', TILE.SKIN, TILE.SKIN, TILE.SKIN, false, 0, 0),
  [ID.TUNIC]: block('Work Tunic', TILE.TUNIC, TILE.TUNIC, TILE.TUNIC, false, 0, 0),
  [ID.FACE]: block('Sooted Face', TILE.FACE, TILE.FACE, TILE.FACE, false, 0, 0),
  [ID.ZOMBIE_SKIN]: block('Zombie Skin', TILE.ZOMBIE_SKIN, TILE.ZOMBIE_SKIN, TILE.ZOMBIE_SKIN, false, 0, 0),
  [ID.ZOMBIE_SHIRT]: block('Zombie Shirt', TILE.ZOMBIE_SHIRT, TILE.ZOMBIE_SHIRT, TILE.ZOMBIE_SHIRT, false, 0, 0),
  [ID.ZOMBIE_PANTS]: block('Zombie Pants', TILE.ZOMBIE_PANTS, TILE.ZOMBIE_PANTS, TILE.ZOMBIE_PANTS, false, 0, 0),
  // The pig lives outside the grid as well. These ids let the cube renderer draw its body, snout and
  // eyes from the same atlas as the terrain.
  [ID.PIG]: block('Pig', TILE.PIG, TILE.PIG, TILE.PIG, false, 0, 0),
  [ID.PIG_SNOUT]: block('Pig Snout', TILE.PIG_SNOUT, TILE.PIG_SNOUT, TILE.PIG_SNOUT, false, 0, 0),
  [ID.PIG_EYE]: block('Pig Eye', TILE.PIG_EYE, TILE.PIG_EYE, TILE.PIG_EYE, false, 0, 0),
  // The two held tools have no world tile; their meshes come from the atlas's wood and metal tones.
  [ID.PICKAXE]: block('Pickaxe', 0, 0, 0, false, 0, 0),
  [ID.SWORD]: block('Sword', 0, 0, 0, false, 0, 0),
};

/** Build slots in hotbar order (keys 1-9): seven materials followed by the two tools. */
export const HOTBAR = [ID.PLANK, ID.DIRT, ID.STONE, ID.MOSS, ID.BARK, ID.LEAF, ID.BASALT, ID.PICKAXE, ID.SWORD];

/** The three sky islands, plus the decorative islets scattered around them. */
export const ISLES = {
  // Home holds the house, tree and pig, and the staged cameras need room behind them, so it is the
  // largest of the three.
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
