import { describe, expect, it } from 'vitest';
import { containerCode, displayCode, isContainerCode, isShortCode, normaliseShortCode, shortCodeFromUrl } from '../ids.js';

describe('structured container codes', () => {
  it('builds <zone>-<kind letter><NNN>', () => {
    expect(containerCode('US', 'box', 1)).toBe('US-B001');
    expect(containerCode('c5', 'bag', 12)).toBe('C5-B012');
    expect(containerCode(null, 'shelf', 1000)).toBe('X-S1000');
    expect(containerCode('under stairs', 'organiser', 3)).toBe('UNDE-O003');
    expect(containerCode('K', '', 1)).toBe('K-C001');
  });
  it('is recognised, normalised and displayed without a C- prefix', () => {
    expect(isContainerCode('US-B001')).toBe(true);
    expect(isContainerCode('RZJYT')).toBe(false);
    expect(isShortCode('US-B001')).toBe(true);
    expect(normaliseShortCode('us-b001')).toBe('US-B001');
    expect(normaliseShortCode('US B001')).toBe('US-B001');
    expect(normaliseShortCode('C-US-B001')).toBe('US-B001');
    expect(normaliseShortCode('USB001')).toBe('US-B001');
    expect(normaliseShortCode('C-7KD3M')).toBe('7KD3M');
    expect(normaliseShortCode('rzjyt')).toBe('RZJYT');
    expect(displayCode('container', 'US-B001')).toBe('US-B001');
    expect(displayCode('container', 'RZJYT')).toBe('C-RZJYT');
    expect(displayCode('item', 'X79F5')).toBe('I-X79F5');
  });
  it('is extracted from QR URLs', () => {
    expect(shortCodeFromUrl('https://otenvi.example.com/q/US-B001')).toBe('US-B001');
    expect(shortCodeFromUrl('https://otenvi.example.com/q/RZJYT?x=1')).toBe('RZJYT');
    expect(shortCodeFromUrl('https://otenvi.example.com/items/abc')).toBeNull();
  });
});
