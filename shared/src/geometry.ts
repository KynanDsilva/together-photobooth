import { LAYOUT_INFO, type Layout } from './protocol';

export type Rect = { x: number; y: number; w: number; h: number };
export type StripGeometry = { W: number; H: number; cells: Rect[]; footer: Rect; radius: number };

// Export sizes are print sizes at 300 DPI: the classic strip is 2×6 in, the rest 4×6 in.
export function stripGeometry(layout: Layout): StripGeometry {
  switch (layout) {
    case 'vertical':
      return column(600, 1800, 4, 36, 20, 190, 18);
    case 'duo':
      return column(1200, 1800, 2, 60, 36, 240, 28);
    case 'polaroid':
      return column(1200, 1500, 1, 70, 0, 330, 10);
    case 'grid': {
      const W = 1200, H = 1800, pad = 56, gap = 30, footerH = 240;
      const w = (W - pad * 2 - gap) / 2;
      const h = (H - pad - footerH - gap) / 2;
      const cells: Rect[] = [];
      for (let r = 0; r < 2; r++)
        for (let c = 0; c < 2; c++) cells.push({ x: pad + c * (w + gap), y: pad + r * (h + gap), w, h });
      return { W, H, cells, footer: { x: 0, y: H - footerH, w: W, h: footerH }, radius: 26 };
    }
  }
}

function column(W: number, H: number, n: number, pad: number, gap: number, footerH: number, radius: number): StripGeometry {
  const w = W - pad * 2;
  const h = (H - pad - footerH - gap * (n - 1)) / n;
  const cells = Array.from({ length: n }, (_, i) => ({ x: pad, y: pad + i * (h + gap), w, h }));
  return { W, H, cells, footer: { x: 0, y: H - footerH, w: W, h: footerH }, radius };
}

/** Sanity: the geometry always has exactly as many cells as the layout has slots. */
export const cellCount = (layout: Layout) => LAYOUT_INFO[layout].slots;
