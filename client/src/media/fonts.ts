import type { DecoFont } from '@together/shared';

export const FONT_FAMILY: Record<DecoFont, string> = {
  cute: '"Jua", "Nunito", sans-serif',
  hand: '"Gaegu", "Nunito", sans-serif',
  clean: '"Nunito", sans-serif',
};
export const FONT_WEIGHT: Record<DecoFont, number> = { cute: 400, hand: 700, clean: 800 };

let ready: Promise<unknown> | null = null;
/** Canvas text silently falls back to a default font if it isn't loaded yet; wait for ours. */
export function fontsReady() {
  ready ??= Promise.all([
    document.fonts.load('40px "Jua"'),
    document.fonts.load('700 40px "Gaegu"'),
    document.fonts.load('800 40px "Nunito"'),
    document.fonts.load('600 40px "Nunito"'),
  ]).catch(() => undefined);
  return ready;
}
