import { describe, expect, it } from 'vitest';
import { nextInSequence, typedName } from '../sequence.js';

describe('nextInSequence', () => {
  it('increments a trailing number and keeps padding', () => {
    expect(nextInSequence('Drill bit 3')).toBe('Drill bit 4');
    expect(nextInSequence('Bag #07')).toBe('Bag #08');
    expect(nextInSequence('Slot 9')).toBe('Slot 10');
    expect(nextInSequence('Slot 12 ')).toBe('Slot 13');
    expect(nextInSequence('42')).toBe('43');
  });
  it('is empty when there is no trailing number', () => {
    expect(nextInSequence('M3x10 socket cap A2')).toBe(''); // A2 is a grade, not a counter
    expect(nextInSequence('Slot12')).toBe('');
    expect(nextInSequence('10k 0603 x50 pcs')).toBe('');
    expect(nextInSequence('')).toBe('');
  });
});

describe('typedName', () => {
  it('keeps the typed text and appends the chosen category', () => {
    expect(typedName('10k 1% 0603', 'Resistors')).toBe('10k 1% 0603 · Resistors');
    expect(typedName('  Resistor kit E24  ', 'Resistors')).toBe('Resistor kit E24');
    expect(typedName('Hinges', null)).toBe('Hinges');
    expect(typedName('', 'Hinges')).toBe('');
  });
  it('does not repeat a category already in the text', () => {
    expect(typedName('M3 nyloc nuts', 'Nuts')).toBe('M3 nyloc nuts');
  });
});
