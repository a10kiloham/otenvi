import { describe, expect, it } from 'vitest';
import { parseQuery } from '../query-parser.js';

describe('parseQuery', () => {
  it('parses a resistor query', () => {
    const q = parseQuery('10k 0603 1% x50 resistor');
    expect(q.params.resistance.value).toBe(10000);
    expect(q.packages).toEqual(['0603']);
    expect(q.params.tolerance.value).toBe(1);
    expect(q.quantity).toBe(50);
    expect(q.categoryCodes).toContain('RES');
  });
  it('parses a fastener query', () => {
    const q = parseQuery('M3x10 socket cap A2 x100');
    expect(q.textParams.thread).toBe('M3');
    expect(q.params.length.value).toBeCloseTo(0.01);
    expect(q.categoryCodes).toContain('SCR');
    expect(q.textParams.head).toBe('socket cap'); // the words also say which kind of screw
    expect(q.quantity).toBe(100);
  });
  it('parses imperial thread', () => {
    const q = parseQuery('1/4-20x1 hex bolt');
    expect(q.textParams.thread).toBe('1/4-20');
    expect(q.params.length.value).toBeCloseTo(0.0254);
    expect(q.categoryCodes).toContain('SCR');
    expect(q.textParams.head).toBe('hex');
  });
  it('parses capacitor with split units', () => {
    const q = parseQuery('100n 50 V X7R cap');
    expect(q.params.capacitance.value).toBeCloseTo(100e-9);
    expect(q.params.voltage.value).toBe(50);
    expect(q.text).toContain('X7R');
    expect(q.categoryCodes).toContain('CAP');
  });
  it('detects codes', () => {
    expect(parseQuery('I-7KD3M').codeHints).toEqual(['7KD3M']);
    expect(parseQuery('https://otenvi.example.com/q/7KD3M').codeHints).toEqual(['7KD3M']);
    expect(parseQuery('C14663').codeHints).toEqual(['C14663']);
    expect(parseQuery('123-4567').codeHints).toEqual(['123-4567']);
  });
  it('parses bearing dims', () => {
    const q = parseQuery('608 bearing 8x22x7');
    expect(q.textParams.bearing_size).toBe('8×22×7');
    expect(q.categoryCodes).toContain('BRG');
  });
  it('parses 50 ohm', () => {
    const q = parseQuery('50 ohm');
    expect(q.params.resistance.value).toBe(50);
  });
  it('handles multi-word synonyms', () => {
    expect(parseQuery('heat shrink 6mm black').categoryCodes).toContain('HS');
    expect(parseQuery('socket head cap screw m4').categoryCodes).toContain('SCR');
    expect(parseQuery('socket head cap screw m4').textParams).toMatchObject({ head: 'socket cap', thread: 'M4' });
    expect(parseQuery('set screw m4').textParams.head).toBeUndefined(); // "set screw" means a hex bolt to some and a grub screw to others
    expect(parseQuery('gu10 bulb').categoryCodes).toContain('BULB');
    expect(parseQuery('wago 221').categoryCodes).toContain('TERM');
  });
});
