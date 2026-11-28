// Deterministic randomness. A run's world, the crumble order and the cloud field all come from
// one seed, so a screenshot query with ?seed=7 stages the same keep every time.

export function hashSeed(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * A ?seed= value: a positive integer keeps its number (so ?seed=7 is the screenshot keep), while
 * any other text is hashed into a seed — ?seed=glasskeep is a shareable, stable world.
 */
export function parseSeed(value, fallback = 7) {
  if (value === null || value === undefined || value === '') return fallback;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric);
  return hashSeed(String(value).trim()) || fallback;
}

/** Mulberry32: a small, fast, seedable generator returning floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
  next.pick = (list) => (list.length ? list[Math.floor(next() * list.length) % list.length] : undefined);
  next.chance = (p) => next() < p;
  return next;
}

/**
 * A named side stream: `forkRng(seed, 'mine')` is stable for a seed and a purpose, and drawing
 * numbers from it never shifts the world's own sequence. One seed still rebuilds one keep.
 */
export function forkRng(seed, label) {
  return makeRng((seed ^ hashSeed(label)) >>> 0);
}

/** Smooth 2D value noise built on a fixed hash, good enough for an island's ragged outline. */
export function valueNoise(seed) {
  const perm = new Uint8Array(512);
  const rng = makeRng(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) p[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];

  const at = (ix, iz) => perm[(perm[ix & 255] + (iz & 255)) & 255] / 255;
  const fade = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;

  return (x, z) => {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const fx = fade(x - x0);
    const fz = fade(z - z0);
    return lerp(lerp(at(x0, z0), at(x0 + 1, z0), fx), lerp(at(x0, z0 + 1), at(x0 + 1, z0 + 1), fx), fz);
  };
}

/**
 * Three octaves of value noise, centred on zero: [-1, 1] rather than [0, 1]. The small third
 * octave is what stops an island's edge from reading as a few smooth arcs at screenshot size.
 */
export function fbm2(noise, x, z) {
  const a = noise(x, z);
  const b = noise(x * 2.7 + 13.1, z * 2.7 - 7.7);
  const c = noise(x * 6.1 - 3.4, z * 6.1 + 21.3);
  return Math.max(-1, Math.min(1, ((a * 0.58 + b * 0.29 + c * 0.13) * 2 - 1)));
}
