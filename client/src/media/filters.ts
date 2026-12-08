import type { FilterOp } from '@together/shared';
import { mulberry32 } from './random';

// Filters are done in pixels, not with ctx.filter: canvas filters are missing on some Safari
// versions, and doing it ourselves means both devices produce the exact same strip.

type M = number[]; // 3×4 affine colour matrix, row-major: [r0 r1 r2 off, g.., b..]
const I: M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function mul(a: M, b: M): M {
  // a ∘ b (apply b, then a)
  const o = new Array(12).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c];
    o[r * 4 + 3] = a[r * 4] * b[3] + a[r * 4 + 1] * b[7] + a[r * 4 + 2] * b[11] + a[r * 4 + 3];
  }
  return o;
}

function opMatrix([name, v]: FilterOp): M {
  switch (name) {
    case 'grayscale': {
      const s = 1 - v;
      return [
        0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s, 0,
        0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s, 0,
        0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s, 0,
      ];
    }
    case 'sepia': {
      const s = 1 - v;
      return [
        0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s, 0,
        0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s, 0,
        0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s, 0,
      ];
    }
    case 'saturate':
      return [
        0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0,
        0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v, 0,
      ];
    case 'hue': {
      const a = (v * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      return [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0,
      ];
    }
    case 'brightness':
      return [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0];
    case 'contrast': {
      const o = 127.5 * (1 - v);
      return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o];
    }
  }
}

export function filterMatrix(ops: FilterOp[]): M {
  return ops.reduce((m, op) => mul(opMatrix(op), m), I);
}

/** In place. `grain` 0..1 adds seeded monochrome noise (same seed → same pixels on every device). */
export function applyFilter(px: Uint8ClampedArray, ops: FilterOp[], grain: number, seed: number) {
  if (!ops.length && !grain) return;
  const m = filterMatrix(ops);
  const rnd = mulberry32(seed);
  const amp = grain * 70;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const n = amp ? (rnd() - 0.5) * amp : 0;
    px[i] = m[0] * r + m[1] * g + m[2] * b + m[3] + n;
    px[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7] + n;
    px[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11] + n;
  }
}
