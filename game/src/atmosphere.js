// The sky is part of the HUD. As Island Integrity falls the whole world changes: a warm bright
// dusk above 60%, a burnt orange dusk from 60% to 30%, and a blood-red danger sky below 30%. The
// fog follows the horizon so the islands always sit in the same weather as the sky, and the sun
// dims with the keep, so the last bridges are built in a darker, angrier world.

import { CRUMBLE } from './config.js';

const DAY = {
  zenith: [0.075, 0.2, 0.32],
  horizon: [0.97, 0.72, 0.52],
  nadir: [0.065, 0.045, 0.1],
  fog: [0.93, 0.76, 0.6],
  sunGlow: 1,
};

const DUSK = {
  zenith: [0.11, 0.115, 0.27],
  horizon: [0.98, 0.5, 0.24],
  nadir: [0.07, 0.03, 0.075],
  fog: [0.9, 0.57, 0.4],
  sunGlow: 0.9,
};

const DANGER = {
  zenith: [0.15, 0.045, 0.075],
  horizon: [0.66, 0.14, 0.12],
  nadir: [0.045, 0.008, 0.014],
  fog: [0.5, 0.15, 0.13],
  sunGlow: 0.45,
};

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function blend(a, b, t) {
  return {
    zenith: mix(a.zenith, b.zenith, t),
    horizon: mix(a.horizon, b.horizon, t),
    nadir: mix(a.nadir, b.nadir, t),
    fog: mix(a.fog, b.fog, t),
    sunGlow: a.sunGlow + (b.sunGlow - a.sunGlow) * t,
  };
}

/**
 * The gold workings have no sky at all: a soot-brown haze that kills the distance at twenty blocks,
 * so the tunnel end reads as depth rather than as open air. Torch light is the renderer's job.
 */
export const CAVE = {
  zenith: [0.05, 0.038, 0.03],
  horizon: [0.11, 0.078, 0.05],
  nadir: [0.02, 0.016, 0.014],
  fog: [0.055, 0.042, 0.032],
  sunGlow: 0.08,
};

/** The palette for an underground frame: no alarm, no sun, just the torch haze. */
export function caveAtmosphere() {
  return { ...CAVE, alarm: false, cave: true };
}

/** How the sky should look for an integrity percentage. */
export function atmosphere(integrity) {
  const value = Math.max(0, Math.min(100, integrity));
  const duskAt = CRUMBLE.duskAt;
  const dangerAt = CRUMBLE.danger;
  let state;
  if (value >= duskAt) state = DAY;
  else if (value >= dangerAt) state = blend(DAY, DUSK, (duskAt - value) / (duskAt - dangerAt));
  else state = blend(DUSK, DANGER, (dangerAt - value) / dangerAt);

  // Only the alarm flag is consumed by the HUD; the colours go straight to the renderer.
  return { ...state, alarm: value < dangerAt };
}
