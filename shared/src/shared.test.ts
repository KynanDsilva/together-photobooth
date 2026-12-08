import { describe, expect, it } from 'vitest';
import {
  LAYOUTS, cellCount, cleanDecoItem, cleanName, fireAt, isRoomCode, makeRoomCode, pickPrompts, stripGeometry,
  countdownStart, type ShotPlan,
} from './index';

describe('geometry', () => {
  it.each(LAYOUTS)('%s has one cell per slot, inside the strip, above the footer', (layout) => {
    const g = stripGeometry(layout);
    expect(g.cells).toHaveLength(cellCount(layout));
    for (const c of g.cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(g.W);
      expect(c.y + c.h).toBeLessThanOrEqual(g.footer.y);
      expect(c.w).toBeGreaterThan(100);
      expect(c.h).toBeGreaterThan(100);
    }
  });
});

describe('timing', () => {
  it('spaces shots by delay + gap', () => {
    const p: ShotPlan = { run: 1, t0: 1000, delay: 3, gap: 2000, shots: 3, prompts: [], take: 1 };
    expect(countdownStart(p, 0)).toBe(1000);
    expect(fireAt(p, 0)).toBe(4000);
    expect(countdownStart(p, 1)).toBe(6000);
    expect(fireAt(p, 2)).toBe(14000);
  });
});

describe('validation', () => {
  it('room codes', () => {
    const c = makeRoomCode();
    expect(isRoomCode(c)).toBe(true);
    expect(isRoomCode('ABC0EF')).toBe(false);
    expect(isRoomCode('abcdef')).toBe(false);
  });
  it('names', () => {
    expect(cleanName('  Ana \n  Lee ')).toBe('Ana Lee');
    expect([...cleanName('🐰'.repeat(30))]).toHaveLength(16);
    expect(cleanName(42)).toBe('');
  });
  it('deco items', () => {
    expect(cleanDecoItem({ id: 'a', type: 'text', text: 'hi', x: 0.5, y: 0.5, s: 0.1, r: 0, font: 'cute', color: '#ffffff' }))
      .toMatchObject({ text: 'hi' });
    expect(cleanDecoItem({ id: 'a', type: 'text', text: '  ', x: 0.5, y: 0.5, s: 0.1, r: 0, font: 'cute', color: '#ffffff' }))
      .toBeNull();
    expect(cleanDecoItem({ id: 'a', type: 'stroke', color: '#000000', w: 0.01, erase: false, pts: [0, 0, 1] })).toBeNull();
    expect(cleanDecoItem({ id: 'a', type: 'stroke', color: '#000000', w: 0.01, erase: false, pts: [0, 0, 1, 1] }))
      .toMatchObject({ pts: [0, 0, 1, 1] });
  });
  it('prompts are distinct', () => {
    const p = pickPrompts(6);
    expect(new Set(p).size).toBe(6);
  });
});
