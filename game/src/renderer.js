// The WebGL view of the keep.
//
// Six small programs do all of the drawing: a gradient sky with a sun, the voxel chunks, the molten
// crack overlay, the beacon beam and clouds as camera-facing sprites, and one flat-colour line pass
// for the block under the crosshair. There is no 3D library and no texture file: the atlas, the
// cloud sprite and the beam are all painted in code by textures.js and this file.
//
// Two things are worth knowing before reading the draw path:
//   * a chunk is one static vertex buffer, rebuilt only when the world marks it dirty, so the cost
//     of a collapse is the few chunks the bite touched and nothing else;
//   * every uniform location and attribute slot is looked up once in the constructor. Those calls
//     are synchronous round-trips into the driver, and asking for them per frame was the single
//     most expensive thing this renderer did.

import { BLOCKS, CHUNK, TILE } from './config.js';
import { billboardBasis, invert, lookAt, mat4, modelMatrix, multiply, perspective } from './math3d.js';
import { FLOATS_PER_VERTEX, buildBlockCube, buildChunk, buildCube } from './mesher.js';

/** Five lights is enough for a tunnel's torches, the miner's fire and one shaft of sky, and still
 * cheap enough for a software rasteriser. */
const MAX_LIGHTS = 5;

/** Half the diagonal of a chunk: the radius of the sphere used to cull one. */
const CHUNK_RADIUS = (Math.sqrt(3) * CHUNK) / 2;

/** Bytes per vertex: 3 position + 2 uv + 1 shade + 1 glow, all 32-bit floats. */
const VERTEX_BYTES = FLOATS_PER_VERTEX * 4;

/** The sky is drawn from a virtual eye well below the keep, so the void reads as depth, not black. */
const VOXEL_VS = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute float aShade;
attribute float aGlow;
uniform mat4 uMVP;
uniform mat4 uModel;
uniform vec3 uCam;
varying vec2 vUV;
varying float vShade;
varying float vGlow;
varying float vDist;
varying vec3 vWorld;
void main() {
  vUV = aUV;
  vShade = aShade;
  vGlow = aGlow;
  // Chunks are modelled in world space, so uModel is the identity for them; prop cubes are built
  // around the origin and moved by their model matrix, and the torch lights are measured in world
  // space, so the transform has to happen here rather than in the light maths.
  vWorld = (uModel * vec4(aPos, 1.0)).xyz;
  vDist = length(vWorld - uCam);
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const VOXEL_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uTime;
// Ambient is 1.0 outdoors, where the sun does the work; under rock it drops to a fraction and the
// torch lights below have to carry the frame. Five of them, squared falloff, no shadows.
uniform float uAmbient;
uniform vec3 uLightPos[5];
uniform vec3 uLightColor[5];
uniform float uLightRange[5];
varying vec2 vUV;
varying float vShade;
varying float vGlow;
varying float vDist;
varying vec3 vWorld;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  vec3 col = tex.rgb * vShade * uAmbient;
  for (int i = 0; i < 5; i++) {
    // An unused light has range 0, which the max() below turns into no contribution at all.
    float reach = max(uLightRange[i], 0.0001);
    float att = max(0.0, 1.0 - distance(vWorld, uLightPos[i]) / reach);
    col += tex.rgb * vShade * uLightColor[i] * (att * att);
  }
  if (vGlow > 0.5) {
    float pulse = 0.62 + 0.38 * sin(uTime * 3.2);
    col += tex.rgb * 0.7 + tex.rgb * pulse * 0.35;
  }
  float fog = clamp((vDist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  fog = fog * fog * (3.0 - 2.0 * fog);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

const SKY_VS = `
attribute vec2 aPos;
varying vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 1.0, 1.0);
}`;

const SKY_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform mat4 uInvVP;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uNadir;
uniform float uSunGlow;
uniform float uCoverSunset;
uniform float uDim;
uniform float uTime;
varying vec2 vNdc;

// Value noise, enough for wisps and moon maria without a texture lookup.
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float hash31(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
  float sum = noise2(p) * 0.55;
  sum += noise2(p * 2.11 + vec2(11.3, -4.7)) * 0.28;
  sum += noise2(p * 4.31 - vec2(6.1, 2.9)) * 0.17;
  return sum;
}

// Distance from a point to a meteor's trail in the sky plane, brightest at its head.
float meteor(vec2 p, vec2 a, vec2 b, float width) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.00001), 0.0, 1.0);
  float d = length(p - a - ab * t);
  float line = 1.0 - smoothstep(0.0, width * (0.3 + 0.7 * t), d);
  float head = 1.0 - smoothstep(0.0, 0.009, length(p - b));
  return line * pow(t, 2.3) + head * 0.4;
}

void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p.xyz / p.w - uCamPos);
  float h = dir.y;

  // Three stops, not two: deep purple overhead, a magenta band through the middle, and warm dusk
  // light lying on the horizon, so the sky is a dusk rather than one flat lavender wash.
  vec3 warm = vec3(uHorizon.r, uHorizon.g * 0.92 + 0.05, uHorizon.b * 0.62);
  vec3 pink = mix(uHorizon, uZenith, 0.32);
  vec3 up = mix(warm, pink, smoothstep(0.0, 0.16, max(h, 0.0)));
  up = mix(up, uZenith, smoothstep(0.12, 0.78, max(h, 0.0)));
  vec3 down = mix(warm * 0.78, uNadir, pow(smoothstep(0.0, 0.6, max(-h, 0.0)), 0.75));
  // The horizon is a soft seam, not a ruled line: the two halves cross over a few degrees.
  vec3 col = mix(up, down, 1.0 - smoothstep(-0.05, 0.02, h));
  // Cover-only sunset follows the visible sky so its downward camera still reveals all three
  // bands. All geometry, celestial details and the ordinary gameplay atmosphere stay intact.
  if (uCoverSunset > 0.5) {
    vec3 red = vec3(0.92, 0.24, 0.28);
    col = mix(uHorizon, red, smoothstep(-0.85, 0.25, vNdc.y));
    col = mix(col, uZenith, smoothstep(0.2, 0.95, vNdc.y));
  }
  float sun = max(dot(dir, uSunDir), 0.0);
  col += vec3(0.8, 0.68, 1.0) * pow(sun, 12.0) * 0.3 * uSunGlow;

  vec3 moonDir = normalize(uMoonDir);
  vec3 tanA = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
  vec3 tanB = cross(moonDir, tanA);
  float md = dot(dir, moonDir);

  // A nebula of two noise scales: soft pink and violet wisps with a blue edge, kept high in the
  // sky and faint enough that the purple still owns the frame.
  if (h > 0.015) {
    vec2 q = dir.xz / (h + 0.62) * 2.2;
    float wash = fbm2(q * 1.28 + vec2(2.7, -1.4));
    float detail = fbm2(q * 2.8 - vec2(7.2, 3.5));
    float band = smoothstep(0.015, 0.22, h) * (1.0 - 0.65 * smoothstep(0.55, 0.95, h));
    float veil = smoothstep(0.48, 0.7, wash) * (1.0 - smoothstep(0.8, 0.93, wash));
    float curl = sin(q.x * 1.1 + (wash - 0.5) * 5.8 + sin(q.y * 1.05 + detail * 2.0) * 1.1);
    float thread = 1.0 - smoothstep(0.05, 0.26, abs(curl + (detail - 0.5) * 0.6));
    float neb = max(veil * 0.68, thread * smoothstep(0.4, 0.66, wash) * 0.72) * band;
    float hue = smoothstep(0.28, 0.74, detail);
    vec3 cloud = mix(vec3(0.62, 0.28, 1.0), vec3(1.0, 0.34, 0.68), hue);
    float cool = smoothstep(0.4, 0.7, fbm2(q * 0.92 + vec2(4.0, 9.0)));
    cloud = mix(cloud, vec3(0.3, 0.49, 1.0), cool * (0.55 + 0.2 * (1.0 - hue)));
    float filament = thread * smoothstep(0.45, 0.68, detail) * band;
    col = mix(col, cloud, neb * 0.88);
    col += vec3(0.08, 0.03, 0.18) * filament * 0.22;
  }

  // Stars in three sizes: fine dust, a middle layer, and a few bright ones with a halo and faint
  // cross spikes, each deterministic from its cell so they sit still and only twinkle.
  if (h > 0.015) {
    float starFade = smoothstep(0.015, 0.16, h) * (1.0 - 0.2 * smoothstep(0.75, 1.0, h));
    vec3 s1 = dir * 205.0;
    float n1 = hash31(floor(s1));
    if (n1 > 0.935) {
      vec3 f = fract(s1) - 0.5;
      float tw = 0.7 + 0.3 * sin(uTime * 2.1 + n1 * 81.0);
      col += vec3(0.86, 0.9, 1.0) * (1.0 - smoothstep(0.02, 0.3, length(f)))
        * (n1 - 0.935) * 11.0 * tw * starFade;
    }
    vec3 s2 = dir * 78.0;
    vec3 c2 = floor(s2);
    float n2 = hash31(c2 + 4.1);
    if (n2 > 0.9) {
      vec3 f = fract(s2) - 0.5;
      float tw = 0.65 + 0.35 * sin(uTime * 1.6 + n2 * 57.0);
      vec3 tint = mix(vec3(1.0, 0.96, 0.9), vec3(0.78, 0.86, 1.0), hash31(c2 + 9.7));
      col += tint * (1.0 - smoothstep(0.0, 0.24, length(f))) * (n2 - 0.9) * 16.0 * tw * starFade;
    }
    vec3 s3 = dir * 24.0;
    vec3 c3 = floor(s3);
    float n3 = hash31(c3 + 3.7);
    if (n3 > 0.965) {
      vec3 f = fract(s3) - 0.5;
      float d3 = length(f);
      float tw = 0.72 + 0.28 * sin(uTime * 1.3 + n3 * 133.0);
      float core = 1.0 - smoothstep(0.0, 0.14, d3);
      float halo = exp(-d3 * 14.0) * 0.58;
      float spikes = max(0.0, 1.0 - abs(f.x) * 60.0) * max(0.0, 1.0 - abs(f.y) * 14.0)
        + max(0.0, 1.0 - abs(f.y) * 60.0) * max(0.0, 1.0 - abs(f.x) * 14.0);
      vec3 tint = mix(vec3(1.0, 0.93, 0.82), vec3(0.76, 0.86, 1.0), hash31(c3 + 1.3));
      col += tint * (core * 1.7 + halo + spikes * 0.42) * tw * starFade;
    }
  }

  // Shooting stars: three thin tapered trails laid out in the sky plane around the moon, so they
  // always cross the frame the moon is in.
  if (md > 0.25) {
    vec2 sp = vec2(dot(dir, tanA), dot(dir, tanB)) / md;
    float m1 = meteor(sp, vec2(-0.62, 0.34), vec2(-0.08, 0.19), 0.0055);
    float m2 = meteor(sp, vec2(0.2, 0.62), vec2(0.46, 0.3), 0.0048);
    float m3 = meteor(sp, vec2(-0.3, -0.4), vec2(0.14, -0.27), 0.0042);
    col += vec3(1.0, 0.91, 0.94) * (m1 + m2 + m3) * 1.1;
  }

  // The moon last, over stars and nebula: a big full disc with a soft violet halo, a lit face that
  // falls away towards the limb, and a few darker maria so it is not a flat white circle.
  float radius = 0.112;
  float cosR = cos(radius);
  col += vec3(0.62, 0.48, 1.0) * (pow(max(md, 0.0), 12.0) * 0.22
    + pow(max(md, 0.0), 48.0) * 0.38 + pow(max(md, 0.0), 150.0) * 0.35);
  if (md > cosR - 0.02) {
    vec2 muv = vec2(dot(dir, tanA), dot(dir, tanB)) / sin(radius);
    float disc = smoothstep(cosR - 0.0007, cosR + 0.0005, md);
    float maria = fbm2(muv * 1.9 + vec2(3.3, -2.1));
    float grain = fbm2(muv * 6.0 + vec2(8.0, 4.0));
    vec3 face = mix(vec3(1.0, 0.95, 0.85), vec3(0.7, 0.63, 0.77), smoothstep(0.44, 0.72, maria) * 0.8);
    face *= 0.88 + 0.18 * grain;
    face *= 1.0 - 0.26 * dot(muv, muv);
    col = mix(col, face, disc);
    col += vec3(1.0, 0.93, 0.82) * disc * 0.1;
  }
  gl_FragColor = vec4(col * uDim, 1.0);
}`;

const OVERLAY_VS = `
attribute vec3 aPos;
attribute vec2 aUV;
uniform mat4 uMVP;
varying vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const OVERLAY_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uOpacity;
uniform float uHeat;
uniform float uTime;
varying vec2 vUV;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  float pulse = 0.72 + 0.28 * sin(uTime * 7.0);
  vec3 molten = mix(vec3(1.0, 0.34, 0.08), vec3(1.0, 0.72, 0.3), pulse);
  // The atlas holds eight by four tiles, so fract() turns the atlas UV into face-local UV. A hot
  // wash breathing in the middle of the face is what makes a marked block read as glowing from
  // across the island, not just as a scratch when the camera is close.
  vec2 local = fract(vUV * vec2(8.0, 4.0));
  float heat = uHeat * smoothstep(0.62, 0.05, length(local - 0.5));
  float a = clamp(max(tex.a * uOpacity, heat), 0.0, 1.0);
  gl_FragColor = vec4(molten * (0.7 + pulse * 0.3), a);
}`;

const SPRITE_VS = `
attribute vec3 aPos;
attribute vec2 aUV;
uniform mat4 uMVP;
varying vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const SPRITE_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uTint;
uniform float uAlpha;
varying vec2 vUV;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  gl_FragColor = vec4(tex.rgb * uTint, tex.a * uAlpha);
}`;

const LINE_VS = `
attribute vec3 aPos;
uniform mat4 uMVP;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); }`;

const LINE_FS = `
precision mediump float;
uniform vec4 uColor;
void main() { gl_FragColor = uColor; }`;

/** Compile one shader, turning a driver's error log into a readable exception. */
function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

/** Link a vertex and fragment shader into a program, for the same reason. */
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

/** Upload a canvas as a texture: nearest for the atlas, smooth for the sprites. */
function texture(gl, source, smooth = false, wrap = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
  const mode = wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, mode);
  return tex;
}

/**
 * The beacon beam: a white-hot core fading to nothing at the top, tinted gold when it is drawn.
 * Wide soft shoulders around a thin core, because the beam has to read as the one warm landmark
 * from across the whole keep, at any angle, rather than as a hairline.
 */
function beamSprite() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, 'rgba(255, 250, 235, 0)');
  g.addColorStop(0.06, 'rgba(255, 248, 225, 0.85)');
  g.addColorStop(0.45, 'rgba(255, 236, 190, 0.42)');
  g.addColorStop(1, 'rgba(255, 230, 180, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);

  const core = ctx.createLinearGradient(0, 0, 32, 0);
  core.addColorStop(0, 'rgba(255,255,255,0)');
  core.addColorStop(0.16, 'rgba(255,246,220,0.28)');
  core.addColorStop(0.5, 'rgba(255,255,255,1)');
  core.addColorStop(0.84, 'rgba(255,246,220,0.28)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 32, 256);
  return c;
}

export class Renderer {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    this.atlas = atlas;

    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, depth: true });
    if (!gl) throw new Error('WebGL is not available in this browser');
    this.gl = gl;

    this.voxel = program(gl, VOXEL_VS, VOXEL_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.overlay = program(gl, OVERLAY_VS, OVERLAY_FS);
    this.sprite = program(gl, SPRITE_VS, SPRITE_FS);
    this.line = program(gl, LINE_VS, LINE_FS);

    this.setupAttributes();

    this.atlasTex = texture(gl, atlas.canvas, false, false);
    this.cloudTex = texture(gl, atlas.cloud, true, false);
    this.beamTex = texture(gl, beamSprite(), true, true);

    this.skyQuad = this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.cloudQuad = this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array([
      -0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0,
    ]));
    this.cloudUv = this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]));
    this.beamGeo = this.makeBeam();
    this.selection = this.makeSelection();
    this.crackVbo = this.uploadMesh(buildCube(TILE.CRACK, 0));

    /** One uploaded cube per block kind that ever needs to appear in the air. */
    this.cubes = new Map();
    /** One static mesh per chunk, keyed "cx,cy,cz". */
    this.chunks = new Map();

    this.ident = mat4();
    this.view = mat4();
    this.proj = mat4();
    this.vp = mat4();
    this.inv = mat4();
    this.model = mat4();
    this.pv = mat4();
    this.mvp = mat4();

    this.cam = [0, 0, 0];
    this.dir = [0, 0, -1];
    this.time = 0;
    this.aspect = canvas.width / Math.max(1, canvas.height);
    this.fog = [0.8, 0.6, 0.92];
    // High and behind the poster's left shoulder: the sun-glow sits above the keep instead of
    // buried in the horizon, so no shot gets a second, hotter key light along the rim.
    this.sun = this.normalize([-0.42, 0.62, -0.66]);
    // The full moon's home direction. A staged shot can hand the renderer its own, so the moon can
    // be placed inside whatever the composition leaves of the sky.
    this.defaultMoon = this.normalize([0.5, 0.42, -0.72]);
    this.moon = this.defaultMoon;

    // Reused every frame: uploading the light arrays should not allocate.
    this.lightPos = new Float32Array(MAX_LIGHTS * 3);
    this.lightColor = new Float32Array(MAX_LIGHTS * 3);
    this.lightRange = new Float32Array(MAX_LIGHTS);

    // Cloud sorting without per-frame garbage: an index list and a distance scratch pad.
    this.cloudOrder = [];
    this.cloudDist = new Float32Array(64);
    this.cloudRight = [0, 0, 0];
    this.cloudUp = [0, 0, 0];

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  /**
   * Resolve every attribute slot and uniform location once. A missing attribute (one the driver
   * optimised out) comes back as -1, and every caller guards on that instead of crashing.
   */
  setupAttributes() {
    const gl = this.gl;
    this.attrs = {
      voxel: {
        pos: gl.getAttribLocation(this.voxel, 'aPos'),
        uv: gl.getAttribLocation(this.voxel, 'aUV'),
        shade: gl.getAttribLocation(this.voxel, 'aShade'),
        glow: gl.getAttribLocation(this.voxel, 'aGlow'),
      },
      sky: { pos: gl.getAttribLocation(this.sky, 'aPos') },
      overlay: {
        pos: gl.getAttribLocation(this.overlay, 'aPos'),
        uv: gl.getAttribLocation(this.overlay, 'aUV'),
      },
      sprite: {
        pos: gl.getAttribLocation(this.sprite, 'aPos'),
        uv: gl.getAttribLocation(this.sprite, 'aUV'),
      },
      line: { pos: gl.getAttribLocation(this.line, 'aPos') },
    };
  }

  normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  /** The uniform location of `name` in `program`, remembered after the first lookup. */
  uniform(program, name) {
    if (!program.__uniforms) program.__uniforms = Object.create(null);
    const cache = program.__uniforms;
    if (!(name in cache)) cache[name] = this.gl.getUniformLocation(program, name);
    return cache[name];
  }

  makeBuffer(target, data) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(target, buf);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buf;
  }

  uploadMesh(mesh) {
    const gl = this.gl;
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    return { vbo, count: mesh.count };
  }

  /** The twelve edges of a unit cube, as 24 line vertices for the highlight pass. */
  makeSelection() {
    const corners = [
      [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1],
      [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1],
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    const pts = [];
    for (const [a, b] of edges) pts.push(...corners[a], ...corners[b]);
    return this.makeBuffer(this.gl.ARRAY_BUFFER, new Float32Array(pts));
  }

  /** Two crossing quads around the beacon: the beam is visible from any side of the keep. */
  makeBeam() {
    const quads = [
      [[-1.7, 0, 0], [1.7, 0, 0], [1.7, 1, 0], [-1.7, 1, 0]],
      [[0, 0, -1.7], [0, 0, 1.7], [0, 1, 1.7], [0, 1, -1.7]],
    ];
    const uvs = [[0, 1], [1, 1], [1, 0], [0, 0]];
    const verts = [];
    for (const quad of quads) {
      for (const c of [0, 1, 2, 0, 2, 3]) verts.push(...quad[c], ...uvs[c]);
    }
    return this.makeBuffer(this.gl.ARRAY_BUFFER, new Float32Array(verts));
  }

  /** Match the drawing buffer to the window, with a capped device pixel ratio for slow GPUs. */
  resize(width, height) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.aspect = w / h;
    this.gl.viewport(0, 0, w, h);
  }

  // -------------------------------------------------------------------------------------------
  // Chunk meshes

  /** Drop every chunk and rebuild the whole world. Only a new keep needs this. */
  rebuildAll(world) {
    for (const chunk of this.chunks.values()) this.gl.deleteBuffer(chunk.vbo);
    this.chunks.clear();

    const cxCount = Math.ceil(world.sx / CHUNK);
    const cyCount = Math.ceil(world.sy / CHUNK);
    const czCount = Math.ceil(world.sz / CHUNK);
    for (let cx = 0; cx < cxCount; cx += 1) {
      for (let cy = 0; cy < cyCount; cy += 1) {
        for (let cz = 0; cz < czCount; cz += 1) {
          this.rebuildChunk(world, `${cx},${cy},${cz}`);
        }
      }
    }
    world.dirty.clear();
  }

  /** Re-mesh one chunk from the world's blocks, replacing whatever was there before. */
  rebuildChunk(world, key) {
    const parts = key.split(',').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return;
    const [cx, cy, cz] = parts;

    const old = this.chunks.get(key);
    if (old) {
      this.gl.deleteBuffer(old.vbo);
      this.chunks.delete(key);
    }

    const mesh = buildChunk(world, cx, cy, cz);
    if (!mesh) return;

    const uploaded = this.uploadMesh(mesh);
    // The chunk's centre and radius are kept with its buffer: culling a chunk behind the camera
    // needs them every frame, and recomputing them from the key would be busywork.
    uploaded.cx = cx * CHUNK + CHUNK / 2;
    uploaded.cy = cy * CHUNK + CHUNK / 2;
    uploaded.cz = cz * CHUNK + CHUNK / 2;
    this.chunks.set(key, uploaded);
  }

  /** Rebuild just the chunks the world changed since the last frame. */
  flushDirty(world) {
    if (world.dirty.size === 0) return;
    for (const key of world.dirty) this.rebuildChunk(world, key);
    world.dirty.clear();
  }

  /**
   * Is this chunk even worth drawing? A chunk whose whole bounding sphere sits behind the camera
   * plane cannot contribute a visible pixel, so the test is exact: no popping, and roughly half
   * the buffers are skipped on every frame.
   */
  chunkFacesCamera(chunk) {
    const dx = chunk.cx - this.cam[0];
    const dy = chunk.cy - this.cam[1];
    const dz = chunk.cz - this.cam[2];
    return dx * this.dir[0] + dy * this.dir[1] + dz * this.dir[2] > -CHUNK_RADIUS;
  }

  /** The uploaded cube for one block kind, built on first use and reused afterwards. */
  cubeFor(id) {
    const cached = this.cubes.get(id);
    if (cached) return cached;
    const def = BLOCKS[id];
    if (!def) return null;
    // Props follow the world's own rule — top, side and bottom tiles — so a torch or a shard of
    // gold reads as the block it belongs to rather than as one stretched face.
    const uploaded = this.uploadMesh(buildBlockCube(def));
    this.cubes.set(id, uploaded);
    return uploaded;
  }

  setCamera(eye, dir, fov = 1.32) {
    this.cam = eye;
    this.dir = dir;
    lookAt(this.view, eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 1, 0]);
    perspective(this.proj, fov, this.aspect || 1.777, 0.08, 600);
    multiply(this.vp, this.proj, this.view);
    // The sky shader walks a screen pixel back out into the world, so it needs the inverse.
    invert(this.inv, this.vp);
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  draw(world, scene) {
    const gl = this.gl;
    this.time = scene.time || 0;
    const cave = Boolean(scene.cave);
    const lights = scene.lights || [];

    gl.depthMask(true);
    this.moon = scene.moon ? this.normalize(scene.moon) : this.defaultMoon;
    // Under rock the frame clears to a low violet, so a gap in the tunnel walls never shows the
    // bright surface sky through what is meant to be solid stone.
    gl.clearColor(cave ? 0.14 : 0.55, cave ? 0.1 : 0.4, cave ? 0.22 : 0.7, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.drawSky(scene.atmosphere || {}, cave);
    this.drawChunks(cave, lights);
    if (scene.cubes && scene.cubes.length > 0) this.drawCubes(scene.cubes);
    if (scene.highlight) this.drawHighlight(scene.highlight);
    if (scene.warnings && scene.warnings.length > 0) this.drawWarnings(scene.warnings);
    this.drawSprites(scene);

    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** One full-screen quad: the dusk gradient, nebula, stars, meteors and the full moon. */
  drawSky(atmosphere, cave) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.sky);

    gl.uniformMatrix4fv(this.uniform(this.sky, 'uInvVP'), false, this.inv);
    gl.uniform3fv(this.uniform(this.sky, 'uCamPos'), this.cam);
    gl.uniform3fv(this.uniform(this.sky, 'uSunDir'), this.sun);
    gl.uniform3fv(this.uniform(this.sky, 'uMoonDir'), this.moon);
    gl.uniform3fv(this.uniform(this.sky, 'uZenith'), atmosphere.zenith || [0.075, 0.2, 0.32]);
    gl.uniform3fv(this.uniform(this.sky, 'uHorizon'), atmosphere.horizon || [0.97, 0.72, 0.52]);
    gl.uniform3fv(this.uniform(this.sky, 'uNadir'), atmosphere.nadir || [0.065, 0.045, 0.1]);
    gl.uniform1f(this.uniform(this.sky, 'uSunGlow'), atmosphere.sunGlow ?? 1);
    gl.uniform1f(this.uniform(this.sky, 'uCoverSunset'), atmosphere.coverSunset ? 1 : 0);
    gl.uniform1f(this.uniform(this.sky, 'uTime'), this.time);
    // Underground the sky is only ever seen through the vent torn in the roof, and the whole point
    // of that vent is that the purple starlight is still bright when it reaches the floor.
    gl.uniform1f(this.uniform(this.sky, 'uDim'), cave ? 0.9 : 1);
    this.fog = atmosphere.fog || [0.8, 0.6, 0.92];

    const pos = this.attrs.sky.pos;
    if (pos >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.skyQuad);
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
  }

  /** Push this frame's four lights into the reusable arrays the voxel shader expects. */
  uploadLights(lights) {
    const gl = this.gl;
    for (let i = 0; i < MAX_LIGHTS; i += 1) {
      const light = lights[i];
      const at = i * 3;
      if (light) {
        // A slow flicker per light, out of phase with its neighbours: four identical steady bulbs
        // read as a lighting rig, not as fire.
        const flicker = 0.94 + Math.sin(this.time * 7.7 + i * 1.7) * 0.06;
        this.lightPos[at] = light.x;
        this.lightPos[at + 1] = light.y;
        this.lightPos[at + 2] = light.z;
        this.lightColor[at] = light.color[0] * flicker;
        this.lightColor[at + 1] = light.color[1] * flicker;
        this.lightColor[at + 2] = light.color[2] * flicker;
        this.lightRange[i] = light.range;
      } else {
        this.lightRange[i] = 0;
        this.lightColor[at] = 0;
        this.lightColor[at + 1] = 0;
        this.lightColor[at + 2] = 0;
      }
    }
    gl.uniform3fv(this.uniform(this.voxel, 'uLightPos[0]'), this.lightPos);
    gl.uniform3fv(this.uniform(this.voxel, 'uLightColor[0]'), this.lightColor);
    gl.uniform1fv(this.uniform(this.voxel, 'uLightRange[0]'), this.lightRange);
  }

  /** Point the voxel program at one of the interleaved [pos, uv, shade, glow] buffers. */
  bindVoxelVertex(vbo) {
    const gl = this.gl;
    const a = this.attrs.voxel;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    if (a.pos >= 0) {
      gl.enableVertexAttribArray(a.pos);
      gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
    }
    if (a.uv >= 0) {
      gl.enableVertexAttribArray(a.uv);
      gl.vertexAttribPointer(a.uv, 2, gl.FLOAT, false, VERTEX_BYTES, 12);
    }
    if (a.shade >= 0) {
      gl.enableVertexAttribArray(a.shade);
      gl.vertexAttribPointer(a.shade, 1, gl.FLOAT, false, VERTEX_BYTES, 20);
    }
    if (a.glow >= 0) {
      gl.enableVertexAttribArray(a.glow);
      gl.vertexAttribPointer(a.glow, 1, gl.FLOAT, false, VERTEX_BYTES, 24);
    }
  }

  /** The island itself: every chunk buffer that survived the behind-camera test. */
  drawChunks(cave, lights) {
    const gl = this.gl;
    gl.useProgram(this.voxel);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.uniform(this.voxel, 'uTex'), 0);
    gl.uniformMatrix4fv(this.uniform(this.voxel, 'uMVP'), false, this.vp);
    gl.uniformMatrix4fv(this.uniform(this.voxel, 'uModel'), false, this.ident);
    gl.uniform3fv(this.uniform(this.voxel, 'uCam'), this.cam);
    gl.uniform3fv(this.uniform(this.voxel, 'uFogColor'), this.fog);
    // A tunnel is only twenty blocks long: the fog has to close in, or the dark end looks like sky.
    gl.uniform1f(this.uniform(this.voxel, 'uFogNear'), cave ? 4 : 46);
    gl.uniform1f(this.uniform(this.voxel, 'uFogFar'), cave ? 19 : 165);
    gl.uniform1f(this.uniform(this.voxel, 'uTime'), this.time);
    gl.uniform1f(this.uniform(this.voxel, 'uAmbient'), cave ? 0.4 : 1);
    this.uploadLights(lights);

    for (const chunk of this.chunks.values()) {
      if (!this.chunkFacesCamera(chunk)) continue;
      this.bindVoxelVertex(chunk.vbo);
      gl.drawArrays(gl.TRIANGLES, 0, chunk.count);
    }
  }

  /** Falling blocks, chips, debris, the pig and the miner: every prop is one shared cube mesh. */
  drawCubes(cubes) {
    const gl = this.gl;
    const uMVP = this.uniform(this.voxel, 'uMVP');
    const uModel = this.uniform(this.voxel, 'uModel');

    for (const cube of cubes) {
      const mesh = this.cubeFor(cube.id);
      if (!mesh) continue;
      // Falling blocks are uniform cubes; the pig's body and legs keep their own proportions.
      const sx = cube.sx ?? cube.scale;
      const sy = cube.sy ?? cube.scale;
      const sz = cube.sz ?? cube.scale;
      modelMatrix(this.model, cube.x, cube.y, cube.z, sx, sy, sz, cube.rx, cube.ry, cube.rz);
      multiply(this.mvp, this.vp, this.model);
      gl.uniformMatrix4fv(uMVP, false, this.mvp);
      gl.uniformMatrix4fv(uModel, false, this.model);
      this.bindVoxelVertex(mesh.vbo);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }

    gl.uniformMatrix4fv(uMVP, false, this.vp);
    gl.uniformMatrix4fv(uModel, false, this.ident);
  }

  /** The outline around the block the crosshair is on. */
  drawHighlight(target) {
    const gl = this.gl;
    gl.useProgram(this.line);
    gl.uniform4f(this.uniform(this.line, 'uColor'), 0.96, 1.0, 0.93, 0.9);
    modelMatrix(
      this.model,
      target.x - 0.004, target.y - 0.004, target.z - 0.004,
      1.008, 1.008, 1.008,
    );
    multiply(this.mvp, this.vp, this.model);
    gl.uniformMatrix4fv(this.uniform(this.line, 'uMVP'), false, this.mvp);

    const pos = this.attrs.line.pos;
    if (pos < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.selection);
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.LINES, 0, 24);
  }

  /**
   * Molten cracks on the blocks that are about to fall, and on the block being cut. Alpha-blended
   * rather than additive: orange fractures have to stay orange over bright turf instead of blowing
   * out to white.
   */
  drawWarnings(warnings) {
    const gl = this.gl;
    const a = this.attrs.overlay;
    gl.useProgram(this.overlay);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // The crack cube's UVs point at the crack tile inside the atlas, so the atlas itself must be
    // bound here; a single-tile texture would stretch one patch of it over every face.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.uniform(this.overlay, 'uTex'), 0);
    gl.uniform1f(this.uniform(this.overlay, 'uTime'), this.time);

    const uMVP = this.uniform(this.overlay, 'uMVP');
    const uOpacity = this.uniform(this.overlay, 'uOpacity');
    const uHeat = this.uniform(this.overlay, 'uHeat');

    for (const warn of warnings) {
      modelMatrix(this.model, warn.x + 0.5, warn.y + 0.5, warn.z + 0.5, 1.035, 1.035, 1.035);
      multiply(this.mvp, this.vp, this.model);
      gl.uniformMatrix4fv(uMVP, false, this.mvp);
      // A preview is fainter than a real mark: it is a warning of a warning. A real mark heats its
      // whole face as its warning runs out, so the block is still legible at thumbnail size; the
      // pickaxe's own cutting crack stays thin, because it is a swing and not a collapse.
      gl.uniform1f(uOpacity, warn.preview ? 0.2 + warn.progress * 0.3 : 0.6 + warn.progress * 0.4);
      gl.uniform1f(uHeat, warn.mine ? 0
        : warn.preview ? warn.progress * 0.25
          : warn.progress * warn.progress * 0.85);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.crackVbo.vbo);
      if (a.pos >= 0) {
        gl.enableVertexAttribArray(a.pos);
        gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
      }
      if (a.uv >= 0) {
        gl.enableVertexAttribArray(a.uv);
        gl.vertexAttribPointer(a.uv, 2, gl.FLOAT, false, VERTEX_BYTES, 12);
      }
      gl.drawArrays(gl.TRIANGLES, 0, this.crackVbo.count);
    }

    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** The beacon beam, then the cloud field, both as camera-facing quads. */
  drawSprites(scene) {
    const gl = this.gl;
    gl.useProgram(this.sprite);
    gl.uniform1i(this.uniform(this.sprite, 'uTex'), 0);

    if (scene.beam) this.drawBeam(scene.beam, scene.time || 0, [1.0, 0.64, 0.22]);
    // The mine's vent: the same light column as the beacon, in sky violet and far weaker, so it
    // reads as starlight spilling down the shaft rather than as a second objective.
    if (scene.shaft) this.drawBeam(scene.shaft, scene.time || 0, [0.74, 0.54, 1.0]);
    if (scene.clouds && scene.clouds.length > 0) this.drawClouds(scene.clouds);

    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  drawBeam(beam, time, tint) {
    const gl = this.gl;
    const a = this.attrs.sprite;
    gl.enable(gl.BLEND);
    // Additive: the beam is light, and it should brighten whatever it crosses, not mask it.
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);

    const width = beam.width ?? 1;
    modelMatrix(
      this.model,
      beam.x + 0.5, beam.y + 0.5, beam.z + 0.5,
      width, beam.height, width,
      0, time * 0.16, 0,
    );
    multiply(this.mvp, this.vp, this.model);
    gl.uniformMatrix4fv(this.uniform(this.sprite, 'uMVP'), false, this.mvp);
    gl.uniform3fv(this.uniform(this.sprite, 'uTint'), tint);
    gl.uniform1f(this.uniform(this.sprite, 'uAlpha'), beam.alpha ?? 0.85);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.beamTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.beamGeo);
    if (a.pos >= 0) {
      gl.enableVertexAttribArray(a.pos);
      gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, 20, 0);
    }
    if (a.uv >= 0) {
      gl.enableVertexAttribArray(a.uv);
      gl.vertexAttribPointer(a.uv, 2, gl.FLOAT, false, 20, 12);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 12);
  }

  /**
   * The cloud field, far to near. Sorting is done on an index list against a reused distance
   * array, so a frame of thirty-odd clouds allocates nothing at all.
   */
  drawClouds(clouds) {
    const gl = this.gl;
    const a = this.attrs.sprite;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
    gl.uniform3f(this.uniform(this.sprite, 'uTint'), 1.0, 0.94, 0.86);

    // One camera-facing basis for the whole field, derived from the look direction.
    billboardBasis(this.cloudRight, this.cloudUp, this.dir);
    const right = this.cloudRight;
    const up = this.cloudUp;

    if (this.cloudDist.length < clouds.length) this.cloudDist = new Float32Array(clouds.length);
    const dist = this.cloudDist;
    this.cloudOrder.length = 0;
    for (let i = 0; i < clouds.length; i += 1) {
      const c = clouds[i];
      const dx = c.x - this.cam[0];
      const dy = c.y - this.cam[1];
      const dz = c.z - this.cam[2];
      dist[i] = dx * dx + dy * dy + dz * dz;
      this.cloudOrder.push(i);
    }
    this.cloudOrder.sort((i, j) => dist[j] - dist[i]);

    const uMVP = this.uniform(this.sprite, 'uMVP');
    const uAlpha = this.uniform(this.sprite, 'uAlpha');
    const m = this.model;

    for (const index of this.cloudOrder) {
      const cloud = clouds[index];
      const sx = cloud.size;
      const sy = cloud.size * 0.5;
      // Built by hand rather than through modelMatrix: the billboard is already an explicit basis
      // and three trig calls per cloud per frame would be pure waste.
      m[0] = right[0] * sx; m[1] = right[1] * sx; m[2] = right[2] * sx; m[3] = 0;
      m[4] = up[0] * sy; m[5] = up[1] * sy; m[6] = up[2] * sy; m[7] = 0;
      m[8] = -this.dir[0]; m[9] = -this.dir[1]; m[10] = -this.dir[2]; m[11] = 0;
      m[12] = cloud.x; m[13] = cloud.y; m[14] = cloud.z; m[15] = 1;

      multiply(this.mvp, this.vp, m);
      gl.uniformMatrix4fv(uMVP, false, this.mvp);
      gl.uniform1f(uAlpha, cloud.alpha ?? 0.6);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudQuad);
      if (a.pos >= 0) {
        gl.enableVertexAttribArray(a.pos);
        gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudUv);
      if (a.uv >= 0) {
        gl.enableVertexAttribArray(a.uv);
        gl.vertexAttribPointer(a.uv, 2, gl.FLOAT, false, 0, 0);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
