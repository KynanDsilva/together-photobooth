// Edge-aware cut-out refinement. Pure functions over pixel arrays (no DOM), unit-tested in node.
//
// The segmentation model sees the camera at 256 x 256, so its mask is a blurry, slightly misplaced
// outline once stretched to the photo. A colour guided filter (He, Sun & Tang, "Guided Image
// Filtering", 2013; the subsampled "fast" variant, 2015) re-fits that outline to the edges in the
// full-resolution photo: locally, the refined mask is a linear function of the pixel colours, so it
// changes where the colours change (a shoulder against a wall) and stays put where they don't.

export type RefineOptions = {
  /** Window radius in full-resolution pixels: how far an edge may move. */
  radius: number;
  /** Regulariser (colours are 0..1): bigger = smoother and closer to the model's mask. */
  eps: number;
  /** Compute the coefficients at 1/sub resolution (the "fast" variant), then upsample them. */
  sub: number;
};

/**
 * Settings for a frame whose long side is `long` pixels. Tuned on simulated model masks (outline
 * found at 256 px, stretched up, 0.5-1.5 model pixels off) scored after maskToAlpha: a window of
 * ~2% of the frame lets the outline move as far as the model is typically off.
 */
export function refineOptionsFor(long: number): RefineOptions {
  return {
    radius: Math.max(3, Math.round(long * 0.02)),
    eps: 1e-3,
    sub: long >= 900 ? 4 : long >= 480 ? 3 : 2,
  };
}

/** Mean over a (2r+1)^2 window, clipped at the borders (so edges aren't darkened). */
export function boxMean(src: Float32Array, w: number, h: number, r: number, out = new Float32Array(w * h)) {
  const tmp = new Float32Array(w * h);
  // horizontal running sums
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) s += src[row + x];
    for (let x = 0; x < w; x++) {
      const lo = Math.max(0, x - r), hi = Math.min(w - 1, x + r);
      tmp[row + x] = s / (hi - lo + 1);
      const add = x + r + 1, sub = x - r;
      if (add < w) s += src[row + add];
      if (sub >= 0) s -= src[row + sub];
    }
  }
  // vertical running sums over the horizontal means
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) s += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const lo = Math.max(0, y - r), hi = Math.min(h - 1, y + r);
      out[y * w + x] = s / (hi - lo + 1);
      const add = y + r + 1, sub = y - r;
      if (add < h) s += tmp[add * w + x];
      if (sub >= 0) s -= tmp[sub * w + x];
    }
  }
  return out;
}

/**
 * Refines `mask` (0..255, one byte per pixel) against the colour image `rgba` (w*h*4).
 * Returns a new 0..255 mask the same size.
 */
export function refineMask(
  rgba: Uint8ClampedArray, mask: Uint8ClampedArray, w: number, h: number, opt: RefineOptions = refineOptionsFor(Math.max(w, h)),
): Uint8ClampedArray {
  const s = Math.max(1, Math.floor(opt.sub));
  const lw = Math.ceil(w / s), lh = Math.ceil(h / s), n = lw * lh;
  const r = Math.max(1, Math.round(opt.radius / s));

  // 1. Downsample guide (r, g, b in 0..1) and mask (0..1) by box averaging.
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), P = new Float32Array(n);
  const cnt = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ly = (y / s) | 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = ly * lw + ((x / s) | 0), k = i * 4;
      R[j] += rgba[k];
      G[j] += rgba[k + 1];
      B[j] += rgba[k + 2];
      P[j] += mask[i];
      cnt[j]++;
    }
  }
  for (let j = 0; j < n; j++) {
    const c = cnt[j] * 255;
    R[j] /= c;
    G[j] /= c;
    B[j] /= c;
    P[j] /= c;
  }

  // 2. Local means, (co)variances of the guide, and guide-mask covariances.
  const prod = (a: Float32Array, b: Float32Array) => {
    const o = new Float32Array(n);
    for (let j = 0; j < n; j++) o[j] = a[j] * b[j];
    return o;
  };
  const m = (a: Float32Array) => boxMean(a, lw, lh, r);
  const mR = m(R), mG = m(G), mB = m(B), mP = m(P);
  const mRP = m(prod(R, P)), mGP = m(prod(G, P)), mBP = m(prod(B, P));
  const mRR = m(prod(R, R)), mRG = m(prod(R, G)), mRB = m(prod(R, B));
  const mGG = m(prod(G, G)), mGB = m(prod(G, B)), mBB = m(prod(B, B));

  // 3. Per window: a = (Sigma + eps I)^-1 cov(I, p),  b = mean(p) - a . mean(I)
  const aR = new Float32Array(n), aG = new Float32Array(n), aB = new Float32Array(n), bb = new Float32Array(n);
  const eps = opt.eps;
  for (let j = 0; j < n; j++) {
    const mr = mR[j], mg = mG[j], mb = mB[j], mp = mP[j];
    const cr = mRP[j] - mr * mp, cg = mGP[j] - mg * mp, cb = mBP[j] - mb * mp;
    const srr = mRR[j] - mr * mr + eps, srg = mRG[j] - mr * mg, srb = mRB[j] - mr * mb;
    const sgg = mGG[j] - mg * mg + eps, sgb = mGB[j] - mg * mb, sbb = mBB[j] - mb * mb + eps;
    // inverse of the symmetric 3x3 via cofactors
    const i00 = sgg * sbb - sgb * sgb, i01 = srb * sgb - srg * sbb, i02 = srg * sgb - srb * sgg;
    const i11 = srr * sbb - srb * srb, i12 = srb * srg - srr * sgb, i22 = srr * sgg - srg * srg;
    const det = srr * i00 + srg * i01 + srb * i02;
    const ar = (i00 * cr + i01 * cg + i02 * cb) / det;
    const ag = (i01 * cr + i11 * cg + i12 * cb) / det;
    const ab = (i02 * cr + i12 * cg + i22 * cb) / det;
    aR[j] = ar;
    aG[j] = ag;
    aB[j] = ab;
    bb[j] = mp - ar * mr - ag * mg - ab * mb;
  }

  // 4. Average the coefficients over windows, then evaluate at full resolution with bilinear upsampling.
  const AR = m(aR), AG = m(aG), AB = m(aB), BB = m(bb);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(lh - 1, Math.max(0, (y + 0.5) / s - 0.5));
    const y0 = fy | 0, y1 = Math.min(lh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(lw - 1, Math.max(0, (x + 0.5) / s - 0.5));
      const x0 = fx | 0, x1 = Math.min(lw - 1, x0 + 1), tx = fx - x0;
      const j00 = y0 * lw + x0, j01 = y0 * lw + x1, j10 = y1 * lw + x0, j11 = y1 * lw + x1;
      const w00 = (1 - tx) * (1 - ty), w01 = tx * (1 - ty), w10 = (1 - tx) * ty, w11 = tx * ty;
      const lerp = (a: Float32Array) => a[j00] * w00 + a[j01] * w01 + a[j10] * w10 + a[j11] * w11;
      const k = (y * w + x) * 4;
      const q = (lerp(AR) * rgba[k] + lerp(AG) * rgba[k + 1] + lerp(AB) * rgba[k + 2]) / 255 + lerp(BB);
      out[y * w + x] = q * 255; // Uint8ClampedArray rounds and clamps to 0..255
    }
  }
  return out;
}

/**
 * Live masks flicker frame to frame. Blends the new mask with the previous one (in place into
 * `prev`, which is returned). Movement still follows within a couple of frames at 12 fps.
 */
export function steadyMask(next: Uint8ClampedArray, prev: Uint8ClampedArray | null, keep = 0.35): Uint8ClampedArray {
  if (!prev || prev.length !== next.length) return next.slice();
  const k = Math.round(keep * 256), j = 256 - k;
  for (let i = 0; i < next.length; i++) prev[i] = (next[i] * j + prev[i] * k) >> 8;
  return prev;
}
