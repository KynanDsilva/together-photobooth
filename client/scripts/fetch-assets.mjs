// Puts the MediaPipe runtime and the selfie-segmentation models into public/, so the app serves
// them itself (no third-party CDN at runtime, and the wasm always matches the installed JS).
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
const require = createRequire(import.meta.url);

const wasmSrc = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm');
const wasmDst = join(pub, 'mediapipe');
mkdirSync(wasmDst, { recursive: true });
// Only the classic (non-module) build is loaded: FilesetResolver.forVisionTasks(base, false).
for (const f of readdirSync(wasmSrc)) if (!f.includes('module')) copyFileSync(join(wasmSrc, f), join(wasmDst, f));

const MODELS = {
  // small and fast: the live picture, and photos until the detailed one has loaded (0.25 MB)
  'selfie_segmenter.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  // bigger and more accurate (hair, skin, clothes as separate classes): photos only (16 MB)
  'selfie_multiclass_256x256.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
};
for (const [file, url] of Object.entries(MODELS)) {
  const dst = join(pub, 'models', file);
  if (existsSync(dst)) continue;
  mkdirSync(dirname(dst), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${file}: HTTP ${res.status}`);
  writeFileSync(dst, Buffer.from(await res.arrayBuffer()));
  console.log(`downloaded ${file}`);
}
