import { FLAG_MASK } from '@together/shared';
import { fadeFrameEdges, maskToAlpha, measureAlpha, type MaskMetrics } from './measure';

/** One person in one frame: their pixels (with alpha when cut out) and where their head is. */
export type PersonLayer = {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  cut: boolean;
  m: MaskMetrics | null;
};

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
export const ctx2d = (c: HTMLCanvasElement, read = false) =>
  c.getContext('2d', read ? { willReadFrequently: true } : undefined)!;

/**
 * JPEG has no alpha and Safari can't encode WebP, so a cut-out frame travels as one JPEG twice as
 * wide: colour on the left, the person mask (greyscale) on the right.
 */
export function pack(frame: HTMLCanvasElement, w: number, h: number, mask: Uint8ClampedArray | null): HTMLCanvasElement {
  const out = makeCanvas(mask ? w * 2 : w, h);
  const c = ctx2d(out);
  c.drawImage(frame, 0, 0, w, h, 0, 0, w, h);
  if (mask) {
    const img = c.createImageData(w, h);
    const d = img.data;
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
      d[j] = d[j + 1] = d[j + 2] = mask[i];
      d[j + 3] = 255;
    }
    c.putImageData(img, w, 0);
  }
  return out;
}

export function encodeJpeg(c: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', quality));
}

/** My own live layer, straight from pixels (no JPEG round-trip). Mutates `frame`. */
export function layerFromPixels(
  frame: ImageData, mask: Uint8ClampedArray | null, target: HTMLCanvasElement | null, step = 2,
): PersonLayer {
  const { width: w, height: h } = frame;
  const out = target && target.width === w && target.height === h ? target : makeCanvas(w, h);
  let m: MaskMetrics | null = null;
  if (mask) {
    for (let i = 0, j = 3; i < mask.length; i++, j += 4) frame.data[j] = maskToAlpha(mask[i]);
    m = measureAlpha(frame.data, w, h, step); // before fading, so the edges don't shift the head
    fadeFrameEdges(frame.data, w, h);
  }
  ctx2d(out).putImageData(frame, 0, 0);
  return { canvas: out, w, h, cut: !!mask, m };
}

/** Someone's frame as received (preview or photo). */
export async function decodeLayer(blob: Blob, flags: number, step = 1): Promise<PersonLayer> {
  const bmp = await createImageBitmap(blob);
  const cut = !!(flags & FLAG_MASK);
  const w = cut ? Math.floor(bmp.width / 2) : bmp.width;
  const h = bmp.height;
  if (!cut) {
    const c = makeCanvas(w, h);
    ctx2d(c).drawImage(bmp, 0, 0);
    bmp.close();
    return { canvas: c, w, h, cut: false, m: null };
  }
  const tmp = makeCanvas(w * 2, h);
  const tc = ctx2d(tmp, true);
  tc.drawImage(bmp, 0, 0);
  bmp.close();
  const col = tc.getImageData(0, 0, w, h);
  const msk = tc.getImageData(w, 0, w, h).data;
  for (let j = 3; j < col.data.length; j += 4) col.data[j] = maskToAlpha(msk[j - 3]);
  const m = measureAlpha(col.data, w, h, step);
  fadeFrameEdges(col.data, w, h);
  const out = makeCanvas(w, h);
  ctx2d(out).putImageData(col, 0, 0);
  return { canvas: out, w, h, cut: true, m };
}
