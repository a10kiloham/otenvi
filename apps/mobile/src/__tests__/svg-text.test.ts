import { describe, expect, it } from 'vitest';
import { decodeEntities, svgForNative } from '../lib/svg-text';

describe('label drawing text', () => {
  it('turns entities in text back into characters', () => {
    expect(decodeEntities('Standoffs &amp; inserts')).toBe('Standoffs & inserts');
    expect(decodeEntities('Workshop &gt; Shelf 1')).toBe('Workshop > Shelf 1');
    expect(decodeEntities('10 k&#937; &#xB5;F &quot;x&quot;')).toBe('10 kΩ µF "x"');
  });
  it('never puts back a character that would start a tag', () => {
    expect(decodeEntities('a &lt; b &#60; c')).toBe('a ‹ b ‹ c');
  });
  it('leaves unknown names alone', () => {
    expect(decodeEntities('AT&T &bogus; &')).toBe('AT&T &bogus; &');
  });
  it('changes only the text between tags', () => {
    const svg = '<svg><text x="1" font-family="a&amp;b">Nuts &amp; bolts</text><rect width="2"/></svg>';
    expect(svgForNative(svg)).toBe('<svg><text x="1" font-family="a&amp;b">Nuts & bolts</text><rect width="2"/></svg>');
  });
});
