// The miner's body: a box 0.6 wide and 1.74 tall with two jumps. Movement accelerates toward a
// wished velocity, collision is sampled per axis in short slices, and a 0.56 step-up lets a plank set
// level with the turf be walked onto rather than stopping the body dead. The camera rides at eye
// height with a light walk bob.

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

  /** Stand west of the keep-house, facing across the tree and house toward the beacon. */
  spawn() {
    const home = ISLES.home;
    const x = Math.floor(home.x - 4) + 0.5;
    const z = Math.floor(home.z + 1) + 0.5;
    let y = home.top + 1;
    while (this.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z)) && y < home.top + 6) y += 1;
    this.pos = [x, y, z];
    this.vel = [0, 0, 0];
    const towardX = ISLES.beacon.x - x;
    const towardZ = ISLES.beacon.z - z;
    this.yaw = Math.atan2(towardX, -towardZ);
    this.pitch = -0.14;
    this.jumpsLeft = 2;
    this.jumpBuffer = 0;
  }

  /** True when the body box at this position overlaps a solid block. */
  collides(x, y, z) {
    const span = PLAYER.radius;
    const tall = PLAYER.height;
    const lowX = Math.floor(x - span + 0.001);
    const highX = Math.floor(x + span - 0.001);
    const lowY = Math.floor(y + 0.001);
    const highY = Math.floor(y + tall - 0.001);
    const lowZ = Math.floor(z - span + 0.001);
    const highZ = Math.floor(z + span - 0.001);
    for (let by = lowY; by <= highY; by += 1) {
      for (let bz = lowZ; bz <= highZ; bz += 1) {
        for (let bx = lowX; bx <= highX; bx += 1) {
          if (this.world.isSolid(bx, by, bz)) return true;
        }
      }
    }
    return false;
  }

  /** One block of lip must never stop a walk: lift the body 0.56 and carry on. */
  stepUp(dx, dz) {
    const [x, y, z] = this.pos;
    if (!this.grounded) return false;
    const nx = x + dx;
    const nz = z + dz;
    if (this.collides(nx, y + PLAYER.stepUp, nz)) return false;
    this.pos[1] = y + PLAYER.stepUp;
    this.pos[0] = nx;
    this.pos[2] = nz;
    return true;
  }

  /** Move along one axis in slices short enough that no block can be skipped through. */
  moveAxis(axis, amount) {
    if (amount === 0) return false;
    const count = Math.max(1, Math.ceil(Math.abs(amount) / 0.2));
    const slice = amount / count;
    for (let i = 0; i < count; i += 1) {
      const probe = this.pos.slice();
      probe[axis] += slice;
      if (this.collides(probe[0], probe[1], probe[2])) {
        if (axis !== 1 && this.stepUp(axis === 0 ? slice : 0, axis === 2 ? slice : 0)) return true;
        return false;
      }
      this.pos[axis] = probe[axis];
    }
    return true;
  }

  update(dt, controls, events) {
    const aheadX = Math.sin(this.yaw);
    const aheadZ = -Math.cos(this.yaw);
    const sideX = Math.cos(this.yaw);
    const sideZ = Math.sin(this.yaw);
    let wishX = 0;
    let wishZ = 0;
    if (controls.forward) { wishX += aheadX; wishZ += aheadZ; }
    if (controls.back) { wishX -= aheadX; wishZ -= aheadZ; }
    if (controls.right) { wishX += sideX; wishZ += sideZ; }
    if (controls.left) { wishX -= sideX; wishZ -= sideZ; }
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    // Accelerate toward the wished velocity, faster on the ground than in the air.
    const topSpeed = controls.sprint ? PLAYER.sprint : PLAYER.walk;
    const increase = (this.grounded ? PLAYER.accel : PLAYER.airAccel) * dt;
    const wantX = wishX * topSpeed - this.vel[0];
    const wantZ = wishZ * topSpeed - this.vel[2];
    this.vel[0] += Math.max(-increase, Math.min(increase, wantX));
    this.vel[2] += Math.max(-increase, Math.min(increase, wantZ));
    if (wishLen === 0 && this.grounded) {
      const bleed = Math.max(0, 1 - 12 * dt);
      this.vel[0] *= bleed;
      this.vel[2] *= bleed;
    }

    this.vel[1] -= PLAYER.gravity * dt;
    if (this.vel[1] < -32) this.vel[1] = -32;

    const leftGround = !this.grounded;
    const climbed = this.moveAxis(1, this.vel[1] * dt);
    if (!climbed) {
      if (this.vel[1] < 0) this.grounded = true;
      this.vel[1] = 0;
    } else {
      this.grounded = false;
    }
    this.moveAxis(0, this.vel[0] * dt);
    this.moveAxis(2, this.vel[2] * dt);

    // A ledge can leave the body a hair above the ground. Probe just below it, but only while
    // falling, or a jump would re-ground instantly and hand both jumps straight back.
    if (!this.grounded && this.vel[1] < -0.05) {
      if (this.collides(this.pos[0], this.pos[1] - 0.06, this.pos[2])) {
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

    // A jump pressed a hair before touchdown is remembered, so ledge jumps feel fair instead of
    // frame-perfect. The buffer is spent only when a jump can really happen.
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

    const pace = Math.hypot(this.vel[0], this.vel[2]);
    if (this.grounded && pace > 0.6) this.bob += dt * pace * 1.55;
    else this.bob += dt * 0.8;

    if (leftGround && this.grounded && this.vel[1] === 0) events.push('land');
  }

  eye() {
    const rise = this.grounded ? Math.sin(this.bob) * 0.035 : 0;
    // A little sideways weight at speed: in a three-high tunnel the walls are close, and a dead
    // central camera reads as a floating eye rather than somebody walking.
    const pace = Math.hypot(this.vel[0], this.vel[2]);
    const sway = this.grounded ? Math.sin(this.bob * 0.5) * Math.min(0.018, pace * 0.003) : 0;
    return [
      this.pos[0] + Math.cos(this.yaw) * sway,
      this.pos[1] + PLAYER.eye + rise,
      this.pos[2] + Math.sin(this.yaw) * sway,
    ];
  }

  lookDir() {
    const flat = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * flat, Math.sin(this.pitch), -Math.cos(this.yaw) * flat];
  }

  forwardFlat() {
    return [Math.sin(this.yaw), 0, -Math.cos(this.yaw)];
  }
}
