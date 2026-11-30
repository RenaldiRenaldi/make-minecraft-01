// The mine's last shift, still on its feet at the seam.
//
// A block-built miner caught in a firedamp flash: boots planted, torso leaning away from the heat,
// arms thrown up, flames climbing his flanks while embers peel off overhead. He is made from the same
// scaled cubes as the pig and the falling blocks, so he belongs to this world and atlas — no sprite,
// no billboard.
//
// He is scenery. Nothing collides with him, he never moves from his spot, and the fire is a place and
// not a hazard: the tunnel stays somewhere the player can dig and survive. The one thing he does to
// the game is light it.

import { ID, MINE } from './config.js';

/** Flame tongues, always an even count so they pair one per flank at every height. */
const FLAMES = 12;
/** Embers lifting off the body. */
const EMBERS = 7;
/** Where the crown of fire begins, in blocks above his feet. */
const CROWN = 1.62;
/** How far up his body reaches, used to space the embers along it. */
const BODY = 1.7;

/** A cheap deterministic hash, so every flame gets its own shape and none march in step. */
function wobbleSeed(i) {
  const n = Math.sin(i * 12.9898) * 43758.5453;
  return n - Math.floor(n);
}

export class Miner {
  constructor(world, spot = null) {
    this.world = world;
    // Default spot: a step off the end wall, so a camera looking down the tunnel finds him against
    // the gold. He stands north-west of the seam, clear of the pickaxe in the lower-right.
    this.x = spot ? spot.x : 31.5;
    this.z = spot ? spot.z : 29.6;
    this.y = spot ? spot.y : MINE.floor;
    this.yaw = spot ? spot.yaw ?? 0 : 1.1;
    // One clock for every tongue, ember and sway, so a still frame is composed and the animation
    // costs nothing to hold in phase.
    this.phase = 2.05;
    /** Warmth of the fire, 0..1, breathing slowly so the light around him is never flat. */
    this.glow = 1;
    this.seeds = Array.from({ length: FLAMES + EMBERS }, (_, i) => wobbleSeed(i + 1));
  }

  update(dt) {
    this.phase += dt;
    // The fire pulses on a slow cycle with a faster flicker riding on top of it.
    this.glow = 0.86 + Math.sin(this.phase * 2.1) * 0.08 + Math.sin(this.phase * 9.7) * 0.06;
  }

  /** The fire's own light, which the renderer places beside the wall torches. */
  light() {
    return {
      x: this.x,
      y: this.y + 0.95,
      z: this.z,
      // Tight on purpose: a wider range washes the tunnel orange and the ore stops reading as gold.
      // Five blocks lights the man and the rock at his back, and no more.
      range: 5.2,
      // Warm, but less orange than the flames themselves, so the light does not double the fire.
      color: [0.92 * this.glow, 0.46 * this.glow, 0.18 * this.glow],
    };
  }

  /**
   * Every cube of him, in world space. Parts are laid out along his facing so the whole figure turns
   * as one: forward is (sin yaw, cos yaw), and right is its perpendicular.
   */
  cubes() {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const parts = [];

    /** Place a part `forward`/`side`/`up` from his feet, sized, and optionally tilted. */
    const put = (id, forward, side, up, sx, sy, sz, tiltX = 0, yawOf = this.yaw, tiltZ = 0) => {
      parts.push({
        x: this.x + fx * forward + rx * side,
        y: this.y + up,
        z: this.z + fz * forward + rz * side,
        id,
        scale: 1,
        sx,
        sy,
        sz,
        rx: tiltX,
        ry: yawOf,
        rz: tiltZ,
      });
    };

    // A slow sway, a hand's width either way: not a statue, but not dancing either.
    const sway = Math.sin(this.phase * 0.9) * 0.012;

    // Boots and legs, planted where he stood when the seam went up.
    put(ID.TUNIC, 0.02 + sway, 0.15, 0.2, 0.22, 0.4, 0.24);
    put(ID.TUNIC, 0.02 + sway, -0.15, 0.2, 0.22, 0.4, 0.24);
    put(ID.TUNIC, sway, 0, 0.62, 0.5, 0.46, 0.32);

    // Torso, leaning back off the flames; arms up and out to either side.
    put(ID.TUNIC, -0.06 + sway, 0, 1.0, 0.54, 0.34, 0.34, -0.14);
    put(ID.SKIN, 0.02 + sway, 0.34, 1.16, 0.17, 0.5, 0.17, -0.35, this.yaw, 0.55);
    put(ID.SKIN, 0.02 + sway, -0.34, 1.16, 0.17, 0.5, 0.17, -0.35, this.yaw, -0.55);

    // Head thrown back, chin up, a hair's breadth under the smoke.
    put(ID.FACE, -0.04 + sway, 0, 1.45, 0.36, 0.34, 0.34, -0.2);

    // Flames sit on his *edges*, never across his chest: two tongues per height, one per flank, from
    // the shins to above the head. Fire drawn over the middle would hide the man, and a pile of fire
    // with nobody inside it is not a burning miner.
    for (let i = 0; i < FLAMES; i += 1) {
      const flank = i % 2 === 0 ? 1 : -1;
      const layer = Math.floor(i / 2);
      const seed = this.seeds[i];
      const rise = (layer * 0.34 + this.phase * 0.55) % 1;
      const up = 0.35 + rise * 1.6;
      const flutter = Math.sin(this.phase * 4.3 + seed * 6.28);
      // Taller and thinner as it climbs, the way a real tongue of flame stretches out and thins.
      const scale = (0.15 + (1 - rise) * 0.13) * (0.9 + flutter * 0.12);
      put(
        ID.FIRE,
        flutter * 0.16 + sway,
        flank * (0.31 + Math.abs(flutter) * 0.07),
        up,
        scale,
        scale * 1.9,
        scale,
        flutter * 0.45,
        this.yaw + seed * 6.28,
        0,
      );
    }

    // A crown of fire off the top of him, so the flames break his outline instead of hugging it: the
    // eye should read smoke and heat above the man before it reads the man.
    for (let i = 0; i < 3; i += 1) {
      const t = this.phase * 1.6 + i * 2.1;
      const scale = 0.12 + Math.abs(Math.sin(t)) * 0.1;
      put(
        ID.FIRE,
        Math.sin(t) * 0.1 + sway,
        Math.cos(t) * 0.14,
        CROWN + Math.abs(Math.sin(t * 1.3)) * 0.5,
        scale,
        scale * 2.1,
        scale,
        Math.sin(t) * 0.4,
        this.yaw + i,
        0,
      );
    }

    // Embers peeling off him: small glowing cubes that climb, drift and shrink as they burn out.
    for (let i = 0; i < EMBERS; i += 1) {
      const seed = this.seeds[FLAMES + i];
      const climb = (seed + this.phase * 0.7) % 1;
      const size = 0.11 * (1 - climb * 0.7);
      const drift = Math.cos(this.phase * 1.7 + seed * 6.28);
      put(
        ID.FIRE,
        drift * 0.22 + sway,
        Math.sin(this.phase * 1.3 + seed * 9.1) * 0.3,
        BODY * 0.55 + climb * 1.7,
        size,
        size,
        size,
        climb * 2.4,
        seed * 6.28,
        0,
      );
    }

    return parts;
  }
}
