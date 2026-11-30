// Sky and fog work as a second HUD: the weather reports on the keep's condition. Above 60%
// integrity the sky is bright pink-purple; between 60% and 30% it deepens toward dusk; below 30% it
// turns wounded magenta and the alarm runs. Fog is mixed from the same palette so horizon and
// islands never disagree, and the sun's glow fades as the keep does.

import { CRUMBLE } from './config.js';

// Deep purple overhead, magenta through the middle, warm dusk on the horizon; the renderer's
// three-stop gradient lifts that horizon colour toward pink-orange.
const SKY_CLEAR = {
  zenith: [0.34, 0.17, 0.62],
  horizon: [1.0, 0.6, 0.82],
  nadir: [0.14, 0.07, 0.28],
  fog: [0.76, 0.53, 0.88],
  sunGlow: 0.85,
};

export const SKY_DUSK = {
  zenith: [0.27, 0.11, 0.5],
  horizon: [0.94, 0.44, 0.66],
  nadir: [0.11, 0.05, 0.22],
  fog: [0.64, 0.38, 0.7],
  sunGlow: 0.8,
};

const SKY_DANGER = {
  zenith: [0.23, 0.06, 0.4],
  horizon: [0.88, 0.28, 0.5],
  nadir: [0.09, 0.03, 0.17],
  fog: [0.56, 0.23, 0.42],
  sunGlow: 0.65,
};

/** One RGB triple, `t` of the way from `from` to `to`. */
function lerpChannel(from, to, t) {
  const out = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    out[channel] = from[channel] + (to[channel] - from[channel]) * t;
  }
  return out;
}

/** A whole palette, blended channel by channel, with the sun glow carried as a fourth number. */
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
 * The gold workings, where there is hardly a sky to read: a violet-black haze that shuts the tunnel
 * twenty blocks out, with the surface purple bleeding down through the roof vent. The torches that
 * light it belong to the renderer, not to this palette.
 */
export const CAVE = {
  zenith: [0.4, 0.2, 0.66],
  horizon: [0.82, 0.5, 0.9],
  nadir: [0.2, 0.11, 0.34],
  fog: [0.14, 0.1, 0.2],
  sunGlow: 0.4,
};

/** Below ground there is no alarm and no sun: only the haze and its own lights. */
export function caveAtmosphere() {
  return { ...CAVE, alarm: false, cave: true };
}

/**
 * The sky for an integrity percentage. The HUD reads only `alarm`; the colours go to the renderer,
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
    // 60% down to 30%: cross the whole dusk band, arriving at full dusk on the danger line.
    sky = lerpSky(SKY_CLEAR, SKY_DUSK, (duskAt - value) / (duskAt - dangerAt));
  } else {
    // 30% down to 0%: dusk goes red, and only at zero is it fully red.
    sky = lerpSky(SKY_DUSK, SKY_DANGER, (dangerAt - value) / dangerAt);
  }

  return { ...sky, alarm: value < dangerAt };
}
