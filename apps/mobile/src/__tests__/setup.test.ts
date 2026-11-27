import { describe, expect, it } from 'vitest';
import { setupFailureText, setupFoundText } from '@/lib/setup';
import { addressKept } from '@/lib/address-kept';

describe('the set-up page', () => {
  it('asks for the key when a proxy refuses and none was given', () => {
    expect(setupFailureText('signin', false)).toContain('enter it below');
    expect(setupFailureText('signin', true)).toContain('Check the access key');
  });
  it('says when nothing answered', () => {
    expect(setupFailureText('network', false)).toContain('No answer');
  });
  it('describes the server that answered', () => {
    expect(setupFoundText({ version: '1.4', items: 1, containers: 62 })).toBe('Connected: version 1.4, 1 item in 62 containers.');
  });
});

describe('addressKept', () => {
  it('is the address of the last sync', () => {
    expect(addressKept({ serverSync: { serverUrl: 'https://a.example/' }, addressInUse: 'https://b.example' })).toBe('https://a.example');
  });
  it('is the address in use when there was no sync', () => {
    expect(addressKept({ serverSync: null, addressInUse: 'https://b.example' })).toBe('https://b.example');
  });
  it('is nothing on a fresh install', () => {
    expect(addressKept({})).toBeNull();
    expect(addressKept({ serverSync: { serverUrl: '' }, addressInUse: null })).toBeNull();
  });
});
