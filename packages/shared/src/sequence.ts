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
 * The item name for a typed "add manually" line: the text itself, with the chosen category
 * appended ("10k 1% 0603 · Resistors") when the user picked one. Empty text gives an empty name
 * so the auto-composed name applies.
 */
export function typedName(text: string, categoryName?: string | null): string {
  const t = (text ?? '').trim();
  if (!t) return '';
  const c = (categoryName ?? '').trim();
  const tl = t.toLowerCase(), cl = c.toLowerCase();
  if (tl.includes(cl) || tl.includes(cl.replace(/s$/, ''))) return t;
  return `${t} · ${c}`;
}
