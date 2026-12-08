import { describe, expect, it } from 'vitest';
import { STICKERS } from '@together/shared';
import { stickerSrc } from './stickers';

// A duplicated attribute makes the SVG invalid XML, and the browser silently refuses to load it.
describe('sticker SVGs', () => {
  it.each(STICKERS)('%s has no duplicate attributes and balanced tags', (k) => {
    const svg = decodeURIComponent(stickerSrc(k).split(',')[1]);
    for (const tag of svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
      const names = [...tag.matchAll(/\s([a-zA-Z:-]+)="/g)].map((m) => m[1]);
      expect(new Set(names).size, tag).toBe(names.length);
    }
    const opens = (svg.match(/<(g|svg)[\s>]/g) ?? []).length;
    const closes = (svg.match(/<\/(g|svg)>/g) ?? []).length;
    expect(opens).toBe(closes);
  });
});
