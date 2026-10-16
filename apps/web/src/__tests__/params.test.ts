import { describe, expect, it } from 'vitest';
import type { ParamDef } from '@inventory/shared';
import { fromParsedValue, normaliseNumberInput, sameValue, showSuggestion } from '../lib/params';

const resistance: ParamDef = { key: 'resistance', label: 'Resistance', type: 'number', unit: 'Ω' };
const length: ParamDef = { key: 'length', label: 'Length', type: 'number', unit: 'm', inputScale: -3 };

describe('normaliseNumberInput', () => {
  it('stores engineering notation as SI numbers with a preview', () => {
    expect(normaliseNumberInput('resistance', '4k7', resistance)).toEqual({ value: 4700, preview: '4.7 kΩ' });
    expect(normaliseNumberInput('resistance', '10000', resistance)).toEqual({ value: 10000, preview: '10 kΩ' });
  });
  it('keeps lengths in millimetres (server convention) and shows mm', () => {
    expect(normaliseNumberInput('length', '10', length)).toEqual({ value: 10, preview: '10 mm' });
    const inch = normaliseNumberInput('length', '1/2"', length);
    expect(inch.value).toBe('1/2"');
    expect(inch.preview).toMatch(/12\.7 mm/);
  });
  it('returns undefined for empty input', () => {
    expect(normaliseNumberInput('resistance', '  ', resistance).value).toBeUndefined();
  });
});

describe('helpers', () => {
  it('converts parsed-query metres to mm for length-like keys only', () => {
    expect(fromParsedValue('length', 0.01, 'm')).toBe(10);
    expect(fromParsedValue('resistance', 10000, 'Ω')).toBe(10000);
  });
  it('compares chip values loosely', () => {
    expect(sameValue('10000', 10000)).toBe(true);
    expect(sameValue('Thick Film', 'thick film')).toBe(true);
    expect(sameValue('0603', '0805')).toBe(false);
  });
  it('renders suggestion chips with units', () => {
    expect(showSuggestion('resistance', '4700', resistance)).toBe('4.7 kΩ');
    expect(showSuggestion('length', '10', length)).toBe('10 mm');
    expect(showSuggestion('tolerance', '1%')).toBe('1%');
  });
});
