// The last shift of the gold workings: a blocky miner caught in a seam fire. He is built from the
// same cube path as the pig and the falling blocks — tunic, skin, head, arms thrown up — with live
// flames licking up his body and embers climbing off him. He is scenery, not an enemy: nothing
// collides with him, and the fire is a place, so the tunnel stays a place you can dig in.

import { ID, MINE } from './config.js';

/** How many flame tongues wrap the body, and how many embers climb off it. */
const FLAMES = 12;
const EMBERS = 7;
const BODY_HEIGHT = 1.7;

export class Miner {
  constructor(world, spot = null) {
    this.world = world;
    // Standing a step off the end wall, so a camera down the tunnel sees him against the seam.
    // Against the north-west wall, so a camera at the face has him left of the seam and clear of
    // the held pickaxe in the bottom-right of the frame.
    this.x = spot ? spot.x : 31.5;
    this.z = spot ? spot.z : 29.6;
    this.y = spot ? spot.y : MINE.floor;
    this.yaw = spot ? spot.yaw ?? 0 : 1.1;
    this.phase = 2.05;
    this.glow = 1;
  }

  update(dt) {
    // One slow clock drives every tongue and ember, so a frozen frame is still a composed one.
    this.phase += dt;
  }

  /** The fire's warm light: the renderer puts this beside the wall torches in the tunnel. */
  light() {
    return {
      x: this.x,
      y: this.y + 0.95,
      z: this.z,
      // Tight, so the fire lights *him* and the rock at his back instead of washing the whole
      // tunnel orange: a man on fire in a mine, not a furnace.
      range: 5.2,
      color: [0.92, 0.46, 0.18],
    };
  }

  cubes() {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const parts = [];
    const put = (id, fw, side, up, sx, sy, sz, rxA = 0, ryA = this.yaw, rzA = 0) => {
      parts.push({
        x: this.x + fx * fw + rx * side,
        y: this.y + up,
        z: this.z + fz * fw + rz * side,
        id, scale: 1, sx, sy, sz, rx: rxA, ry: ryA, rz: rzA,
      });
    };

    // Boots and legs, planted: he was standing at the seam when it went up.
    put(ID.TUNIC, 0.02, 0.15, 0.2, 0.22, 0.4, 0.24);
    put(ID.TUNIC, 0.02, -0.15, 0.2, 0.22, 0.4, 0.24);
    put(ID.TUNIC, 0, 0, 0.62, 0.5, 0.46, 0.32);
    // Torso, leaning back from the flames, arms up and out.
    put(ID.TUNIC, -0.06, 0, 1.0, 0.54, 0.34, 0.34, -0.14);
    put(ID.SKIN, 0.02, 0.34, 1.16, 0.17, 0.5, 0.17, -0.35, this.yaw, 0.55);
    put(ID.SKIN, 0.02, -0.34, 1.16, 0.17, 0.5, 0.17, -0.35, this.yaw, -0.55);
    // Head thrown back, a hair's breadth from the smoke.
    put(ID.FACE, -0.04, 0, 1.45, 0.36, 0.34, 0.34, -0.2);

    // Flames wrap the *edges* of him rather than the middle: two tongues at each height, one on
    // each flank, from the shins to above the head. Opaque cubes drawn over the chest would hide
    // the man entirely, and a pile of fire with no man in it is not a burning miner.
    for (let i = 0; i < FLAMES; i += 1) {
      const flank = i % 2 === 0 ? 1 : -1;
      const layer = Math.floor(i / 2);
      const rise = (layer * 0.34 + this.phase * 0.55) % 1;
      const up = 0.35 + rise * 1.6;
      const wobble = Math.sin(this.phase * 4.3 + i * 2.1);
      const scale = (0.15 + (1 - rise) * 0.13) * (0.9 + wobble * 0.12);
      put(
        ID.FIRE,
        wobble * 0.16,
        flank * (0.31 + Math.abs(wobble) * 0.07),
        up,
        scale, scale * 1.9, scale,
        wobble * 0.45, this.yaw + i * 0.8, 0,
      );
    }
    // A crown of fire off the top of him, so the flames break the body's outline instead of
    // hugging it: the eye reads smoke and heat above a man before it reads the man.
    for (let i = 0; i < 3; i += 1) {
      const t = this.phase * 1.6 + i * 2.1;
      const scale = 0.12 + Math.abs(Math.sin(t)) * 0.1;
      put(ID.FIRE, Math.sin(t) * 0.1, Math.cos(t) * 0.14, 1.62 + Math.abs(Math.sin(t * 1.3)) * 0.5,
        scale, scale * 2.1, scale, Math.sin(t) * 0.4, this.yaw + i, 0);
    }

    // Embers lifting off him: small glowing cubes that shrink as they climb and die.
    for (let i = 0; i < EMBERS; i += 1) {
      const climb = (i * 0.37 + this.phase * 0.7) % 1;
      const size = 0.11 * (1 - climb * 0.7);
      put(
        ID.FIRE,
        Math.cos(i * 1.7) * 0.22, Math.sin(i * 1.7) * 0.3,
        BODY_HEIGHT * 0.55 + climb * 1.7,
        size, size, size,
        climb * 2.4, i * 0.8, 0,
      );
    }

    return parts;
  }
}
