import { describe, expect, it } from 'vitest';
import { parseCsv } from '../pages/ImportPage';
import { toCsv } from '../lib/format';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes and CRLF', () => {
    const rows = parseCsv('name,notes\r\n"Resistor, 10k","says ""hi"""\r\nplain,x\n');
    expect(rows).toEqual([['name', 'notes'], ['Resistor, 10k', 'says "hi"'], ['plain', 'x']]);
  });
  it('round-trips through toCsv', () => {
    const csv = toCsv([{ a: 'x,y', b: 'q"q' }], ['a', 'b']);
    expect(parseCsv(csv)).toEqual([['a', 'b'], ['x,y', 'q"q']]);
  });
});
