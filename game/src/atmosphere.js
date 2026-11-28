// Sky and fog, which are really a second HUD: the weather reports the keep's condition. Above 60%
// integrity the sky is a warm afternoon; from 60% down to 30% it drifts to a burnt dusk; under 30%
// it is blood red and the alarm runs. Fog is mixed from the same palette so the horizon and the
// islands never disagree, and the sun glow fades as the keep does.

import { CRUMBLE } from './config.js';

const SKY_CLEAR = {
  zenith: [0.075, 0.2, 0.32],
  horizon: [0.97, 0.72, 0.52],
  nadir: [0.065, 0.045, 0.1],
  fog: [0.93, 0.76, 0.6],
  sunGlow: 1,
};

const SKY_DUSK = {
  zenith: [0.11, 0.115, 0.27],
  horizon: [0.98, 0.5, 0.24],
  nadir: [0.07, 0.03, 0.075],
  fog: [0.9, 0.57, 0.4],
  sunGlow: 0.9,
};

const SKY_DANGER = {
  zenith: [0.15, 0.045, 0.075],
  horizon: [0.66, 0.14, 0.12],
  nadir: [0.045, 0.008, 0.014],
  fog: [0.5, 0.15, 0.13],
  sunGlow: 0.45,
};

/** One RGB triple, `t` of the way from `from` to `to`. */
function lerpChannel(from, to, t) {
  const out = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    out[channel] = from[channel] + (to[channel] - from[channel]) * t;
  }
  return out;
}

/** A whole palette, blended channel by channel, with the sun glow treated as a fourth number. */
function lerpSky(from, to, t) {
  return {
    zenith: lerpChannel(from.zenith, to.zenith, t),
    horizon: lerpChannel(from.horizon, to.horizon, t),
    nadir: lerpChannel(from.nadir, to.nadir, t),
    fog: lerpChannel(from.fog, to.fog, t),
    sunGlow: from.sunGlow + (to.sunGlow - from.sunGlow) * t,
  };
}

/**
 * The gold workings, where there is no sky to read: a soot-coloured haze that swallows the tunnel
 * twenty blocks out. The torches that light it belong to the renderer, not to this palette.
 */
export const CAVE = {
  zenith: [0.05, 0.038, 0.03],
  horizon: [0.11, 0.078, 0.05],
  nadir: [0.02, 0.016, 0.014],
  fog: [0.055, 0.042, 0.032],
  sunGlow: 0.08,
};

/** Underground has no alarm and no sun: just the haze and its own lights. */
export function caveAtmosphere() {
  return { ...CAVE, alarm: false, cave: true };
}

/**
 * The sky for an integrity percentage. The HUD only reads `alarm`; the colours go to the renderer,
 * which is why the returned object carries both.
 */
export function atmosphere(integrity) {
  const value = Math.max(0, Math.min(100, integrity));
  const duskAt = CRUMBLE.duskAt;
  const dangerAt = CRUMBLE.danger;

  let sky;
  if (value >= duskAt) {
    sky = SKY_CLEAR;
  } else if (value >= dangerAt) {
    // 60% down to 30%: cross the whole dusk band, reaching full dusk at the danger line.
    sky = lerpSky(SKY_CLEAR, SKY_DUSK, (duskAt - value) / (duskAt - dangerAt));
  } else {
    // 30% down to 0%: dusk goes red, fully red only at zero.
    sky = lerpSky(SKY_DUSK, SKY_DANGER, (dangerAt - value) / dangerAt);
  }

  return { ...sky, alarm: value < dangerAt };
}
