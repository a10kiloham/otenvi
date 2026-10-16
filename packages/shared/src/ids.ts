/**
 * Identifier helpers.
 *
 * - Entity ids: 12-char Crockford base32, time-sortable (8 chars of ms since a custom epoch
 *   + 4 random chars).
 * - Short codes: 5 (then 6) chars from the Crockford alphabet without I, L, O, U. These go in
 *   QR codes and on labels, prefixed `I-` / `C-` for display only.
 *
 * Works in Node and React Native (uses `globalThis.crypto.getRandomValues` when present).
 */

export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const EPOCH_MS = Date.UTC(2024, 0, 1);

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const c = (globalThis as any).crypto;
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(out);
  } else {
    for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

function encodeBase32(num: number, len: number): string {
  let s = '';
  let n = num;
  for (let i = 0; i < len; i++) {
    s = CROCKFORD[n % 32] + s;
    n = Math.floor(n / 32);
  }
  return s;
}

/** 12-char time-sortable id. */
export function newId(now: number = Date.now()): string {
  const t = Math.max(0, now - EPOCH_MS);
  const time = encodeBase32(t, 8); // 32^8 ms ≈ 34.8 years
  const r = randomBytes(4);
  let rand = '';
  for (let i = 0; i < 4; i++) rand += CROCKFORD[r[i] % 32];
  return time + rand;
}

/** Random short code of `len` chars (default 5). Caller checks uniqueness. */
export function newShortCode(len = 5): string {
  const r = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CROCKFORD[r[i] % 32];
  return s;
}

/**
 * Normalise something a human typed or a scanner read into a canonical short code:
 * uppercase, strip prefix (`I-`, `C-`), strip spaces/hyphens, map ambiguous letters
 * the Crockford way (I,L → 1; O → 0; U → V).
 */
export function normaliseShortCode(input: string): string {
  let s = input.trim().toUpperCase();
  s = s.replace(/^(I|C)[-: ]/, '');
  s = s.replace(/[\s-]/g, '');
  s = s.replace(/[IL]/g, '1').replace(/O/g, '0').replace(/U/g, 'V');
  return s;
}

export function isShortCode(s: string): boolean {
  return /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5,6}$/.test(s);
}

/** Extract a short code from a QR URL like https://otenvi.example.com/q/7KD3M (any host). */
export function shortCodeFromUrl(text: string): string | null {
  const m = text.trim().match(/\/q\/([0-9A-Za-z]{5,6})\/?(?:[?#].*)?$/);
  if (!m) return null;
  const code = normaliseShortCode(m[1]);
  return isShortCode(code) ? code : null;
}

export function displayCode(kind: 'item' | 'container', code: string): string {
  return (kind === 'item' ? 'I-' : 'C-') + code;
}

export function qrUrl(publicUrl: string, code: string): string {
  return publicUrl.replace(/\/+$/, '') + '/q/' + code;
}
