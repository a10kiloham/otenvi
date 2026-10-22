/**
 * Static checks on emitted ZPL, independent of the primitive list. Used by tests and by the
 * server before anything is sent to a printer.
 */
import type { Size } from './primitives.js';

export interface LintResult { ok: boolean; errors: string[]; warnings: string[]; labels: number }

export interface LintOptions {
  /** expected ^PW/^LL */
  size?: Size;
  minQrMag?: number;
  minBarModule?: number;
  minDmModule?: number;
}

export function lintZpl(zpl: string, opts: LintOptions = {}): LintResult {
  const errors: string[] = [], warnings: string[] = [];
  if (/\^GF|~DG|~DY|\^IL|\^IM/.test(zpl)) errors.push('bitmap/graphic download commands are forbidden (^GF, ~DG, ~DY, ^IL, ^IM)');
  const formats = zpl.split('^XA').slice(1);
  if (formats.length === 0) errors.push('no ^XA');
  formats.forEach((f, i) => {
    const tag = formats.length > 1 ? `label ${i + 1}: ` : '';
    if (!f.includes('^XZ')) errors.push(`${tag}missing ^XZ`);
    if (!/\^CI28/.test(f)) errors.push(`${tag}missing ^CI28`);
    const pw = f.match(/\^PW(\d+)/), ll = f.match(/\^LL(\d+)/);
    if (!pw) errors.push(`${tag}missing ^PW`);
    if (!ll) errors.push(`${tag}missing ^LL`);
    if (opts.size) {
      if (pw && parseInt(pw[1], 10) !== opts.size.w) errors.push(`${tag}^PW${pw[1]} != ${opts.size.w}`);
      if (ll && parseInt(ll[1], 10) !== opts.size.h) errors.push(`${tag}^LL${ll[1]} != ${opts.size.h}`);
    }
    // every ^FD must be closed by ^FS before the next ^FO/^FD/^XZ
    const re = /\^FD((?:(?!\^FS|\^FD|\^FO|\^XZ)[\s\S])*)(\^FS|\^FD|\^FO|\^XZ|$)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f))) { if (m[2] !== '^FS') errors.push(`${tag}^FD not closed by ^FS near "${m[1].slice(0, 30)}"`); }
    // integer coordinates everywhere
    for (const cmd of f.matchAll(/\^(FO|GB|GC|GE|GD|A0[NRIB]|FB|BY|BQN|BC[NRIB]|BX[NRIB]|PW|LL|LH)([-\d.,A-Za-z]*)/g)) {
      const nums = cmd[2].split(',');
      for (const n of nums) if (/^-?\d*\.\d+$/.test(n) || /^-\d+$/.test(n)) errors.push(`${tag}^${cmd[1]}${cmd[2]} has a non-integer or negative parameter`);
    }
    const minQr = opts.minQrMag ?? 4, minBar = opts.minBarModule ?? 3, minDm = opts.minDmModule ?? 4;
    for (const q of f.matchAll(/\^BQN,2,(\d+)/g)) if (parseInt(q[1], 10) < minQr) errors.push(`${tag}QR magnification ${q[1]} < ${minQr}`);
    // ^BY sets the module for the 1D code that follows it (the ^BY2,3,1 before QR codes only resets the height)
    for (const b of f.matchAll(/\^BY(\d+),[^^]*\^BC/g)) if (parseInt(b[1], 10) < minBar) errors.push(`${tag}bar module ${b[1]} < ${minBar}`);
    for (const d of f.matchAll(/\^BX[NRIB],(\d+)/g)) if (parseInt(d[1], 10) < minDm) errors.push(`${tag}Data Matrix module ${d[1]} < ${minDm}`);
    for (const a of f.matchAll(/\^A0[NRIB],(\d+),(\d+)/g)) if (parseInt(a[1], 10) < 18) errors.push(`${tag}font height ${a[1]} < 18`);
    if (/\^A@/.test(f)) errors.push(`${tag}^A@ downloaded fonts are not used by this engine`);
    if (!/\^PQ\d+/.test(f)) warnings.push(`${tag}no ^PQ`);
    if (!/\^MTT|\^MTD|\^MMT/.test(f)) warnings.push(`${tag}no media type/mode command`);
    if (f.includes('…') || f.includes('–') || f.includes('›') || f.includes('▸')) errors.push(`${tag}contains a glyph font 0 cannot render (… – › ▸)`);
  });
  return { ok: errors.length === 0, errors, warnings, labels: formats.length };
}
