import { describe, expect, it } from 'vitest';
import { SseParser, parseJsonData } from '../api/sse';
import { mergeCard, strongSingleMatch } from '../api/lookup-cards';
import type { LookupCard } from '@inventory/shared';

describe('SseParser', () => {
  it('parses events split across chunks', () => {
    const p = new SseParser();
    const a = p.feed('event: detected\ndata: {"kind":"digikey-pn","va');
    expect(a).toEqual([]);
    const b = p.feed('lue":"311-10.0KHRCT-ND"}\n\nevent: card\ndata: {"key":"a"}\n\n');
    expect(b).toHaveLength(2);
    expect(b[0].event).toBe('detected');
    expect(parseJsonData(b[0].data)).toEqual({ kind: 'digikey-pn', value: '311-10.0KHRCT-ND' });
    expect(b[1]).toMatchObject({ event: 'card', data: '{"key":"a"}' });
  });
  it('handles CRLF, comments, multi-line data and ids', () => {
    const p = new SseParser();
    const ev = p.feed(': keepalive\r\nid: 7\r\nevent: card\r\ndata: {"a":\r\ndata: 1}\r\n\r\n');
    expect(ev).toEqual([{ event: 'card', data: '{"a":\n1}', id: '7' }]);
  });
  it('defaults the event name to message and flushes on end', () => {
    const p = new SseParser();
    expect(p.feed('data: hello\n')).toEqual([]);
    expect(p.end()).toEqual([{ event: 'message', data: 'hello', id: undefined }]);
  });
});

const card = (key: string, score: number): LookupCard => ({ key, mpn: key, manufacturer: null, description: '', imageUrl: null, datasheetUrl: null, parts: [], bestScore: score });

describe('lookup card merging', () => {
  it('merges repeats by key and keeps best-first order', () => {
    let cards = mergeCard([], card('a', 0.5));
    cards = mergeCard(cards, card('b', 0.9));
    cards = mergeCard(cards, { ...card('a', 0.95), manufacturer: 'Yageo' });
    expect(cards.map((c) => c.key)).toEqual(['a', 'b']);
    expect(cards[0].manufacturer).toBe('Yageo');
  });
  it('auto-selects only a single strong part-number match', () => {
    expect(strongSingleMatch([card('a', 0.95)], 'digikey-pn')).not.toBeNull();
    expect(strongSingleMatch([card('a', 0.95)], 'text')).toBeNull();
    expect(strongSingleMatch([card('a', 0.5)], 'digikey-pn')).toBeNull();
    expect(strongSingleMatch([card('a', 0.95), card('b', 0.9)], 'digikey-pn')).toBeNull();
  });
});
