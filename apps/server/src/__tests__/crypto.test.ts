import { describe, expect, it } from 'vitest';
import { SecretBox } from '../lib/crypto.js';

describe('SecretBox', () => {
  it('round-trips and detects a changed key', () => {
    const a = new SecretBox('secret-a');
    const b = new SecretBox('secret-b');
    const ct = a.encrypt('sk-ant-12345');
    expect(ct.startsWith('v1:')).toBe(true);
    expect(a.decrypt(ct)).toBe('sk-ant-12345');
    expect(() => b.decrypt(ct)).toThrow();
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });
});
