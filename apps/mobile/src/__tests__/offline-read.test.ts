import { describe, expect, it, vi } from 'vitest';
import { connectionText, copyText, offlineNoteText, readThroughWith } from '../lib/offline-read';

const lost = new Error('no answer');
const refused = new Error('the server said no');
const unreachable = (e: unknown) => e === lost;
const copy = { box: 'from the copy' };

describe('a read while the server may not be reachable', () => {
  it('asks the server when connected', async () => {
    const fetcher = vi.fn(async () => 'from the server');
    const local = vi.fn(() => 'from the copy');
    expect(await readThroughWith({ index: copy, offline: false, unreachable }, fetcher, local)).toBe('from the server');
    expect(local).not.toHaveBeenCalled();
  });

  it('answers from the copy at once when the app knows it is not connected', async () => {
    const fetcher = vi.fn(async () => 'from the server');
    expect(await readThroughWith({ index: copy, offline: true, unreachable }, fetcher, (ix) => ix.box)).toBe('from the copy');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('answers from the copy when the request gets no answer', async () => {
    const fetcher = vi.fn(async () => { throw lost; });
    expect(await readThroughWith({ index: copy, offline: false, unreachable }, fetcher, (ix) => ix.box)).toBe('from the copy');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not hide what the server itself said', async () => {
    const local = vi.fn(() => 'from the copy');
    await expect(readThroughWith({ index: copy, offline: false, unreachable }, async () => { throw refused; }, local)).rejects.toBe(refused);
    expect(local).not.toHaveBeenCalled();
  });

  it('asks the server for what the copy does not hold, even when not connected', async () => {
    const fetcher = vi.fn(async () => 'from the server');
    expect(await readThroughWith({ index: copy, offline: true, unreachable }, fetcher, () => null)).toBe('from the server');
    await expect(readThroughWith({ index: copy, offline: true, unreachable }, async () => { throw lost; }, () => undefined)).rejects.toBe(lost);
  });

  it('fails as before when the phone has no copy yet', async () => {
    const local = vi.fn(() => 'from the copy');
    await expect(readThroughWith<string, typeof copy>({ index: null, offline: true, unreachable }, async () => { throw lost; }, local)).rejects.toBe(lost);
    expect(local).not.toHaveBeenCalled();
  });

  it('keeps an empty answer from the copy (an empty box is an answer)', async () => {
    const fetcher = vi.fn(async () => ['x']);
    expect(await readThroughWith<string[], typeof copy>({ index: copy, offline: true, unreachable }, fetcher, () => [])).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('what the app says while not connected', () => {
  const justNow = new Date().toISOString();
  const earlier = new Date(Date.now() - 12 * 60_000).toISOString();

  it('on a page shown from the copy', () => {
    expect(offlineNoteText(earlier)).toBe('Not connected. Showing what was saved on this phone 12 min ago.');
    expect(offlineNoteText(justNow)).toBe('Not connected. Showing what was saved on this phone just now.');
    expect(offlineNoteText(null)).toBe('Not connected, and nothing is saved on this phone yet.');
  });

  it('in Settings: what is saved', () => {
    expect(copyText({ checkedAt: earlier, items: 611, containers: 87 })).toBe('611 items and 87 containers are saved on this phone (12 min ago).');
    expect(copyText({ checkedAt: justNow, items: 1, containers: 1 })).toBe('1 item and 1 container are saved on this phone (just now).');
    expect(copyText({ checkedAt: null, items: 0, containers: 0 })).toBe('Nothing is saved on this phone yet.');
  });

  it('in Settings: when it looks for the server next', () => {
    const base = { offline: true, checking: false, nextCheckAt: null, stopped: false };
    expect(connectionText({ ...base, offline: false }, 0)).toContain('Connected.');
    expect(connectionText({ ...base, checking: true, nextCheckAt: 5_000 }, 0)).toBe('Not connected. Looking for the server now.');
    expect(connectionText({ ...base, nextCheckAt: 45_000 }, 5_000)).toBe('Not connected. The app looks for the server again in 40 s.');
    expect(connectionText({ ...base, stopped: true }, 0)).toBe('Not connected. The app has stopped looking by itself; it looks again when you come back to it.');
    expect(connectionText(base, 0)).toBe('Not connected.');
  });
});
