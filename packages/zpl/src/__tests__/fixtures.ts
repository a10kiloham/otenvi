import type { LabelFields } from '@inventory/shared';
import { emptyFields } from '../index.js';

const base = (o: Partial<LabelFields>): LabelFields => ({ ...emptyFields(o.kind ?? 'item'), printed_date: '2026-10-16', header_text: 'WORKSHOP', owner_initials: 'RK', ...o });

export const FIXTURES: Record<string, LabelFields> = {
  resistor: base({ short_code: 'I-7KD3M', qr_url: 'https://otenvi.example.com/q/7KD3M', name: 'Resistor 10 kΩ 100 mW 1% 0603 thick film', primary_value: '10 kΩ', line2: '100 mW · 1% · 0603', line3: 'thick film', category_code: 'RES', category_name: 'Resistors', package: '0603', qty: '×50', mpn: 'RC0603FR-0710KL', manufacturer: 'Yageo', pictogram: 'resistor', params: { resistance: 10000, power: 0.1, tolerance: '1%', package: '0603' } }),
  screw: base({ short_code: 'I-M3X10', qr_url: 'https://otenvi.example.com/q/M3X10', name: 'Socket head cap screw M3 × 10 mm A2 stainless (DIN 912)', primary_value: 'M3×10', line2: 'A2 stainless', line3: 'hex socket · 2.5 mm', category_code: 'SHC', category_name: 'Socket head cap', qty: '×100', label_style: 'double-rule', pictogram: 'screw-cap', params: { thread: 'M3', length: 0.01, drive: 'hex socket', drive_size: '2.5 mm', material: 'A2 stainless', standard: 'DIN 912' } }),
  capacitor: base({ short_code: 'I-C100N', qr_url: 'https://otenvi.example.com/q/C100N', name: 'Capacitor 100 nF 50 V X7R 0603', primary_value: '100 nF', line2: '50 V · X7R · 0603', line3: '10%', category_code: 'CAP', category_name: 'Capacitors', package: '0603', qty: '×200', mpn: 'CL10B104KB8NNNC', manufacturer: 'Samsung', pictogram: 'capacitor', params: { capacitance: 1e-7, voltage: 50, dielectric: 'X7R', package: '0603' } }),
  longname: base({ short_code: 'I-LONG1', name: 'An extremely long component name that should be truncated gracefully everywhere it appears on the label', primary_value: 'Extremely long primary value text', line2: 'secondary line that is also rather long and detailed indeed', line3: 'third line with yet more detail', category_code: 'OTHER', category_name: 'Other', package: 'TO-220-XL', qty: '2.5 m', mpn: 'VERY-LONG-MANUFACTURER-PART-NUMBER-12345', manufacturer: 'Manufacturer With A Long Name', label_style: 'outline', pictogram: 'nonexistent', params: {} }),
  bare: base({ short_code: 'I-BARE1', name: 'Thing', primary_value: '', qty: '×1', label_style: 'black-corner', pictogram: null, category_code: 'MISC' }),
  weird: base({ short_code: 'I-WEIRD', name: 'Name with ^caret ~tilde _under \\back "quotes" & <angle> … – ›', primary_value: '^FD~_\\', line2: 'x^y', category_code: 'X', qty: '×3' }),
  crate: base({ kind: 'container', short_code: 'C-CR5AB', qr_url: 'https://otenvi.example.com/q/CR5AB', name: 'Crate 5', container_kind: 'crate', zone_code: 'C5', parent_path: 'Workshop > Shelf 1', zone_cells: [{ label: 'shelf', code: 'S1' }, { label: 'crate', code: 'C5' }], contents: [
    { text: 'Bag 1', qty: '38', isChild: true }, { text: 'Bag 2', qty: '21', isChild: true }, { text: 'Bag 3', qty: '9', isChild: true },
    { text: 'Resistors 0603/0805', qty: '12' }, { text: 'Capacitors 0603', qty: '7' }, { text: 'Ferrite beads 0805', qty: '3' }, { text: 'Schottky diodes SOD-123', qty: '2' }, { text: 'LDO regulators SOT-223', qty: '2' }, { text: 'MOSFETs SOT-23', qty: '4' }, { text: 'Tactile switches 6 × 6 mm', qty: '5' }] }),
  shelf: base({ kind: 'container', short_code: 'C-SH1XY', qr_url: 'https://otenvi.example.com/q/SH1XY', name: 'Shelf 1', container_kind: 'shelf', zone_code: 'S1', parent_path: 'Workshop', zone_cells: [{ label: 'shelf', code: 'S1' }], contents: Array.from({ length: 24 }, (_, i) => ({ text: `Category group number ${i + 1} with a description`, qty: String(100 - i), isChild: i < 3 })) }),
  bag: base({ kind: 'container', short_code: 'C-BAG01', qr_url: 'https://otenvi.example.com/q/BAG01', name: 'Bag 1', container_kind: 'bag', parent_path: 'Workshop > Shelf 1 > Crate 5', contents: [{ text: 'Resistors 0603', qty: '38' }] }),
  emptybox: base({ kind: 'container', short_code: 'C-EMPTY', name: 'Empty box with a rather long name for testing', container_kind: 'box', parent_path: 'Workshop > Shelf 2 > Some deep > Nested > Path', contents: [] }),
  nothing: base({ kind: 'container', short_code: 'C-NONE0', name: '', container_kind: '', parent_path: '', contents: [] }),
  // container-label fixtures (distance-reading designs): box with a hint, crate with derived groups,
  // room with child containers, long name without a hint
  hintbox: base({ kind: 'container', short_code: 'C-B12QX', qr_url: 'https://otenvi.example.com/q/B12QX', name: 'SMD passives', container_kind: 'box', zone_code: 'B12', parent_path: 'Workshop > Shelf 1 > Crate 5', contents: [
    { text: 'Resistors & capacitors 0402-1206', qty: '' }, { text: 'Resistors 0603/0805', qty: '12' }, { text: 'Capacitors 0603', qty: '7' }] }),
  groupcrate: base({ kind: 'container', short_code: 'C-CR7PQ', qr_url: 'https://otenvi.example.com/q/CR7PQ', name: 'Crate 7 - power & analogue', container_kind: 'crate', zone_code: 'C7', parent_path: 'Workshop > Shelf 2', contents: [
    { text: 'LDO regulators SOT-223', qty: '14' }, { text: 'MOSFETs SOT-23', qty: '9' }, { text: 'Schottky diodes SOD-123', qty: '6' }, { text: 'Op-amps SOIC-8', qty: '5' }, { text: 'Inductors 1210', qty: '3' }, { text: 'Fuses', qty: '2' }] }),
  room: base({ kind: 'container', short_code: 'C-RM1AZ', qr_url: 'https://otenvi.example.com/q/RM1AZ', name: 'Electronics room', container_kind: 'room', zone_code: 'R1', parent_path: 'Home', contents: [
    { text: 'Shelf 1', qty: '120', isChild: true }, { text: 'Shelf 2', qty: '84', isChild: true }, { text: 'Bench drawers', qty: '40', isChild: true }, { text: 'Cabinet', qty: '31', isChild: true }, { text: 'Rack', qty: '12', isChild: true }] }),
  longbox: base({ kind: 'container', short_code: 'C-LNG77', qr_url: 'https://otenvi.example.com/q/LNG77', name: 'Assorted mechanical hardware, brackets and mounting plates for the CNC enclosure rebuild', container_kind: 'box', parent_path: 'Workshop > Shelf 2 > Some deep > Nested > Path', contents: [
    { text: 'Brackets', qty: '23' }, { text: 'Mounting plates', qty: '11' }, { text: 'T-nuts M5', qty: '8' }, { text: 'Hinges', qty: '4' }] }),
};

export const SIZES: Array<{ name: string; w: number; h: number; variant: string; orientation?: 'portrait' | 'landscape' }> = [
  { name: '1x1', w: 300, h: 300, variant: 'item' }, { name: '2x1', w: 600, h: 300, variant: 'item' }, { name: '1x0.5', w: 300, h: 150, variant: 'compartment' },
  { name: '4x2', w: 1200, h: 600, variant: 'container-small' }, { name: '3x3', w: 900, h: 900, variant: 'container-small' }, { name: '4x6', w: 1200, h: 1800, variant: 'container-large' }, { name: '4x1', w: 1200, h: 300, variant: 'shelf' },
  { name: '4x6 landscape', w: 1200, h: 1800, variant: 'container-large', orientation: 'landscape' },
  { name: 'Quarter 3x3', w: 900, h: 900, variant: 'container-quarter' },
  { name: '2x2 custom', w: 600, h: 600, variant: 'auto' }, { name: '1.5x0.75 custom', w: 450, h: 225, variant: 'auto' }, { name: '4x3 custom', w: 1200, h: 900, variant: 'auto' },
];
