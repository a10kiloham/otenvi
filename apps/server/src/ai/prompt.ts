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
