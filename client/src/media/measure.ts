// Pure helpers over RGBA pixel data — no DOM, so they are unit-tested in node.

/** Where the person is in a cut-out frame, in that frame's pixels. */
export type MaskMetrics = {
  top: number; // first row with a meaningful amount of person (top of the head)
  headW: number; // typical head width just below the top
  headCx: number; // head centre x
};

const smooth = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/**
 * Mask confidence (0..255) → alpha. The model's soft edge is too wide for a clean cut-out, so the
 * ramp is tightened to the middle of the range; the curve keeps a little feather.
 */
export function maskToAlpha(m: number): number {
  return Math.round(smooth(80, 180, m) * 255);
}

/**
 * Softens the cut-out where the person runs off the camera frame (left, right, top), so a
 * shoulder leaving the picture fades out instead of ending in a hard straight line. The bottom is
 * left alone: placement always pushes it below the cell.
 */
export function fadeFrameEdges(rgba: Uint8ClampedArray, w: number, h: number, frac = 0.045) {
  const fx = Math.max(1, Math.round(w * frac)), fy = Math.max(1, Math.round(h * frac));
  for (let y = 0; y < h; y++) {
    const ky = y < fy ? (y + 0.5) / fy : 1;
    const row = y * w * 4 + 3;
    for (let x = 0; x < w; x++) {
      const kx = x < fx ? (x + 0.5) / fx : x >= w - fx ? (w - x - 0.5) / fx : 1;
      const k = kx < ky ? kx : ky;
      if (k < 1) rgba[row + x * 4] *= k;
    }
  }
}

/**
 * Finds the top of the head and the head's width/centre from the alpha channel.
 * `step` samples every n-th pixel/row (2 is plenty for previews).
 */
export function measureAlpha(rgba: Uint8ClampedArray, w: number, h: number, step = 1): MaskMetrics | null {
  const thr = 128;
  const minRun = Math.max(2, w * 0.03);
  const widths = new Float32Array(h).fill(-1);
  const centres = new Float32Array(h);
  let top = -1;

  const rowAt = (y: number) => {
    let n = 0, sx = 0;
    const base = y * w * 4 + 3;
    for (let x = 0; x < w; x += step) {
      if (rgba[base + x * 4] > thr) {
        n++;
        sx += x;
      }
    }
    widths[y] = n * step;
    centres[y] = n ? sx / n : 0;
  };

  for (let y = 0; y < h; y += step) {
    rowAt(y);
    if (widths[y] >= minRun) {
      top = y;
      break;
    }
  }
  if (top < 0) return null;

  const from = Math.min(h - 1, Math.round(top + h * 0.04));
  const to = Math.min(h - 1, Math.round(top + h * 0.16));
  const ws: number[] = [], cs: number[] = [];
  for (let y = from; y <= to; y += step) {
    if (widths[y] < 0) rowAt(y);
    if (widths[y] >= minRun) {
      ws.push(widths[y]);
      cs.push(centres[y]);
    }
  }
  if (!ws.length) return null;
  return { top, headW: median(ws), headCx: median(cs) };
}

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Exponential smoothing of metrics between live frames so people don't jitter in the booth view. */
export function smoothMetrics(prev: MaskMetrics | null, next: MaskMetrics | null, k = 0.35): MaskMetrics | null {
  if (!next) return prev;
  if (!prev) return next;
  return {
    top: prev.top + (next.top - prev.top) * k,
    headW: prev.headW + (next.headW - prev.headW) * k,
    headCx: prev.headCx + (next.headCx - prev.headCx) * k,
  };
}

export type Placement = { dx: number; dy: number; dw: number; dh: number };

/**
 * Where to draw a cut-out person (mirrored) inside a cell so both people look the same size:
 * heads are scaled to a common width and their tops put on a common line, whatever the camera.
 * The body must still reach the bottom of the cell, so a far-away person is scaled up enough
 * to never float. `side` 0 = left, 1 = right.
 */
export function placeCutout(
  frameW: number, frameH: number, m: MaskMetrics, cellW: number, cellH: number, side: 0 | 1,
): Placement {
  const headTarget = Math.min(cellH * 0.3, cellW * 0.21);
  const topLine = cellH * 0.15;
  let s = headTarget / Math.max(1, m.headW);
  const reach = frameH - m.top; // rows from the head top to the frame bottom
  const sMin = (cellH - topLine) / Math.max(1, reach);
  s = Math.max(s, sMin);
  const dw = frameW * s, dh = frameH * s;
  const cx = cellW * (side === 0 ? 0.31 : 0.69);
  // Mirrored: source x maps to dx + (frameW - x) * s.
  const dx = cx - (frameW - m.headCx) * s;
  const dy = topLine - m.top * s;
  return { dx, dy, dw, dh };
}

/** Cover-fit for a person without a cut-out, shown in a rounded window on their half. */
export function placeWindow(frameW: number, frameH: number, cellW: number, cellH: number, side: 0 | 1) {
  const pad = Math.round(Math.min(cellW, cellH) * 0.05);
  const win = {
    x: side === 0 ? pad : cellW / 2 + pad / 2,
    y: pad,
    w: cellW / 2 - pad * 1.5,
    h: cellH - pad * 2,
  };
  const s = Math.max(win.w / frameW, win.h / frameH);
  const dw = frameW * s, dh = frameH * s;
  return { win, dx: win.x + (win.w - dw) / 2, dy: win.y + (win.h - dh) / 2, dw, dh, pad };
}
