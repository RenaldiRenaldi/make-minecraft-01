// The four 4x4 matrix routines the renderer needs, column-major to match WebGL's uniform layout:
// an identity, a matrix product, a perspective projection, a look-at view, and the inverse of the
// product (the sky shader walks the view rays with it). No matrix library, no allocation tricks.

/** A fresh identity matrix. */
export function mat4() {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

/**
 * out = a * b, column-major, which is the order WebGL's projection * view wants. b is walked a
 * column at a time and each of its columns is spread across a's four columns.
 */
export function multiply(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let i = 0; i < 4; i += 1) {
    const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
    out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

/** A symmetric-frustum perspective projection; fovY is the full vertical field of view in radians. */
export function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

/** A right-handed look-at view matrix from an eye point, a target point and an up hint. */
export function lookAt(out, eye, center, up) {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz);
  if (len < 1e-6) {
    // The camera sits exactly on its target, so there is no view axis to normalise: aim down -Z
    // instead of dividing by zero.
    zx = 0; zy = 0; zz = -1;
  } else {
    zx /= len; zy /= len; zz /= len;
  }

  // The right axis is worldUp x viewAxis, normalised.
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-6) {
    // Looking straight up or straight down: any horizontal axis will do as the right one.
    xx = 1; xy = 0; xz = 0;
    len = 1;
  }
  xx /= len; xy /= len; xz /= len;

  // The up axis closes the basis: viewAxis x right.
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

/** out = a^-1 by the cofactor expansion. Returns null (and zeroes out) for a singular matrix. */
export function invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) {
    out.fill(0);
    return null;
  }
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/**
 * The right and up axes of a quad that faces the camera along dir — the cloud billboards use it.
 * Those axes used to be read off the view matrix, which tied every billboard to the camera's own
 * layout; deriving them from the look direction keeps the maths in one place and the quads square
 * to the view however the camera is built.
 */
export function billboardBasis(right, up, dir) {
  // right = normalize(worldUp x dir); up = dir x right.
  const rx = dir[2];
  const rz = -dir[0];
  const rlen = Math.hypot(rx, rz);
  const scale = rlen < 1e-5 ? 0 : 1 / rlen;
  const flat = rlen < 1e-5;
  right[0] = flat ? 1 : rx * scale;
  right[1] = 0;
  right[2] = flat ? 0 : rz * scale;

  const ux = dir[1] * right[2] - dir[2] * right[1];
  const uy = dir[2] * right[0] - dir[0] * right[2];
  const uz = dir[0] * right[1] - dir[1] * right[0];
  const ulen = Math.hypot(ux, uy, uz) || 1;
  up[0] = ux / ulen;
  up[1] = uy / ulen;
  up[2] = uz / ulen;
}

/**
 * A translation/rotation/scale matrix, R = Ry * Rx * Rz with the three scale factors on the
 * columns. The highlight box, the beacon beam, the cracks and the falling blocks are all
 * axis-aligned, so the no-rotation case takes a short path past the six trig calls.
 */
export function modelMatrix(out, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  if (rx === 0 && ry === 0 && rz === 0) {
    out[0] = sx; out[1] = 0; out[2] = 0; out[3] = 0;
    out[4] = 0; out[5] = sy; out[6] = 0; out[7] = 0;
    out[8] = 0; out[9] = 0; out[10] = sz; out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  }
  const cosX = Math.cos(rx), sinX = Math.sin(rx);
  const cosY = Math.cos(ry), sinY = Math.sin(ry);
  const cosZ = Math.cos(rz), sinZ = Math.sin(rz);

  const m00 = cosY * cosZ + sinY * sinX * sinZ;
  const m01 = -cosY * sinZ + sinY * sinX * cosZ;
  const m02 = sinY * cosX;
  const m10 = cosX * sinZ;
  const m11 = cosX * cosZ;
  const m12 = -sinX;
  const m20 = -sinY * cosZ + cosY * sinX * sinZ;
  const m21 = sinY * sinZ + cosY * sinX * cosZ;
  const m22 = cosY * cosX;

  out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
  out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
  out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
  return out;
}
