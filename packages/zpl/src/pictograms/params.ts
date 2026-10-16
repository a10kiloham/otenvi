/** Tolerant readers for item params (values may be SI numbers, strings with units, or enums). */

export type Params = Record<string, unknown>;

/** length-ish param in millimetres: numbers are SI metres (canonical) unless > 1 (then assumed mm) */
export function mm(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? (v < 1 ? v * 1000 : v) : null;
  const m = String(v).match(/(\d+(?:\.\d+)?)\s*(mm|cm|m|in|")?/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  switch ((m[2] ?? 'mm').toLowerCase()) { case 'cm': return n * 10; case 'm': return n * 1000; case 'in': case '"': return n * 25.4; default: return n; }
}

export function num(v: unknown): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') { const m = v.match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; }
  return null;
}

export function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).toLowerCase();
}

/** thread designation -> nominal diameter in mm (M3 → 3, #6-32 → 3.5, 1/4-20 → 6.35) */
export function threadDiameter(v: unknown): number | null {
  const s = str(v).replace(/\s+/g, '');
  if (!s) return null;
  let m = s.match(/^m(\d+(?:\.\d+)?)/);
  if (m) return parseFloat(m[1]);
  m = s.match(/^#(\d+)/);
  if (m) return 1.524 + 0.838 * parseInt(m[1], 10);
  m = s.match(/^(\d+)\/(\d+)/);
  if (m) return (parseInt(m[1], 10) / parseInt(m[2], 10)) * 25.4;
  m = s.match(/^(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

export type Head = 'pan' | 'button' | 'cap' | 'csk' | 'hex' | 'grub' | 'thumb' | 'wood' | 'flange' | 'cheese';
export function headOf(params: Params, pictogram: string): Head {
  const h = str(params.head);
  if (h) {
    if (/button|dome|7380/.test(h)) return 'button';
    if (/socket cap|cap|cheese|low head|912/.test(h)) return /cheese/.test(h) ? 'cheese' : 'cap';
    if (/counter|csk|flat/.test(h)) return 'csk';
    if (/hex/.test(h)) return 'hex';
    if (/none|grub|set/.test(h)) return 'grub';
    if (/thumb|knurl/.test(h)) return 'thumb';
    if (/flange/.test(h)) return 'flange';
    if (/pan|truss|wafer|round/.test(h)) return 'pan';
  }
  const t = str(params.screw_type);
  if (/wood|chipboard|deck|self-tap|drywall|masonry|concrete/.test(t)) return 'wood';
  if (/set|grub/.test(t)) return 'grub';
  const suffix = pictogram.replace(/^screw-?/, '');
  switch (suffix) {
    case 'button': return 'button';
    case 'cap': return 'cap';
    case 'csk': return 'csk';
    case 'hex': return 'hex';
    case 'grub': return 'grub';
    case 'thumb': return 'thumb';
    case 'wood': return 'wood';
    default: return 'pan';
  }
}

export type Drive = 'hexsocket' | 'torx' | 'phillips' | 'pozi' | 'slotted' | 'square' | 'hexext' | 'none' | null;
export function driveOf(params: Params, head: Head): Drive {
  const d = str(params.drive);
  if (d) {
    if (/hex ?socket|hex key|allen|socket/.test(d)) return 'hexsocket';
    if (/torx|star|t\d/.test(d)) return 'torx';
    if (/phillips|ph\d|cross/.test(d)) return 'phillips';
    if (/pozi|pz/.test(d)) return 'pozi';
    if (/slot|flat/.test(d)) return 'slotted';
    if (/square|robertson/.test(d)) return 'square';
    if (/hex ?ext|external|hex head/.test(d)) return 'hexext';
    if (/none/.test(d)) return 'none';
    if (/hex/.test(d)) return head === 'hex' ? 'hexext' : 'hexsocket';
  }
  if (head === 'hex') return 'hexext';
  if (head === 'cap' || head === 'button' || head === 'grub') return 'hexsocket';
  if (head === 'thumb') return 'none';
  return null;
}
