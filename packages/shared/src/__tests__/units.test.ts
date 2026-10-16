import { describe, expect, it } from 'vitest';
import { formatSI, parseEngineering, asciiSafe } from '../units.js';

describe('parseEngineering', () => {
  const cases: Array<[string, number, string, string | undefined]> = [
    ['10k', 10000, 'Ω', 'resistance'],
    ['4k7', 4700, 'Ω', 'resistance'],
    ['4.7k', 4700, 'Ω', 'resistance'],
    ['10R', 10, 'Ω', 'resistance'],
    ['0R1', 0.1, 'Ω', 'resistance'],
    ['1M', 1e6, 'Ω', 'resistance'],
    ['100n', 100e-9, 'F', 'capacitance'],
    ['2n2', 2.2e-9, 'F', 'capacitance'],
    ['0.1uF', 0.1e-6, 'F', 'capacitance'],
    ['10µF', 10e-6, 'F', 'capacitance'],
    ['22pF', 22e-12, 'F', 'capacitance'],
    ['1W', 1, 'W', 'power'],
    ['1/4W', 0.25, 'W', 'power'],
    ['0.25W', 0.25, 'W', 'power'],
    ['250mW', 0.25, 'W', 'power'],
    ['5V', 5, 'V', 'voltage'],
    ['3V3', 3.3, 'V', 'voltage'],
    ['16V', 16, 'V', 'voltage'],
    ['1%', 1, '%', 'tolerance'],
    ['10mm', 0.01, 'm', 'length'],
    ['3/4"', 0.01905, 'm', 'length'],
    ['16MHz', 16e6, 'Hz', 'frequency'],
    ['32.768kHz', 32768, 'Hz', 'frequency'],
    ['2A', 2, 'A', 'current'],
    ['500mA', 0.5, 'A', 'current'],
    ['10uH', 10e-6, 'H', 'inductance'],
    ['4.7 kΩ', 4700, 'Ω', 'resistance'],
    ['4.7 kohm', 4700, 'Ω', 'resistance'],
    ['100 ohm', 100, 'Ω', 'resistance'],
  ];
  for (const [input, value, unit, key] of cases) {
    it(`parses ${input}`, () => {
      const r = parseEngineering(input);
      expect(r, input).not.toBeNull();
      expect(r!.value).toBeCloseTo(value, 12);
      expect(r!.unit).toBe(unit);
      if (key) expect(r!.key).toBe(key);
    });
  }
  it('uses the hint key for bare numbers', () => {
    expect(parseEngineering('10', 'length')).toMatchObject({ value: 0.01, unit: 'm' });
    expect(parseEngineering('4700', 'resistance')).toMatchObject({ value: 4700, unit: 'Ω' });
  });
});

describe('formatSI', () => {
  it('formats with prefixes', () => {
    expect(formatSI(10000, 'Ω')).toBe('10 kΩ');
    expect(formatSI(4700, 'Ω')).toBe('4.7 kΩ');
    expect(formatSI(100e-9, 'F')).toBe('100 nF');
    expect(formatSI(10e-6, 'F')).toBe('10 µF');
    expect(formatSI(2.2e-9, 'F')).toBe('2.2 nF');
    expect(formatSI(0.25, 'W')).toBe('250 mW');
    expect(formatSI(1, 'W')).toBe('1 W');
    expect(formatSI(0.01, 'm')).toBe('10 mm');
    expect(formatSI(1.5, 'm')).toBe('1.5 m');
    expect(formatSI(16e6, 'Hz')).toBe('16 MHz');
    expect(formatSI(1, '%')).toBe('1%');
    expect(formatSI(0.1, 'Ω')).toBe('100 mΩ');
  });
  it('ascii-safes glyphs', () => {
    expect(asciiSafe('10 kΩ · 10 µF × 2')).toBe('10 kR . 10 uF x 2');
  });
});
