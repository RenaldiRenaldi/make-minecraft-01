// SKYFALL KEEP's matrix kit, written for WebGL's column-major uniform layout. Six routines: an
// identity, a product, a symmetric perspective, a right-handed look-at, a cofactor inverse (the sky
// shader walks its view rays with it) and the small TRS builder the props use. Nothing is allocated
// per frame except by the caller; every routine writes into a Float32Array it is handed.

/** An identity matrix in a fresh buffer. */
export function mat4() {
  const id = new Float32Array(16);
  id[0] = 1;
  id[5] = 1;
  id[10] = 1;
  id[15] = 1;
  return id;
}

/**
 * target = left * right, column-major, so the caller can build projection * view in the order WebGL
 * expects. Each column of the right factor is spread over the four columns of the left one.
 */
export function multiply(target, left, right) {
  const l00 = left[0], l01 = left[1], l02 = left[2], l03 = left[3];
  const l10 = left[4], l11 = left[5], l12 = left[6], l13 = left[7];
  const l20 = left[8], l21 = left[9], l22 = left[10], l23 = left[11];
  const l30 = left[12], l31 = left[13], l32 = left[14], l33 = left[15];
  for (let col = 0; col < 4; col += 1) {
    const r0 = right[col * 4];
    const r1 = right[col * 4 + 1];
    const r2 = right[col * 4 + 2];
    const r3 = right[col * 4 + 3];
    target[col * 4] = r0 * l00 + r1 * l10 + r2 * l20 + r3 * l30;
    target[col * 4 + 1] = r0 * l01 + r1 * l11 + r2 * l21 + r3 * l31;
    target[col * 4 + 2] = r0 * l02 + r1 * l12 + r2 * l22 + r3 * l32;
    target[col * 4 + 3] = r0 * l03 + r1 * l13 + r2 * l23 + r3 * l33;
  }
  return target;
}

/** Symmetric-frustum perspective. fovY is the full vertical field of view, in radians. */
export function perspective(target, fovY, aspect, near, far) {
  const focal = 1 / Math.tan(fovY / 2);
  const depth = 1 / (near - far);
  target.fill(0);
  target[0] = focal / aspect;
  target[5] = focal;
  target[10] = (far + near) * depth;
  target[11] = -1;
  target[14] = 2 * far * near * depth;
  return target;
}

/** A right-handed view matrix for an eye looking at a centre, with an up hint. */
export function lookAt(target, eye, centre, up) {
  let vzx = eye[0] - centre[0];
  let vzy = eye[1] - centre[1];
  let vzz = eye[2] - centre[2];
  let vlen = Math.hypot(vzx, vzy, vzz);
  if (vlen < 1e-6) {
    // Eye and centre coincide, so there is no forward axis to normalise: aim down -Z rather than
    // divide by zero and hand the shader a NaN basis.
    vzx = 0; vzy = 0; vzz = -1;
  } else {
    vzx /= vlen; vzy /= vlen; vzz /= vlen;
  }

  // Right is the world up crossed with the view axis.
  let vxx = up[1] * vzz - up[2] * vzy;
  let vxy = up[2] * vzx - up[0] * vzz;
  let vxz = up[0] * vzy - up[1] * vzx;
  vlen = Math.hypot(vxx, vxy, vxz);
  if (vlen < 1e-6) {
    // Straight up or straight down: any horizontal axis serves as right.
    vxx = 1; vxy = 0; vxz = 0;
    vlen = 1;
  }
  vxx /= vlen; vxy /= vlen; vxz /= vlen;

  // The third axis closes the basis: view axis crossed with right.
  const vyx = vzy * vxz - vzz * vxy;
  const vyy = vzz * vxx - vzx * vxz;
  const vyz = vzx * vxy - vzy * vxx;

  target[0] = vxx; target[1] = vyx; target[2] = vzx; target[3] = 0;
  target[4] = vxy; target[5] = vyy; target[6] = vzy; target[7] = 0;
  target[8] = vxz; target[9] = vyz; target[10] = vzz; target[11] = 0;
  target[12] = -(vxx * eye[0] + vxy * eye[1] + vxz * eye[2]);
  target[13] = -(vyx * eye[0] + vyy * eye[1] + vyz * eye[2]);
  target[14] = -(vzx * eye[0] + vzy * eye[1] + vzz * eye[2]);
  target[15] = 1;
  return target;
}

/** target = source^-1 by cofactor expansion; a singular source zeroes the target and returns null. */
export function invert(target, source) {
  const s00 = source[0], s01 = source[1], s02 = source[2], s03 = source[3];
  const s10 = source[4], s11 = source[5], s12 = source[6], s13 = source[7];
  const s20 = source[8], s21 = source[9], s22 = source[10], s23 = source[11];
  const s30 = source[12], s31 = source[13], s32 = source[14], s33 = source[15];

  const k00 = s00 * s11 - s01 * s10;
  const k01 = s00 * s12 - s02 * s10;
  const k02 = s00 * s13 - s03 * s10;
  const k03 = s01 * s12 - s02 * s11;
  const k04 = s01 * s13 - s03 * s11;
  const k05 = s02 * s13 - s03 * s12;
  const k06 = s20 * s31 - s21 * s30;
  const k07 = s20 * s32 - s22 * s30;
  const k08 = s20 * s33 - s23 * s30;
  const k09 = s21 * s32 - s22 * s31;
  const k10 = s21 * s33 - s23 * s31;
  const k11 = s22 * s33 - s23 * s32;

  let scale = k00 * k11 - k01 * k10 + k02 * k09 + k03 * k08 - k04 * k07 + k05 * k06;
  if (!scale) {
    target.fill(0);
    return null;
  }
  scale = 1 / scale;

  target[0] = (s11 * k11 - s12 * k10 + s13 * k09) * scale;
  target[1] = (s02 * k10 - s01 * k11 - s03 * k09) * scale;
  target[2] = (s31 * k05 - s32 * k04 + s33 * k03) * scale;
  target[3] = (s22 * k04 - s21 * k05 - s23 * k03) * scale;
  target[4] = (s12 * k08 - s10 * k11 - s13 * k07) * scale;
  target[5] = (s00 * k11 - s02 * k08 + s03 * k07) * scale;
  target[6] = (s32 * k02 - s30 * k05 - s33 * k01) * scale;
  target[7] = (s20 * k05 - s22 * k02 + s23 * k01) * scale;
  target[8] = (s10 * k10 - s11 * k08 + s13 * k06) * scale;
  target[9] = (s01 * k08 - s00 * k10 - s03 * k06) * scale;
  target[10] = (s30 * k04 - s31 * k02 + s33 * k00) * scale;
  target[11] = (s21 * k02 - s20 * k04 - s23 * k00) * scale;
  target[12] = (s11 * k07 - s10 * k09 - s12 * k06) * scale;
  target[13] = (s00 * k09 - s01 * k07 + s02 * k06) * scale;
  target[14] = (s31 * k01 - s30 * k03 - s32 * k00) * scale;
  target[15] = (s20 * k03 - s21 * k01 + s22 * k00) * scale;
  return target;
}

/**
 * Right and up axes for a quad that faces the camera along dir — the cloud billboards call this.
 * They are derived from the look direction rather than read off a view matrix, so a billboard stays
 * square to the camera however the view was assembled.
 */
export function billboardBasis(right, up, dir) {
  // right = normalize(worldUp x dir), up = dir x right.
  const hx = dir[2];
  const hz = -dir[0];
  const hlen = Math.hypot(hx, hz);
  const inverse = hlen < 1e-5 ? 0 : 1 / hlen;
  const vertical = hlen < 1e-5;
  right[0] = vertical ? 1 : hx * inverse;
  right[1] = 0;
  right[2] = vertical ? 0 : hz * inverse;

  const bx = dir[1] * right[2] - dir[2] * right[1];
  const by = dir[2] * right[0] - dir[0] * right[2];
  const bz = dir[0] * right[1] - dir[1] * right[0];
  const blen = Math.hypot(bx, by, bz) || 1;
  up[0] = bx / blen;
  up[1] = by / blen;
  up[2] = bz / blen;
}

/**
 * Translation, rotation and scale, with R = Ry * Rx * Rz and the three scale factors sitting on the
 * columns. Highlight box, beacon beam, cracks and falling blocks are all axis-aligned, so the
 * no-rotation case skips the six trig calls entirely.
 */
export function modelMatrix(target, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  if (rx === 0 && ry === 0 && rz === 0) {
    target[0] = sx; target[1] = 0; target[2] = 0; target[3] = 0;
    target[4] = 0; target[5] = sy; target[6] = 0; target[7] = 0;
    target[8] = 0; target[9] = 0; target[10] = sz; target[11] = 0;
    target[12] = x; target[13] = y; target[14] = z; target[15] = 1;
    return target;
  }
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);

  const r00 = cy * cz + syr * sxr * szr;
  const r01 = -cy * szr + syr * sxr * cz;
  const r02 = syr * cx;
  const r10 = cx * szr;
  const r11 = cx * cz;
  const r12 = -sxr;
  const r20 = -syr * cz + cy * sxr * szr;
  const r21 = syr * szr + cy * sxr * cz;
  const r22 = cy * cx;

  target[0] = r00 * sx; target[1] = r10 * sx; target[2] = r20 * sx; target[3] = 0;
  target[4] = r01 * sy; target[5] = r11 * sy; target[6] = r21 * sy; target[7] = 0;
  target[8] = r02 * sz; target[9] = r12 * sz; target[10] = r22 * sz; target[11] = 0;
  target[12] = x; target[13] = y; target[14] = z; target[15] = 1;
  return target;
}
