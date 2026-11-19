/**
 * "Save and New" helpers: when a typed item name ends in a number ("Drill bit 3", "Bag #07",
 * "Slot 12 "), the next entry is pre-filled with the same text and the number incremented, keeping
 * zero padding ("07" → "08"). Anything else yields an empty string.
 */
export function nextInSequence(text: string): string {
  // the number must stand alone (after a space or '#', or be the whole text): "A2" in "cap A2" is a grade, not a counter
  const m = /^(.*?(?:^|\s|#))(\d+)\s*$/.exec(text ?? '');
  if (!m) return '';
  const [, prefix, digits] = m;
  const next = String(Number(digits) + 1).padStart(digits.length, '0');
  return prefix + next;
}

/**
 * The item name for a typed "add manually" line: the text itself. A chosen category is recorded as
 * the item's category; it is no longer added to the name.
 */
export function typedName(text: string): string {
  return (text ?? '').trim();
}

/**
 * A name without the " · Category" tag that earlier versions appended when a category was tapped
 * ("10k 1% 0603 · Resistors" → "10k 1% 0603"). Only a tag that is one of the given category names is
 * removed, so a name the owner really typed with a middle dot stays as it is.
 */
export function withoutCategoryTag(name: string, categoryNames: Iterable<string>): string {
  const n = (name ?? '').trim();
  const i = n.lastIndexOf(' · ');
  if (i <= 0) return n;
  const tag = n.slice(i + 3).trim().toLowerCase();
  for (const c of categoryNames) if (c && c.trim().toLowerCase() === tag) return n.slice(0, i).trim();
  return n;
}
