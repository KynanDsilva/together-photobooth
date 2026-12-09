import type { DecoItem, DecoOp, StickerKey, TextItem } from '@together/shared';
import { applyDecoPatch } from '@together/shared';
import { FONT_FAMILY, FONT_WEIGHT } from './fonts';
import { loadSticker, stickerImage } from './stickers';

export function applyOp(items: DecoItem[], op: DecoOp): DecoItem[] {
  switch (op.op) {
    case 'add':
      return items.some((d) => d.id === op.item.id) ? items : [...items, op.item];
    case 'update':
      return applyDecoPatch(items, op.id, op.patch);
    case 'remove':
      return items.filter((d) => d.id !== op.id);
    case 'clear':
      return [];
  }
}

export const textFont = (t: Pick<TextItem, 's' | 'font'>, W: number) =>
  `${FONT_WEIGHT[t.font]} ${Math.round(t.s * W)}px ${FONT_FAMILY[t.font]}`;

/**
 * Draws the decoration layer onto its own transparent canvas (so the eraser only rubs out
 * decorations, never the photos). Returns sticker keys that weren't loaded yet.
 */
export function drawDeco(c: CanvasRenderingContext2D, items: DecoItem[], W: number, H: number, clear = true): StickerKey[] {
  const missing: StickerKey[] = [];
  if (clear) c.clearRect(0, 0, W, H);
  for (const it of items) {
    c.save();
    if (it.type === 'stroke') {
      c.globalCompositeOperation = it.erase ? 'destination-out' : 'source-over';
      c.strokeStyle = it.color;
      c.fillStyle = it.color;
      c.lineWidth = it.w * W;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      strokePath(c, it.pts, W, H, it.w * W);
    } else if (it.type === 'sticker') {
      const img = stickerImage(it.k);
      if (!img) missing.push(it.k);
      else {
        const size = it.s * W;
        c.translate(it.x * W, it.y * H);
        c.rotate(it.r);
        c.drawImage(img, -size / 2, -size / 2, size, size);
      }
    } else {
      c.translate(it.x * W, it.y * H);
      c.rotate(it.r);
      c.font = textFont(it, W);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = it.s * W * 0.22;
      c.strokeStyle = isDark(it.color) ? '#ffffff' : '#5b4150';
      c.strokeText(it.text, 0, 0);
      c.fillStyle = it.color;
      c.fillText(it.text, 0, 0);
    }
    c.restore();
  }
  if (missing.length) void Promise.all(missing.map(loadSticker));
  return missing;
}

function strokePath(c: CanvasRenderingContext2D, pts: number[], W: number, H: number, width: number) {
  if (pts.length === 2) {
    c.beginPath();
    c.arc(pts[0] * W, pts[1] * H, width / 2, 0, Math.PI * 2);
    c.fill();
    return;
  }
  c.beginPath();
  c.moveTo(pts[0] * W, pts[1] * H);
  // Midpoint quadratic smoothing: crayon lines come out round, not polygonal.
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = ((pts[i] + pts[i + 2]) / 2) * W, my = ((pts[i + 1] + pts[i + 3]) / 2) * H;
    c.quadraticCurveTo(pts[i] * W, pts[i + 1] * H, mx, my);
  }
  c.lineTo(pts[pts.length - 2] * W, pts[pts.length - 1] * H);
  c.stroke();
}

function isDark(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 150;
}

/** Topmost sticker/text under a point (strip pixels). Strokes are not selectable. */
export function hitTest(c: CanvasRenderingContext2D, items: DecoItem[], px: number, py: number, W: number, H: number) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.type === 'stroke') continue;
    // Undo the item's rotation so the hit box follows it.
    const dx = px - it.x * W, dy = py - it.y * H;
    const cos = Math.cos(-it.r), sin = Math.sin(-it.r);
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    let hw: number, hh: number;
    if (it.type === 'sticker') hw = hh = (it.s * W) / 2;
    else {
      c.save();
      c.font = textFont(it, W);
      hw = c.measureText(it.text).width / 2 + it.s * W * 0.15;
      c.restore();
      hh = it.s * W * 0.65;
    }
    const slop = W * 0.02;
    if (Math.abs(lx) <= hw + slop && Math.abs(ly) <= hh + slop) return it;
  }
  return null;
}
