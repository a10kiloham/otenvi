import { describe, expect, it } from 'vitest';
import { BUILTIN_LABEL_SIZES, OFFERED_LABEL_SIZE_IDS, builtinSortOrder, dotsFor, rollSizeId, sameMedia } from '../label-sizes.js';

const dots = (id: string) => { const s = BUILTIN_LABEL_SIZES.find((x) => x.id === id)!; return { width_dots: dotsFor(s.width_in), height_dots: dotsFor(s.height_in) }; };

describe('built-in label sizes', () => {
  it('the offered sizes are the ones not hidden, in picker order', () => {
    const shown = BUILTIN_LABEL_SIZES.filter((s) => !s.hidden).sort((a, b) => builtinSortOrder(a.id) - builtinSortOrder(b.id)).map((s) => s.id);
    expect(shown).toEqual([...OFFERED_LABEL_SIZE_IDS]);
    expect(shown).toEqual(['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_3x3q']);
  });
  it('a size added later takes a place between the others; theirs do not move', () => {
    expect(['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_1x1', 'ls_2x1', 'ls_1x05', 'ls_4x2', 'ls_4x1'].map(builtinSortOrder)).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
    expect(builtinSortOrder('ls_3x3q')).toBe(25);
    expect(new Set(BUILTIN_LABEL_SIZES.map((s) => builtinSortOrder(s.id))).size).toBe(BUILTIN_LABEL_SIZES.length);
    expect(builtinSortOrder('made-by-the-user')).toBe(100);
  });
  it('Quarter 3x3 is the 3x3 roll: same media, and it follows the printer chosen for 3x3', () => {
    expect(sameMedia(dots('ls_3x3q'), dots('ls_3x3'))).toBe(true);
    expect(sameMedia(dots('ls_3x3q'), dots('ls_4x6'))).toBe(false);
    expect(rollSizeId('ls_3x3q')).toBe('ls_3x3');
    expect(rollSizeId('ls_4x6l')).toBe('ls_4x6');
    expect(rollSizeId('ls_3x3')).toBe('ls_3x3');
    expect(rollSizeId('ls_4x2')).toBe('ls_4x2');
    expect(rollSizeId('made-by-the-user')).toBeNull();
  });
});
