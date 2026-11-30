// Sky and fog, which are really a second HUD: the weather reports the keep's condition. Above 60%
// integrity the sky is a bright pink-purple; from 60% down to 30% it deepens toward dusk; under 30%
// it turns wounded magenta and the alarm runs. Fog is mixed from the same palette so the horizon and
// the islands never disagree, and the sun glow fades as the keep does.

import { CRUMBLE } from './config.js';

const SKY_CLEAR = {
  zenith: [0.52, 0.3, 0.82],
  horizon: [0.95, 0.62, 0.95],
  nadir: [0.2, 0.11, 0.38],
  fog: [0.8, 0.6, 0.92],
  sunGlow: 1,
};

const SKY_DUSK = {
  zenith: [0.42, 0.2, 0.7],
  horizon: [0.88, 0.48, 0.85],
  nadir: [0.16, 0.08, 0.3],
  fog: [0.7, 0.46, 0.82],
  sunGlow: 0.95,
};

const SKY_DANGER = {
  zenith: [0.38, 0.14, 0.6],
  horizon: [0.86, 0.34, 0.62],
  nadir: [0.14, 0.05, 0.22],
  fog: [0.6, 0.28, 0.52],
  sunGlow: 0.8,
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
 * The gold workings, where there is barely a sky to read: a violet-black haze that closes the tunnel
 * twenty blocks out, with the purple of the surface bleeding in through the vent in the roof. The
 * torches that light it belong to the renderer, not to this palette.
 */
export const CAVE = {
  zenith: [0.46, 0.26, 0.72],
  horizon: [0.82, 0.5, 0.9],
  nadir: [0.2, 0.11, 0.34],
  fog: [0.14, 0.1, 0.2],
  sunGlow: 0.4,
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
