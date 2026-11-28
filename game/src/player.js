// The player is a small box: 0.6 wide, 1.74 tall, with two jumps. Movement is accelerated, the
// collisions are sampled per axis in short steps, and a 0.56 step-up means a plank laid level with
// the turf never stops you dead. The camera rides at eye height with a light walk bob.

import { ISLES, PLAYER } from './config.js';

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.grounded = false;
    this.jumpsLeft = 2;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.bob = 0;
    this.yaw = 0;
    this.pitch = -0.12;
    this.spawn();
  }

  spawn() {
    const home = ISLES.home;
    // West of the keep-house, looking across the tree and the house toward the beacon.
    const x = Math.floor(home.x - 4) + 0.5;
    const z = Math.floor(home.z + 1) + 0.5;
    let y = home.top + 1;
    while (this.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z)) && y < home.top + 6) y += 1;
    this.pos = [x, y, z];
    this.vel = [0, 0, 0];
    const dx = ISLES.beacon.x - x;
    const dz = ISLES.beacon.z - z;
    this.yaw = Math.atan2(dx, -dz);
    this.pitch = -0.14;
    this.jumpsLeft = 2;
    this.jumpBuffer = 0;
  }

  /** True if the body box at this position overlaps any solid block. */
  collides(x, y, z) {
    const r = PLAYER.radius;
    const h = PLAYER.height;
    const minX = Math.floor(x - r + 0.001);
    const maxX = Math.floor(x + r - 0.001);
    const minY = Math.floor(y + 0.001);
    const maxY = Math.floor(y + h - 0.001);
    const minZ = Math.floor(z - r + 0.001);
    const maxZ = Math.floor(z + r - 0.001);
    for (let by = minY; by <= maxY; by += 1) {
      for (let bz = minZ; bz <= maxZ; bz += 1) {
        for (let bx = minX; bx <= maxX; bx += 1) {
          if (this.world.isSolid(bx, by, bz)) return true;
        }
      }
    }
    return false;
  }

  /** A single block of lip should never stop a walk: lift the body 0.56 and carry on. */
  stepUp(dx, dz) {
    const [x, y, z] = this.pos;
    if (!this.grounded) return false;
    const nx = x + dx;
    const nz = z + dz;
    if (!this.collides(nx, y + PLAYER.stepUp, nz)) {
      this.pos[1] = y + PLAYER.stepUp;
      this.pos[0] = nx;
      this.pos[2] = nz;
      return true;
    }
    return false;
  }

  /** Move along one axis in steps short enough that no block can be skipped through. */
  moveAxis(axis, amount) {
    if (amount === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / 0.2));
    const step = amount / steps;
    for (let i = 0; i < steps; i += 1) {
      const next = this.pos.slice();
      next[axis] += step;
      if (this.collides(next[0], next[1], next[2])) {
        if (axis !== 1) {
          if (this.stepUp(axis === 0 ? step : 0, axis === 2 ? step : 0)) return true;
        }
        return false;
      }
      this.pos[axis] = next[axis];
    }
    return true;
  }

  update(dt, controls, events) {
    const forward = [Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
    const right = [Math.cos(this.yaw), 0, Math.sin(this.yaw)];
    let wishX = 0;
    let wishZ = 0;
    if (controls.forward) { wishX += forward[0]; wishZ += forward[2]; }
    if (controls.back) { wishX -= forward[0]; wishZ -= forward[2]; }
    if (controls.right) { wishX += right[0]; wishZ += right[2]; }
    if (controls.left) { wishX -= right[0]; wishZ -= right[2]; }
    const len = Math.hypot(wishX, wishZ);
    if (len > 0) { wishX /= len; wishZ /= len; }

    // Accelerate toward the wished velocity, faster on the ground than in the air.
    const speed = controls.sprint ? PLAYER.sprint : PLAYER.walk;
    const accel = (this.grounded ? PLAYER.accel : PLAYER.airAccel) * dt;
    this.vel[0] += Math.max(-accel, Math.min(accel, wishX * speed - this.vel[0]));
    this.vel[2] += Math.max(-accel, Math.min(accel, wishZ * speed - this.vel[2]));
    if (len === 0 && this.grounded) {
      this.vel[0] *= Math.max(0, 1 - 12 * dt);
      this.vel[2] *= Math.max(0, 1 - 12 * dt);
    }

    this.vel[1] -= PLAYER.gravity * dt;
    if (this.vel[1] < -32) this.vel[1] = -32;

    const wasGrounded = this.grounded;
    const movedY = this.moveAxis(1, this.vel[1] * dt);
    if (!movedY) {
      if (this.vel[1] < 0) this.grounded = true;
      this.vel[1] = 0;
    } else {
      this.grounded = false;
    }
    this.moveAxis(0, this.vel[0] * dt);
    this.moveAxis(2, this.vel[2] * dt);

    // Landing on a ledge can leave the body a hair above it: probe a little below, but only while
    // falling, or a jump would re-ground at once and refund both jumps.
    if (!this.grounded && this.vel[1] < -0.05) {
      const onGround = this.collides(this.pos[0], this.pos[1] - 0.06, this.pos[2]);
      if (onGround) {
        this.grounded = true;
        this.vel[1] = 0;
      }
    }

    if (this.grounded) {
      this.jumpsLeft = 2;
      this.coyote = 0.12;
    } else {
      this.coyote = Math.max(0, this.coyote - dt);
    }

    // A jump pressed a hair before touchdown is remembered, so ledge jumps feel fair rather than
    // frame-perfect. The buffer is spent only when a jump can actually happen.
    if (controls.jumpQueued) {
      controls.jumpQueued = false;
      this.jumpBuffer = 0.14;
    }
    if (this.jumpBuffer > 0) {
      if (this.grounded || this.coyote > 0) {
        this.vel[1] = PLAYER.jump;
        this.pos[1] += 0.015;
        this.grounded = false;
        this.jumpsLeft = 1;
        this.coyote = 0;
        this.jumpBuffer = 0;
        events.push('jump');
      } else if (this.jumpsLeft > 0) {
        this.vel[1] = PLAYER.secondJump;
        this.jumpsLeft -= 1;
        this.jumpBuffer = 0;
        events.push('doubleJump');
      } else {
        this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
      }
    }

    const horizontal = Math.hypot(this.vel[0], this.vel[2]);
    if (this.grounded && horizontal > 0.6) this.bob += dt * horizontal * 1.55;
    else this.bob += dt * 0.8;

    if (!wasGrounded && this.grounded && this.vel[1] === 0) events.push('land');
  }

  eye() {
    const bob = this.grounded ? Math.sin(this.bob) * 0.035 : 0;
    // A little sideways weight at speed: in a three-high tunnel the walls are close enough that a
    // dead-central camera reads as a floating eye rather than somebody walking.
    const speed = Math.hypot(this.vel[0], this.vel[2]);
    const sway = this.grounded ? Math.sin(this.bob * 0.5) * Math.min(0.018, speed * 0.003) : 0;
    return [
      this.pos[0] + Math.cos(this.yaw) * sway,
      this.pos[1] + PLAYER.eye + bob,
      this.pos[2] + Math.sin(this.yaw) * sway,
    ];
  }

  lookDir() {
    const cp = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  forwardFlat() {
    return [Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
  }
}
