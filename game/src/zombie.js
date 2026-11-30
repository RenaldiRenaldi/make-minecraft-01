// Ashwalkers — ochre-skinned creatures of our own making, dressed in ragged teal with ember eyes.
import { ID, MINE } from './config.js';

export class Zombie {
  constructor(world, spot = null, wave = 1) {
    this.world = world;
    this.x = spot?.x ?? 30.5; this.z = spot?.z ?? 30;
    this.y = spot?.y ?? MINE.floor; this.yaw = spot?.yaw ?? Math.PI;
    this.phase = 0.7;
    this.maxHealth = Math.min(5, 2 + Math.floor((wave - 1) / 2));
    this.health = this.maxHealth;
    this.speed = Math.min(1.35, 0.65 + (wave - 1) * 0.12);
    this.stun = 0; this.windup = 0; this.age = 0;
  }

  clear(x, y, z) {
    for (const dx of [-0.24, 0.24]) for (const dz of [-0.24, 0.24]) {
      for (const dy of [0.05, 0.9, 1.65]) {
        if (this.world.isSolid(Math.floor(x + dx), Math.floor(y + dy), Math.floor(z + dz))) return false;
      }
    }
    return this.world.isSolid(Math.floor(x), Math.floor(y - 0.1), Math.floor(z));
  }

  update(dt, player = null) {
    this.phase += dt * 3; this.age += dt;
    this.stun = Math.max(0, this.stun - dt);
    if (!player || this.health <= 0) return;
    const dx = player[0] - this.x, dz = player[2] - this.z;
    const distance = Math.hypot(dx, dz);
    this.yaw = Math.atan2(dx, dz);
    if (Math.abs(player[1] - this.y) > 1.2 || this.stun > 0 || distance < 1.15) return;
    const step = dt * this.speed / (distance || 1);
    // Bodies walk around rock and never cross a void; they also cannot trap the player.
    for (const [nx, nz] of [[this.x + dx * step, this.z + dz * step],
      [this.x + dx * step, this.z], [this.x, this.z + dz * step]]) {
      if (this.clear(nx, this.y, nz)) { this.x = nx; this.z = nz; break; }
    }
  }

  cubes() {
    if (this.health <= 0) return [];
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const parts = [], sway = Math.sin(this.phase) * 0.025;
    const put = (id, forward, side, up, sx, sy, sz) => parts.push({
      x: this.x + fx * forward + rx * side, y: this.y + up,
      z: this.z + fz * forward + rz * side,
      id, scale: 1, sx, sy, sz, rx: 0, ry: this.yaw, rz: 0,
    });
    put(ID.ZOMBIE_PANTS, sway, 0.14, 0.23, 0.21, 0.46, 0.24);
    put(ID.ZOMBIE_PANTS, -sway, -0.14, 0.23, 0.21, 0.46, 0.24);
    put(ID.ZOMBIE_SHIRT, 0, 0, 0.78, 0.54, 0.65, 0.34);
    // A ragged hem, one bared knee, and sleeves that do not match.
    put(ID.ZOMBIE_SKIN, 0.13, 0.14, 0.4, 0.12, 0.14, 0.03);
    put(ID.ZOMBIE_SHIRT, 0.04, -0.2, 0.43, 0.13, 0.16, 0.32);
    put(ID.ZOMBIE_SHIRT, 0.04, 0.33, 1.0, 0.19, 0.27, 0.26);
    put(ID.ZOMBIE_SKIN, 0.29, 0.33, 1.0 + sway, 0.18, 0.18, 0.64);
    put(ID.ZOMBIE_SKIN, 0.29, -0.33, 1.04 - sway, 0.18, 0.18, 0.64);
    put(ID.ZOMBIE_SKIN, sway, 0, 1.43, 0.5, 0.47, 0.44);
    // Eyes are separate emitting voxels so they still burn in the unlit mine.
    for (const side of [-0.135, 0.135]) {
      put(ID.ZOMBIE_MOUTH, 0.232 + sway, side, 1.48, 0.185, 0.16, 0.035);
      put(ID.ZOMBIE_EYE, 0.255 + sway, side, 1.48, 0.135, 0.105, 0.035);
    }
    put(ID.ZOMBIE_MOUTH, 0.235 + sway, 0, 1.29, 0.23, 0.13, 0.04);
    for (const side of [-0.073, 0.065]) put(ID.PALE, 0.26 + sway, side, 1.33, 0.048, 0.045, 0.025);
    return parts;
  }
}
