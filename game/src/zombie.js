// The mine's other tenant: a blocky humanoid that stands where the seam runs richest. Scenery, like
// the miner — nothing collides with him, he never moves far, and the only thing he does is fill
// the frame as the thing the player is facing.

import { ID, MINE } from './config.js';

export class Zombie {
  constructor(world, spot = null) {
    this.world = world;
    this.x = spot ? spot.x : 30.5;
    this.z = spot ? spot.z : 30.0;
    this.y = spot ? spot.y : MINE.floor;
    this.yaw = spot ? spot.yaw ?? 0 : Math.PI;
    this.phase = 0.7;
    this.seeds = Array.from({ length: 4 }, (_, i) => Math.sin((i + 1) * 9.1));
  }

  update(dt) {
    this.phase += dt * 1.4;
  }

  cubes() {
    const y0 = this.y;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const parts = [];
    const put = (id, forward, side, up, sx, sy, sz) => {
      parts.push({
        x: this.x + fx * forward + rx * side,
        y: y0 + up,
        z: this.z + fz * forward + rz * side,
        id, scale: 1, sx, sy, sz, rx: 0, ry: this.yaw, rz: 0,
      });
    };
    const sway = Math.sin(this.phase * 1.6) * 0.015;

    // Legs (pants), planted.
    put(ID.ZOMBIE_PANTS, -0.05 + sway, 0.14, 0.2, 0.2, 0.42, 0.22);
    put(ID.ZOMBIE_PANTS, -0.05 + sway, -0.14, 0.2, 0.2, 0.42, 0.22);
    // Torso (shirt).
    put(ID.ZOMBIE_SHIRT, sway, 0, 0.62, 0.5, 0.46, 0.32);
    put(ID.ZOMBIE_SHIRT, -0.04 + sway, 0, 1.0, 0.54, 0.34, 0.34);
    // Head (skin).
    put(ID.ZOMBIE_SKIN, -0.02 + sway, 0, 1.45, 0.36, 0.34, 0.34);
    // Arms straight forward.
    put(ID.ZOMBIE_SKIN, 0.45 + sway, 0.32, 1.05, 0.5, 0.18, 0.18);
    put(ID.ZOMBIE_SKIN, 0.45 + sway, -0.32, 1.05, 0.5, 0.18, 0.18);
    return parts;
  }
}