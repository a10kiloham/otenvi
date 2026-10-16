/**
 * Merge NormalizedParts from several suppliers into LookupCards keyed by (MPN, manufacturer).
 */
import type { LookupCard, NormalizedPart } from '@inventory/shared';

const norm = (s: string | null | undefined) => (s ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
/** "Yageo Group" / "YAGEO" / "Yageo Phycomp" → "yageo" */
export function normManufacturer(s: string | null | undefined): string {
  const words = (s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !['inc', 'ltd', 'llc', 'corp', 'corporation', 'co', 'company', 'gmbh', 'group', 'electronics', 'electronic', 'technology', 'technologies', 'semiconductor', 'semiconductors', 'the'].includes(w));
  return words[0] ?? '';
}

export function cardKey(p: NormalizedPart): string {
  const m = norm(p.mpn);
  if (m) return `${m}|${normManufacturer(p.manufacturer)}`;
  return `${p.supplier}:${norm(p.supplierPartNumber)}`;
}

export function mergeParts(parts: NormalizedPart[]): LookupCard[] {
  const groups = new Map<string, NormalizedPart[]>();
  const mpnIndex = new Map<string, string>(); // mpn → first key, so manufacturer-less parts join the right card
  for (const p of parts) {
    let key = cardKey(p);
    const m = norm(p.mpn);
    if (m) {
      const mfr = normManufacturer(p.manufacturer);
      if (!mfr && mpnIndex.has(m)) key = mpnIndex.get(m)!;
      else if (mfr && mpnIndex.has(m) && mpnIndex.get(m)!.endsWith('|')) {
        // earlier card had no manufacturer: adopt it under this key
        const old = mpnIndex.get(m)!; const list = groups.get(old) ?? []; groups.delete(old); groups.set(key, list); mpnIndex.set(m, key);
      } else if (!mpnIndex.has(m)) mpnIndex.set(m, key);
    }
    const list = groups.get(key) ?? [];
    if (!list.some((x) => x.supplier === p.supplier && norm(x.supplierPartNumber) === norm(p.supplierPartNumber))) list.push(p);
    groups.set(key, list);
  }
  const cards: LookupCard[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => b.score - a.score || (b.imageUrl ? 1 : 0) - (a.imageUrl ? 1 : 0));
    const best = list[0];
    const withDesc = list.find((p) => p.description) ?? best;
    cards.push({
      key,
      mpn: list.find((p) => p.mpn)?.mpn ?? null,
      manufacturer: list.find((p) => p.manufacturer)?.manufacturer ?? null,
      description: withDesc.description,
      imageUrl: list.find((p) => p.imageUrl)?.imageUrl ?? null,
      datasheetUrl: list.find((p) => p.datasheetUrl)?.datasheetUrl ?? null,
      parts: list,
      bestScore: best.score,
    });
  }
  cards.sort((a, b) => b.bestScore - a.bestScore || (b.imageUrl ? 1 : 0) - (a.imageUrl ? 1 : 0) || paramCount(b) - paramCount(a) || b.parts.length - a.parts.length);
  return cards;
}

function paramCount(c: LookupCard): number { return Math.max(0, ...c.parts.map((p) => Object.keys(p.parameters).length)); }

/** Union of hints/parameters across a card's parts (for classification). */
export function cardForClassification(card: LookupCard): Pick<NormalizedPart, 'categoryHints' | 'description' | 'parameters' | 'mpn' | 'manufacturer'> {
  const hints: string[] = [];
  const params: Record<string, string> = {};
  for (const p of card.parts) {
    for (const h of p.categoryHints) if (!hints.includes(h)) hints.push(h);
    for (const [k, v] of Object.entries(p.parameters)) if (!(k in params)) params[k] = v;
  }
  return { categoryHints: hints, description: card.description, parameters: params, mpn: card.mpn, manufacturer: card.manufacturer };
}
