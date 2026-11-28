// The keep's one ambient pig: a blocky body, snout, ears, eyes and four legs, drawn through the same
// cube path as the falling blocks so it belongs to the same world. It has no needs and no
// pathfinding — it walks a few blocks, stops, looks around, walks again, and never leaves the isle.

import { ID, ISLES } from './config.js';
import { makeRng } from './random.js';

const WALK_SPEED = 0.85;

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

  /** Height of the turf the pig stands on, in feet-block units. */
  groundY() {
    return this.home.top + 1;
  }

  inHouse(x, z) {
    const house = this.world.house;
    if (!house) return false;
    return x > house.x0 - 0.9 && x < house.x1 + 1.9 && z > house.z0 - 0.9 && z < house.z1 + 1.9;
  }

  solidGround(x, z) {
    const cellX = Math.floor(x);
    const cellZ = Math.floor(z);
    return this.world.isSolid(cellX, this.home.top, cellZ);
  }

  /** Pick somewhere to walk that is on the isle, outside the house, over solid turf. */
  pickTarget() {
    for (let tryCount = 0; tryCount < 10; tryCount += 1) {
      const heading = this.rng() * Math.PI * 2;
      const reach = 1.4 + this.rng() * 3.2;
      const x = this.x + Math.cos(heading) * reach;
      const z = this.z + Math.sin(heading) * reach;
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
      // Resting: bleed the walk speed off, sway gently, and choose somewhere new once the timer ends.
      this.timer -= dt;
      this.speed += (0 - this.speed) * Math.min(1, dt * 8);
      this.phase += dt * 0.8;
      if (this.timer <= 0) this.pickTarget();
    } else {
      const gapX = this.targetX - this.x;
      const gapZ = this.targetZ - this.z;
      const gap = Math.hypot(gapX, gapZ);
      if (gap < 0.3) {
        this.timer = 1.2 + this.rng() * 3.2;
        this.speed = 0;
      } else {
        const heading = Math.atan2(gapX, gapZ);
        let turn = heading - this.yaw;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        this.yaw += Math.max(-1.8 * dt, Math.min(1.8 * dt, turn));
        this.speed += (WALK_SPEED - this.speed) * Math.min(1, dt * 5);
        const strideX = Math.sin(this.yaw) * this.speed * dt;
        const strideZ = Math.cos(this.yaw) * this.speed * dt;
        // Look three strides ahead before moving: turf there or not decides whether this step lands.
        if (this.solidGround(this.x + strideX * 3, this.z + strideZ * 3)) {
          this.x += strideX;
          this.z += strideZ;
        } else {
          this.timer = 0.4;
        }
        this.phase += dt * this.speed * 8;
      }
    }
    this.bob = Math.sin(this.phase * 2) * 0.02 * Math.min(1, this.speed);

    // Idle curiosity: a pig standing still turns its head toward whoever walks past, within reason.
    let curiosity = 0;
    if (this.speed < 0.05 && playerPos) {
      const lookX = playerPos[0] - this.x;
      const lookZ = playerPos[2] - this.z;
      if (Math.hypot(lookX, lookZ) < 7) {
        let swing = Math.atan2(lookX, lookZ) - this.yaw;
        while (swing > Math.PI) swing -= Math.PI * 2;
        while (swing < -Math.PI) swing += Math.PI * 2;
        curiosity = Math.max(-0.8, Math.min(0.8, swing));
      }
    }
    this.headTurn += (curiosity - this.headTurn) * Math.min(1, dt * 3.2);
  }

  /** The pig as a handful of textured cubes: body, head, snout, ears, eyes and four legs. */
  cubes() {
    const still = this.speed < 0.05;
    const lift = still ? Math.sin(this.phase * 0.8) * 0.012 : this.bob;
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const baseY = this.groundY() + lift;
    const bodyYaw = this.yaw;
    const pieces = [];
    // Put lays a part out in the pig's own frame: along the facing, across it, and up.
    const put = (id, along, across, up, sx, sy, sz, faceYaw = bodyYaw) => {
      pieces.push({
        x: this.x + sinYaw * along + cosYaw * across,
        y: baseY + up,
        z: this.z + cosYaw * along - sinYaw * across,
        id, scale: 1, sx, sy, sz, rx: 0, ry: faceYaw, rz: 0,
      });
    };

    put(ID.PIG, 0, 0, 0.72, 0.8, 0.62, 1.15);

    // Head, snout, ears and eyes turn about the neck as one piece, so the head group is placed by
    // rotating the forward/side offset rather than moving each part by hand.
    const neck = this.headTurn || 0;
    const cosNeck = Math.cos(neck);
    const sinNeck = Math.sin(neck);
    const putHead = (id, along, across, up, sx, sy, sz) => {
      put(id, along * cosNeck - across * sinNeck, along * sinNeck + across * cosNeck, up, sx, sy, sz, bodyYaw + neck);
    };
    putHead(ID.PIG, 0.78, 0, 0.9, 0.62, 0.62, 0.62);
    putHead(ID.PIG_SNOUT, 1.1, 0, 0.82, 0.34, 0.28, 0.3);
    putHead(ID.PIG, 0.6, 0.2, 1.24, 0.2, 0.2, 0.16);
    putHead(ID.PIG, 0.6, -0.2, 1.24, 0.2, 0.2, 0.16);
    putHead(ID.PIG_EYE, 1.08, 0.19, 1.0, 0.12, 0.12, 0.12);
    putHead(ID.PIG_EYE, 1.08, -0.19, 1.0, 0.12, 0.12, 0.12);

    const legs = [[0.38, 0.24], [0.38, -0.24], [-0.35, 0.24], [-0.35, -0.24]];
    for (let i = 0; i < legs.length; i += 1) {
      const swing = still ? 0 : Math.sin(this.phase + i * 1.7) * 0.045;
      put(ID.PIG_SNOUT, legs[i][0], legs[i][1], 0.24 + swing, 0.2, 0.48, 0.2);
    }
    return pieces;
  }
}
