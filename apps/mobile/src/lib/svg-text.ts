/**
 * The label drawing the server sends is XML, so "&" in a name arrives as "&amp;". react-native-svg's
 * own reader does not turn such entities back into characters and would draw "Nuts &amp; bolts".
 * This does it for the text between tags, before the drawing is handed over. Pure.
 *
 * A "<" cannot be put back: that reader would take it for the start of a tag. It becomes "‹".
 */
const NAMED: Record<string, string> = { amp: '&', gt: '>', quot: '"', apos: "'", lt: '‹', nbsp: '\u00a0' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      const ch = String.fromCodePoint(code);
      return ch === '<' ? '‹' : ch;
    }
    return NAMED[name] ?? whole;
  });
}

/** The drawing with the entities in its text decoded; tags and their attributes are left as they are. */
export function svgForNative(xml: string): string {
  return xml.replace(/>([^<]+)</g, (_whole, text: string) => `>${decodeEntities(text)}<`);
}
