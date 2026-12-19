import { describe, expect, it } from 'vitest';
import { addressName, addressOrder, allAddresses, hostOf, mayResend, serverLine, worstFailure } from '../lib/server-address';

const both = { home: 'https://inventory.example.com/', tailscale: 'https://box.tail.ts.net:4949' };

describe('the two addresses of the server', () => {
  it('lists them home first, tidied, without repeats or blanks', () => {
    expect(allAddresses(both)).toEqual(['https://inventory.example.com', 'https://box.tail.ts.net:4949']);
    expect(allAddresses({ home: 'https://a.example', tailscale: '' })).toEqual(['https://a.example']);
    expect(allAddresses({ home: 'https://a.example', tailscale: 'https://a.example/' })).toEqual(['https://a.example']);
    expect(allAddresses({ home: 'https://a.example' })).toEqual(['https://a.example']);
  });
  it('tries the address in use first, then the other', () => {
    expect(addressOrder(both, null)).toEqual(['https://inventory.example.com', 'https://box.tail.ts.net:4949']);
    expect(addressOrder(both, 'https://box.tail.ts.net:4949')).toEqual(['https://box.tail.ts.net:4949', 'https://inventory.example.com']);
    // an address that is no longer one of the two (it was edited in Settings) is forgotten
    expect(addressOrder(both, 'https://old.example')).toEqual(['https://inventory.example.com', 'https://box.tail.ts.net:4949']);
  });
  it('sends a refused request again whatever it was, but an unanswered one only when it was a read', () => {
    expect(mayResend('signin', 'POST')).toBe(true);
    expect(mayResend('signin', 'DELETE')).toBe(true);
    expect(mayResend('network', undefined)).toBe(true);
    expect(mayResend('network', 'get')).toBe(true);
    expect(mayResend('network', 'POST')).toBe(false);
    expect(mayResend('network', 'PATCH')).toBe(false);
  });
  it('reports a sign-in refusal rather than silence when nothing got through', () => {
    expect(worstFailure(['network', 'signin'])).toBe('signin');
    expect(worstFailure(['network'])).toBe('network');
  });
  it('names an address', () => {
    expect(addressName(both, 'https://inventory.example.com')).toBe('home');
    expect(addressName(both, 'https://box.tail.ts.net:4949/')).toBe('tailscale');
    expect(addressName(both, 'https://other.example')).toBeNull();
    expect(addressName(both, null)).toBeNull();
  });
});

describe('the Server row in Settings', () => {
  it('shows the host only', () => {
    expect(hostOf('https://inventory.example.com/')).toBe('inventory.example.com');
    expect(hostOf('http://192.168.1.5:4949/x/y')).toBe('192.168.1.5:4949');
    expect(hostOf('box.local')).toBe('box.local');
    expect(hostOf(null)).toBe('');
  });
  it('says which address is in use and how the app is connected', () => {
    expect(serverLine(both, 'https://inventory.example.com', false)).toBe('Connected at home · inventory.example.com');
    expect(serverLine(both, 'https://box.tail.ts.net:4949', false)).toBe('Connected by Tailscale · box.tail.ts.net:4949');
    expect(serverLine(both, 'https://box.tail.ts.net:4949', true)).toBe('Not connected · box.tail.ts.net:4949');
    expect(serverLine(both, null, false)).toBe('Connected at home · inventory.example.com'); // none chosen yet: the home one
    expect(serverLine(both, 'https://old.example', true)).toBe('Not connected · inventory.example.com');
    expect(serverLine({ home: '' }, null, true)).toBe('No address set');
  });
});
