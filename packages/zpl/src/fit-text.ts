/**
 * Text measurement and fitting for ^A0 (font 0). Widths come from the calibrated table in
 * font-metrics.ts; the printer has no kerning in font 0 so a plain sum is accurate to ~2%.
 */
import { advanceOf } from './font-metrics.js';

/** Advance width in dots of `s` set at height h and width w (w defaults to h). */
export function measureText(s: string, h: number, w: number = h): number {
  let sum = 0;
  for (const ch of s) sum += advanceOf(ch);
  return Math.ceil(Math.round(sum * w * 1000) / 1000);
}

export interface FitResult {
  h: number;
  w: number;
  text: string;
  /** false when the text had to be ellipsised */
  fits: boolean;
  /** measured advance width of `text` at h/w */
  width: number;
}

export interface FitOptions {
  /** smallest w/h ratio allowed before ellipsising (default 0.8; 1 = never condense) */
  minCondense?: number;
  /** step between candidate heights (default 2) */
  step?: number;
  /** ellipsis string (default '...'; font 0 has no … glyph) */
  ellipsis?: string;
}

const even = (n: number) => n - (n % 2);

/**
 * Largest font height in [minH, maxH] whose width fits `boxWidth`; then, failing that, condenses
 * the width down to minCondense*h; then ellipsises at minH. Heights are even numbers so baselines
 * stay on the 2-dot grid designs use.
 */
export function fitText(text: string, boxWidth: number, maxH: number, minH: number, opts: FitOptions = {}): FitResult {
  const s = text.trim();
  const step = opts.step ?? 2;
  const minCondense = opts.minCondense ?? 0.8;
  const ell = opts.ellipsis ?? '...';
  maxH = even(maxH); minH = Math.min(even(minH), maxH);
  if (!s) return { h: maxH, w: maxH, text: '', fits: true, width: 0 };
  for (let h = maxH; h >= minH; h -= step) {
    const wd = measureText(s, h, h);
    if (wd <= boxWidth) return { h, w: h, text: s, fits: true, width: wd };
  }
  if (minCondense < 1) {
    for (let w = minH - step; w >= Math.ceil(minH * minCondense); w -= step) {
      const wd = measureText(s, minH, w);
      if (wd <= boxWidth) return { h: minH, w, text: s, fits: true, width: wd };
    }
  }
  const w = minCondense < 1 ? Math.max(10, even(Math.ceil(minH * minCondense))) : minH;
  const t = truncate(s, boxWidth, minH, w, ell);
  return { h: minH, w, text: t, fits: false, width: measureText(t, minH, w) };
}

/** Shorten `s` with an ellipsis so it fits boxWidth at h/w. */
export function truncate(s: string, boxWidth: number, h: number, w: number = h, ell = '...'): string {
  if (measureText(s, h, w) <= boxWidth) return s;
  const chars = [...s];
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const cand = chars.slice(0, mid).join('').trimEnd() + ell;
    if (measureText(cand, h, w) <= boxWidth) lo = mid; else hi = mid - 1;
  }
  if (lo === 0) return ell;
  return chars.slice(0, lo).join('').trimEnd() + ell;
}

/**
 * Greedy word wrap for ^FB blocks and the SVG renderer. The last allowed line is ellipsised when
 * text remains. Words longer than the line are hard-broken.
 */
export function wrapText(text: string, boxWidth: number, h: number, w: number = h, maxLines = 2, ell = '...'): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  const fitsLine = (s: string) => measureText(s, h, w) <= boxWidth;
  for (let i = 0; i < words.length; i++) {
    let word = words[i];
    const cand = cur ? cur + ' ' + word : word;
    if (fitsLine(cand)) { cur = cand; continue; }
    if (cur) { lines.push(cur); cur = ''; }
    if (lines.length >= maxLines) { cur = word; break; }
    // hard-break long words
    while (!fitsLine(word)) {
      const chars = [...word];
      let n = chars.length - 1;
      while (n > 1 && !fitsLine(chars.slice(0, n).join(''))) n--;
      lines.push(chars.slice(0, n).join(''));
      word = chars.slice(n).join('');
      if (lines.length >= maxLines) break;
    }
    cur = word;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const rest = lines.slice(maxLines - 1).join(' ');
    const kept = lines.slice(0, maxLines - 1);
    kept.push(truncate(rest, boxWidth, h, w, ell));
    return kept;
  }
  return lines;
}
