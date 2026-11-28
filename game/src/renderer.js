// The WebGL view of the keep: a gradient dusk sky with a sun, one static mesh per voxel chunk,
// glowing crack overlays on about-to-fall blocks, tumbling falling blocks, drifting clouds, a
// selection outline and the beacon's light beam. No library and no texture files: the atlas and
// the cloud sprite are drawn in textures.js.

import { BLOCKS, CHUNK, ID, TILE } from './config.js';
import { billboardBasis, invert, lookAt, mat4, modelMatrix, multiply, perspective } from './math3d.js';
import { FLOATS_PER_VERTEX, buildBlockCube, buildChunk, buildCube } from './mesher.js';

/** Four torch lights is enough to light a tunnel and cheap enough for a software rasteriser. */
const MAX_LIGHTS = 4;
import { tileUv } from './textures.js';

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
// torch lights below have to carry the frame. Four of them, squared falloff, no shadows.
uniform float uAmbient;
uniform vec3 uLightPos[4];
uniform vec3 uLightColor[4];
uniform float uLightRange[4];
varying vec2 vUV;
varying float vShade;
varying float vGlow;
varying float vDist;
varying vec3 vWorld;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  vec3 col = tex.rgb * vShade * uAmbient;
  for (int i = 0; i < 4; i++) {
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
precision mediump float;
uniform mat4 uInvVP;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uNadir;
uniform float uSunGlow;
uniform float uDim;
varying vec2 vNdc;
void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p.xyz / p.w - uCamPos);
  float h = dir.y;
  vec3 col;
  if (h >= 0.0) {
    col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.72, h), 0.72));
  } else {
    col = mix(uHorizon * 0.88, uNadir, pow(smoothstep(0.0, 0.5, -h), 0.7));
  }
  float sun = max(dot(dir, uSunDir), 0.0);
  col += vec3(1.0, 0.62, 0.3) * pow(sun, 10.0) * 0.5 * uSunGlow;
  col += vec3(1.0, 0.93, 0.8) * pow(sun, 240.0) * 1.3 * uSunGlow;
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
uniform float uTime;
varying vec2 vUV;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  float pulse = 0.72 + 0.28 * sin(uTime * 7.0);
  vec3 molten = mix(vec3(1.0, 0.34, 0.08), vec3(1.0, 0.72, 0.3), pulse);
  float a = tex.a * uOpacity;
  gl_FragColor = vec4(molten * tex.a * (0.65 + pulse * 0.3), a);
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

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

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

function beamSprite() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d');
  // A white-hot core fading to nothing at the top: tinted gold at draw time, so the beam reads as
  // the one warm lantern in a cold sky from every angle of the keep.
  const g = ctx.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, 'rgba(255, 250, 235, 0)');
  g.addColorStop(0.06, 'rgba(255, 248, 225, 0.85)');
  g.addColorStop(0.45, 'rgba(255, 236, 190, 0.42)');
  g.addColorStop(1, 'rgba(255, 230, 180, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);
  // Wide soft shoulders around a hot core: the beam has to read from across the map, not as a wire.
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
    this.crackCube = buildCube(TILE.CRACK, 0);
    this.crackVbo = this.uploadMesh(this.crackCube);
    this.cubes = new Map();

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
    this.fog = [0.93, 0.76, 0.60];
    this.sun = this.normalize([0.34, 0.2, -0.92]);
    // Reused every frame: uploading light arrays should not allocate.
    this.lightPos = new Float32Array(MAX_LIGHTS * 3);
    this.lightColor = new Float32Array(MAX_LIGHTS * 3);
    this.lightRange = new Float32Array(MAX_LIGHTS);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  /**
   * A uniform location lookup is a synchronous call into the GL driver; these programs keep the
   * same uniforms for the whole run, so resolve each name once and reuse it.
   */
  uniform(program, name) {
    if (!program.__uniforms) program.__uniforms = Object.create(null);
    const cache = program.__uniforms;
    if (!(name in cache)) cache[name] = this.gl['getUniformLocation'](program, name);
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

  makeSelection() {
    const gl = this.gl;
    const pts = [];
    const corners = [
      [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1],
      [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1],
    ];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (const [a, b] of edges) {
      pts.push(...corners[a], ...corners[b]);
    }
    return this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array(pts));
  }

  makeBeam() {
    const gl = this.gl;
    const verts = [];
    const quads = [
      [[-1.7, 0, 0], [1.7, 0, 0], [1.7, 1, 0], [-1.7, 1, 0]],
      [[0, 0, -1.7], [0, 0, 1.7], [0, 1, 1.7], [0, 1, -1.7]],
    ];
    const uvs = [[0, 1], [1, 1], [1, 0], [0, 0]];
    for (const quad of quads) {
      for (const c of [0, 1, 2, 0, 2, 3]) {
        verts.push(...quad[c], ...uvs[c]);
      }
    }
    return this.makeBuffer(gl.ARRAY_BUFFER, new Float32Array(verts));
  }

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

  rebuildAll(world) {
    for (const key of this.chunks.keys()) {
      const chunk = this.chunks.get(key);
      this.gl.deleteBuffer(chunk.vbo);
    }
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
    this.chunks.set(key, this.uploadMesh(mesh));
  }

  flushDirty(world) {
    if (world.dirty.size === 0) return;
    for (const key of world.dirty) this.rebuildChunk(world, key);
    world.dirty.clear();
  }

  cubeFor(id) {
    if (this.cubes.has(id)) return this.cubes.get(id);
    const def = BLOCKS[id];
    if (!def) return null;
    // Props follow the world's own rule — top, side and bottom tiles — so a torch or a gold
    // shard reads as the block it belongs to, not as one stretched face.
    const mesh = buildBlockCube(def);
    const uploaded = this.uploadMesh(mesh);
    this.cubes.set(id, uploaded);
    return uploaded;
  }

  setCamera(eye, dir, fov = 1.32) {
    this.cam = eye;
    this.dir = dir;
    lookAt(this.view, eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 1, 0]);
    perspective(this.proj, fov, this.aspect || 1.777, 0.08, 600);
    multiply(this.vp, this.proj, this.view);
    invert(this.inv, this.vp);
  }

  draw(world, scene) {
    const gl = this.gl;
    this.time = scene.time || 0;
    const cave = Boolean(scene.cave);
    const lights = scene.lights || [];
    gl.depthMask(true);
    // Under rock the frame is cleared to nearly black, so a gap in the tunnel walls never shows a
    // sunny sky through what should be solid stone.
    gl.clearColor(cave ? 0.03 : 0.9, cave ? 0.024 : 0.72, cave ? 0.021 : 0.55, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky: one full-screen triangle pair, depth test off.
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.sky);
    const sky = scene.atmosphere || {};
    gl.uniformMatrix4fv(this.uniform(this.sky, 'uInvVP'), false, this.inv);
    gl.uniform3fv(this.uniform(this.sky, 'uCamPos'), this.cam);
    gl.uniform3fv(this.uniform(this.sky, 'uSunDir'), this.sun);
    gl.uniform3fv(this.uniform(this.sky, 'uZenith'), sky.zenith || [0.075, 0.20, 0.32]);
    gl.uniform3fv(this.uniform(this.sky, 'uHorizon'), sky.horizon || [0.97, 0.72, 0.52]);
    gl.uniform3fv(this.uniform(this.sky, 'uNadir'), sky.nadir || [0.065, 0.045, 0.10]);
    gl.uniform1f(this.uniform(this.sky, 'uSunGlow'), sky.sunGlow ?? 1);
    gl.uniform1f(this.uniform(this.sky, 'uDim'), cave ? 0.055 : 1);
    this.fog = sky.fog || [0.93, 0.76, 0.60];
    const skyPos = gl.getAttribLocation(this.sky, 'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyQuad);
    gl.enableVertexAttribArray(skyPos);
    gl.vertexAttribPointer(skyPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);

    // Opaque voxels.
    gl.useProgram(this.voxel);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.uniform(this.voxel, 'uTex'), 0);
    gl.uniformMatrix4fv(this.uniform(this.voxel, 'uMVP'), false, this.vp);
    gl.uniform3fv(this.uniform(this.voxel, 'uCam'), this.cam);
    gl.uniform3fv(this.uniform(this.voxel, 'uFogColor'), this.fog);
    // A tunnel is only twenty blocks long: the fog has to close in or the dark end looks like sky.
    gl.uniform1f(this.uniform(this.voxel, 'uFogNear'), cave ? 4 : 46);
    gl.uniform1f(this.uniform(this.voxel, 'uFogFar'), cave ? 19 : 165);
    gl.uniform1f(this.uniform(this.voxel, 'uTime'), this.time);
    gl.uniform1f(this.uniform(this.voxel, 'uAmbient'), cave ? 0.2 : 1);
    for (let i = 0; i < MAX_LIGHTS; i += 1) {
      const light = lights[i];
      const at = i * 3;
      if (light) {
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
    gl.uniformMatrix4fv(this.uniform(this.voxel, 'uModel'), false, this.ident);
    const aPos = gl.getAttribLocation(this.voxel, 'aPos');
    const aUv = gl.getAttribLocation(this.voxel, 'aUV');
    const aShade = gl.getAttribLocation(this.voxel, 'aShade');
    const aGlow = gl.getAttribLocation(this.voxel, 'aGlow');
    const stride = FLOATS_PER_VERTEX * 4;
    for (const chunk of this.chunks.values()) {
      gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vbo);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(aShade);
      gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 20);
      gl.enableVertexAttribArray(aGlow);
      gl.vertexAttribPointer(aGlow, 1, gl.FLOAT, false, stride, 24);
      gl.drawArrays(gl.TRIANGLES, 0, chunk.count);
    }

    // Falling blocks and debris, opaque.
    if (scene.cubes) {
      for (const cube of scene.cubes) {
        const mesh = this.cubeFor(cube.id);
        if (!mesh) continue;
        // Falling blocks are uniform; the pig's body and legs are boxes with their own proportions.
        const sx = cube.sx ?? cube.scale;
        const sy = cube.sy ?? cube.scale;
        const sz = cube.sz ?? cube.scale;
        modelMatrix(this.model, cube.x, cube.y, cube.z, sx, sy, sz, cube.rx, cube.ry, cube.rz);
        multiply(this.mvp, this.vp, this.model);
        gl.uniformMatrix4fv(this.uniform(this.voxel, 'uMVP'), false, this.mvp);
        gl.uniformMatrix4fv(this.uniform(this.voxel, 'uModel'), false, this.model);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(aUv);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12);
        gl.enableVertexAttribArray(aShade);
        gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 20);
        gl.enableVertexAttribArray(aGlow);
        gl.vertexAttribPointer(aGlow, 1, gl.FLOAT, false, stride, 24);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
      gl.uniformMatrix4fv(this.uniform(this.voxel, 'uMVP'), false, this.vp);
      gl.uniformMatrix4fv(this.uniform(this.voxel, 'uModel'), false, this.ident);
    }

    // The block under the crosshair.
    if (scene.highlight) {
      gl.useProgram(this.line);
      gl.uniformMatrix4fv(this.uniform(this.line, 'uMVP'), false, this.vp);
      gl.uniform4f(this.uniform(this.line, 'uColor'), 0.96, 1.0, 0.93, 0.9);
      const hp = gl.getAttribLocation(this.line, 'aPos');
      modelMatrix(this.model, scene.highlight.x - 0.004, scene.highlight.y - 0.004, scene.highlight.z - 0.004, 1.008, 1.008, 1.008);
      multiply(this.mvp, this.vp, this.model);
      gl.uniformMatrix4fv(this.uniform(this.line, 'uMVP'), false, this.mvp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.selection);
      gl.enableVertexAttribArray(hp);
      gl.vertexAttribPointer(hp, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, 24);
    }

    // Glowing orange cracks on edge blocks that are about to drop.
    if (scene.warnings && scene.warnings.length > 0) {
      gl.useProgram(this.overlay);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      // Alpha-blended, not additive: orange fractures must stay orange over bright turf instead of
      // blowing out to white.
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      // The crack cube's UVs point at the crack tile inside the atlas, so the atlas itself must be
      // bound here. Binding the single-tile texture would stretch one patch of it over every face.
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(this.uniform(this.overlay, 'uTex'), 0);
      gl.uniform1f(this.uniform(this.overlay, 'uTime'), this.time);
      const op = gl.getAttribLocation(this.overlay, 'aPos');
      const ou = gl.getAttribLocation(this.overlay, 'aUV');
      for (const warn of scene.warnings) {
        modelMatrix(this.model, warn.x + 0.5, warn.y + 0.5, warn.z + 0.5, 1.035, 1.035, 1.035);
        multiply(this.mvp, this.vp, this.model);
        gl.uniformMatrix4fv(this.uniform(this.overlay, 'uMVP'), false, this.mvp);
        const crackOpacity = warn.preview ? 0.2 + warn.progress * 0.3 : 0.55 + warn.progress * 0.35;
        gl.uniform1f(this.uniform(this.overlay, 'uOpacity'), crackOpacity);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.crackVbo.vbo);
        gl.enableVertexAttribArray(op);
        gl.vertexAttribPointer(op, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(ou);
        gl.vertexAttribPointer(ou, 2, gl.FLOAT, false, stride, 12);
        gl.drawArrays(gl.TRIANGLES, 0, this.crackVbo.count);
      }
    }

    // Sprites: the beacon beam and the cloud field.
    gl.useProgram(this.sprite);
    gl.uniform1i(this.uniform(this.sprite, 'uTex'), 0);
    const sp = gl.getAttribLocation(this.sprite, 'aPos');
    const su = gl.getAttribLocation(this.sprite, 'aUV');
    if (scene.beam) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      modelMatrix(this.model, scene.beam.x + 0.5, scene.beam.y + 0.5, scene.beam.z + 0.5, 1, scene.beam.height, 1, 0, scene.time * 0.16, 0);
      multiply(this.mvp, this.vp, this.model);
      gl.uniformMatrix4fv(this.uniform(this.sprite, 'uMVP'), false, this.mvp);
      gl.uniform3f(this.uniform(this.sprite, 'uTint'), 1.0, 0.64, 0.22);
      gl.uniform1f(this.uniform(this.sprite, 'uAlpha'), scene.beam.alpha ?? 0.85);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.beamTex);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.beamGeo);
      gl.enableVertexAttribArray(sp);
      gl.vertexAttribPointer(sp, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(su);
      gl.vertexAttribPointer(su, 2, gl.FLOAT, false, 20, 12);
      gl.drawArrays(gl.TRIANGLES, 0, 12);
    }
    if (scene.clouds && scene.clouds.length > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
      gl.uniform3f(this.uniform(this.sprite, 'uTint'), 1.0, 0.94, 0.86);
      // One camera-facing basis for the whole cloud field, from the look direction.
      const right = this.cloudRight || (this.cloudRight = [0, 0, 0]);
      const up = this.cloudUp || (this.cloudUp = [0, 0, 0]);
      billboardBasis(right, up, this.dir);
      const sorted = scene.clouds
        .map((c) => ({ ...c, d: (c.x - this.cam[0]) ** 2 + (c.y - this.cam[1]) ** 2 + (c.z - this.cam[2]) ** 2 }))
        .sort((a, b) => b.d - a.d);
      for (const cloud of sorted) {
        const sx = cloud.size;
        const sy = cloud.size * 0.5;
        const m = this.model;
        m[0] = right[0] * sx; m[1] = right[1] * sx; m[2] = right[2] * sx; m[3] = 0;
        m[4] = up[0] * sy; m[5] = up[1] * sy; m[6] = up[2] * sy; m[7] = 0;
        m[8] = -this.dir[0]; m[9] = -this.dir[1]; m[10] = -this.dir[2]; m[11] = 0;
        m[12] = cloud.x; m[13] = cloud.y; m[14] = cloud.z; m[15] = 1;
        multiply(this.mvp, this.vp, m);
        gl.uniformMatrix4fv(this.uniform(this.sprite, 'uMVP'), false, this.mvp);
        gl.uniform1f(this.uniform(this.sprite, 'uAlpha'), cloud.alpha ?? 0.6);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudQuad);
        gl.enableVertexAttribArray(sp);
        gl.vertexAttribPointer(sp, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudUv);
        gl.enableVertexAttribArray(su);
        gl.vertexAttribPointer(su, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }
}
