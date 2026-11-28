// The keep's one ambient pig: a blocky body, snout, ears, eyes and four legs, drawn through the
// same cube path as the falling blocks so it belongs to the same world. It has no needs and no
// pathfinding — it walks a few blocks, stops, looks about, walks again, and never steps off the isle.

import { ID, ISLES } from './config.js';
import { makeRng } from './random.js';

const PIG_SPEED = 0.85;

export class Pig {
  constructor(world, seed) {
    this.world = world;
    this.rng = makeRng((seed ^ 0x6a09e667) >>> 0);
    this.home = ISLES.home;
    this.x = this.home.x - 2;
    this.z = this.home.z + 4;
    this.yaw = -2.6;
    this.phase = 0;
    this.bob = 0;
    this.speed = 0;
    this.timer = 1.4;
    this.targetX = this.x;
    this.targetZ = this.z;
    this.headTurn = 0;
  }

  /** The height of the turf the pig stands on, in feet-block units. */
  groundY() {
    return this.home.top + 1;
  }

  inHouse(x, z) {
    const house = this.world.house;
    if (!house) return false;
    return x > house.x0 - 0.9 && x < house.x1 + 1.9 && z > house.z0 - 0.9 && z < house.z1 + 1.9;
  }

  solidGround(x, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    return this.world.isSolid(bx, this.home.top, bz);
  }

  /** Choose a wander target that is on the isle, out of the house, and over solid turf. */
  pickTarget() {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const angle = this.rng() * Math.PI * 2;
      const dist = 1.4 + this.rng() * 3.2;
      const x = this.x + Math.cos(angle) * dist;
      const z = this.z + Math.sin(angle) * dist;
      if (Math.hypot(x - this.home.x, z - this.home.z) > 5.6) continue;
      if (this.inHouse(x, z)) continue;
      if (!this.solidGround(x, z)) continue;
      this.targetX = x;
      this.targetZ = z;
      return;
    }
    this.targetX = this.x;
    this.targetZ = this.z;
  }

  update(dt, playerPos = null) {
    if (this.timer > 0) {
      // Resting: bleed the walk speed off, sway gently, and pick somewhere new when the timer is up.
      this.timer -= dt;
      this.speed += (0 - this.speed) * Math.min(1, dt * 8);
      this.phase += dt * 0.8;
      if (this.timer <= 0) this.pickTarget();
    } else {
      const dx = this.targetX - this.x;
      const dz = this.targetZ - this.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.3) {
        this.timer = 1.2 + this.rng() * 3.2;
        this.speed = 0;
      } else {
        const wish = Math.atan2(dx, dz);
        let turn = wish - this.yaw;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        this.yaw += Math.max(-1.8 * dt, Math.min(1.8 * dt, turn));
        this.speed += (PIG_SPEED - this.speed) * Math.min(1, dt * 5);
        const stepX = Math.sin(this.yaw) * this.speed * dt;
        const stepZ = Math.cos(this.yaw) * this.speed * dt;
        // Look three steps ahead before moving: turf there or not decides whether this step happens.
        if (this.solidGround(this.x + stepX * 3, this.z + stepZ * 3)) {
          this.x += stepX;
          this.z += stepZ;
        } else {
          this.timer = 0.4;
        }
        this.phase += dt * this.speed * 8;
      }
    }
    this.bob = Math.sin(this.phase * 2) * 0.02 * Math.min(1, this.speed);

    // Idle curiosity: a pig standing still turns its head toward whoever walks past, within reason.
    let want = 0;
    if (this.speed < 0.05 && playerPos) {
      const dx = playerPos[0] - this.x;
      const dz = playerPos[2] - this.z;
      if (Math.hypot(dx, dz) < 7) {
        let turn = Math.atan2(dx, dz) - this.yaw;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        want = Math.max(-0.8, Math.min(0.8, turn));
      }
    }
    this.headTurn += (want - this.headTurn) * Math.min(1, dt * 3.2);
  }

  /** The pig as a handful of textured cubes: body, head, snout, ears, eyes and four legs. */
  cubes() {
    const resting = this.speed < 0.05;
    const lift = resting ? Math.sin(this.phase * 0.8) * 0.012 : this.bob;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const y = this.groundY() + lift;
    const ry = this.yaw;
    const parts = [];
    // fw is along the pig's facing, side across it, up in world space.
    const put = (id, fw, side, up, sx, sy, sz, ryA = ry) => {
      parts.push({
        x: this.x + fx * fw + rx * side,
        y: y + up,
        z: this.z + fz * fw + rz * side,
        id, scale: 1, sx, sy, sz, rx: 0, ry: ryA, rz: 0,
      });
    };

    put(ID.PIG, 0, 0, 0.72, 0.8, 0.62, 1.15);
    // Head, snout, ears and eyes turn about the neck as one piece, so the head group is placed
    // through a rotation of the forward/side offset rather than being moved part by part.
    const turn = this.headTurn || 0;
    const cosT = Math.cos(turn);
    const sinT = Math.sin(turn);
    const putHead = (id, fw, side, up, sx, sy, sz) => {
      put(id, fw * cosT - side * sinT, fw * sinT + side * cosT, up, sx, sy, sz, ry + turn);
    };
    putHead(ID.PIG, 0.78, 0, 0.9, 0.62, 0.62, 0.62);
    putHead(ID.PIG_SNOUT, 1.1, 0, 0.82, 0.34, 0.28, 0.3);
    putHead(ID.PIG, 0.6, 0.2, 1.24, 0.2, 0.2, 0.16);
    putHead(ID.PIG, 0.6, -0.2, 1.24, 0.2, 0.2, 0.16);
    putHead(ID.PIG_EYE, 1.08, 0.19, 1.0, 0.12, 0.12, 0.12);
    putHead(ID.PIG_EYE, 1.08, -0.19, 1.0, 0.12, 0.12, 0.12);
    const legs = [[0.38, 0.24], [0.38, -0.24], [-0.35, 0.24], [-0.35, -0.24]];
    for (let i = 0; i < legs.length; i += 1) {
      const swing = resting ? 0 : Math.sin(this.phase + i * 1.7) * 0.045;
      put(ID.PIG_SNOUT, legs[i][0], legs[i][1], 0.24 + swing, 0.2, 0.48, 0.2);
    }
    return parts;
  }
}
