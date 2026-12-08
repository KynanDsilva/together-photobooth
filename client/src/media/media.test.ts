import { describe, expect, it } from 'vitest';
import { applyFilter, filterMatrix } from './filters';
import { fadeFrameEdges, maskToAlpha, measureAlpha, placeCutout } from './measure';

/** An RGBA frame with a "person": a round head on top of a wide body reaching the bottom edge. */
function person(w: number, h: number, cx: number, headTop: number, headR: number) {
  const px = new Uint8ClampedArray(w * h * 4);
  const cy = headTop + headR;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inHead = (x - cx) ** 2 + (y - cy) ** 2 <= headR ** 2;
      const inBody = y > cy + headR * 0.8 && Math.abs(x - cx) < headR * 2.2;
      if (inHead || inBody) px[(y * w + x) * 4 + 3] = 255;
    }
  return px;
}

describe('measureAlpha', () => {
  it('finds the head top, width and centre', () => {
    const m = measureAlpha(person(320, 240, 120, 30, 40), 320, 240)!;
    expect(m.top).toBeGreaterThanOrEqual(29);
    expect(m.top).toBeLessThanOrEqual(31);
    expect(m.headCx).toBeCloseTo(120, 0);
    expect(m.headW).toBeGreaterThan(55);
    expect(m.headW).toBeLessThanOrEqual(81);
  });
  it('returns null for an empty frame', () => {
    expect(measureAlpha(new Uint8ClampedArray(64 * 48 * 4), 64, 48)).toBeNull();
  });
  it('works with sampling', () => {
    const a = measureAlpha(person(320, 240, 160, 40, 36), 320, 240, 1)!;
    const b = measureAlpha(person(320, 240, 160, 40, 36), 320, 240, 2)!;
    expect(Math.abs(a.headW - b.headW)).toBeLessThan(6);
  });
});

describe('placeCutout', () => {
  it('makes a near and a far person the same head size and keeps bodies on the cell floor', () => {
    const cellW = 528, cellH = 380;
    // Near laptop camera (big head), and a portrait phone with a smaller, lower head.
    const near = { top: 20, headW: 220, headCx: 640 };
    const far = { top: 400, headW: 150, headCx: 360 };
    const a = placeCutout(1280, 720, near, cellW, cellH, 0);
    const b = placeCutout(720, 1280, far, cellW, cellH, 1);
    const headA = near.headW * (a.dw / 1280), headB = far.headW * (b.dw / 720);
    expect(Math.abs(headA - headB) / headA).toBeLessThan(0.05);
    expect(a.dy + a.dh).toBeGreaterThanOrEqual(cellH - 0.5);
    expect(b.dy + b.dh).toBeGreaterThanOrEqual(cellH - 0.5);
    // left person centred left of the right one
    const cxA = a.dx + (1280 - near.headCx) * (a.dw / 1280);
    const cxB = b.dx + (720 - far.headCx) * (b.dw / 720);
    expect(cxA).toBeLessThan(cxB);
  });
});

describe('filters', () => {
  it('identity ops leave pixels alone', () => {
    const px = new Uint8ClampedArray([10, 120, 250, 255]);
    applyFilter(px, [], 0, 1);
    expect([...px]).toEqual([10, 120, 250, 255]);
  });
  it('grayscale(1) makes channels equal', () => {
    const px = new Uint8ClampedArray([200, 40, 90, 255]);
    applyFilter(px, [['grayscale', 1]], 0, 1);
    expect(Math.abs(px[0] - px[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(px[1] - px[2])).toBeLessThanOrEqual(1);
  });
  it('contrast keeps mid-grey fixed', () => {
    const m = filterMatrix([['contrast', 1.5]]);
    expect(m[0] * 127.5 + m[3]).toBeCloseTo(127.5);
  });
  it('grain is deterministic per seed', () => {
    const a = new Uint8ClampedArray(400).fill(128), b = new Uint8ClampedArray(400).fill(128);
    applyFilter(a, [], 0.3, 42);
    applyFilter(b, [], 0.3, 42);
    expect([...a]).toEqual([...b]);
  });
});

describe('maskToAlpha', () => {
  it('is a monotone ramp from transparent to opaque', () => {
    expect(maskToAlpha(0)).toBe(0);
    expect(maskToAlpha(255)).toBe(255);
    let prev = -1;
    for (let m = 0; m <= 255; m += 5) {
      const a = maskToAlpha(m);
      expect(a).toBeGreaterThanOrEqual(prev);
      prev = a;
    }
  });
});

describe('fadeFrameEdges', () => {
  it('fades left, right and top edges but not the bottom or the middle', () => {
    const w = 100, h = 100;
    const px = new Uint8ClampedArray(w * h * 4).fill(255);
    fadeFrameEdges(px, w, h);
    const a = (x: number, y: number) => px[(y * w + x) * 4 + 3];
    expect(a(0, 50)).toBeLessThan(40);
    expect(a(99, 50)).toBeLessThan(40);
    expect(a(50, 0)).toBeLessThan(40);
    expect(a(50, 99)).toBe(255);
    expect(a(50, 50)).toBe(255);
    expect(px[(50 * w) * 4]).toBe(255); // colour untouched
  });
});
