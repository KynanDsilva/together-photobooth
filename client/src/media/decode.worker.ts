/// <reference lib="webworker" />
// Unpacks my partner's live frames off the main thread: JPEG decode, mask → alpha, head
// measuring and edge fading. On a phone the main thread is busy cutting out my own camera; doing
// this there too made both pictures late. Returns a ready-to-draw bitmap plus the head metrics.
import { fadeFrameEdges, maskToAlpha, measureAlpha } from './measure';

export type DecodeRequest = { id: number; jpeg: ArrayBuffer; cut: boolean; step: number };
export type DecodeReply =
  | { id: number; ok: true; bitmap: ImageBitmap; w: number; h: number; cut: boolean; m: ReturnType<typeof measureAlpha> }
  | { id: number; ok: false };

let work: OffscreenCanvas | null = null;
let out: OffscreenCanvas | null = null;
const sized = (c: OffscreenCanvas | null, w: number, h: number) => {
  if (!c) return new OffscreenCanvas(w, h);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
};

self.onmessage = async (e: MessageEvent<DecodeRequest>) => {
  const { id, jpeg, cut, step } = e.data;
  try {
    const bmp = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
    if (!cut) {
      const reply: DecodeReply = { id, ok: true, bitmap: bmp, w: bmp.width, h: bmp.height, cut: false, m: null };
      (self as unknown as Worker).postMessage(reply, [bmp]);
      return;
    }
    const w = Math.floor(bmp.width / 2), h = bmp.height;
    work = sized(work, w * 2, h);
    const wc = work.getContext('2d', { willReadFrequently: true })!;
    wc.drawImage(bmp, 0, 0);
    bmp.close();
    const col = wc.getImageData(0, 0, w, h);
    const msk = wc.getImageData(w, 0, w, h).data;
    for (let j = 3; j < col.data.length; j += 4) col.data[j] = maskToAlpha(msk[j - 3]);
    const m = measureAlpha(col.data, w, h, step);
    fadeFrameEdges(col.data, w, h);
    out = sized(out, w, h);
    out.getContext('2d')!.putImageData(col, 0, 0);
    const bitmap = out.transferToImageBitmap();
    const reply: DecodeReply = { id, ok: true, bitmap, w, h, cut: true, m };
    (self as unknown as Worker).postMessage(reply, [bitmap]);
  } catch {
    (self as unknown as Worker).postMessage({ id, ok: false } satisfies DecodeReply);
  }
};
