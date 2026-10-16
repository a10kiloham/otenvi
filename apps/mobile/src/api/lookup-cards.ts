/** Pure helpers for streamed lookup cards (no React Native imports, so they are unit-testable). */
import type { LookupCard } from '@inventory/shared';

/** Merge a streamed card into the list (cards may repeat with merged data), best score first. */
export function mergeCard(cards: LookupCard[], card: LookupCard): LookupCard[] {
  const idx = cards.findIndex((c) => c.key === card.key);
  const next = idx >= 0 ? [...cards.slice(0, idx), { ...cards[idx], ...card }, ...cards.slice(idx + 1)] : [...cards, card];
  return next.sort((a, b) => b.bestScore - a.bestScore);
}

/** A single card with a very high score coming from an exact part-number scan → auto-select. */
export function strongSingleMatch(cards: LookupCard[], detectedKind: string | undefined): LookupCard | null {
  if (cards.length !== 1) return null;
  const c = cards[0];
  if (!c || c.bestScore < 0.9) return null;
  if (detectedKind && /pn|part|sku|stock|mpn|ecia|digikey|mouser|rs|lcsc/i.test(detectedKind)) return c;
  return null;
}
