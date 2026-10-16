/**
 * Tiny dependency-free HTML helpers for scrape mode: JSON-LD extraction, embedded JSON state, and
 * generic attribute-table parsing. Deliberately tolerant; supplier markup changes often.
 */

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&micro;/g, 'µ').replace(/&Omega;/g, 'Ω').replace(/&deg;/g, '°').replace(/&plusmn;/g, '±').replace(/&times;/g, '×');
}

export function stripTags(s: string): string {
  return decodeEntities(s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** All parsed `<script type="application/ld+json">` blocks (flattening @graph arrays). */
export function extractJsonLd(html: string): any[] {
  const out: any[] = [];
  const re = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw) continue;
    try {
      const v = JSON.parse(raw);
      const items = Array.isArray(v) ? v : [v];
      for (const it of items) {
        if (it && Array.isArray(it['@graph'])) out.push(...it['@graph']); else out.push(it);
      }
    } catch { /* ignore malformed blocks */ }
  }
  return out;
}

export function findJsonLdProduct(html: string): any | null {
  for (const it of extractJsonLd(html)) {
    const t = it?.['@type'];
    if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) return it;
  }
  return null;
}

/** `<script id="__NEXT_DATA__" type="application/json">…</script>` */
export function extractNextData(html: string): any | null {
  const m = html.match(/<script[^>]+id\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

/** `window.__X__ = {...};` style embedded state. Returns the first parseable object for the given names. */
export function extractWindowState(html: string, names: string[]): any | null {
  for (const n of names) {
    const re = new RegExp(`window\\.${n.replace(/[$]/g, '\\$')}\\s*=\\s*`, 'g');
    const m = re.exec(html);
    if (!m) continue;
    const start = m.index + m[0].length;
    const json = sliceBalancedJson(html, start);
    if (!json) continue;
    try { return JSON.parse(json); } catch { /* try next */ }
  }
  return null;
}

/** From an index pointing at `{` or `[`, return the balanced JSON text (string-aware). */
export function sliceBalancedJson(s: string, start: number): string | null {
  let i = start;
  while (i < s.length && /\s/.test(s[i])) i++;
  const open = s[i];
  if (open !== '{' && open !== '[') return null;
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open || (c === '{' || c === '[')) depth++;
    else if (c === close || c === '}' || c === ']') { depth--; if (depth === 0) return s.slice(i, j + 1); }
  }
  return null;
}

/**
 * Generic attribute table: `<tr><th|td>name</..><td>value</td></tr>` rows and `<dt>name</dt><dd>value</dd>`
 * pairs. Returns name→value (first wins), skipping empty values.
 */
export function extractAttributeTable(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (k: string, v: string) => {
    const name = stripTags(k); const value = stripTags(v);
    if (name && value && name.length < 80 && value.length < 200 && !(name in out)) out[name] = value;
  };
  const tr = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = tr.exec(html))) {
    const cells = [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]);
    if (cells.length >= 2) add(cells[0], cells[1]);
  }
  const dl = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi;
  while ((m = dl.exec(html))) add(m[1], m[2]);
  return out;
}

/** schema.org `additionalProperty` → name→value */
export function propertyValues(list: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(list)) return out;
  for (const p of list) {
    const n = p?.name; const v = p?.value;
    if (typeof n === 'string' && (typeof v === 'string' || typeof v === 'number') && !(n in out)) out[n] = String(v);
  }
  return out;
}

export function firstString(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) for (const x of v) { const s = firstString(x); if (s) return s; }
  if (v && typeof v === 'object') { const o = v as any; return firstString(o.url ?? o.contentUrl ?? o.name ?? null); }
  return null;
}

export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') { const n = parseFloat(v.replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; }
  return null;
}

export function absoluteUrl(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  try { return new URL(href, base).toString(); } catch { return null; }
}
