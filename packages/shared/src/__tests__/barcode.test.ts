import { describe, expect, it } from 'vitest';
import { parseBarcode } from '../barcode.js';

const RS = '\u001e', GS = '\u001d', EOT = '\u0004';

describe('parseBarcode', () => {
  it('parses the Digi-Key documented example', () => {
    const s = `[)>${RS}06${GS}PC1,C3,C5-7${GS}1P860010672008${GS}30P732-8660-1-ND${GS}K${GS}1K86761783${GS}10K104669300${GS}9D1437${GS}1T317510011436695${GS}11K1${GS}4LCN${GS}Q1${GS}11ZPICK${GS}12Z5728615${GS}13Z999999${GS}20Z0000000${RS}${EOT}`;
    const r = parseBarcode(s);
    expect(r.kind).toBe('ecia-2d');
    expect(r.supplier).toBe('digikey');
    expect(r.supplierPN).toBe('732-8660-1-ND');
    expect(r.mpn).toBe('860010672008');
    expect(r.quantity).toBe(1);
    expect(r.salesOrder).toBe('86761783');
    expect(r.invoice).toBe('104669300');
    expect(r.countryOfOrigin).toBe('CN');
    expect(r.query).toBe('732-8660-1-ND');
  });
  it('parses an older Digi-Key label where P is the DK PN', () => {
    const s = `[)>${RS}06${GS}PQ1045-ND${GS}1P364019-01${GS}30PQ1045-ND${GS}Q10${RS}${EOT}`;
    const r = parseBarcode(s);
    expect(r.supplier).toBe('digikey');
    expect(r.supplierPN).toBe('Q1045-ND');
    expect(r.mpn).toBe('364019-01');
    expect(r.quantity).toBe(10);
  });
  it('parses a Mouser label with its > quirk', () => {
    const s = `>[)>${RS}06${GS}K12345678${GS}14K1${GS}1PGRM188R71H104KA93D${GS}Q100${GS}11K67890${GS}4LJP${GS}1VMurata${RS}${EOT}`;
    const r = parseBarcode(s);
    expect(r.supplier).toBe('mouser');
    expect(r.mpn).toBe('GRM188R71H104KA93D');
    expect(r.manufacturer).toBe('Murata');
    expect(r.quantity).toBe(100);
    expect(r.purchaseOrder).toBe('12345678');
    expect(r.query).toBe('GRM188R71H104KA93D');
  });
  it('recognises RS stock numbers, LCSC and our own URLs', () => {
    expect(parseBarcode('1234567')).toMatchObject({ kind: 'rs-stock', supplierPN: '123-4567' });
    expect(parseBarcode('123-4567')).toMatchObject({ kind: 'rs-stock', supplierPN: '123-4567' });
    expect(parseBarcode('C14663')).toMatchObject({ kind: 'lcsc', supplierPN: 'C14663' });
    expect(parseBarcode('https://otenvi.example.com/q/7KD3M')).toMatchObject({ kind: 'inventory-url', shortCode: '7KD3M' });
    expect(parseBarcode('5012345678900')).toMatchObject({ kind: 'ean' });
    expect(parseBarcode('296-1234-1-ND')).toMatchObject({ kind: 'digikey-pn' });
  });
});
