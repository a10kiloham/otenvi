import { describe, expect, it } from 'vitest';
import { CHECK_GAP_MS, dueForCheck, shouldOffer } from '../lib/app-update';

describe('looking for a newer version of the app', () => {
  it('looks when it never has, and again only after a while', () => {
    expect(dueForCheck(1000, null)).toBe(true);
    expect(dueForCheck(1000 + CHECK_GAP_MS - 1, 1000)).toBe(false);
    expect(dueForCheck(1000 + CHECK_GAP_MS, 1000)).toBe(true);
  });
  it('offers each downloaded version once', () => {
    expect(shouldOffer(false, 'a', null)).toBe(false);
    expect(shouldOffer(true, 'a', null)).toBe(true);
    expect(shouldOffer(true, 'a', 'a')).toBe(false);
    expect(shouldOffer(true, 'b', 'a')).toBe(true);
    expect(shouldOffer(true, undefined, null)).toBe(true);
    expect(shouldOffer(true, undefined, 'pending')).toBe(false);
  });
});
