// Turns voxel chunks into triangles for the GPU. Only faces that touch air are emitted, each
// vertex carries a baked light value (face direction plus ambient occlusion from the blocks
// around it) and a glow flag, so one static buffer gives the whole keep its soft, blocky shading.

import { BLOCKS, CHUNK, ID } from './config.js';
import { tileUv } from './textures.js';

export const FLOATS_PER_VERTEX = 7;

// Six axis-aligned faces. Corners wind counter-clockwise seen from outside; `uv` is the corner's
// fraction across the tile, and `axis`/`tangents` drive the ambient-occlusion samples.
const FACES = [
  {
    dir: [1, 0, 0], light: 0.78, axis: 0,
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uv: [[1, 0], [0, 0], [0, 1], [1, 1]],
  },
  {
    dir: [-1, 0, 0], light: 0.66, axis: 0,
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    dir: [0, 1, 0], light: 1.0, axis: 1,
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]],
  },
  {
    dir: [0, -1, 0], light: 0.48, axis: 1,
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    dir: [0, 0, 1], light: 0.9, axis: 2,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    dir: [0, 0, -1], light: 0.72, axis: 2,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
];

const AO_SHADE = [0.44, 0.63, 0.82, 1];
const TRI_ORDER = [0, 1, 2, 0, 2, 3];
const SHADE_SCRATCH = [0, 0, 0, 0];
// Tile UVs never change during a run: look each one up once per chunk build, not once per face.
const UV_CACHE = new Map();

function uvFor(tile) {
  let uv = UV_CACHE.get(tile);
  if (!uv) {
    uv = tileUv(tile);
    UV_CACHE.set(tile, uv);
  }
  return uv;
}

function faceTile(id, face) {
  const def = BLOCKS[id];
  if (!def) return 0;
  if (face.dir[1] > 0) return def.top;
  if (face.dir[1] < 0) return def.bottom;
  return def.side;
}

function solid(world, x, y, z) {
  const id = world.get(x, y, z);
  return id !== ID.AIR && BLOCKS[id] && BLOCKS[id].solid ? 1 : 0;
}

function aoFor(world, x, y, z, face, corner) {
  const n = face.dir;
  const axis = face.axis;
  const t1 = axis === 0 ? 1 : 0;
  const t2 = axis === 2 ? 1 : 2;
  const du = corner[t1] === 1 ? 1 : -1;
  const dv = corner[t2] === 1 ? 1 : -1;
  const px = x + n[0];
  const py = y + n[1];
  const pz = z + n[2];
  const step1 = [0, 0, 0];
  const step2 = [0, 0, 0];
  step1[t1] = du;
  step2[t2] = dv;
  const s1 = solid(world, px + step1[0], py + step1[1], pz + step1[2]);
  const s2 = solid(world, px + step2[0], py + step2[1], pz + step2[2]);
  const cr = solid(world, px + step1[0] + step2[0], py + step1[1] + step2[1], pz + step1[2] + step2[2]);
  const level = s1 && s2 ? 0 : 3 - (s1 + s2 + cr);
  return AO_SHADE[level];
}

/**
 * Build one chunk's triangles: [x, y, z, u, v, shade, glow] per vertex, six vertices per face,
 * ready for gl.drawArrays. Returns null when the chunk holds no visible faces.
 */
export function buildChunk(world, cx, cy, cz) {
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const z0 = cz * CHUNK;
  // Most of the 96x64x96 grid is empty sky; a cheap occupancy pass keeps meshing quick.
  let occupied = false;
  for (let y = y0; y < y0 + CHUNK && !occupied; y += 1) {
    for (let z = z0; z < z0 + CHUNK && !occupied; z += 1) {
      for (let x = x0; x < x0 + CHUNK; x += 1) {
        if (world.get(x, y, z) !== ID.AIR) { occupied = true; break; }
      }
    }
  }
  if (!occupied) return null;
  const out = [];
  for (let y = y0; y < y0 + CHUNK; y += 1) {
    for (let z = z0; z < z0 + CHUNK; z += 1) {
      for (let x = x0; x < x0 + CHUNK; x += 1) {
        const id = world.get(x, y, z);
        if (id === ID.AIR) continue;
        const def = BLOCKS[id];
        if (!def) continue;
        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const nx = x + face.dir[0];
          const ny = y + face.dir[1];
          const nz = z + face.dir[2];
          const neighbour = world.get(nx, ny, nz);
          if (neighbour !== ID.AIR) continue;
          const tile = faceTile(id, face);
          const { u0, u1, v0, v1 } = uvFor(tile);
          const corners = face.corners;
          const uvs = face.uv;
          const shades = SHADE_SCRATCH;
          for (let c = 0; c < 4; c += 1) {
            shades[c] = Math.min(1, face.light * aoFor(world, x, y, z, face, corners[c]));
          }
          for (let k = 0; k < 6; k += 1) {
            const c = TRI_ORDER[k];
            const corner = corners[c];
            out.push(
              x + corner[0], y + corner[1], z + corner[2],
              u0 + uvs[c][0] * (u1 - u0), v0 + uvs[c][1] * (v1 - v0),
              shades[c], def.glow,
            );
          }
        }
      }
    }
  }
  if (out.length === 0) return null;
  return { data: new Float32Array(out), count: out.length / FLOATS_PER_VERTEX };
}

/**
 * A unit cube built from a block definition, so a prop can wear its own tile on top, side and
 * bottom — the same rule the world mesh follows. Torches, the miner's body and gold debris all
 * come through here; the crack overlay keeps the single-tile buildCube below.
 */
export function buildBlockCube(def, glow = def.glow) {
  return buildCubeFaces(def.top, def.side, def.bottom, glow);
}

/** A unit cube wearing one atlas tile on every face, for falling blocks and floating debris. */
export function buildCube(tile, glow = 0) {
  return buildCubeFaces(tile, tile, tile, glow);
}

/** The shared cube emitter: one tile per face group, six faces, twelve triangles. */
function buildCubeFaces(topTile, sideTile, bottomTile, glow = 0) {
  const out = [];
  const tiles = [topTile, sideTile, sideTile, sideTile, sideTile, bottomTile];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const faces = [
    { corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], light: 0.55 },
    { corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], light: 1.0 },
    { corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], light: 0.9 },
    { corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], light: 0.72 },
    { corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], light: 0.8 },
    { corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], light: 0.68 },
  ];
  for (let f = 0; f < faces.length; f += 1) {
    const face = faces[f];
    const { u0, u1, v0, v1 } = tileUv(tiles[f]);
    for (const c of TRI_ORDER) {
      const corner = face.corners[c];
      out.push(corner[0] - 0.5, corner[1] - 0.5, corner[2] - 0.5,
        u0 + uvs[c][0] * (u1 - u0), v0 + uvs[c][1] * (v1 - v0), face.light, glow);
    }
  }
  return { data: new Float32Array(out), count: out.length / FLOATS_PER_VERTEX };
}
