import { describe, expect, it } from 'vitest';
import { maskToAlpha } from './measure';
import { boxMean, refineMask, refineOptionsFor, steadyMask } from './refine';

/** A noisy scene: a warm-coloured "person" (head + shoulders) on a cool, textured wall. */
function scene(w: number, h: number) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const truth = new Uint8ClampedArray(w * h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 30;
  const cx = w * 0.5, hy = h * 0.38, hr = h * 0.2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inHead = (x - cx) ** 2 + (y - hy) ** 2 < hr ** 2;
      const inBody = y > hy + hr * 0.7 && Math.abs(x - cx) < hr * 2.1 - (h - y) * 0.1;
      const p = inHead || inBody;
      const i = y * w + x;
      truth[i] = p ? 255 : 0;
      const [r, g, b] = p ? [205, 140, 120] : [120, 150, 190 + ((x >> 3) % 2) * 20];
      rgba.set([r + rnd(), g + rnd(), b + rnd(), 255], i * 4);
    }
  return { rgba, truth };
}

/**
 * What the model hands us: the frame seen at 256 px on the long side, slightly soft and `shift`
 * model-pixels off, then stretched back up bilinearly.
 */
function modelMask(truth: Uint8ClampedArray, w: number, h: number, shift = 1.5) {
  const s = Math.max(w, h) / 256, lw = Math.round(w / s), lh = Math.round(h / s);
  const low = new Float32Array(lw * lh);
  for (let y = 0; y < lh; y++)
    for (let x = 0; x < lw; x++) {
      const sx = Math.min(w - 1, Math.round((x + shift + 0.5) * s)), sy = Math.min(h - 1, Math.round((y + 0.5) * s));
      low[y * lw + x] = truth[sy * w + sx] / 255;
    }
  const soft = boxMean(low, lw, lh, 1);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const fx = Math.min(lw - 1, Math.max(0, (x + 0.5) / s - 0.5)), fy = Math.min(lh - 1, Math.max(0, (y + 0.5) / s - 0.5));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(lw - 1, x0 + 1), y1 = Math.min(lh - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      const v = soft[y0 * lw + x0] * (1 - tx) * (1 - ty) + soft[y0 * lw + x1] * tx * (1 - ty) + soft[y1 * lw + x0] * (1 - tx) * ty + soft[y1 * lw + x1] * tx * ty;
      out[y * w + x] = v * 255;
    }
  return out;
}

/** Mean alpha error after the app's own mask → alpha curve (what actually ends up on the strip). */
const err = (mask: Uint8ClampedArray, truth: Uint8ClampedArray) => {
  let s = 0;
  for (let i = 0; i < mask.length; i++) s += Math.abs(maskToAlpha(mask[i]) - truth[i]);
  return s / mask.length;
};

describe('boxMean', () => {
  it('averages over the window and keeps borders unbiased', () => {
    const src = new Float32Array(25).fill(2);
    const out = boxMean(src, 5, 5, 2);
    for (const v of out) expect(v).toBeCloseTo(2);
    const step = Float32Array.from({ length: 9 }, (_, i) => (i % 3 === 2 ? 3 : 0)); // 3x3, right column = 3
    expect(boxMean(step, 3, 3, 1)[4]).toBeCloseTo(1);
  });
});

describe('refineMask', () => {
  it('pulls a blurry, misplaced model mask onto the real edges', () => {
    const w = 320, h = 240;
    const { rgba, truth } = scene(w, h);
    const rough = modelMask(truth, w, h);
    const refined = refineMask(rgba, rough, w, h, refineOptionsFor(Math.max(w, h)));
    const before = err(rough, truth), after = err(refined, truth);
    expect(after).toBeLessThan(before * 0.4);
  });

  it('works at photo size with subsampling and keeps flat areas flat', () => {
    const w = 1280, h = 720;
    const { rgba, truth } = scene(w, h);
    const rough = modelMask(truth, w, h);
    const t0 = performance.now();
    const refined = refineMask(rgba, rough, w, h);
    const ms = performance.now() - t0;
    expect(err(refined, truth)).toBeLessThan(err(rough, truth) * 0.4);
    expect(refined[0]).toBeLessThan(10); // corner: background stays background
    expect(refined[Math.round(h * 0.38) * w + w / 2]).toBeGreaterThan(245); // face centre stays person
    expect(ms).toBeLessThan(1500); // generous for CI; ~100 ms on a laptop
  });

  it('leaves a uniform mask alone', () => {
    const w = 64, h = 48;
    const { rgba } = scene(w, h);
    const all = new Uint8ClampedArray(w * h).fill(255);
    expect(Math.min(...refineMask(rgba, all, w, h))).toBeGreaterThan(250);
  });
});

describe('steadyMask', () => {
  it('blends with the previous frame and restarts on a size change', () => {
    const a = new Uint8ClampedArray([0, 0, 0, 0]);
    const b = new Uint8ClampedArray([255, 255, 255, 255]);
    const s1 = steadyMask(a, null);
    const s2 = steadyMask(b, s1);
    expect(s2[0]).toBeGreaterThan(150);
    expect(s2[0]).toBeLessThan(200);
    expect(steadyMask(new Uint8ClampedArray(9), s2)).toHaveLength(9);
  });
});
