import { beforeEach, describe, expect, it } from 'vitest';
import { QUIET_MS, connectionProblem, isServerDown, isSignInRefusal, noteRequest, onConnectionChange, problemText, resetConnection } from '../lib/connection';
import { toastDuration } from '../lib/toast';

beforeEach(resetConnection);

describe('noticing that the server cannot be reached', () => {
  it('says so once when reads start failing', () => {
    expect(noteRequest(null, { announce: true, now: 0 })).toBeNull();
    const said = noteRequest('signin', { announce: true, now: 1000 });
    expect(said).toContain('sign-in');
    expect(said).toContain('saved on this phone');
    // every page asks for several things at once: the rest fail the same way and stay quiet
    expect(noteRequest('signin', { announce: true, now: 1001 })).toBeNull();
    expect(noteRequest('signin', { announce: true, now: 1000 + QUIET_MS * 3 })).toBeNull();
    expect(connectionProblem()).toBe('signin');
  });

  it('leaves a failed action to say so itself', () => {
    expect(noteRequest('network', { announce: false, now: 0 })).toBeNull();
    // the person has just been told by the action, so the reads that follow add nothing
    expect(noteRequest('network', { announce: true, now: 10 })).toBeNull();
  });

  it('says it again after working in between, but not within a couple of minutes', () => {
    expect(noteRequest('network', { announce: true, now: 0 })).toContain('cannot reach the server');
    expect(noteRequest(null, { now: 5_000 })).toBeNull();
    expect(connectionProblem()).toBeNull();
    expect(noteRequest('network', { announce: true, now: 10_000 })).toBeNull(); // flaky signal: not every drop
    expect(noteRequest(null, { now: 20_000 })).toBeNull();
    expect(noteRequest('signin', { announce: true, now: QUIET_MS + 1 })).toContain('sign-in');
  });

  it('knows a refusal from the proxy and words it for the action that failed', () => {
    expect(isSignInRefusal(401)).toBe(true);
    expect(isSignInRefusal(403)).toBe(true);
    expect(isSignInRefusal(400)).toBe(false);
    expect(isSignInRefusal(500)).toBe(false);
    expect(problemText('signin')).toContain('home network');
    expect(problemText('network')).toBe('Cannot reach the server');
  });

  it('says to turn Tailscale on when the app has a Tailscale address that did not answer either', () => {
    expect(problemText('signin', { tailscale: true })).toBe('The phone is away from the home network and Tailscale is not connected. Turn Tailscale on and try again.');
    expect(problemText('network', { tailscale: true })).toBe('Cannot reach the server');
    const said = noteRequest('signin', { announce: true, now: 0, tailscale: true });
    expect(said).toContain('Turn Tailscale on');
    expect(said).toContain('saved on this phone');
  });
});

describe('how long a message stays', () => {
  it('gives an error time to be read, longer for a longer one', () => {
    expect(toastDuration('Saved', 'success', false)).toBe(2200);
    expect(toastDuration('Moved to Box B', 'success', true)).toBe(5000);
    expect(toastDuration('Name is required', 'error', false)).toBe(4000);
    const long = toastDuration(problemText('signin'), 'error', false);
    expect(long).toBeGreaterThan(5000);
    expect(long).toBeLessThanOrEqual(9000);
    expect(toastDuration('x'.repeat(500), 'error', false)).toBe(9000);
  });

  it('tells whoever listens when the server is lost, why, and when it is back', () => {
    const heard: Array<string | null> = [];
    const stop = onConnectionChange((p) => heard.push(p));
    noteRequest(null); // was connected, still is: nothing to tell
    noteRequest('network');
    noteRequest('network'); // every request of a page fails the same way: told once
    noteRequest('signin'); // signal is back, but the phone is away from home
    noteRequest(null);
    noteRequest(null);
    expect(heard).toEqual(['network', 'signin', null]);
    stop();
    noteRequest('network');
    expect(heard).toHaveLength(3);
  });

  it('takes the proxy answering for a server that is not running as no answer', () => {
    expect(isServerDown(502)).toBe(true);
    expect(isServerDown(503)).toBe(true);
    expect(isServerDown(504)).toBe(false); // the server may be at work on it: a long request, not a lost one
    expect(isServerDown(500)).toBe(false);
    expect(isServerDown(404)).toBe(false);
  });
});
