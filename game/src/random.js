// Seeded randomness for the whole keep. One seed drives the terrain, the rim's crumble order and
// the cloud field, so replaying a seed — or loading a screenshot URL — stages exactly the same world.

/**
 * FNV-1a over UTF-16 code units. Its only job is folding a seed word or stream name into a 32-bit
 * number, so reproducibility matters far more here than the width of the hash.
 */
export function hashSeed(text) {
  const input = String(text);
  let digest = 2166136261 >>> 0;
  for (let index = 0; index < input.length; index += 1) {
    digest = Math.imul(digest ^ input.charCodeAt(index), 16777619) >>> 0;
  }
  return digest >>> 0;
}

/**
 * Turn a ?seed= value into a number. Whole positive numbers pass straight through — ?seed=7 is the
 * keep in every screenshot — while anything else is hashed, so ?seed=glasskeep is a shareable world
 * that rebuilds identically every time.
 */
export function parseSeed(value, fallback = 7) {
  if (value === undefined || value === null || value === '') return fallback;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric);
  return hashSeed(String(value).trim()) || fallback;
}

/**
 * Mulberry32: one 32-bit state advanced by an add and a multiply. The function it returns carries
 * range() for floats, int() for inclusive integers, pick() and chance().
 */
export function makeRng(seed) {
  let state = seed >>> 0;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };

  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
  next.pick = (list) => (list.length > 0
    ? list[Math.floor(next() * list.length) % list.length]
    : undefined);
  next.chance = (probability) => next() < probability;
  return next;
}

/**
 * A named side stream. forkRng(seed, 'mine') walks a sequence of its own, so a later feature that
 * wants random numbers cannot shift the terrain an existing seed already produces.
 */
export function forkRng(seed, label) {
  return makeRng((seed ^ hashSeed(label)) >>> 0);
}

/**
 * Smooth 2D value noise: a shuffled 256-entry table (doubled, so lookups never wrap by hand), a fade
 * curve on the fractional part, and a bilinear blend across the four cell corners. Stable per seed,
 * and more than good enough for a ragged island outline.
 */
export function valueNoise(seed) {
  const rng = makeRng(seed);
  const base = new Uint8Array(256);
  for (let index = 0; index < 256; index += 1) base[index] = index;
  for (let index = 255; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const held = base[index];
    base[index] = base[swap];
    base[swap] = held;
  }

  const perm = new Uint8Array(512);
  for (let index = 0; index < 512; index += 1) perm[index] = base[index & 255];

  const corner = (ix, iz) => perm[(perm[ix & 255] + (iz & 255)) & 255] / 255;
  const fade = (t) => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;

  return (x, z) => {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const fx = fade(x - x0);
    const fz = fade(z - z0);
    const top = mix(corner(x0, z0), corner(x0 + 1, z0), fx);
    const bottom = mix(corner(x0, z0 + 1), corner(x0 + 1, z0 + 1), fx);
    return mix(top, bottom, fz);
  };
}

/**
 * Three octaves of valueNoise, rescaled to [-1, 1]. The fine octave stops a coastline from reading as
 * three smooth arcs when it is only a few pixels wide on screen.
 */
export function fbm2(noise, x, z) {
  const coarse = noise(x, z);
  const middle = noise(x * 2.7 + 13.1, z * 2.7 - 7.7);
  const fine = noise(x * 6.1 - 3.4, z * 6.1 + 21.3);
  const summed = (coarse * 0.58 + middle * 0.29 + fine * 0.13) * 2 - 1;
  return Math.max(-1, Math.min(1, summed));
}
