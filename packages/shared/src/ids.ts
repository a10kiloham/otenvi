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
 * Structured container codes: `<zone>-<kind letter><NNN>`, e.g. `US-B001` = the first box created
 * under the container whose zone code is `US`. The zone is the nearest ancestor's zone code (the
 * container's own when it has no parent), the letter is the first letter of the kind (box → B,
 * crate → C, shelf → S) and the number counts creation order within that zone + letter. Items keep
 * random 5-char codes; containers created before this scheme keep their old code as an alias.
 */
export const CONTAINER_CODE_RE = /^[0-9A-Z]{1,4}-[A-Z]\d{3,}$/;

export function isContainerCode(s: string): boolean {
  return CONTAINER_CODE_RE.test(s);
}

/** Zone part of a structured code: letters/digits only, at most 4, `X` when nothing usable. */
export function codeZone(zone: string | null | undefined): string {
  return (zone ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 4) || 'X';
}

/** Kind letter of a structured code: first letter of the kind id (`box` → `B`), `C` as a fallback. */
export function codeKindLetter(kind: string | null | undefined): string {
  const m = (kind ?? '').trim().toUpperCase().match(/[A-Z]/);
  return m ? m[0] : 'C';
}

export function containerCode(zone: string | null | undefined, kind: string | null | undefined, seq: number): string {
  return `${codeZone(zone)}-${codeKindLetter(kind)}${String(Math.max(1, Math.floor(seq))).padStart(3, '0')}`;
}

/**
 * Normalise something a human typed or a scanner read into a canonical short code. Structured
 * container codes (`US-B001`, also typed as `us b001` or `C-US-B001`) keep their hyphen and letters;
 * legacy codes are uppercased, stripped of the `I-` / `C-` prefix, spaces and hyphens, and have
 * ambiguous letters mapped the Crockford way (I,L → 1; O → 0; U → V).
 */
export function normaliseShortCode(input: string): string {
  let s = input.trim().toUpperCase();
  const structured = s.replace(/^(I|C)[-: ]/, '').replace(/\s+/g, '-').replace(/-+/g, '-').match(/^([0-9A-Z]{1,4})-?([A-Z]\d{3,})$/);
  if (structured) return `${structured[1]}-${structured[2]}`;
  s = s.replace(/^(I|C)[-: ]/, '');
  s = s.replace(/[\s-]/g, '');
  s = s.replace(/[IL]/g, '1').replace(/O/g, '0').replace(/U/g, 'V');
  return s;
}

export function isShortCode(s: string): boolean {
  return /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5,6}$/.test(s) || isContainerCode(s);
}

/** Extract a short code from a QR URL like https://otenvi.example.com/q/7KD3M or /q/US-B001 (any host). */
export function shortCodeFromUrl(text: string): string | null {
  const m = text.trim().match(/\/q\/([0-9A-Za-z]{5,6}|[0-9A-Za-z]{1,4}-[A-Za-z]\d{3,})\/?(?:[?#].*)?$/);
  if (!m) return null;
  const code = normaliseShortCode(m[1]);
  return isShortCode(code) ? code : null;
}

/** Human form: `I-7KD3M`, `C-7KD3M` for legacy codes; structured container codes are shown as they are. */
export function displayCode(kind: 'item' | 'container', code: string): string {
  if (kind === 'container' && isContainerCode(code)) return code;
  return (kind === 'item' ? 'I-' : 'C-') + code;
}

export function qrUrl(publicUrl: string, code: string): string {
  return publicUrl.replace(/\/+$/, '') + '/q/' + code;
}
