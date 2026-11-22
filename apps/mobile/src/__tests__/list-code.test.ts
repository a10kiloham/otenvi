import { describe, expect, it } from 'vitest';
import { kindHasLabel, listCode } from '../lib/list-code';

const kinds = [{ id: 'box', has_label: 1 }, { id: 'room', has_label: 0 }, { id: 'garage', has_label: false }, { id: 'tray' }];

describe('the code in front of a container in a list', () => {
  it('is the code on its label', () => {
    expect(listCode({ short_code: 'US-B001', kind: 'box' }, kinds)).toBe('US-B001');
    // an old random code is shown the way it is printed
    expect(listCode({ short_code: 'K7M2Q', kind: 'box' }, kinds)).toBe('C-K7M2Q');
  });
  it('is left out for a place, which has no label', () => {
    expect(listCode({ short_code: 'K-R001', kind: 'room' }, kinds)).toBeNull();
    expect(listCode({ short_code: 'X-G001', kind: 'garage' }, kinds)).toBeNull();
  });
  it('goes by the usual places until the kinds have loaded', () => {
    expect(kindHasLabel('room')).toBe(false);
    expect(kindHasLabel('building', null)).toBe(false);
    expect(kindHasLabel('box')).toBe(true);
    expect(kindHasLabel('tray', kinds)).toBe(true); // a kind that does not say counts as a container
    expect(listCode({ short_code: 'US-B001', kind: 'box' })).toBe('US-B001');
  });
  it('shows nothing when there is no code', () => {
    expect(listCode({ short_code: '', kind: 'box' }, kinds)).toBeNull();
    expect(listCode({ kind: 'box' }, kinds)).toBeNull();
  });
});
