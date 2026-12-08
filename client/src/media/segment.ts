import type { ImageSegmenter, ImageSegmenterResult } from '@mediapipe/tasks-vision';

export type Delegate = 'GPU' | 'CPU';
export type Segmenters = { video: ImageSegmenter; image: ImageSegmenter; delegate: Delegate };
const loading = new Map<string, Promise<Segmenters>>();

/**
 * Two segmenters on the same model: VIDEO mode for the live preview (fast, temporally smooth)
 * and IMAGE mode for the full-resolution shots (different size, no timestamp juggling).
 * The runtime and model are served from our own origin (see scripts/fetch-assets.mjs).
 */
export function loadSegmenters(only?: Delegate): Promise<Segmenters> {
  const key = only ?? 'auto';
  let p = loading.get(key);
  if (p) return p;
  p = (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe');
    const res = await fetch('/models/selfie_segmenter.tflite');
    if (!res.ok) throw new Error('segmentation model missing');
    const model = new Uint8Array(await res.arrayBuffer());
    let lastErr: unknown;
    for (const delegate of only ? [only] : (['GPU', 'CPU'] as const)) {
      try {
        const make = (runningMode: 'VIDEO' | 'IMAGE') =>
          ImageSegmenter.createFromOptions(fileset, {
            baseOptions: { modelAssetBuffer: model.slice(), delegate },
            runningMode,
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          });
        const [video, image] = await Promise.all([make('VIDEO'), make('IMAGE')]);
        return { video, image, delegate };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  })();
  loading.set(key, p);
  p.catch(() => loading.delete(key));
  return p;
}

let invert: boolean | null = null;

/**
 * The person-confidence mask as 0..255 bytes (one per pixel). Some model builds report
 * background confidence instead; the frame's top corners are almost always background, so that
 * tells us which way round it is.
 */
export function resultToMask(r: ImageSegmenterResult): Uint8ClampedArray | null {
  const m = r.confidenceMasks?.[r.confidenceMasks.length - 1];
  if (!m) return null;
  const f = m.getAsFloat32Array();
  const w = m.width, h = m.height;
  if (invert === null) {
    let s = 0, n = 0;
    const k = Math.max(1, Math.floor(Math.min(w, h) * 0.08));
    for (let y = 0; y < k; y++)
      for (let x = 0; x < k; x++) {
        s += f[y * w + x] + f[y * w + (w - 1 - x)];
        n += 2;
      }
    const corner = s / n;
    if (corner > 0.8) invert = true;
    else if (corner < 0.2) invert = false;
  }
  const out = new Uint8ClampedArray(w * h);
  if (invert) for (let i = 0; i < out.length; i++) out[i] = (1 - f[i]) * 255;
  else for (let i = 0; i < out.length; i++) out[i] = f[i] * 255;
  return out;
}

// ------------------------------------------------------------------ detailed model, photos only

export type PhotoSegmenter = { seg: ImageSegmenter; delegate: Delegate };
export const PHOTO_MODEL_URL = '/models/selfie_multiclass_256x256.tflite';
let photoLoading: Promise<PhotoSegmenter> | null = null;

/**
 * The multiclass selfie model (background, hair, body skin, face skin, clothes, accessories):
 * a bigger network than the live one, so it finds the person's shape more reliably, but it is a
 * 16 MB download and too slow for live frames. Used for the real photos once it has loaded.
 */
export function loadPhotoSegmenter(): Promise<PhotoSegmenter> {
  photoLoading ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe');
    const res = await fetch(PHOTO_MODEL_URL);
    if (!res.ok) throw new Error('detailed segmentation model missing');
    const model = new Uint8Array(await res.arrayBuffer());
    let lastErr: unknown;
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const seg = await ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: model.slice(), delegate },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
        return { seg, delegate };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  })();
  photoLoading.catch(() => (photoLoading = null));
  return photoLoading;
}

/** Person = everything that isn't class 0 (background), as 0..255 bytes. */
export function multiclassPersonMask(r: ImageSegmenterResult): Uint8ClampedArray | null {
  const bg = r.confidenceMasks?.[0];
  if (!bg) return null;
  const f = bg.getAsFloat32Array();
  const out = new Uint8ClampedArray(f.length);
  for (let i = 0; i < f.length; i++) out[i] = (1 - f[i]) * 255;
  return out;
}
