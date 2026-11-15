/**
 * Prompts shared by both providers. Output is strict JSON; the caller parses robustly.
 */
import type { Category, NormalizedPart } from '@inventory/shared';

export interface CategoryLine { code: string; path: string; params: string[] }

export function categoryLines(cats: Category[]): CategoryLine[] {
  return cats.map((c) => ({ code: c.code, path: c.path, params: (c.param_schema ?? []).map((p) => p.key) }));
}

function renderCategories(lines: CategoryLine[]): string {
  return lines.map((l) => `${l.code}\t${l.path}${l.params.length ? `\t[${l.params.join(', ')}]` : ''}`).join('\n');
}

export const IDENTIFY_SCHEMA = `{
  "candidates": [
    {
      "name": "short human name, e.g. 'Resistor 10 kΩ 0603 1%' or 'Socket head cap screw M3×10 A2'",
      "category_path_guess": "one of the category PATH strings listed (copy it exactly)",
      "params_guess": { "<param key from that category's list, or a sensible snake_case key>": "value with unit, e.g. '10 kΩ', '0603', 'M3', '10 mm'" },
      "manufacturer_guess": "string or null",
      "mpn_guess": "manufacturer part number read from the item/label, or null",
      "confidence": 0.0,
      "search_terms": ["2-4 strings a supplier search would understand, most specific first"],
      "notes": "what you read on the part, alternatives considered, anything the user should verify"
    }
  ]
}`;

export function identifySystemPrompt(cats: CategoryLine[]): string {
  return `You identify workshop stock from photographs for an inventory app: electronic components (SMD and through-hole), fasteners, mechanical parts, tools, consumables, 3D-printing supplies, plumbing fittings and general hardware.

Read every printed marking you can see: SMD codes (e.g. "103" = 10 kΩ, "104" = 100 nF, "1R0"), IC part numbers and date codes, reel/bag labels (manufacturer part numbers, supplier part numbers, quantities), thread sizes and lengths ("M3x10", "1/4-20"), head/drive styles, DIN/ISO numbers, package names ("0603", "SOT-23", "TO-220", "DIP-8"), wire gauges, values and tolerances. Prefer a concrete identification (a specific value, size or part number) over a generic one; when a marking is ambiguous, offer the plausible readings as separate candidates with lower confidence. Use metric for fasteners unless the item is clearly imperial. Use µ, Ω and × symbols in values.

Categories available (CODE<TAB>PATH<TAB>[param keys]). category_path_guess MUST be one of these PATH strings, chosen as specifically as possible:
${renderCategories(cats)}

Respond with ONLY a JSON object matching this schema — no prose, no markdown fences, at most 5 candidates, best first:
${IDENTIFY_SCHEMA}`;
}

export function identifyUserText(hint?: string | null): string {
  const h = hint?.trim();
  return h ? `Identify the item in this photo. Extra context from the user: "${h}". Return the JSON only.` : 'Identify the item in this photo. Return the JSON only.';
}

export function classifySystemPrompt(cats: CategoryLine[]): string {
  return `You classify supplier product records into a workshop inventory taxonomy and extract parameters.

Categories (CODE<TAB>PATH<TAB>[param keys]). Choose the most specific CODE that fits:
${renderCategories(cats)}

Rules: use the category's param keys where they apply (values as strings with units, e.g. "10 kΩ", "50 V", "M3", "10 mm"); add other clearly useful attributes with snake_case keys; "package" is the physical package/footprint (e.g. "0603", "SOT-23", "TO-220") or null. confidence is 0..1 for the category choice.

Respond with ONLY this JSON object, no prose or fences:
{"categoryCode": "CODE or null", "params": {"key": "value"}, "package": "string or null", "confidence": 0.0}`;
}

export function classifyUserText(part: Pick<NormalizedPart, 'description' | 'categoryHints' | 'parameters' | 'mpn' | 'manufacturer'>): string {
  const lines = [
    `Description: ${part.description || '(none)'}`,
    part.manufacturer ? `Manufacturer: ${part.manufacturer}` : null,
    part.mpn ? `MPN: ${part.mpn}` : null,
    part.categoryHints?.length ? `Supplier categories: ${part.categoryHints.join(' > ')}` : null,
    Object.keys(part.parameters ?? {}).length ? `Attributes:\n${Object.entries(part.parameters).slice(0, 40).map(([k, v]) => `  ${k}: ${v}`).join('\n')}` : null,
  ].filter(Boolean);
  return lines.join('\n');
}

/* ---------- everything in a container photo ---------- */

export const DETECT_SCHEMA = `{
  "items": [
    {
      "name": "short human name as it would be written on a parts list, e.g. 'Cordless drill', 'Zip ties 200 mm black', 'M4 washers'",
      "category_path_guess": "one of the category PATH strings listed (copy it exactly), or null when nothing fits",
      "params_guess": { "<param key>": "value with unit" },
      "manufacturer_guess": "string or null",
      "mpn_guess": "part/model number read from the item, or null",
      "quantity": 1,
      "confidence": 0.0,
      "notes": "what you saw; say when the name is a best guess"
    }
  ]
}`;

export function detectSystemPrompt(cats: CategoryLine[]): string {
  return `You list the contents of a storage container (box, crate, drawer, shelf, bag) from one photograph, for a workshop inventory app. Stock ranges over tools, fasteners, electronic components, cables, mechanical parts, consumables, 3D-printing supplies, plumbing and electrical fittings and general household hardware.

List every distinct kind of thing you can see as one entry: identical or near-identical pieces (a pile of the same screws, six of the same connector) are ONE entry with a quantity, not one entry each. Read printed markings, labels and part numbers where legible and use them. When you cannot tell exactly what something is, still list it: name it by its general type ("Unidentified black plastic bracket", "Assorted cable ties", "Power adapter 12 V") or by its category, and lower the confidence. Never leave out a visible item because it is uncertain, and never invent items that are not visible. Ignore the container itself, the surface it sits on, hands and background. quantity is your best count (1 when unsure; estimate piles, e.g. 50).

Categories available (CODE<TAB>PATH<TAB>[param keys]). category_path_guess MUST be one of these PATH strings, as specific as the photo supports; fall back to a broader parent path when unsure:
${renderCategories(cats)}

Respond with ONLY a JSON object matching this schema, no prose, no markdown fences, at most 40 items, most prominent first:
${DETECT_SCHEMA}`;
}

export function detectUserText(opts: { containerName?: string | null; existing?: string[]; hint?: string | null }): string {
  const lines = ['List everything in this photo of a storage container.'];
  if (opts.containerName) lines.push(`The container is called "${opts.containerName}".`);
  if (opts.hint?.trim()) lines.push(`Extra context from the user: "${opts.hint.trim()}".`);
  if (opts.existing?.length) lines.push(`These items are already recorded for this container; do NOT list them again, only things not yet on this list:\n${opts.existing.slice(0, 150).map((n) => `- ${n}`).join('\n')}`);
  lines.push('Return the JSON only.');
  return lines.join('\n');
}

/* ---------- name suggestion from all photos of one item ---------- */

export function suggestNameSystemPrompt(cats: CategoryLine[]): string {
  return `You name one stock item for a workshop inventory app from one or more photographs of that same item (different angles, labels, packaging). Combine what all the photos show: printed markings, part numbers, values, sizes, brand, type.

Propose the name a person would write on a parts list: specific, short (at most about 8 words), most important word first, with the distinguishing value or size ("Cordless drill Makita DHP485", "Resistor 10 kΩ 0603 1%", "Hose clamp 20–32 mm"). Do not include quantities, locations or the word "photo". If the current name is already as good as or better than what the photos support, return it unchanged. If the photos do not show enough to name the item, set suggested_name to null.

Categories available (CODE<TAB>PATH<TAB>[param keys]); category_path_guess is one of these PATH strings or null:
${renderCategories(cats)}

Respond with ONLY this JSON object, no prose or fences:
{"suggested_name": "string or null", "reason": "one sentence on what in the photos supports it", "confidence": 0.0, "category_path_guess": "PATH or null"}`;
}

export function suggestNameUserText(item: { name: string; category_path?: string | null; manufacturer?: string | null; mpn?: string | null; notes?: string | null }, photoCount: number): string {
  return [
    `These ${photoCount} photo${photoCount === 1 ? ' shows' : 's show'} one item.`,
    `Current name: "${item.name}"`,
    item.category_path ? `Current category: ${item.category_path}` : null,
    item.manufacturer ? `Manufacturer on record: ${item.manufacturer}` : null,
    item.mpn ? `Part number on record: ${item.mpn}` : null,
    item.notes ? `Notes: ${item.notes.slice(0, 300)}` : null,
    'Return the JSON only.',
  ].filter(Boolean).join('\n');
}
