// Turns the voxel grid into triangles. A face appears only where it touches air, and each vertex
// carries a baked shade — the face's directional light times the ambient occlusion of the blocks at
// that corner — plus a glow flag. A single static buffer therefore gives the keep its soft, blocky
// shading.

import { BLOCKS, CHUNK, ID } from './config.js';
import { tileUv } from './textures.js';

export const FLOATS_PER_VERTEX = 7;

// The six axis-aligned faces. Corners wind counter-clockwise when seen from outside; uv gives each
// corner's position across the tile, and axis names the pair of axes the AO samples walk.
const FACES = [
  { dir: [1, 0, 0], light: 0.78, axis: 0,
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uv: [[1, 0], [0, 0], [0, 1], [1, 1]] },
  { dir: [-1, 0, 0], light: 0.66, axis: 0,
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { dir: [0, 1, 0], light: 1.0, axis: 1,
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uv: [[0, 1], [1, 1], [1, 0], [0, 0]] },
  { dir: [0, -1, 0], light: 0.48, axis: 1,
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { dir: [0, 0, 1], light: 0.9, axis: 2,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { dir: [0, 0, -1], light: 0.72, axis: 2,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
];

const AO_BY_LEVEL = [0.44, 0.63, 0.82, 1];
const VERTEX_ORDER = [0, 1, 2, 0, 2, 3];
const CORNER_SHADE = [0, 0, 0, 0];
// A tile's rect never changes during a run, so each is looked up once per build rather than per face.
const TILE_UVS = new Map();

function uvRect(tile) {
  let rect = TILE_UVS.get(tile);
  if (!rect) {
    rect = tileUv(tile);
    TILE_UVS.set(tile, rect);
  }
  return rect;
}

function tileOfBlock(id, face) {
  const block = BLOCKS[id];
  if (!block) return 0;
  if (face.dir[1] > 0) return block.top;
  if (face.dir[1] < 0) return block.bottom;
  return block.side;
}

function isSolid(world, x, y, z) {
  const id = world.get(x, y, z);
  return id !== ID.AIR && BLOCKS[id] && BLOCKS[id].solid ? 1 : 0;
}

/**
 * Ambient occlusion for one corner of one face: the two blocks beside the corner and the one
 * diagonally between them, all sampled on the air side. A corner pinched by two neighbours is
 * darkest; a fully open corner keeps the face's own light.
 */
function cornerShade(world, x, y, z, face, corner) {
  const normal = face.dir;
  const axis = face.axis;
  const across1 = axis === 0 ? 1 : 0;
  const across2 = axis === 2 ? 1 : 2;
  const dir1 = corner[across1] === 1 ? 1 : -1;
  const dir2 = corner[across2] === 1 ? 1 : -1;
  const airX = x + normal[0];
  const airY = y + normal[1];
  const airZ = z + normal[2];
  const offset1 = [0, 0, 0];
  const offset2 = [0, 0, 0];
  offset1[across1] = dir1;
  offset2[across2] = dir2;
  const near1 = isSolid(world, airX + offset1[0], airY + offset1[1], airZ + offset1[2]);
  const near2 = isSolid(world, airX + offset2[0], airY + offset2[1], airZ + offset2[2]);
  const diagonal = isSolid(world, airX + offset1[0] + offset2[0], airY + offset1[1] + offset2[1], airZ + offset1[2] + offset2[2]);
  const level = near1 && near2 ? 0 : 3 - (near1 + near2 + diagonal);
  return AO_BY_LEVEL[level];
}

/**
 * One chunk as triangles: [x, y, z, u, v, shade, glow] per vertex, six vertices per face, ready for
 * gl.drawArrays. Returns null when the chunk shows nothing.
 */
export function buildChunk(world, cx, cy, cz) {
  const baseX = cx * CHUNK;
  const baseY = cy * CHUNK;
  const baseZ = cz * CHUNK;
  // Most of the 96x64x96 grid is sky, so a cheap occupancy sweep keeps meshing quick.
  let anyBlock = false;
  for (let y = baseY; y < baseY + CHUNK && !anyBlock; y += 1) {
    for (let z = baseZ; z < baseZ + CHUNK && !anyBlock; z += 1) {
      for (let x = baseX; x < baseX + CHUNK; x += 1) {
        if (world.get(x, y, z) !== ID.AIR) {
          anyBlock = true;
          break;
        }
      }
    }
  }
  if (!anyBlock) return null;

  const vertexData = [];
  for (let y = baseY; y < baseY + CHUNK; y += 1) {
    for (let z = baseZ; z < baseZ + CHUNK; z += 1) {
      for (let x = baseX; x < baseX + CHUNK; x += 1) {
        const id = world.get(x, y, z);
        if (id === ID.AIR) continue;
        const block = BLOCKS[id];
        if (!block) continue;
        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const neighbour = world.get(x + face.dir[0], y + face.dir[1], z + face.dir[2]);
          if (neighbour !== ID.AIR) continue;
          const rect = uvRect(tileOfBlock(id, face));
          const corners = face.corners;
          const uv = face.uv;
          const shades = CORNER_SHADE;
          for (let c = 0; c < 4; c += 1) {
            shades[c] = Math.min(1, face.light * cornerShade(world, x, y, z, face, corners[c]));
          }
          for (let k = 0; k < 6; k += 1) {
            const c = VERTEX_ORDER[k];
            const corner = corners[c];
            vertexData.push(
              x + corner[0], y + corner[1], z + corner[2],
              rect.u0 + uv[c][0] * (rect.u1 - rect.u0), rect.v0 + uv[c][1] * (rect.v1 - rect.v0),
              shades[c], block.glow,
            );
          }
        }
      }
    }
  }
  if (vertexData.length === 0) return null;
  return { data: new Float32Array(vertexData), count: vertexData.length / FLOATS_PER_VERTEX };
}

/**
 * A unit cube built from a block definition, so a prop can wear its own tile on top, side and bottom
 * — the same rule the world mesh follows. Torches, the miner's body and the gold debris all come
 * through here; the crack overlay uses the single-tile buildCube instead.
 */
export function buildBlockCube(block, glow = block.glow) {
  return cubeFaces(block.top, block.side, block.bottom, glow);
}

/** A unit cube wearing one atlas tile on every face, for falling blocks and floating debris. */
export function buildCube(tile, glow = 0) {
  return cubeFaces(tile, tile, tile, glow);
}

/** The one cube emitter: a tile per face, six faces, twelve triangles, centred on the origin. */
function cubeFaces(topTile, sideTile, bottomTile, glow = 0) {
  const vertexData = [];
  const tiles = [topTile, sideTile, sideTile, sideTile, sideTile, bottomTile];
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const sides = [
    { corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], light: 0.55 },
    { corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], light: 1.0 },
    { corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], light: 0.9 },
    { corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], light: 0.72 },
    { corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], light: 0.8 },
    { corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], light: 0.68 },
  ];
  for (let f = 0; f < sides.length; f += 1) {
    const side = sides[f];
    const rect = tileUv(tiles[f]);
    for (const c of VERTEX_ORDER) {
      const corner = side.corners[c];
      vertexData.push(
        corner[0] - 0.5, corner[1] - 0.5, corner[2] - 0.5,
        rect.u0 + uv[c][0] * (rect.u1 - rect.u0), rect.v0 + uv[c][1] * (rect.v1 - rect.v0),
        side.light, glow,
      );
    }
  }
  return { data: new Float32Array(vertexData), count: vertexData.length / FLOATS_PER_VERTEX };
}
