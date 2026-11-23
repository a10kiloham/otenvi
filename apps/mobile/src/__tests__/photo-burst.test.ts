import { describe, expect, it } from 'vitest';
import { burstLine, readingLine } from '../lib/photo-burst';

describe('the lines of the camera that stays open', () => {
  it('says how many photos were taken and how far the reading is', () => {
    expect(burstLine({ sent: 0, pending: 0, created: 0, unread: 0 })).toContain('Take as many photos');
    expect(burstLine({ sent: 1, pending: 1, created: 0, unread: 0 })).toBe('1 photo taken · 1 being read · 0 items added');
    expect(burstLine({ sent: 5, pending: 2, created: 7, unread: 1 })).toBe('5 photos taken · 2 being read · 7 items added · 1 not read');
    expect(burstLine({ sent: 3, pending: 0, created: 1, unread: 0 })).toBe('3 photos taken · 1 item added');
  });
  it('heads the list of what was added', () => {
    expect(readingLine({ pending: 2, created: 3, photosDone: 1, skipped: 0, cost: 0 }, 'Box')).toBe('Reading 2 photos… 3 items added to Box so far');
    expect(readingLine({ pending: 0, created: 1, photosDone: 2, skipped: 3, cost: 0.0123 }, 'Box')).toBe('1 item added to Box from 2 photos · 3 already there · $0.012');
  });
});
