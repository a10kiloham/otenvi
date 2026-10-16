export function parseJson<T>(s: unknown, fallback: T): T {
  if (s === null || s === undefined || s === '') return fallback;
  if (typeof s !== 'string') return s as T;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
export const j = (v: unknown) => JSON.stringify(v ?? null);
