import { FILTERS, type FilterKey, type ThemeKey } from '@together/shared';
import { applyFilter } from './filters';
import { ctx2d, makeCanvas, type PersonLayer } from './frames';
import { placeCutout, placeWindow, type MaskMetrics } from './measure';
import { hashString, mulberry32 } from './random';
import { THEME_DEFS } from './themes';

export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

/** The shared place behind both people. Seeded so both devices paint the same hearts/clouds. */
export function paintCellBackground(c: CanvasRenderingContext2D, theme: ThemeKey, w: number, h: number, slot: number) {
  THEME_DEFS[theme].paintCell(c, w, h, mulberry32(hashString(`${theme}:${slot}`)));
}

/**
 * Draws one person into a cell: cut out and size-matched when we have a mask, otherwise in a
 * rounded window on their half. `metrics` overrides the layer's own (smoothed live values).
 */
export function drawPerson(
  c: CanvasRenderingContext2D, layer: PersonLayer, cellW: number, cellH: number, side: 0 | 1,
  opts: { metrics?: MaskMetrics | null; shadow?: boolean } = {},
) {
  if (layer.cut) {
    const m = opts.metrics ?? layer.m;
    if (!m) return; // nobody in frame
    const p = placeCutout(layer.w, layer.h, m, cellW, cellH, side);
    c.save();
    if (opts.shadow) {
      c.shadowColor = 'rgba(70,35,55,0.22)';
      c.shadowBlur = cellH * 0.025;
      c.shadowOffsetY = cellH * 0.008;
    }
    c.translate(p.dx + p.dw, p.dy);
    c.scale(-1, 1);
    c.drawImage(layer.canvas, 0, 0, p.dw, p.dh);
    c.restore();
    return;
  }
  const p = placeWindow(layer.w, layer.h, cellW, cellH, side);
  const r = p.pad * 1.2, b = Math.max(3, p.pad * 0.28);
  c.save();
  c.fillStyle = '#fff';
  roundRect(c, p.win.x - b, p.win.y - b, p.win.w + b * 2, p.win.h + b * 2, r + b);
  c.fill();
  roundRect(c, p.win.x, p.win.y, p.win.w, p.win.h, r);
  c.clip();
  c.translate(p.dx + p.dw, p.dy);
  c.scale(-1, 1);
  c.drawImage(layer.canvas, 0, 0, p.dw, p.dh);
  c.restore();
}

export type CellPeople = [PersonLayer | null, PersonLayer | null];

/** A finished cell: background, both people, filter + grain. */
export function renderCell(
  theme: ThemeKey, filter: FilterKey, people: CellPeople, w: number, h: number, slot: number, seed: number,
): HTMLCanvasElement {
  const out = makeCanvas(w, h);
  const c = ctx2d(out, true);
  paintCellBackground(c, theme, out.width, out.height, slot);
  people.forEach((layer, side) => layer && drawPerson(c, layer, out.width, out.height, side as 0 | 1, { shadow: true }));
  const f = FILTERS[filter];
  if (f.ops.length || f.grain) {
    const img = c.getImageData(0, 0, out.width, out.height);
    applyFilter(img.data, f.ops, f.grain, seed + slot * 7919);
    c.putImageData(img, 0, 0);
  }
  return out;
}
