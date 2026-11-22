import { describe, expect, it } from 'vitest';
import { CHECK_DELAYS_S, MOBILE_LIMIT_MS, checkTimes, keepsChecking, networkKindOf, nextCheckDelay, untilText } from '../lib/reconnect';

const s = (ms: number[]) => ms.map((x) => x / 1000);

describe('looking for the server again after losing it', () => {
  it('waits twice as long each time, up to once every five minutes', () => {
    expect(CHECK_DELAYS_S).toEqual([5, 10, 20, 40, 80, 160, 300]);
    expect(nextCheckDelay(0, 0, 'wifi')).toBe(5_000);
    expect(nextCheckDelay(3, 35_000, 'wifi')).toBe(40_000);
    expect(nextCheckDelay(6, 315_000, 'wifi')).toBe(300_000);
    expect(nextCheckDelay(500, 86_400_000, 'wifi')).toBe(300_000);
  });

  it('on Wi-Fi goes on for as long as the app is open', () => {
    expect(s(checkTimes('wifi', 30 * 60_000))).toEqual([5, 15, 35, 75, 155, 315, 615, 915, 1215, 1515]);
    expect(checkTimes('wifi', 24 * 3_600_000).length).toBeGreaterThan(280);
  });

  it('on a mobile connection stops about five minutes after the connection was lost', () => {
    expect(s(checkTimes('cellular', 24 * 3_600_000))).toEqual([5, 15, 35, 75, 155, 315]);
    expect(nextCheckDelay(5, 155_000, 'cellular')).toBe(160_000);
    expect(nextCheckDelay(6, 315_000, 'cellular')).toBeNull();
    expect(nextCheckDelay(0, MOBILE_LIMIT_MS, 'cellular')).toBeNull();
    expect(nextCheckDelay(0, MOBILE_LIMIT_MS - 1, 'cellular')).toBe(5_000);
  });

  it('is as careful when it cannot tell how the phone is connected, or when it is not connected at all', () => {
    expect(checkTimes('unknown', 24 * 3_600_000)).toEqual(checkTimes('cellular', 24 * 3_600_000));
    expect(checkTimes('none', 24 * 3_600_000)).toEqual(checkTimes('cellular', 24 * 3_600_000));
    expect(keepsChecking('wifi')).toBe(true);
    expect(keepsChecking('cellular')).toBe(false);
    expect(keepsChecking('unknown')).toBe(false);
  });

  it('starts over when the person comes back or asks: the count and the clock begin again', () => {
    // after the stop, a new start is checks 0 at 0 ms
    expect(nextCheckDelay(0, 0, 'cellular')).toBe(5_000);
  });

  it('reads what the phone reports about its network', () => {
    expect(networkKindOf({ type: 'WIFI', isConnected: true })).toBe('wifi');
    expect(networkKindOf({ type: 'ETHERNET' })).toBe('wifi');
    expect(networkKindOf({ type: 'CELLULAR', isConnected: true })).toBe('cellular');
    expect(networkKindOf({ type: 'NONE' })).toBe('none');
    expect(networkKindOf({ type: 'WIFI', isConnected: false })).toBe('none');
    expect(networkKindOf({ type: 'UNKNOWN', isConnected: true })).toBe('unknown');
    expect(networkKindOf({ type: 'VPN' })).toBe('unknown');
    expect(networkKindOf(null)).toBe('unknown');
    expect(networkKindOf({})).toBe('unknown');
  });

  it('says when the next check comes', () => {
    expect(untilText(4_600)).toBe('in 5 s');
    expect(untilText(80_000)).toBe('in 80 s');
    expect(untilText(160_000)).toBe('in 3 min');
    expect(untilText(300_000)).toBe('in 5 min');
    expect(untilText(-200)).toBe('in 1 s');
  });
});
