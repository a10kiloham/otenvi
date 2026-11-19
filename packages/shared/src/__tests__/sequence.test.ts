import { describe, expect, it } from 'vitest';
import { nextInSequence, typedName, withoutCategoryTag } from '../sequence.js';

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
  it('is the typed text: a chosen category is not added to the name', () => {
    expect(typedName('10k 1% 0603')).toBe('10k 1% 0603');
    expect(typedName('  Resistor kit E24  ')).toBe('Resistor kit E24');
    expect(typedName('')).toBe('');
  });
});

describe('withoutCategoryTag', () => {
  const names = ['Resistors', 'Batteries & chargers', 'Networking'];
  it('removes the category tag older versions added', () => {
    expect(withoutCategoryTag('10k 1% 0603 · Resistors', names)).toBe('10k 1% 0603');
    expect(withoutCategoryTag('Batteries · batteries & chargers', names)).toBe('Batteries');
    expect(withoutCategoryTag('Unifi siren · Networking ', names)).toBe('Unifi siren');
  });
  it('leaves every other name alone', () => {
    expect(withoutCategoryTag('Hinges', names)).toBe('Hinges');
    expect(withoutCategoryTag('Red · blue wire', names)).toBe('Red · blue wire'); // not a category
    expect(withoutCategoryTag(' · Resistors', names)).toBe('· Resistors'); // nothing before the tag
    expect(withoutCategoryTag('A · B · Networking', names)).toBe('A · B');
  });
});
