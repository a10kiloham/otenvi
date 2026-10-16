/**
 * Pictogram composer: (pictogram name, params, box) -> primitives made only of ^GB/^GC/^GD/^GE.
 * Degrades gracefully: unknown params are ignored, unknown names fall back to a rounded frame
 * with the category code when the box is big enough for text.
 */
import type { Box, Primitive } from '../primitives.js';
import { Pen, compactBars } from './pen.js';
import type { Params } from './params.js';
import { drawDrive } from './drives.js';
import { driveOf, headOf } from './params.js';
import * as F from './fasteners.js';
import * as E from './electronics.js';
import { measureText } from '../fit-text.js';

export type { Params } from './params.js';

export interface ComposeOptions {
  /** draw white (for use over a black band) */
  rev?: boolean;
  /** fallback text (category code) for unknown pictograms */
  code?: string;
  /** minimum stroke in dots (default 3) */
  minTh?: number;
}

type Drawer = (pen: Pen, params: Params, name: string) => void;

const DRAWERS: Record<string, Drawer> = {
  screw: (p, a, n) => F.drawScrew(p, a, n),
  'screw-pan': (p, a, n) => F.drawScrew(p, a, n),
  'screw-button': (p, a, n) => F.drawScrew(p, a, n),
  'screw-cap': (p, a, n) => F.drawScrew(p, a, n),
  'screw-csk': (p, a, n) => F.drawScrew(p, a, n),
  'screw-hex': (p, a, n) => F.drawScrew(p, a, n),
  'screw-grub': (p, a, n) => F.drawScrew(p, a, n),
  'screw-thumb': (p, a, n) => F.drawScrew(p, a, n),
  'screw-wood': (p, a, n) => F.drawScrew(p, a, n),
  bolt: (p, a) => F.drawScrew(p, a, 'screw-hex'),
  'screw-profile': (p, a, n) => F.drawScrewProfile(p, a, n),
  drive: (p, a) => drawDrive(p, driveOf(a, headOf(a, 'screw')) ?? 'none', { hexHead: headOf(a, 'screw') === 'hex' }),
  nut: F.drawNut,
  washer: F.drawWasher,
  insert: F.drawInsert,
  standoff: F.drawStandoff,
  rivet: F.drawRivet,
  pin: F.drawPin,
  bearing: F.drawBearing,
  magnet: F.drawMagnet,
  gear: F.drawGear,
  spring: F.drawSpring,
  shaft: F.drawShaft,
  rail: F.drawRail,
  drill: F.drawDrill,
  bit: F.drawBit,
  pipe: F.drawPipe,
  resistor: E.drawResistor,
  capacitor: E.drawCapacitor,
  inductor: E.drawInductor,
  diode: E.drawDiode,
  led: E.drawLed,
  transistor: E.drawTransistor,
  ic: E.drawIc,
  connector: E.drawConnector,
  wire: E.drawWire,
  spool: E.drawSpool,
  switch: E.drawSwitch,
  module: E.drawModule,
  battery: E.drawBattery,
  tube: E.drawTube,
  potentiometer: E.drawPotentiometer,
  fuse: E.drawFuse,
  crystal: E.drawCrystal,
  fan: E.drawFan,
  antenna: E.drawAntenna,
  speaker: E.drawSpeaker,
};

export const PICTOGRAM_NAMES = Object.keys(DRAWERS);

export function hasPictogram(name: string | null | undefined): boolean {
  return !!name && name in DRAWERS;
}

/** Generic fallback: rounded frame with the code inside when it fits (text >= 18 dots). */
function drawGeneric(pen: Pen, code: string | undefined): void {
  pen.frame(2, 2, 96, 96, 5, 3);
  const b = pen.box;
  if (code && b.w >= 60 && b.h >= 40) {
    const inner = Math.min(b.w, b.h) - 2 * pen.th(5) - 8;
    const maxH = Math.min(48, Math.floor(inner * 0.6));
    let h = Math.max(18, maxH - (maxH % 2));
    while (h > 18 && measureText(code, h) > inner) h -= 2;
    const tw = measureText(code, h);
    if (tw <= inner) {
      // centred by measurement (no ^FB: an overflowing field block would overprint itself)
      pen.prims.push({ t: 'text', x: Math.round(b.x + (b.w - tw) / 2), y: Math.round(b.y + (b.h - h * 0.75) / 2), h, s: code, rev: pen.rev, role: 'code' });
    }
  }
}

export function compose(pictogram: string | null | undefined, params: Params, box: Box, opts: ComposeOptions = {}): Primitive[] {
  const b: Box = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
  if (b.w < 12 || b.h < 12) return [];
  const pen = new Pen(b, { rev: opts.rev, minTh: opts.minTh });
  const name = (pictogram ?? '').toLowerCase().trim();
  const d = DRAWERS[name];
  try {
    if (d) d(pen, params ?? {}, name); else drawGeneric(pen, opts.code);
  } catch {
    pen.prims.length = 0;
    drawGeneric(pen, opts.code);
  }
  return compactBars(pen.prims);
}

export interface CatalogEntry { name: string; family: string; samples: Array<{ label: string; params: Params }> }

/** Pictogram names with sample param combos — drives the gallery and the random geometry test. */
export const pictogramCatalog: CatalogEntry[] = [
  { name: 'screw-cap', family: 'fasteners', samples: [{ label: 'M3 × 10 hex socket', params: { thread: 'M3', length: 0.01, drive: 'hex socket' } }, { label: 'M5 × 40 (partial thread)', params: { thread: 'M5', length: 0.04, drive: 'hex socket' } }] },
  { name: 'screw-pan', family: 'fasteners', samples: [{ label: 'M4 × 12 Torx', params: { thread: 'M4', length: 0.012, drive: 'Torx' } }, { label: 'M3 × 6 Phillips', params: { thread: 'M3', length: 0.006, drive: 'Phillips' } }, { label: 'no params', params: {} }] },
  { name: 'screw-button', family: 'fasteners', samples: [{ label: 'M4 × 16', params: { thread: 'M4', length: 0.016 } }] },
  { name: 'screw-csk', family: 'fasteners', samples: [{ label: 'M3 × 8 Pozi', params: { thread: 'M3', length: 0.008, drive: 'Pozi' } }, { label: '4 × 30 wood', params: { diameter: 0.004, length: 0.03, screw_type: 'wood', drive: 'Pozi' } }] },
  { name: 'screw-hex', family: 'fasteners', samples: [{ label: 'M8 × 25', params: { thread: 'M8', length: 0.025 } }] },
  { name: 'screw-grub', family: 'fasteners', samples: [{ label: 'M3 × 4', params: { thread: 'M3', length: 0.004 } }] },
  { name: 'screw-thumb', family: 'fasteners', samples: [{ label: 'M4 × 10', params: { thread: 'M4', length: 0.01 } }] },
  { name: 'screw-wood', family: 'fasteners', samples: [{ label: '3.5 × 25 slotted', params: { diameter: 0.0035, length: 0.025, drive: 'slotted' } }] },
  { name: 'screw', family: 'fasteners', samples: [{ label: 'square drive, long', params: { head: 'pan', drive: 'square', length: 0.05 } }] },
  { name: 'drive', family: 'fasteners', samples: [{ label: 'Torx', params: { drive: 'Torx' } }, { label: 'Phillips', params: { drive: 'Phillips' } }, { label: 'Pozi', params: { drive: 'Pozi' } }, { label: 'hex socket', params: { drive: 'hex socket' } }, { label: 'slotted', params: { drive: 'slotted' } }, { label: 'square', params: { drive: 'square' } }, { label: 'hex external', params: { drive: 'hex external', head: 'hex' } }] },
  { name: 'nut', family: 'fasteners', samples: [{ label: 'hex', params: { nut_type: 'hex' } }, { label: 'nyloc', params: { nut_type: 'nyloc' } }, { label: 'flange', params: { nut_type: 'flange' } }, { label: 'wing', params: { nut_type: 'wing' } }, { label: 'T-nut', params: { nut_type: 'T-nut' } }] },
  { name: 'washer', family: 'fasteners', samples: [{ label: 'plain', params: {} }, { label: 'spring', params: { washer_type: 'spring' } }, { label: 'fender', params: { washer_type: 'fender' } }, { label: 'O-ring', params: { seal_type: 'O-ring' } }] },
  { name: 'insert', family: 'fasteners', samples: [{ label: 'heat-set', params: {} }] },
  { name: 'standoff', family: 'fasteners', samples: [{ label: 'F-F', params: {} }, { label: 'M-F', params: { standoff_type: 'M-F' } }] },
  { name: 'rivet', family: 'fasteners', samples: [{ label: 'pop rivet', params: {} }] },
  { name: 'pin', family: 'fasteners', samples: [{ label: 'dowel', params: {} }, { label: 'circlip', params: { pin_type: 'circlip' } }] },
  { name: 'bearing', family: 'mechanical', samples: [{ label: '608', params: {} }] },
  { name: 'magnet', family: 'mechanical', samples: [{ label: 'disc', params: { shape: 'disc' } }, { label: 'block', params: { shape: 'block' } }, { label: 'ring', params: { shape: 'ring' } }] },
  { name: 'gear', family: 'mechanical', samples: [{ label: '12 teeth', params: { teeth: 12 } }, { label: '20 teeth', params: { teeth: 20 } }, { label: 'belt', params: { drive_type: 'timing belt' } }] },
  { name: 'spring', family: 'mechanical', samples: [{ label: 'compression', params: {} }] },
  { name: 'shaft', family: 'mechanical', samples: [{ label: '8 mm', params: {} }] },
  { name: 'rail', family: 'mechanical', samples: [{ label: 'linear rail', params: {} }, { label: 'stepper', params: { lin_type: 'stepper motor' } }, { label: 'lead screw', params: { lin_type: 'lead screw' } }] },
  { name: 'drill', family: 'tools', samples: [{ label: 'HSS 3 mm', params: {} }] },
  { name: 'bit', family: 'tools', samples: [{ label: 'Torx bit', params: { bit_type: 'Torx' } }, { label: 'socket', params: { bit_type: 'socket' } }] },
  { name: 'pipe', family: 'plumbing', samples: [{ label: 'straight', params: {} }, { label: 'elbow', params: { fitting_type: 'elbow' } }, { label: 'tee', params: { fitting_type: 'tee' } }, { label: 'valve', params: { fitting_type: 'valve ball' } }] },
  { name: 'resistor', family: 'electronics', samples: [{ label: 'axial', params: {} }, { label: '0603', params: { package: '0603' } }] },
  { name: 'capacitor', family: 'electronics', samples: [{ label: 'ceramic disc', params: {} }, { label: 'electrolytic', params: { dielectric: 'electrolytic' } }, { label: '0805 X7R', params: { package: '0805', dielectric: 'X7R' } }, { label: 'film', params: { dielectric: 'film' } }] },
  { name: 'inductor', family: 'electronics', samples: [{ label: 'axial coil', params: {} }, { label: 'SMD power', params: { package: 'SMD' } }] },
  { name: 'diode', family: 'electronics', samples: [{ label: 'symbol', params: {} }, { label: 'SOD-123', params: { package: 'SOD-123' } }] },
  { name: 'led', family: 'electronics', samples: [{ label: '5 mm', params: {} }, { label: '0603', params: { package: '0603' } }] },
  { name: 'transistor', family: 'electronics', samples: [{ label: 'TO-92', params: {} }, { label: 'SOT-23', params: { package: 'SOT-23' } }, { label: 'TO-220', params: { package: 'TO-220' } }] },
  { name: 'ic', family: 'electronics', samples: [{ label: 'DIP-8', params: { package: 'DIP-8' } }, { label: 'SOIC-16', params: { package: 'SOIC-16' } }, { label: 'QFN-32', params: { package: 'QFN-32' } }] },
  { name: 'connector', family: 'electronics', samples: [{ label: '4 pin', params: { pins: 4 } }, { label: 'USB', params: { connector_type: 'USB-C' } }, { label: 'terminal 3', params: { connector_type: 'terminal block', pins: 3 } }] },
  { name: 'wire', family: 'electronics', samples: [{ label: 'stranded', params: {} }] },
  { name: 'spool', family: 'consumables', samples: [{ label: 'filament', params: {} }] },
  { name: 'switch', family: 'electronics', samples: [{ label: 'toggle', params: {} }, { label: 'tactile', params: { switch_type: 'tactile' } }, { label: 'slide', params: { switch_type: 'slide' } }, { label: 'rocker', params: { switch_type: 'rocker' } }] },
  { name: 'module', family: 'electronics', samples: [{ label: 'dev board', params: {} }] },
  { name: 'battery', family: 'electronics', samples: [{ label: '18650', params: {} }, { label: 'coin', params: { cell: 'CR2032' } }, { label: 'LiPo', params: { battery_type: 'LiPo' } }] },
  { name: 'tube', family: 'consumables', samples: [{ label: 'heatshrink', params: {} }] },
  { name: 'potentiometer', family: 'electronics', samples: [{ label: 'rotary', params: {} }, { label: 'encoder', params: { pot_type: 'encoder' } }] },
  { name: 'fuse', family: 'electronics', samples: [{ label: 'glass', params: {} }, { label: 'PTC', params: { prot_type: 'PTC' } }] },
  { name: 'crystal', family: 'electronics', samples: [{ label: 'HC-49', params: {} }, { label: 'SMD 3225', params: { package: 'SMD 3225' } }] },
  { name: 'fan', family: 'electronics', samples: [{ label: '40 mm', params: {} }] },
  { name: 'antenna', family: 'electronics', samples: [{ label: 'whip', params: {} }] },
  { name: 'speaker', family: 'electronics', samples: [{ label: 'speaker', params: {} }, { label: 'buzzer', params: { audio_type: 'buzzer active' } }] },
  { name: 'unknown', family: 'generic', samples: [{ label: 'fallback frame + code', params: {} }] },
];
