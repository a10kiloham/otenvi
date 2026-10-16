/**
 * First-run taxonomy seed. After seeding, the database copy is the source of truth and is
 * edited in the web UI; this file is only used for "restore missing defaults".
 *
 * Every schema is advisory. Items may carry any extra keys.
 */
import type { CategorySeed, ParamDef } from './types.js';

type P = Partial<ParamDef> & { key: string; label?: string };

function num(key: string, label: string, unit: string, o: Partial<ParamDef> = {}): ParamDef {
  return { key, label, type: 'number', unit, match: 'nearest', tolerance: 0.2, ...o };
}
function mm(key: string, label: string, o: Partial<ParamDef> = {}): ParamDef {
  return { key, label, type: 'number', unit: 'm', inputScale: -3, match: 'nearest', tolerance: 0.25, ...o };
}
function en(key: string, label: string, values: string[], o: Partial<ParamDef> = {}): ParamDef {
  return { key, label, type: 'enum', enumValues: values, match: 'text', ...o };
}
function tx(key: string, label: string, o: Partial<ParamDef> = {}): ParamDef {
  return { key, label, type: 'text', match: 'text', ...o };
}
function bool(key: string, label: string, o: Partial<ParamDef> = {}): ParamDef {
  return { key, label, type: 'boolean', ...o };
}

/* ---------- shared param fragments ---------- */
const SMD_PACKAGES = ['0201', '0402', '0603', '0805', '1206', '1210', '1812', '2010', '2512', 'THT', 'axial', 'radial', 'SOD-123', 'SOD-323', 'SOT-23', 'SMA', 'SMB', 'SMC', 'DO-35', 'DO-41', 'DO-201'];
const IC_PACKAGES = ['DIP-8', 'DIP-14', 'DIP-16', 'DIP-28', 'DIP-40', 'SOIC-8', 'SOIC-14', 'SOIC-16', 'TSSOP', 'SSOP', 'MSOP', 'QFN', 'QFP', 'LQFP', 'BGA', 'SOT-23', 'SOT-23-5', 'SOT-23-6', 'SOT-89', 'SOT-223', 'TO-92', 'TO-220', 'TO-247', 'TO-252', 'TO-263', 'DFN'];
const TOLERANCES = ['0.1%', '0.5%', '1%', '2%', '5%', '10%', '20%'];
const PACKAGE = (values: string[]) => en('package', 'Package', values, { showOnLabel: 2, inName: true });

const METRIC_THREADS = ['M1.6', 'M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12', '#2-56', '#4-40', '#6-32', '#8-32', '#10-24', '#10-32', '1/4-20', '1/4-28', '5/16-18', '3/8-16', '1/2-13'];
const LENGTHS_MM = ['4', '5', '6', '8', '10', '12', '16', '20', '25', '30', '35', '40', '45', '50', '60', '70', '80', '100'];
const MATERIALS = ['A2 stainless', 'A4 stainless', 'zinc-plated steel', 'black oxide steel', 'steel 8.8', 'steel 10.9', 'steel 12.9', 'brass', 'nylon', 'aluminium', 'titanium', 'galvanised'];
const DRIVES = ['hex socket', 'Torx', 'Phillips', 'Pozi', 'slotted', 'hex external', 'square', 'security Torx', 'Torx Plus', 'none'];
const DRIVE_SIZES = ['T6', 'T8', 'T10', 'T15', 'T20', 'T25', 'T30', 'T40', 'PH0', 'PH1', 'PH2', 'PH3', 'PZ1', 'PZ2', 'PZ3', '1.5 mm', '2 mm', '2.5 mm', '3 mm', '4 mm', '5 mm', '6 mm', '8 mm', '10 mm'];
const STANDARDS = ['DIN 912', 'ISO 4762', 'ISO 7380', 'DIN 7991', 'ISO 10642', 'DIN 933', 'ISO 4017', 'DIN 931', 'DIN 7985', 'ISO 7045', 'DIN 916', 'DIN 7984', 'DIN 934', 'DIN 985', 'DIN 125', 'DIN 127', 'DIN 9021', 'DIN 6798'];

function fastenerThread(o: Partial<ParamDef> = {}): ParamDef {
  return tx('thread', 'Thread', { enumValues: METRIC_THREADS, showOnLabel: 1, inName: true, required: false, match: 'exact', help: 'Metric by default (M3). Imperial accepted (#6-32, 1/4-20, 3/8").', ...o });
}
function fastenerLength(o: Partial<ParamDef> = {}): ParamDef {
  return mm('length', 'Length', { enumValues: LENGTHS_MM, showOnLabel: 1, inName: true, help: 'mm by default; fractional inches accepted (3/4").', ...o });
}
const THREAD_PITCH = tx('thread_pitch', 'Thread pitch', { help: 'Leave blank for standard coarse. e.g. 0.5, 1.25, fine, imperial', enumValues: ['fine', '0.35', '0.4', '0.45', '0.5', '0.7', '0.8', '1', '1.25', '1.5', '1.75', '2'] });
const MATERIAL = en('material', 'Material / finish', MATERIALS, { showOnLabel: 2, inName: true });
const DRIVE = en('drive', 'Drive', DRIVES, { showOnLabel: 3, inName: true });
const DRIVE_SIZE = en('drive_size', 'Drive size', DRIVE_SIZES, { showOnLabel: 3 });
const STANDARD = en('standard', 'Standard', STANDARDS, { inName: true });
const THREAD_TYPE = en('thread_type', 'Thread type', ['coarse', 'fine', 'imperial UNC', 'imperial UNF', 'BSW', 'self-tapping']);
const FULL_THREAD = bool('full_thread', 'Fully threaded');

function screwSchema(head: string, extra: ParamDef[] = []): ParamDef[] {
  return [
    fastenerThread(),
    fastenerLength(),
    DRIVE,
    DRIVE_SIZE,
    MATERIAL,
    en('head', 'Head', [head, 'pan', 'button', 'socket cap', 'countersunk', 'raised countersunk', 'hex', 'cheese', 'truss', 'wafer', 'flange', 'low head', 'none'], { inName: false }),
    en('screw_type', 'Screw type', ['machine', 'wood', 'self-tapping', 'sheet metal', 'drywall', 'thread-forming', 'lag', 'set/grub', 'chipboard', 'masonry', 'concrete', 'deck']),
    STANDARD,
    THREAD_PITCH,
    THREAD_TYPE,
    FULL_THREAD,
    ...extra,
  ];
}

const FASTENERS: CategorySeed = {
  code: 'FA', name: 'Fasteners', labelStyle: 'double-rule', synonyms: ['fastener', 'fasteners', 'hardware'],
  children: [
    {
      code: 'SCR', name: 'Screws & bolts', synonyms: ['screw', 'screws', 'bolt', 'bolts'], pictogram: 'screw',
      children: [
        { code: 'SHC', name: 'Socket head cap', noun: 'Socket head cap screw', synonyms: ['socket head', 'cap screw', 'shcs', 'socket cap', 'allen bolt', 'allen screw', 'din 912'], pictogram: 'screw-cap', paramSchema: screwSchema('socket cap') },
        { code: 'BHC', name: 'Button head', noun: 'Button head screw', synonyms: ['button head', 'bhcs', 'dome head', 'iso 7380'], pictogram: 'screw-button', paramSchema: screwSchema('button') },
        { code: 'CSK', name: 'Countersunk', noun: 'Countersunk screw', synonyms: ['countersunk', 'flat head', 'csk', 'fhcs', 'din 7991'], pictogram: 'screw-csk', paramSchema: screwSchema('countersunk') },
        { code: 'HEX', name: 'Hex bolt', noun: 'Hex bolt', synonyms: ['hex bolt', 'hex head', 'hexagon bolt', 'din 933', 'din 931', 'set screw'], pictogram: 'screw-hex', paramSchema: screwSchema('hex') },
        { code: 'PAN', name: 'Pan / machine', noun: 'Pan head screw', synonyms: ['pan head', 'machine screw', 'pan'], pictogram: 'screw-pan', paramSchema: screwSchema('pan') },
        { code: 'SET', name: 'Set / grub', noun: 'Grub screw', synonyms: ['grub screw', 'set screw', 'grub', 'din 916'], pictogram: 'screw-grub', paramSchema: screwSchema('none', [en('point', 'Point', ['cup', 'flat', 'cone', 'dog'])]) },
        { code: 'STP', name: 'Self-tapping / wood', noun: 'Self-tapping screw', synonyms: ['self tapping', 'self-tapping', 'wood screw', 'tapping', 'chipboard screw', 'drywall screw', 'deck screw', 'sheet metal screw'], pictogram: 'screw-wood', paramSchema: screwSchema('countersunk') },
        { code: 'THM', name: 'Thumb / knurled', noun: 'Thumb screw', synonyms: ['thumb screw', 'thumbscrew', 'knurled'], pictogram: 'screw-thumb', paramSchema: screwSchema('thumb') },
        { code: 'SCRO', name: 'Other screws', noun: 'Screw', synonyms: [], pictogram: 'screw', paramSchema: screwSchema('pan') },
      ],
    },
    { code: 'NUT', name: 'Nuts', noun: 'Nut', synonyms: ['nut', 'nuts', 'nyloc', 'locknut', 'wingnut', 't-nut'], pictogram: 'nut', paramSchema: [
      fastenerThread(),
      en('nut_type', 'Type', ['hex', 'nyloc', 'flange', 'wing', 'square', 'T-nut', 'coupling', 'cap/dome', 'thin/jam', 'castle', 'knurled', 'rivet nut', 'weld'], { showOnLabel: 2, inName: true }),
      MATERIAL, STANDARD, THREAD_PITCH, mm('height', 'Height'), mm('af', 'Across flats'),
    ] },
    { code: 'WSH', name: 'Washers', noun: 'Washer', synonyms: ['washer', 'washers', 'spring washer', 'fender washer'], pictogram: 'washer', paramSchema: [
      fastenerThread({ label: 'Size', help: 'Nominal bolt size (M3, M4, 1/4")' }),
      en('washer_type', 'Type', ['flat', 'spring/split', 'fender/penny', 'star internal', 'star external', 'wave', 'shim', 'sealing', 'nylon'], { showOnLabel: 2, inName: true }),
      MATERIAL, mm('od', 'Outer diameter'), mm('thickness', 'Thickness'), STANDARD,
    ] },
    { code: 'INS', name: 'Threaded inserts', noun: 'Threaded insert', synonyms: ['insert', 'inserts', 'heat set', 'heat-set', 'rivnut', 'helicoil', 'threaded insert'], pictogram: 'insert', paramSchema: [
      fastenerThread(),
      en('insert_type', 'Type', ['heat-set', 'rivnut', 'wood/furniture', 'helicoil', 'press-fit', 'self-tapping', 'ultrasonic'], { showOnLabel: 2, inName: true }),
      mm('od', 'Outer diameter'), mm('length', 'Length', { showOnLabel: 2, inName: true }), MATERIAL,
    ] },
    { code: 'STO', name: 'Standoffs & spacers', noun: 'Standoff', synonyms: ['standoff', 'standoffs', 'spacer', 'spacers', 'pillar', 'pcb standoff'], pictogram: 'standoff', paramSchema: [
      fastenerThread(), fastenerLength(),
      en('gender', 'Gender', ['F-F', 'M-F', 'M-M', 'unthreaded'], { showOnLabel: 2, inName: true }),
      en('shape', 'Shape', ['hex', 'round', 'square']), MATERIAL, mm('af', 'Across flats / OD'),
    ] },
    { code: 'RIV', name: 'Rivets', noun: 'Rivet', synonyms: ['rivet', 'rivets', 'pop rivet', 'blind rivet'], pictogram: 'rivet', paramSchema: [
      mm('diameter', 'Diameter', { showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 1, inName: true }),
      en('rivet_type', 'Type', ['blind/pop', 'solid', 'semi-tubular', 'plastic push', 'drive']), tx('grip_range', 'Grip range'), MATERIAL,
    ] },
    { code: 'PIN', name: 'Pins & clips', noun: 'Pin', synonyms: ['circlip', 'e-clip', 'cotter pin', 'split pin', 'dowel pin', 'r-clip', 'spring pin', 'roll pin', 'clevis pin', 'pin', 'clip'], pictogram: 'pin', paramSchema: [
      en('pin_type', 'Type', ['circlip external', 'circlip internal', 'E-clip', 'cotter/split pin', 'R-clip', 'dowel pin', 'spring/roll pin', 'clevis pin', 'hitch pin', 'retaining ring'], { showOnLabel: 2, inName: true }),
      mm('diameter', 'Diameter / shaft size', { showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 2, inName: true }), MATERIAL,
    ] },
    { code: 'ANC', name: 'Anchors & wall plugs', noun: 'Anchor', synonyms: ['wall plug', 'rawlplug', 'anchor', 'anchors', 'plasterboard fixing'], paramSchema: [
      en('anchor_type', 'Type', ['wall plug', 'plasterboard', 'sleeve anchor', 'wedge anchor', 'toggle', 'frame fixing', 'concrete screw'], { showOnLabel: 2, inName: true }),
      mm('diameter', 'Diameter / drill size', { showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 2 }), fastenerThread({ label: 'Screw size', showOnLabel: null }), MATERIAL,
    ] },
    { code: 'FAO', name: 'Other fasteners', noun: 'Fastener', synonyms: ['hook', 'eye bolt', 'u-bolt', 'turnbuckle', 'threaded rod', 'studding'], paramSchema: [tx('fastener_type', 'Type', { showOnLabel: 2, inName: true }), fastenerThread(), fastenerLength(), MATERIAL] },
  ],
};

const ELECTRONICS: CategorySeed = {
  code: 'EL', name: 'Electronics', labelStyle: 'solid', synonyms: ['electronic', 'electronics', 'component', 'components'],
  children: [
    { code: 'PAS', name: 'Passives', synonyms: ['passive', 'passives'], children: [
      { code: 'RES', name: 'Resistors', noun: 'Resistor', synonyms: ['resistor', 'resistors', 'res', 'ohm', 'ohms'], pictogram: 'resistor', paramSchema: [
        num('resistance', 'Resistance', 'Ω', { showOnLabel: 1, inName: true, required: false, tolerance: 0.2 }),
        num('power', 'Power', 'W', { showOnLabel: 2, inName: true, match: 'gte', enumValues: ['0.0625', '0.1', '0.125', '0.25', '0.5', '1', '2', '3', '5'] }),
        en('tolerance', 'Tolerance', TOLERANCES, { showOnLabel: 2, inName: true }),
        PACKAGE(SMD_PACKAGES),
        en('technology', 'Technology', ['thick film', 'thin film', 'metal film', 'carbon film', 'wirewound', 'metal oxide', 'current sense', 'shunt'], { showOnLabel: 3, inName: true }),
        num('temp_coefficient', 'Temp. coefficient', 'ppm', { match: 'lte' }),
        num('voltage', 'Max voltage', 'V', { match: 'gte' }),
      ] },
      { code: 'CAP', name: 'Capacitors', noun: 'Capacitor', synonyms: ['capacitor', 'capacitors', 'cap', 'caps', 'ceramic', 'electrolytic', 'mlcc', 'tantalum', 'film cap'], pictogram: 'capacitor', paramSchema: [
        num('capacitance', 'Capacitance', 'F', { showOnLabel: 1, inName: true, tolerance: 0.2 }),
        num('voltage', 'Voltage', 'V', { showOnLabel: 2, inName: true, match: 'gte', enumValues: ['6.3', '10', '16', '25', '35', '50', '63', '100', '250', '400', '450'] }),
        en('dielectric', 'Dielectric / type', ['X7R', 'X5R', 'C0G/NP0', 'Y5V', 'electrolytic', 'tantalum', 'polymer', 'film', 'supercap', 'mica'], { showOnLabel: 2, inName: true }),
        en('tolerance', 'Tolerance', TOLERANCES, { showOnLabel: 3 }),
        PACKAGE([...SMD_PACKAGES, 'radial 5mm', 'radial 6.3mm', 'radial 8mm', 'radial 10mm', 'radial 13mm', 'radial 16mm', 'SMD can']),
        num('esr', 'ESR', 'Ω', { match: 'lte' }),
        tx('temp_range', 'Temperature range'),
      ] },
      { code: 'IND', name: 'Inductors', noun: 'Inductor', synonyms: ['inductor', 'inductors', 'choke', 'coil'], pictogram: 'inductor', paramSchema: [
        num('inductance', 'Inductance', 'H', { showOnLabel: 1, inName: true, tolerance: 0.2 }),
        num('current', 'Current', 'A', { showOnLabel: 2, inName: true, match: 'gte' }),
        num('dcr', 'DCR', 'Ω', { match: 'lte' }),
        PACKAGE([...SMD_PACKAGES, 'axial', 'radial', 'toroid', 'shielded SMD', '0420', '0520', '0630', '1040', '1265']),
        bool('shielded', 'Shielded'), en('tolerance', 'Tolerance', TOLERANCES),
      ] },
      { code: 'FER', name: 'Ferrites & beads', noun: 'Ferrite bead', synonyms: ['ferrite', 'ferrites', 'bead', 'beads', 'ferrite bead', 'emi'], pictogram: 'inductor', paramSchema: [
        num('impedance', 'Impedance @100 MHz', 'Ω', { showOnLabel: 1, inName: true }), num('current', 'Current', 'A', { showOnLabel: 2, match: 'gte' }), PACKAGE(SMD_PACKAGES), en('ferrite_type', 'Type', ['chip bead', 'clamp-on', 'toroid', 'ring core', 'rod']),
      ] },
      { code: 'XTL', mpnInName: true, name: 'Crystals & oscillators', noun: 'Crystal', synonyms: ['crystal', 'crystals', 'oscillator', 'resonator', 'xtal', 'mhz'], pictogram: 'crystal', paramSchema: [
        num('frequency', 'Frequency', 'Hz', { showOnLabel: 1, inName: true, match: 'exact' }),
        en('xtal_type', 'Type', ['crystal', 'oscillator', 'ceramic resonator', 'TCXO', 'MEMS'], { inName: true }),
        num('load_capacitance', 'Load capacitance', 'F', { showOnLabel: 2 }), PACKAGE(['HC-49S', 'HC-49U', '3215', '2016', '3225', '5032', '7050', 'cylinder 2x6', 'cylinder 3x8']), num('tolerance_ppm', 'Tolerance', 'ppm', { match: 'lte' }),
      ] },
      { code: 'POT', name: 'Potentiometers & trimmers', noun: 'Potentiometer', synonyms: ['potentiometer', 'pot', 'pots', 'trimmer', 'trimpot', 'rheostat', 'encoder'], pictogram: 'potentiometer', paramSchema: [
        num('resistance', 'Resistance', 'Ω', { showOnLabel: 1, inName: true }), en('pot_type', 'Type', ['trimmer', 'rotary', 'slide', 'multi-turn trimmer', 'rotary encoder', 'dual gang'], { showOnLabel: 2, inName: true }),
        en('taper', 'Taper', ['linear', 'log/audio', 'reverse log']), num('power', 'Power', 'W', { match: 'gte' }), en('mount', 'Mount', ['THT', 'SMD', 'panel']), tx('shaft', 'Shaft'),
      ] },
    ] },
    { code: 'SEMI', name: 'Semiconductors', synonyms: ['semiconductor', 'semiconductors'], children: [
      { code: 'DIO', mpnInName: true, name: 'Diodes', noun: 'Diode', synonyms: ['diode', 'diodes', 'schottky', 'zener', 'rectifier', 'tvs', 'bridge rectifier'], pictogram: 'diode', paramSchema: [
        en('diode_type', 'Type', ['signal', 'Schottky', 'Zener', 'TVS', 'rectifier', 'fast recovery', 'bridge', 'varactor', 'PIN'], { showOnLabel: 2, inName: true }),
        num('vz', 'Zener voltage', 'V', { showOnLabel: 1, inName: true, match: 'exact' }),
        num('vr', 'Reverse voltage', 'V', { showOnLabel: 2, match: 'gte' }), num('if', 'Forward current', 'A', { showOnLabel: 2, match: 'gte' }), num('vf', 'Forward voltage', 'V'), num('power', 'Power', 'W', { match: 'gte' }), PACKAGE([...SMD_PACKAGES, 'TO-220', 'TO-247', 'DO-214', 'SOD-80']),
      ] },
      { code: 'LED', name: 'LEDs', noun: 'LED', synonyms: ['led', 'leds', 'light emitting diode', 'neopixel', 'ws2812'], pictogram: 'led', paramSchema: [
        en('colour', 'Colour', ['red', 'green', 'blue', 'yellow', 'amber', 'orange', 'white', 'warm white', 'cool white', 'RGB', 'RGBW', 'IR', 'UV', 'pink'], { showOnLabel: 1, inName: true }),
        PACKAGE(['3mm', '5mm', '8mm', '10mm', '0402', '0603', '0805', '1206', '3528', '5050', '5730', '2835', 'PLCC-2', 'PLCC-4', '5mm flat top']),
        num('vf', 'Forward voltage', 'V', { showOnLabel: 2 }), num('if', 'Forward current', 'A', { showOnLabel: 2 }), num('luminous_intensity', 'Intensity', 'cd'), num('wavelength', 'Wavelength', 'm'), num('angle', 'Viewing angle', '°'), en('lens', 'Lens', ['clear', 'diffused', 'tinted']), bool('addressable', 'Addressable'),
      ] },
      { code: 'BJT', mpnInName: true, name: 'Transistors (BJT)', noun: 'Transistor', synonyms: ['transistor', 'transistors', 'bjt', 'npn', 'pnp', 'darlington'], pictogram: 'transistor', paramSchema: [
        en('transistor_type', 'Type', ['NPN', 'PNP', 'Darlington NPN', 'Darlington PNP', 'IGBT'], { showOnLabel: 1, inName: true }),
        num('vce', 'Vce max', 'V', { showOnLabel: 2, match: 'gte' }), num('ic', 'Ic max', 'A', { showOnLabel: 2, match: 'gte' }), num('hfe', 'hFE', ''), num('power', 'Power', 'W', { match: 'gte' }), PACKAGE(IC_PACKAGES),
      ] },
      { code: 'FET', mpnInName: true, name: 'MOSFETs & FETs', noun: 'MOSFET', synonyms: ['mosfet', 'mosfets', 'fet', 'nmos', 'pmos', 'n-channel', 'p-channel', 'jfet'], pictogram: 'transistor', paramSchema: [
        en('fet_type', 'Type', ['N-MOS', 'P-MOS', 'N-JFET', 'P-JFET', 'dual N', 'dual P', 'N+P'], { showOnLabel: 1, inName: true }),
        num('vds', 'Vds max', 'V', { showOnLabel: 2, match: 'gte' }), num('id', 'Id max', 'A', { showOnLabel: 2, match: 'gte' }), num('rds_on', 'Rds(on)', 'Ω', { match: 'lte' }), num('vgs_th', 'Vgs(th)', 'V'), bool('logic_level', 'Logic level'), PACKAGE(IC_PACKAGES),
      ] },
      { code: 'REG', mpnInName: true, name: 'Voltage regulators', noun: 'Regulator', synonyms: ['regulator', 'regulators', 'ldo', 'vreg', 'buck', 'boost', 'dc-dc', 'lm7805', 'ams1117'], pictogram: 'ic', paramSchema: [
        num('vout', 'Output voltage', 'V', { showOnLabel: 1, inName: true, match: 'exact' }),
        en('reg_type', 'Type', ['LDO', 'linear', 'switching buck', 'switching boost', 'buck-boost', 'charge pump', 'adjustable', 'shunt reference'], { showOnLabel: 2, inName: true }),
        num('iout', 'Output current', 'A', { showOnLabel: 2, match: 'gte' }), num('vin_max', 'Input max', 'V', { match: 'gte' }), bool('adjustable', 'Adjustable'), PACKAGE(IC_PACKAGES),
      ] },
      { code: 'IC', mpnInName: true, name: 'ICs', noun: 'IC', synonyms: ['ic', 'ics', 'chip', 'chips', 'op-amp', 'opamp', 'mcu', 'microcontroller', 'logic', 'eeprom', 'flash', 'driver', 'comparator', 'timer', '555', 'atmega', 'stm32', 'esp32'], pictogram: 'ic', paramSchema: [
        en('function', 'Function', ['op-amp', 'comparator', 'logic', 'MCU', 'memory', 'interface', 'motor driver', 'LED driver', 'ADC', 'DAC', 'timer', 'audio amp', 'RTC', 'power management', 'gate driver', 'level shifter', 'multiplexer', 'shift register', 'sensor IC', 'wireless'], { showOnLabel: 1, inName: true }),
        tx('family', 'Family / series', { showOnLabel: 2 }), PACKAGE(IC_PACKAGES), num('pins', 'Pins', ''), tx('interface', 'Interface', { enumValues: ['I2C', 'SPI', 'UART', 'USB', 'CAN', 'analog', 'parallel', '1-Wire'] }), num('voltage', 'Supply voltage', 'V'), num('channels', 'Channels', ''),
      ] },
      { code: 'OPT', mpnInName: true, name: 'Optocouplers & opto', noun: 'Optocoupler', synonyms: ['optocoupler', 'opto', 'optoisolator', 'photodiode', 'phototransistor', 'ir receiver'], pictogram: 'ic', paramSchema: [
        en('opto_type', 'Type', ['optocoupler transistor', 'optocoupler triac', 'photodiode', 'phototransistor', 'IR emitter', 'IR receiver', 'photoresistor LDR', 'solid state relay'], { showOnLabel: 1, inName: true }), num('channels', 'Channels', ''), PACKAGE(IC_PACKAGES),
      ] },
    ] },
    { code: 'EM', name: 'Electromechanical & interconnect', synonyms: [], children: [
      { code: 'CON', name: 'Connectors', noun: 'Connector', synonyms: ['connector', 'connectors', 'header', 'headers', 'jst', 'dupont', 'terminal block', 'usb-c', 'barrel jack', 'molex', 'socket', 'plug', 'pin header', 'idc'], pictogram: 'connector', paramSchema: [
        en('family', 'Family', ['JST-XH', 'JST-PH', 'JST-SH', 'JST-GH', 'JST-ZH', 'JST-VH', 'Dupont 2.54', 'pin header 2.54', 'pin header 2.0', 'pin header 1.27', 'socket header', 'USB-C', 'USB-A', 'USB micro-B', 'USB mini-B', 'DC barrel', 'terminal block', 'screw terminal', 'Molex KK', 'Molex Micro-Fit', 'XT30', 'XT60', 'XT90', 'Deans', 'bullet', 'spade', 'ring terminal', 'RJ45', 'RJ11', 'D-sub', 'IDC', 'FFC/FPC', 'SMA', 'u.FL', 'BNC', 'banana', '3.5 mm jack', 'IEC', 'Wago', 'lever nut', 'Anderson', 'M8/M12'], { showOnLabel: 1, inName: true }),
        mm('pitch', 'Pitch', { showOnLabel: 2, inName: true, match: 'exact' }), num('positions', 'Positions / pins', '', { showOnLabel: 2, inName: true, match: 'exact' }), en('gender', 'Gender', ['male', 'female', 'housing', 'crimp', 'receptacle', 'plug', 'pair']), en('mount', 'Mount', ['THT', 'SMD', 'panel', 'cable', 'right-angle THT', 'right-angle SMD']), num('rows', 'Rows', ''), num('current', 'Current rating', 'A'), tx('wire_gauge', 'Wire gauge'),
      ] },
      { code: 'WIR', name: 'Cables & wire', noun: 'Wire', synonyms: ['wire', 'wires', 'cable', 'cables', 'hookup wire', 'awg', 'silicone wire', 'ribbon cable', 'coax', 'lead', 'jumper'], pictogram: 'wire', paramSchema: [
        tx('gauge', 'Gauge', { enumValues: ['30 AWG', '28 AWG', '26 AWG', '24 AWG', '22 AWG', '20 AWG', '18 AWG', '16 AWG', '14 AWG', '12 AWG', '10 AWG', '0.25 mm²', '0.5 mm²', '0.75 mm²', '1 mm²', '1.5 mm²', '2.5 mm²', '4 mm²', '6 mm²'], showOnLabel: 1, inName: true }),
        en('colour', 'Colour', ['red', 'black', 'white', 'blue', 'green', 'yellow', 'orange', 'brown', 'grey', 'purple', 'pink', 'multi'], { showOnLabel: 2, inName: true }),
        en('wire_type', 'Type', ['stranded', 'solid', 'silicone', 'PTFE', 'enamelled/magnet', 'ribbon', 'coax', 'twisted pair', 'multicore', 'mains flex', 'speaker', 'USB cable', 'ethernet', 'HDMI', 'jumper wire'], { showOnLabel: 2, inName: true }),
        num('conductors', 'Conductors', ''), num('voltage', 'Voltage rating', 'V'), num('length', 'Length', 'm', { showOnLabel: 3 }), tx('connector_a', 'Connector A'), tx('connector_b', 'Connector B'),
      ] },
      { code: 'SW', name: 'Switches & relays', noun: 'Switch', synonyms: ['switch', 'switches', 'relay', 'relays', 'tactile', 'tact switch', 'toggle', 'rocker', 'microswitch', 'limit switch', 'dip switch', 'button', 'pushbutton'], pictogram: 'switch', paramSchema: [
        en('switch_type', 'Type', ['tactile', 'pushbutton', 'toggle', 'slide', 'rocker', 'microswitch', 'limit switch', 'DIP', 'rotary', 'key', 'reed', 'relay', 'solid state relay', 'contactor', 'foot', 'tilt', 'momentary', 'latching', 'emergency stop'], { showOnLabel: 1, inName: true }),
        en('poles_throws', 'Poles / throws', ['SPST', 'SPDT', 'DPST', 'DPDT', '3PDT', '4PDT', 'NO', 'NC', 'NO+NC'], { showOnLabel: 2, inName: true }), num('current', 'Current rating', 'A', { showOnLabel: 2 }), num('voltage', 'Voltage rating', 'V'), num('coil_voltage', 'Coil voltage', 'V', { showOnLabel: 2 }), en('mount', 'Mount', ['THT', 'SMD', 'panel', 'PCB right-angle']), tx('actuator', 'Actuator / size'), tx('dims', 'Dimensions'),
      ] },
      { code: 'PROT', name: 'Protection', noun: 'Fuse', synonyms: ['fuse', 'fuses', 'ptc', 'polyfuse', 'varistor', 'mov', 'circuit breaker', 'gdt', 'esd'], pictogram: 'fuse', paramSchema: [
        en('prot_type', 'Type', ['glass fuse', 'ceramic fuse', 'blade fuse', 'SMD fuse', 'PTC resettable', 'varistor MOV', 'TVS', 'GDT', 'circuit breaker', 'thermal fuse', 'ESD array'], { showOnLabel: 2, inName: true }),
        num('current', 'Current rating', 'A', { showOnLabel: 1, inName: true, match: 'exact' }), num('voltage', 'Voltage rating', 'V', { showOnLabel: 2 }), en('speed', 'Speed', ['fast', 'slow/time-delay', 'medium']), PACKAGE(['5x20mm', '6.3x32mm', '1206', '0603', 'mini blade', 'standard blade', 'radial']),
      ] },
      { code: 'SEN', mpnInName: true, name: 'Sensors', noun: 'Sensor', synonyms: ['sensor', 'sensors', 'thermistor', 'ntc', 'hall', 'accelerometer', 'imu', 'bme280', 'ds18b20', 'pir', 'ultrasonic', 'lidar', 'encoder'], pictogram: 'module', paramSchema: [
        en('measurand', 'Measures', ['temperature', 'humidity', 'pressure', 'light', 'distance', 'motion/PIR', 'acceleration/IMU', 'magnetic/Hall', 'current', 'voltage', 'gas/air quality', 'sound', 'force/load', 'flow', 'level', 'colour', 'proximity', 'rotation', 'GPS', 'touch', 'flame', 'moisture', 'weight'], { showOnLabel: 1, inName: true }),
        tx('part', 'Part / chip', { showOnLabel: 2, inName: true }), tx('interface', 'Interface', { enumValues: ['I2C', 'SPI', 'analog', 'UART', '1-Wire', 'digital', 'PWM', 'CAN'], showOnLabel: 2 }), num('voltage', 'Supply voltage', 'V'), en('form', 'Form', ['bare component', 'breakout module', 'probe', 'cable']),
      ] },
      { code: 'DISP', mpnInName: true, name: 'Displays', noun: 'Display', synonyms: ['display', 'displays', 'oled', 'lcd', 'tft', 'e-paper', 'epaper', 'screen', '7-segment', 'seven segment', 'matrix'], pictogram: 'module', paramSchema: [
        en('display_type', 'Type', ['OLED', 'LCD character', 'LCD graphic', 'TFT', 'IPS', 'e-paper', '7-segment', 'LED matrix', 'VFD', 'Nixie', 'HDMI panel'], { showOnLabel: 1, inName: true }),
        num('size_in', 'Diagonal (in)', '', { showOnLabel: 2, inName: true }), tx('resolution', 'Resolution', { showOnLabel: 2 }), tx('interface', 'Interface', { enumValues: ['I2C', 'SPI', 'parallel 8080', 'HDMI', 'DSI', 'UART'] }), tx('driver', 'Driver IC'), bool('touch', 'Touch'), en('colour', 'Colour', ['mono white', 'mono blue', 'mono yellow/blue', 'colour', 'B/W/red', 'B/W/yellow']),
      ] },
      { code: 'MOD', mpnInName: true, name: 'Modules & dev boards', noun: 'Module', synonyms: ['module', 'modules', 'dev board', 'devboard', 'breakout', 'arduino', 'esp32', 'esp8266', 'raspberry pi', 'pico', 'nucleo', 'teensy', 'shield', 'hat', 'board'], pictogram: 'module', paramSchema: [
        en('function', 'Function', ['MCU board', 'SBC', 'wireless', 'motor driver', 'power', 'sensor breakout', 'display driver', 'audio', 'USB serial', 'relay module', 'RTC', 'storage', 'camera', 'GPS', 'RFID/NFC', 'programmer/debugger', 'level shifter', 'ADC/DAC', 'LED driver', 'breakout board', 'shield/HAT'], { showOnLabel: 1, inName: true }),
        tx('chipset', 'MCU / chipset', { showOnLabel: 2, inName: true }), tx('interface', 'Interface', { enumValues: ['USB-C', 'micro USB', 'I2C', 'SPI', 'UART', 'WiFi', 'BLE', 'LoRa', 'Zigbee', 'Ethernet', 'CAN'] }), num('voltage', 'Supply voltage', 'V'), tx('form_factor', 'Form factor'),
      ] },
      { code: 'PWR', mpnInName: true, name: 'Power & batteries', noun: 'Power', synonyms: ['battery', 'batteries', 'charger', 'psu', 'power supply', 'converter', 'cell', '18650', 'lipo', 'buck converter', 'battery holder', 'coin cell', 'cr2032', 'aa', 'aaa', 'bms', 'ups'], pictogram: 'battery', paramSchema: [
        en('power_type', 'Type', ['battery cell', 'battery pack', 'battery holder', 'charger', 'BMS/protection', 'DC-DC module', 'AC-DC PSU', 'wall adapter', 'USB PD', 'solar', 'UPS', 'power bank'], { showOnLabel: 1, inName: true }),
        en('chemistry', 'Chemistry', ['Li-ion', 'LiPo', 'LiFePO4', 'NiMH', 'alkaline', 'lithium primary', 'lead acid', 'coin lithium', 'NiCd'], { showOnLabel: 2, inName: true }),
        tx('cell_size', 'Cell size', { enumValues: ['AA', 'AAA', 'C', 'D', '9V', '18650', '21700', '14500', '16340', 'CR2032', 'CR2025', 'CR2016', 'CR123A', 'LR44', 'pouch'], showOnLabel: 2, inName: true }),
        num('voltage', 'Voltage', 'V', { showOnLabel: 2, inName: true }), num('capacity', 'Capacity', 'Ah'), num('current', 'Current', 'A'), num('power', 'Power', 'W'), tx('connector', 'Connector'), num('vin', 'Input voltage', 'V'), num('vout', 'Output voltage', 'V'),
      ] },
      { code: 'XFR', name: 'Transformers', noun: 'Transformer', synonyms: ['transformer', 'transformers', 'toroidal'], pictogram: 'inductor', paramSchema: [tx('ratio', 'Ratio / windings', { showOnLabel: 1, inName: true }), num('power', 'Power', 'W', { showOnLabel: 2 }), num('voltage', 'Primary voltage', 'V'), num('vout', 'Secondary voltage', 'V', { showOnLabel: 2 }), en('xfr_type', 'Type', ['mains', 'toroidal', 'audio', 'pulse', 'current', 'flyback', 'ethernet magnetics'])] },
      { code: 'AUD', name: 'Audio', noun: 'Audio', synonyms: ['speaker', 'speakers', 'buzzer', 'piezo', 'microphone', 'mic', 'audio', 'headphone', 'amplifier'], pictogram: 'speaker', paramSchema: [en('audio_type', 'Type', ['speaker', 'buzzer active', 'buzzer passive', 'piezo element', 'microphone electret', 'microphone MEMS', 'audio jack', 'amplifier module', 'DAC module', 'transducer'], { showOnLabel: 1, inName: true }), num('impedance', 'Impedance', 'Ω', { showOnLabel: 2, inName: true }), num('power', 'Power', 'W', { showOnLabel: 2 }), tx('dims', 'Dimensions'), num('voltage', 'Voltage', 'V')] },
      { code: 'RF', name: 'RF & antennas', noun: 'RF', synonyms: ['antenna', 'antennas', 'rf', 'sma', 'u.fl', 'lora', 'wifi antenna', 'coax', 'attenuator', 'rf module', 'nrf24', 'sdr'], pictogram: 'antenna', paramSchema: [en('rf_type', 'Type', ['antenna', 'pigtail', 'RF module', 'amplifier', 'attenuator', 'filter', 'splitter', 'SDR', 'adapter'], { showOnLabel: 1, inName: true }), tx('frequency_band', 'Frequency / band', { showOnLabel: 2, inName: true, enumValues: ['433 MHz', '868 MHz', '915 MHz', '1.5 GHz GPS', '2.4 GHz', '5 GHz', 'wideband', 'LTE'] }), tx('connector', 'Connector', { enumValues: ['SMA', 'RP-SMA', 'u.FL/IPEX', 'N', 'BNC', 'MCX', 'MMCX'], showOnLabel: 2 }), num('gain', 'Gain', 'dBi')] },
      { code: 'THRM', name: 'Thermal', noun: 'Thermal', synonyms: ['heatsink', 'heat sink', 'fan', 'fans', 'thermal pad', 'thermal paste', 'peltier', 'tec'], pictogram: 'fan', paramSchema: [en('thermal_type', 'Type', ['heatsink', 'fan', 'thermal pad', 'thermal paste', 'Peltier/TEC', 'heat pipe', 'thermal tape', 'blower'], { showOnLabel: 1, inName: true }), tx('dims', 'Dimensions', { showOnLabel: 2, inName: true }), num('voltage', 'Voltage', 'V', { showOnLabel: 2 }), tx('connector', 'Connector'), num('speed', 'Speed', 'rpm')] },
    ] },
    { code: 'PCB', name: 'PCBs & prototyping', synonyms: ['pcb', 'pcbs', 'board', 'protoboard', 'stripboard', 'perfboard', 'breadboard'], children: [
      { code: 'NEWPCB', name: 'Project PCBs', noun: 'PCB', synonyms: ['project pcb', 'bare board', 'jlcpcb', 'pcbway'], paramSchema: [tx('project', 'Project', { showOnLabel: 1, inName: true }), tx('revision', 'Revision', { showOnLabel: 2, inName: true }), tx('dims', 'Dimensions'), num('layers', 'Layers', ''), bool('assembled', 'Assembled'), tx('repo_url', 'Repo / design URL', { type: 'url' })] },
      { code: 'PROTO', name: 'Prototyping boards', noun: 'Prototyping board', synonyms: ['breadboard', 'stripboard', 'veroboard', 'perfboard', 'protoboard', 'proto board'], paramSchema: [en('proto_type', 'Type', ['breadboard', 'stripboard', 'perfboard', 'protoboard', 'adapter board', 'breakout'], { showOnLabel: 1, inName: true }), tx('dims', 'Dimensions', { showOnLabel: 2, inName: true }), tx('pitch', 'Pitch')] },
      { code: 'REPAIR', name: 'Repair parts', noun: 'Repair part', synonyms: ['repair', 'spare', 'spares', 'replacement'], paramSchema: [tx('for_device', 'For device', { showOnLabel: 1, inName: true }), tx('part_type', 'Part type', { showOnLabel: 2, inName: true })] },
    ] },
    { code: 'ELMAT', name: 'Electronics materials', synonyms: [], children: [
      { code: 'SOLDER', name: 'Solder & flux', noun: 'Solder', synonyms: ['solder', 'flux', 'solder paste', 'solder wire', 'tip tinner', 'desoldering', 'wick'], pictogram: 'spool', paramSchema: [en('solder_type', 'Type', ['solder wire', 'solder paste', 'flux pen', 'flux paste', 'liquid flux', 'desolder wick', 'solder bar', 'tip tinner', 'preform'], { showOnLabel: 1, inName: true }), tx('alloy', 'Alloy', { enumValues: ['Sn63Pb37', 'Sn60Pb40', 'SAC305', 'Sn99.3Cu0.7', 'Sn42Bi58', 'Sn96.5Ag3.5'], showOnLabel: 2, inName: true }), mm('diameter', 'Diameter', { showOnLabel: 2, inName: true }), tx('flux_type', 'Flux type', { enumValues: ['rosin RMA', 'no-clean', 'water soluble', 'RA'] }), num('mass', 'Weight', 'g'), num('temperature', 'Melting point', '°C')] },
      { code: 'CHEM', name: 'Cleaners & chemicals', noun: 'Chemical', synonyms: ['ipa', 'isopropyl', 'isopropanol', 'cleaner', 'contact cleaner', 'conformal coating', 'flux remover', 'deoxit', 'air duster'], paramSchema: [en('chem_type', 'Type', ['isopropyl alcohol', 'contact cleaner', 'flux remover', 'conformal coating', 'air duster', 'PCB cleaner', 'degreaser', 'potting compound', 'thermal paste'], { showOnLabel: 1, inName: true }), num('volume', 'Volume', 'L', { showOnLabel: 2 }), tx('brand', 'Brand')] },
      { code: 'HS', name: 'Heatshrink & sleeving', noun: 'Heatshrink', synonyms: ['heatshrink', 'heat shrink', 'heat-shrink', 'sleeving', 'braided sleeve', 'spiral wrap', 'cable sleeve'], pictogram: 'tube', paramSchema: [mm('diameter', 'Diameter (supplied)', { showOnLabel: 1, inName: true }), tx('ratio', 'Shrink ratio', { enumValues: ['2:1', '3:1', '4:1'], showOnLabel: 2, inName: true }), en('colour', 'Colour', ['black', 'red', 'clear', 'white', 'blue', 'yellow', 'green', 'assorted'], { showOnLabel: 2, inName: true }), bool('adhesive_lined', 'Adhesive lined'), num('length', 'Length', 'm'), en('hs_type', 'Type', ['heatshrink', 'braided sleeve', 'spiral wrap', 'split loom', 'kapton'])] },
    ] },
  ],
};

const COMPUTER: CategorySeed = {
  code: 'PC', name: 'Computer', labelStyle: 'solid', synonyms: ['computer', 'pc', 'laptop'],
  children: [
    { code: 'PCPARTS', mpnInName: true, name: 'Components', noun: 'PC component', synonyms: ['ram', 'ddr4', 'ddr5', 'ssd', 'nvme', 'hdd', 'gpu', 'graphics card', 'cpu', 'motherboard', 'psu', 'pcie', 'sata', 'm.2'], paramSchema: [en('part_type', 'Type', ['RAM', 'SSD', 'HDD', 'GPU', 'CPU', 'motherboard', 'PSU', 'cooler', 'network card', 'capture card', 'riser', 'case fan'], { showOnLabel: 1, inName: true }), tx('capacity', 'Capacity', { showOnLabel: 2, inName: true }), tx('interface', 'Interface', { enumValues: ['DDR3', 'DDR4', 'DDR5', 'SO-DIMM', 'SATA', 'NVMe M.2', 'PCIe x16', 'PCIe x1', 'USB'], showOnLabel: 2, inName: true }), tx('form_factor', 'Form factor'), tx('speed', 'Speed'), tx('brand', 'Brand'), tx('model', 'Model')] },
    { code: 'USB', name: 'USB & peripherals', noun: 'Peripheral', synonyms: ['mouse', 'keyboard', 'webcam', 'usb hub', 'dongle', 'usb stick', 'flash drive', 'sd card', 'microsd', 'card reader', 'headset'], paramSchema: [en('peripheral_type', 'Type', ['mouse', 'keyboard', 'USB hub', 'flash drive', 'SD card', 'microSD card', 'card reader', 'webcam', 'headset', 'dongle', 'receiver', 'USB cable', 'docking station'], { showOnLabel: 1, inName: true }), tx('capacity', 'Capacity', { showOnLabel: 2, inName: true }), tx('brand', 'Brand', { showOnLabel: 2 }), tx('model', 'Model'), tx('interface', 'Interface')] },
    { code: 'PCTOOLS', name: 'Adapters & repair', noun: 'Adapter', synonyms: ['adapter', 'adaptor', 'hdmi adapter', 'displayport', 'usb adapter', 'otg', 'sata adapter', 'thermal pad', 'laptop screw', 'bios programmer'], paramSchema: [tx('from', 'From', { showOnLabel: 1, inName: true }), tx('to', 'To', { showOnLabel: 1, inName: true }), en('adapter_type', 'Type', ['video adapter', 'USB adapter', 'storage adapter', 'network adapter', 'power adapter', 'programmer', 'repair kit', 'test board'])] },
  ],
};

const MECH: CategorySeed = {
  code: 'ME', name: 'Mechanical', labelStyle: 'outline', synonyms: ['mechanical', 'mech'],
  children: [
    { code: 'BRG', name: 'Bearings', noun: 'Bearing', synonyms: ['bearing', 'bearings', '608', '625', '6000', 'ball bearing', 'bushing'], pictogram: 'bearing', paramSchema: [tx('bearing_size', 'Size (ID×OD×W)', { showOnLabel: 1, inName: true, help: 'e.g. 8×22×7', match: 'exact' }), tx('designation', 'Designation', { enumValues: ['608', '625', '626', '683', '684', '685', '686', '688', '693', '694', '695', '696', '6000', '6001', '6002', '6200', '6201', '6202', 'F623', 'F688', 'MR105', 'MR115', 'MR126'], showOnLabel: 2, inName: true }), en('bearing_type', 'Type', ['deep groove ball', 'flanged', 'thrust', 'needle', 'tapered roller', 'linear', 'pillow block', 'bushing/bronze', 'igus plain', 'angular contact', 'self-aligning']), en('seals', 'Seals', ['2RS', 'ZZ', 'open', 'RS']), en('material', 'Material', ['chrome steel', 'stainless', 'ceramic hybrid', 'full ceramic', 'plastic']), mm('id', 'Inner diameter'), mm('od', 'Outer diameter'), mm('width', 'Width')] },
    { code: 'SPR', name: 'Springs', noun: 'Spring', synonyms: ['spring', 'springs', 'compression spring', 'extension spring', 'torsion spring'], pictogram: 'spring', paramSchema: [en('spring_type', 'Type', ['compression', 'extension', 'torsion', 'wave', 'gas strut', 'constant force', 'disc/belleville'], { showOnLabel: 2, inName: true }), mm('od', 'Outer diameter', { showOnLabel: 1, inName: true }), mm('length', 'Free length', { showOnLabel: 1, inName: true }), mm('wire_d', 'Wire diameter', { showOnLabel: 2 }), tx('rate', 'Rate / force'), en('material', 'Material', ['music wire', 'stainless', 'phosphor bronze'])] },
    { code: 'GEAR', name: 'Gears, pulleys & belts', noun: 'Gear', synonyms: ['gear', 'gears', 'pulley', 'pulleys', 'belt', 'belts', 'gt2', 'timing belt', 'sprocket', 'rack', 'idler'], pictogram: 'gear', paramSchema: [en('drive_type', 'Type', ['spur gear', 'bevel gear', 'worm', 'rack', 'GT2 pulley', 'GT3 pulley', 'HTD pulley', 'idler', 'timing belt', 'V-belt', 'sprocket', 'chain', 'planetary'], { showOnLabel: 2, inName: true }), num('teeth', 'Teeth', '', { showOnLabel: 1, inName: true, match: 'exact' }), tx('module_pitch', 'Module / pitch', { enumValues: ['GT2 2mm', 'GT3 3mm', 'HTD 3M', 'HTD 5M', 'mod 0.5', 'mod 1', 'mod 1.5', 'mod 2', 'MXL', 'T5'], showOnLabel: 2, inName: true }), mm('bore', 'Bore', { showOnLabel: 2, inName: true }), mm('width', 'Width'), mm('length', 'Belt length'), en('material', 'Material', ['steel', 'aluminium', 'brass', 'POM/acetal', 'nylon', 'rubber/fibreglass', 'PU'])] },
    { code: 'SHFT', name: 'Shafts & couplers', noun: 'Shaft', synonyms: ['shaft', 'shafts', 'rod', 'coupler', 'coupling', 'flex coupler', 'shaft collar', 'd-shaft', 'axle'], pictogram: 'shaft', paramSchema: [en('shaft_type', 'Type', ['smooth shaft', 'D-shaft', 'keyed shaft', 'flexible coupler', 'rigid coupler', 'jaw coupler', 'shaft collar', 'universal joint', 'hub', 'axle'], { showOnLabel: 2, inName: true }), mm('diameter', 'Diameter / bore', { showOnLabel: 1, inName: true }), mm('bore2', 'Second bore', { showOnLabel: 1 }), mm('length', 'Length', { showOnLabel: 2, inName: true }), en('material', 'Material', ['steel', 'stainless', 'hardened steel', 'aluminium', 'brass', 'carbon fibre'])] },
    { code: 'MAG', name: 'Magnets', noun: 'Magnet', synonyms: ['magnet', 'magnets', 'neodymium', 'ndfeb', 'ferrite magnet'], pictogram: 'magnet', paramSchema: [tx('dims', 'Dimensions', { showOnLabel: 1, inName: true, help: 'e.g. 10×3 disc, 10×5×2 block' }), en('shape', 'Shape', ['disc', 'block', 'ring', 'cylinder', 'sphere', 'countersunk', 'pot', 'hook'], { showOnLabel: 2, inName: true }), en('grade', 'Grade', ['N35', 'N42', 'N45', 'N48', 'N50', 'N52', 'ferrite', 'SmCo', 'flexible'], { showOnLabel: 2, inName: true }), tx('coating', 'Coating', { enumValues: ['Ni-Cu-Ni', 'epoxy', 'gold', 'rubber'] }), tx('pull_force', 'Pull force')] },
    { code: 'HNG', name: 'Hinges, latches & handles', noun: 'Hardware', synonyms: ['hinge', 'hinges', 'latch', 'latches', 'handle', 'handles', 'catch', 'magnetic catch', 'knob', 'caster', 'castor', 'feet', 'rubber foot'], paramSchema: [en('hw_type', 'Type', ['hinge', 'latch', 'handle', 'knob', 'catch', 'caster', 'foot', 'hasp', 'lock', 'gas strut', 'drawer slide', 'bumper'], { showOnLabel: 1, inName: true }), tx('dims', 'Dimensions', { showOnLabel: 2, inName: true }), en('material', 'Material', ['steel', 'stainless', 'brass', 'aluminium', 'zinc', 'nylon', 'rubber']), tx('finish', 'Finish')] },
    { code: 'LIN', name: 'Linear motion', noun: 'Linear', synonyms: ['linear rail', 'lead screw', 'leadscrew', 'ball screw', 'linear bearing', 'lm8uu', 'mgn12', 'rod', 'smooth rod', 'stepper', 'nema 17', 'servo', 'motor'], pictogram: 'rail', paramSchema: [en('lin_type', 'Type', ['linear rail', 'rail carriage', 'lead screw', 'lead nut', 'ball screw', 'linear bearing', 'smooth rod', 'rod holder', 'stepper motor', 'servo', 'DC motor', 'BLDC motor', 'gearbox', 'actuator', 'solenoid'], { showOnLabel: 1, inName: true }), tx('size', 'Size / designation', { enumValues: ['MGN9', 'MGN12', 'MGN15', 'HGR15', 'LM8UU', 'LM8LUU', 'LM10UU', 'LM12UU', 'T8 2mm lead', 'T8 8mm lead', 'SFU1204', 'NEMA 8', 'NEMA 11', 'NEMA 14', 'NEMA 17', 'NEMA 23', 'SG90', 'MG996R'], showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 2, inName: true }), mm('diameter', 'Diameter'), num('voltage', 'Voltage', 'V'), num('current', 'Current', 'A'), tx('torque', 'Torque'), tx('steps', 'Steps / gear ratio')] },
  ],
};

const PRINT3D: CategorySeed = {
  code: '3D', name: '3D printing & materials', labelStyle: 'outline', synonyms: ['3d', '3d printing', 'printer'],
  children: [
    { code: 'FIL', name: 'Filament', noun: 'Filament', synonyms: ['filament', 'pla', 'petg', 'abs', 'tpu', 'asa', 'nylon filament', 'spool'], pictogram: 'spool', paramSchema: [en('material', 'Material', ['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'nylon', 'PC', 'PVA', 'HIPS', 'CF-PLA', 'CF-PETG', 'CF-nylon', 'wood PLA', 'silk PLA', 'matte PLA'], { showOnLabel: 1, inName: true }), tx('colour', 'Colour', { showOnLabel: 1, inName: true }), tx('brand', 'Brand', { showOnLabel: 2, inName: true }), mm('diameter', 'Diameter', { enumValues: ['1.75', '2.85'] }), num('mass', 'Net weight', 'g', { showOnLabel: 2 }), tx('temperature', 'Nozzle temp'), tx('bed_temp', 'Bed temp'), tx('spool_type', 'Spool', { enumValues: ['plastic', 'cardboard', 'refill', 'Bambu'] }), bool('opened', 'Opened'), tx('dried', 'Last dried')] },
    { code: 'RESIN', name: 'Resin', noun: 'Resin', synonyms: ['resin', 'uv resin', 'sla', 'msla'], paramSchema: [tx('resin_type', 'Type', { enumValues: ['standard', 'ABS-like', 'tough', 'flexible', 'water washable', 'castable', 'dental', 'high temp'], showOnLabel: 1, inName: true }), tx('colour', 'Colour', { showOnLabel: 1, inName: true }), tx('brand', 'Brand', { showOnLabel: 2, inName: true }), num('volume', 'Volume', 'L', { showOnLabel: 2 }), tx('wavelength', 'Wavelength')] },
    { code: 'SHEET', name: 'Sheet stock', noun: 'Sheet', synonyms: ['sheet', 'acrylic', 'plywood', 'mdf', 'aluminium sheet', 'plate', 'perspex', 'polycarbonate', 'foam board'], paramSchema: [en('material', 'Material', ['acrylic', 'polycarbonate', 'plywood', 'MDF', 'aluminium', 'steel', 'brass', 'copper', 'HDPE', 'foam', 'cardboard', 'ABS', 'FR4', 'glass', 'rubber', 'cork'], { showOnLabel: 1, inName: true }), mm('thickness', 'Thickness', { showOnLabel: 1, inName: true }), tx('dims', 'Sheet size', { showOnLabel: 2, inName: true }), tx('colour', 'Colour / finish', { showOnLabel: 2 })] },
    { code: 'ROD', name: 'Rod, tube & extrusion', noun: 'Rod', synonyms: ['rod', 'tube', 'tubing', 'extrusion', '2020', '2040', 'v-slot', 'aluminium extrusion', 'bar', 'angle', 'carbon tube', 'brass tube', 'dowel'], paramSchema: [en('stock_type', 'Type', ['round rod', 'round tube', 'square tube', 'rectangular tube', 'angle', 'flat bar', 'hex bar', '2020 extrusion', '2040 extrusion', '3030 extrusion', '4040 extrusion', 'V-slot 2020', 'V-slot 2040', 'channel', 'dowel'], { showOnLabel: 1, inName: true }), en('material', 'Material', ['aluminium', 'steel', 'stainless', 'brass', 'copper', 'carbon fibre', 'acrylic', 'PTFE', 'silicone', 'nylon', 'wood', 'PVC'], { showOnLabel: 2, inName: true }), tx('dims', 'Section (OD×wall or W×H)', { showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 2, inName: true })] },
    { code: '3DACC', mpnInName: true, name: 'Printer parts & accessories', noun: '3D printer part', synonyms: ['nozzle', 'nozzles', 'hotend', 'extruder', 'ptfe tube', 'bowden', 'build plate', 'pei', 'thermistor', 'heater cartridge', 'bed spring', 'print bed'], paramSchema: [en('part_type', 'Type', ['nozzle', 'hotend', 'heatbreak', 'heater block', 'heater cartridge', 'thermistor', 'extruder', 'PTFE tube', 'pneumatic fitting', 'build plate', 'PEI sheet', 'belt', 'fan', 'silicone sock', 'glue stick', 'scraper', 'AMS part'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true, enumValues: ['0.2 mm', '0.4 mm', '0.6 mm', '0.8 mm', '1.0 mm'] }), tx('material', 'Material', { enumValues: ['brass', 'hardened steel', 'stainless', 'tungsten carbide', 'CHT', 'ruby'] }), tx('compat', 'Compatible printer', { showOnLabel: 2, inName: true }), tx('thread', 'Thread', { enumValues: ['M6', 'V6', 'MK8', 'Volcano', 'Revo', 'Bambu'] })] },
  ],
};

const CHEMICALS: CategorySeed = {
  code: 'CH', name: 'Adhesives, chemicals & consumables', labelStyle: 'black-corner', synonyms: ['consumable', 'consumables', 'chemical', 'chemicals'],
  children: [
    { code: 'ADH', name: 'Adhesives', noun: 'Adhesive', synonyms: ['glue', 'adhesive', 'adhesives', 'epoxy', 'superglue', 'super glue', 'ca glue', 'cyanoacrylate', 'hot glue', 'silicone sealant', 'threadlocker', 'loctite', 'pva', 'contact adhesive'], paramSchema: [en('adhesive_type', 'Type', ['cyanoacrylate', 'epoxy 2-part', 'epoxy putty', 'hot melt', 'PVA', 'contact adhesive', 'silicone sealant', 'threadlocker', 'UV cure', 'polyurethane', 'spray adhesive', 'construction adhesive', 'tape adhesive', 'solvent cement', 'JB Weld', 'wood glue'], { showOnLabel: 1, inName: true }), tx('brand', 'Brand / product', { showOnLabel: 2, inName: true }), tx('viscosity', 'Viscosity / grade', { enumValues: ['thin', 'medium', 'thick', 'gel', 'blue 243', 'red 271', 'purple 222', 'green 290'] }), num('volume', 'Volume', 'L'), num('mass', 'Weight', 'g'), tx('opened', 'Opened date'), tx('expiry', 'Expiry')] },
    { code: 'LUB', name: 'Lubricants & oils', noun: 'Lubricant', synonyms: ['lubricant', 'lube', 'grease', 'oil', 'wd40', 'wd-40', 'ptfe spray', 'silicone grease', 'penetrating oil', 'dry lube'], paramSchema: [en('lube_type', 'Type', ['grease', 'oil', 'PTFE dry lube', 'silicone grease', 'penetrating oil', 'lithium grease', 'machine oil', 'chain lube', 'dielectric grease', 'anti-seize', 'cutting fluid'], { showOnLabel: 1, inName: true }), tx('brand', 'Brand / product', { showOnLabel: 2, inName: true }), num('volume', 'Volume', 'L'), num('mass', 'Weight', 'g')] },
    { code: 'SOL', name: 'Solder & flux (chem)', noun: 'Solder', synonyms: [], paramSchema: [en('solder_type', 'Type', ['solder wire', 'solder paste', 'flux'], { showOnLabel: 1, inName: true }), tx('alloy', 'Alloy', { showOnLabel: 2, inName: true }), mm('diameter', 'Diameter', { showOnLabel: 2 })] },
    { code: 'TAPE', name: 'Tape', noun: 'Tape', synonyms: ['tape', 'tapes', 'kapton', 'electrical tape', 'duct tape', 'double sided', 'masking tape', 'vhb', 'gaffer', 'ptfe tape', 'copper tape', 'foam tape'], paramSchema: [en('tape_type', 'Type', ['electrical/PVC', 'Kapton/polyimide', 'double-sided', 'VHB', 'masking', 'duct/gaffer', 'PTFE thread seal', 'copper foil', 'aluminium foil', 'foam', 'packing', 'self-amalgamating', 'cloth/harness', 'glass fibre', 'anti-slip', 'reflective', 'magnetic'], { showOnLabel: 1, inName: true }), mm('width', 'Width', { showOnLabel: 1, inName: true }), num('length', 'Length', 'm', { showOnLabel: 2 }), en('colour', 'Colour', ['black', 'clear', 'white', 'yellow', 'red', 'blue', 'green', 'amber', 'silver'], { showOnLabel: 2, inName: true }), tx('brand', 'Brand')] },
    { code: 'TIES', name: 'Cable ties & management', noun: 'Cable tie', synonyms: ['cable tie', 'cable ties', 'zip tie', 'zip ties', 'tie wrap', 'velcro', 'hook and loop', 'cable clip', 'p-clip', 'cable gland', 'grommet', 'cable mount', 'cable organiser'], paramSchema: [en('tie_type', 'Type', ['cable tie nylon', 'cable tie stainless', 'releasable tie', 'hook & loop strap', 'cable clip', 'P-clip', 'cable gland', 'grommet', 'adhesive mount', 'cable tidy', 'spiral wrap', 'cable chain'], { showOnLabel: 1, inName: true }), mm('length', 'Length', { showOnLabel: 1, inName: true }), mm('width', 'Width', { showOnLabel: 2, inName: true }), en('colour', 'Colour', ['black', 'natural/white', 'red', 'blue', 'green', 'yellow', 'assorted'], { showOnLabel: 2 }), tx('thread', 'Gland thread', { enumValues: ['PG7', 'PG9', 'PG11', 'PG13.5', 'M12', 'M16', 'M20', 'M25'] })] },
    { code: 'LBL', name: 'Labels & label media', noun: 'Label', synonyms: ['label', 'labels', 'label roll', 'zebra labels', 'ribbon', 'label tape', 'dymo', 'brother tape', 'thermal transfer ribbon'], paramSchema: [en('label_type', 'Type', ['thermal transfer roll', 'direct thermal roll', 'thermal transfer ribbon', 'label tape cassette', 'sheet labels', 'cable labels', 'heatshrink labels', 'warning labels', 'blank stickers'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true, enumValues: ['1x1"', '2x1"', '3x3"', '4x2"', '4x6"', '12 mm', '24 mm', '110 mm × 74 m'] }), tx('material', 'Material', { enumValues: ['paper', 'polypropylene', 'polyester', 'vinyl', 'wax ribbon', 'wax/resin ribbon', 'resin ribbon'] }), num('count', 'Labels per roll', ''), tx('brand', 'Brand')] },
    { code: 'ABR', name: 'Abrasives & finishing', noun: 'Abrasive', synonyms: ['sandpaper', 'abrasive', 'abrasives', 'wet and dry', 'polishing compound', 'scotchbrite', 'steel wool', 'sanding disc', 'flap disc', 'cutting disc', 'grinding disc', 'wire wheel'], paramSchema: [en('abrasive_type', 'Type', ['sandpaper sheet', 'sanding disc', 'sanding belt', 'wet & dry', 'flap disc', 'cutting disc', 'grinding disc', 'wire wheel', 'polishing compound', 'polishing wheel', 'steel wool', 'Scotch-Brite', 'sanding sponge', 'deburring tool'], { showOnLabel: 1, inName: true }), tx('grit', 'Grit', { showOnLabel: 1, inName: true, enumValues: ['40', '60', '80', '120', '180', '240', '320', '400', '600', '800', '1000', '1500', '2000', '3000'] }), mm('diameter', 'Diameter', { showOnLabel: 2, inName: true }), tx('bore', 'Bore / mount', { enumValues: ['22.23 mm', 'hook & loop', 'PSA', '1/4" shank', '6 mm shank', '3 mm shank'] }), tx('material', 'Abrasive material')] },
    { code: 'PAINT', name: 'Paints & coatings', noun: 'Paint', synonyms: ['paint', 'spray paint', 'primer', 'varnish', 'lacquer', 'filler', 'putty', 'stain', 'wax', 'coating'], paramSchema: [en('paint_type', 'Type', ['spray paint', 'primer', 'enamel', 'acrylic', 'varnish', 'lacquer', 'clear coat', 'filler', 'wood stain', 'wax', 'powder coat', 'plasti-dip', 'marker'], { showOnLabel: 1, inName: true }), tx('colour', 'Colour', { showOnLabel: 1, inName: true }), tx('finish', 'Finish', { enumValues: ['matt', 'satin', 'gloss', 'metallic'] }), tx('brand', 'Brand', { showOnLabel: 2 }), num('volume', 'Volume', 'L')] },
    { code: 'PPE', name: 'Safety & PPE', noun: 'PPE', synonyms: ['gloves', 'nitrile gloves', 'safety glasses', 'goggles', 'mask', 'respirator', 'filter', 'ear defenders', 'earplugs', 'first aid', 'ppe'], paramSchema: [en('ppe_type', 'Type', ['nitrile gloves', 'latex gloves', 'work gloves', 'safety glasses', 'goggles', 'face shield', 'dust mask', 'respirator', 'respirator filter', 'ear defenders', 'earplugs', 'first aid', 'knee pads', 'apron'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 2, inName: true }), tx('rating', 'Rating', { enumValues: ['FFP2', 'FFP3', 'P3', 'A2P3', 'EN166'] }), tx('brand', 'Brand')] },
  ],
};

const HARDWARE: CategorySeed = {
  code: 'HW', name: 'Hardware', labelStyle: 'double-rule', synonyms: ['hardware store', 'diy'],
  children: [
    { code: 'BRKT', name: 'Brackets & plates', noun: 'Bracket', synonyms: ['bracket', 'brackets', 'angle bracket', 'corner brace', 'mending plate', 'shelf bracket', 'l bracket', 't-plate', 'joist hanger', 'flat plate', 'corner bracket', 't-slot'], paramSchema: [en('bracket_type', 'Type', ['angle bracket', 'corner brace', 'flat/mending plate', 'T-plate', 'shelf bracket', 'joist hanger', 'T-slot corner', 'T-slot plate', 'T-slot nut', 'mounting plate', 'gusset', 'pipe clamp', 'saddle clip'], { showOnLabel: 1, inName: true }), tx('dims', 'Dimensions', { showOnLabel: 1, inName: true }), en('material', 'Material', ['zinc steel', 'galvanised', 'stainless', 'aluminium', 'brass', 'black steel', 'nylon'], { showOnLabel: 2 }), tx('hole_size', 'Hole size')] },
    { code: 'PL', name: 'Plumbing', noun: 'Plumbing fitting', synonyms: ['plumbing', 'pipe', 'pipes', 'fitting', 'fittings', 'elbow', 'tee', 'valve', 'tap', 'hose', 'hose clip', 'jubilee clip', 'olive', 'compression fitting', 'push fit', 'bsp', 'npt', 'nipple', 'bush', 'reducer', 'pneumatic', 'barb'], pictogram: 'pipe', paramSchema: [en('fitting_type', 'Type', ['elbow', 'tee', 'straight coupler', 'reducer', 'adapter', 'bush', 'nipple', 'cap/plug', 'valve ball', 'valve gate', 'valve check', 'tap', 'hose barb', 'hose clip', 'push-fit', 'compression', 'olive', 'union', 'flange', 'pneumatic push-in', 'quick connect', 'hose', 'pipe', 'manifold', 'gauge', 'washer/seal', 'O-ring', 'float valve', 'trap', 'isolation valve'], { showOnLabel: 2, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true, help: 'Nominal size: 1/2", 3/4", 15 mm, 22 mm, 6 mm hose', enumValues: ['1/8"', '1/4"', '3/8"', '1/2"', '3/4"', '1"', '1 1/4"', '1 1/2"', '2"', '10 mm', '15 mm', '22 mm', '28 mm', '32 mm', '40 mm', '4 mm', '6 mm', '8 mm', '12 mm'] }), en('thread_standard', 'Thread standard', ['BSP', 'BSPP (G)', 'BSPT (R)', 'NPT', 'metric', 'compression', 'push-fit', 'solvent weld', 'barb', 'none'], { showOnLabel: 2, inName: true, help: 'BSP is the default for plumbing' }), tx('size2', 'Second size (reducers)', { showOnLabel: 2, inName: true }), en('gender', 'Gender', ['male', 'female', 'M-F', 'F-F', 'M-M']), en('material', 'Material', ['brass', 'chrome brass', 'stainless', 'copper', 'PVC', 'ABS', 'PEX', 'polypropylene', 'nylon', 'galvanised', 'rubber', 'silicone', 'EPDM', 'nitrile'], { showOnLabel: 3 }), tx('pressure_rating', 'Pressure rating'), en('application', 'Application', ['water', 'gas', 'pneumatic', 'hydraulic', 'drainage', 'garden', 'aquarium', 'fuel'])] },
    { code: 'ELEC', name: 'Electrical (mains)', noun: 'Electrical', synonyms: ['mains', 'socket', 'plug', 'light switch', 'junction box', 'wago', 'choc block', 'consumer unit', 'mcb', 'rcd', 'bulb', 'lamp', 'extension lead', 'fuse 13a', 'cable clips', 'twin and earth', 'conduit', 'back box'], paramSchema: [en('elec_type', 'Type', ['socket', 'plug', 'light switch', 'junction box', 'connector block', 'Wago', 'MCB', 'RCD', 'bulb', 'lamp holder', 'extension lead', 'fuse plug 13A', 'cable clip', 'back box', 'faceplate', 'conduit', 'trunking', 'mains cable', 'batten', 'smart plug', 'transformer/driver'], { showOnLabel: 1, inName: true }), tx('rating', 'Rating', { showOnLabel: 2, inName: true }), tx('size', 'Size', { showOnLabel: 2 }), tx('colour', 'Colour'), tx('fitting', 'Bulb fitting', { enumValues: ['E27', 'E14', 'B22', 'GU10', 'G9', 'G4', 'MR16', 'GU5.3', 'G13 T8', '2D'] })] },
    { code: 'HWO', name: 'Other hardware', noun: 'Hardware', synonyms: ['hook', 'hooks', 'eye', 'chain', 'rope', 'cord', 'bungee', 'carabiner', 'shackle', 'wire rope', 'turnbuckle', 'pulley block', 'strap', 'ratchet strap', 'elastic'], paramSchema: [en('hw_type', 'Type', ['hook', 'eye', 'chain', 'rope', 'cord', 'bungee', 'carabiner', 'shackle', 'wire rope', 'ferrule', 'thimble', 'turnbuckle', 'strap', 'buckle', 'D-ring', 'swivel', 'elastic', 'webbing', 'velcro', 'mesh', 'net'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true }), num('length', 'Length', 'm', { showOnLabel: 2 }), en('material', 'Material', ['steel', 'stainless', 'galvanised', 'brass', 'nylon', 'polyester', 'polypropylene', 'aluminium', 'rubber'], { showOnLabel: 2 }), tx('rating', 'Load rating')] },
    { code: 'SEAL', name: 'Seals, O-rings & gaskets', noun: 'Seal', synonyms: ['o-ring', 'o ring', 'oring', 'gasket', 'seal', 'seals', 'oil seal', 'x-ring', 'quad ring'], pictogram: 'washer', paramSchema: [en('seal_type', 'Type', ['O-ring', 'X-ring', 'oil seal', 'gasket', 'bonded washer', 'lip seal', 'wiper', 'V-ring'], { showOnLabel: 2, inName: true }), tx('dims', 'Size (ID×CS or ID×OD×W)', { showOnLabel: 1, inName: true }), en('material', 'Material', ['NBR/nitrile', 'FKM/Viton', 'silicone', 'EPDM', 'PTFE', 'PU', 'neoprene', 'cork', 'fibre', 'copper'], { showOnLabel: 2, inName: true }), tx('hardness', 'Hardness (Shore)'), tx('standard', 'Standard', { enumValues: ['BS', 'AS568', 'metric', 'JIS'] })] },
  ],
};

const TOOLS: CategorySeed = {
  code: 'TL', name: 'Tools & accessories', labelStyle: 'solid', synonyms: ['tool', 'tools'],
  children: [
    { code: 'BIT', name: 'Driver bits', noun: 'Bit', synonyms: ['bit', 'bits', 'screwdriver bit', 'torx bit', 'hex bit', 'phillips bit', 'pozi bit', 'nut driver', 'bit holder', 'socket'], pictogram: 'bit', paramSchema: [en('bit_type', 'Type', ['Torx', 'Phillips', 'Pozi', 'slotted', 'hex', 'square/Robertson', 'security Torx', 'tri-wing', 'spanner', 'nut driver', 'socket', 'bit holder', 'extension', 'adapter'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true, enumValues: ['T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T15', 'T20', 'T25', 'T27', 'T30', 'T40', 'PH0', 'PH1', 'PH2', 'PH3', 'PZ1', 'PZ2', 'PZ3', 'H1.5', 'H2', 'H2.5', 'H3', 'H4', 'H5', 'H6', 'H8', 'SL4', 'SL5.5', 'SL6.5'] }), mm('length', 'Length', { showOnLabel: 2, inName: true }), en('shank', 'Shank', ['1/4" hex', '4 mm hex', '5/16" hex', '1/4" square', '3/8" square', '1/2" square'], { showOnLabel: 2 }), tx('brand', 'Brand'), bool('impact', 'Impact rated')] },
    { code: 'DRL', name: 'Drill bits', noun: 'Drill bit', synonyms: ['drill bit', 'drill bits', 'drill', 'hss', 'masonry bit', 'spade bit', 'forstner', 'hole saw', 'step drill', 'countersink', 'brad point', 'sds'], pictogram: 'drill', paramSchema: [mm('diameter', 'Diameter', { showOnLabel: 1, inName: true, match: 'exact', enumValues: ['1', '1.5', '2', '2.5', '3', '3.2', '3.3', '3.5', '4', '4.2', '4.5', '5', '5.5', '6', '6.5', '6.8', '7', '8', '8.5', '9', '10', '10.2', '12', '13'] }), en('drill_type', 'Type', ['HSS twist', 'cobalt', 'carbide', 'masonry', 'SDS', 'wood brad point', 'spade', 'auger', 'Forstner', 'hole saw', 'step', 'countersink', 'centre drill', 'PCB micro', 'tile/glass', 'reamer', 'left hand'], { showOnLabel: 2, inName: true }), mm('length', 'Length', { showOnLabel: 2 }), en('shank', 'Shank', ['straight', 'reduced', '1/4" hex', 'SDS-plus', 'SDS-max', '3.175 mm', 'Morse taper']), tx('coating', 'Coating', { enumValues: ['bright', 'black oxide', 'TiN', 'TiAlN', 'cobalt'] }), tx('brand', 'Brand')] },
    { code: 'TAP', name: 'Taps & dies', noun: 'Tap', synonyms: ['tap', 'taps', 'die', 'dies', 'tap and die', 'thread cutting', 'tap wrench', 'thread repair', 'helicoil tap'], paramSchema: [fastenerThread(), en('tap_type', 'Type', ['taper tap', 'plug/second tap', 'bottoming tap', 'spiral flute', 'spiral point', 'forming tap', 'die', 'die nut', 'tap wrench', 'die holder', 'thread file', 'thread repair kit'], { showOnLabel: 2, inName: true }), THREAD_PITCH, tx('material', 'Material', { enumValues: ['HSS', 'carbon steel', 'HSS-E cobalt', 'carbide'] }), tx('brand', 'Brand')] },
    { code: 'BLD', name: 'Blades & cutting', noun: 'Blade', synonyms: ['blade', 'blades', 'saw blade', 'jigsaw blade', 'hacksaw blade', 'stanley blade', 'scalpel blade', 'multitool blade', 'oscillating blade', 'reciprocating blade', 'router bit', 'end mill', 'cutter', 'knife'], paramSchema: [en('blade_type', 'Type', ['jigsaw blade', 'reciprocating blade', 'circular saw blade', 'hacksaw blade', 'bandsaw blade', 'oscillating multitool blade', 'utility/Stanley blade', 'scalpel blade', 'hobby knife blade', 'router bit', 'end mill', 'engraving bit', 'burr', 'scraper blade', 'plane blade', 'chisel', 'rotary tool accessory', 'knife'], { showOnLabel: 1, inName: true }), tx('size', 'Size / dims', { showOnLabel: 1, inName: true }), tx('teeth', 'Teeth / TPI', { showOnLabel: 2, inName: true }), tx('fit', 'Fitting', { enumValues: ['T-shank', 'U-shank', 'Starlock', 'OIS', '1/2" recip', '30 mm bore', '20 mm bore', '1/4" shank', '8 mm shank', '1/8" shank', '3.175 mm', '6 mm', 'No. 11', 'No. 10'] }), tx('material', 'Material / for', { enumValues: ['wood', 'metal', 'bi-metal', 'carbide', 'HSS', 'diamond', 'multi-material', 'plastic'] }), tx('brand', 'Brand')] },
    { code: 'MEAS', name: 'Measuring & marking', noun: 'Measuring tool', synonyms: ['caliper', 'calipers', 'micrometer', 'ruler', 'rule', 'tape measure', 'square', 'level', 'gauge', 'feeler gauge', 'thread gauge', 'pencil', 'marker', 'scribe', 'multimeter', 'probe', 'test lead'], paramSchema: [en('meas_type', 'Type', ['caliper', 'micrometer', 'rule', 'tape measure', 'square', 'level', 'feeler gauge', 'thread gauge', 'radius gauge', 'dial indicator', 'protractor', 'scribe', 'marker', 'pencil', 'multimeter', 'test lead', 'probe', 'clamp meter', 'thermometer', 'scale/balance', 'laser measure'], { showOnLabel: 1, inName: true }), tx('range', 'Range / size', { showOnLabel: 2, inName: true }), tx('brand', 'Brand', { showOnLabel: 2 }), tx('model', 'Model')] },
    { code: 'HAND', name: 'Hand tools', noun: 'Hand tool', synonyms: ['screwdriver', 'pliers', 'spanner', 'wrench', 'hammer', 'allen key', 'hex key', 'socket set', 'ratchet', 'file', 'clamp', 'vice', 'tweezers', 'cutters', 'strippers', 'crimper', 'crimp tool', 'hex key set'], paramSchema: [en('tool_type', 'Type', ['screwdriver', 'screwdriver set', 'pliers', 'side cutters', 'wire strippers', 'crimp tool', 'spanner', 'adjustable wrench', 'socket set', 'ratchet', 'hex key', 'hex key set', 'Torx key set', 'hammer', 'mallet', 'file', 'rasp', 'clamp', 'vice', 'tweezers', 'pick/hook', 'punch', 'chisel', 'hacksaw', 'hand saw', 'tap wrench', 'pry bar', 'scraper', 'deburring tool', 'rivet gun', 'glue gun', 'soldering iron', 'heat gun', 'helping hands', 'magnifier'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true }), tx('brand', 'Brand', { showOnLabel: 2, inName: true }), tx('model', 'Model')] },
    { code: 'MAKITA', mpnInName: true, name: 'Makita accessories', noun: 'Makita accessory', synonyms: ['makita', 'lxt', 'cxt', 'xgt', 'makpac'], paramSchema: [en('acc_type', 'Type', ['battery', 'charger', 'adapter', 'case/Makpac', 'blade', 'bit', 'chuck', 'dust extraction', 'guide', 'base', 'belt', 'brush', 'spare part', 'accessory'], { showOnLabel: 1, inName: true }), tx('model', 'Model / part no.', { showOnLabel: 1, inName: true }), tx('platform', 'Platform', { enumValues: ['LXT 18V', 'CXT 12V', 'XGT 40V', 'corded'], showOnLabel: 2, inName: true }), tx('for_tool', 'For tool'), tx('capacity', 'Capacity (Ah)')] },
    { code: 'TOOLS', mpnInName: true, name: 'Power tools', noun: 'Power tool', synonyms: ['power tool', 'power tools', 'grinder', 'angle grinder', 'drill driver', 'impact driver', 'circular saw', 'jigsaw', 'router', 'sander', 'multitool', 'dremel', 'rotary tool', 'heat gun', 'soldering station', 'hot air', 'air compressor', 'nail gun', 'planer', 'mitre saw', 'table saw', 'bandsaw', 'lathe', 'cnc'], paramSchema: [en('tool_type', 'Type', ['drill driver', 'impact driver', 'impact wrench', 'angle grinder', 'circular saw', 'jigsaw', 'reciprocating saw', 'mitre saw', 'table saw', 'bandsaw', 'router', 'trim router', 'sander', 'planer', 'multitool', 'rotary tool', 'heat gun', 'soldering station', 'hot air station', 'glue gun', 'air compressor', 'nail gun', 'vacuum', 'lathe', 'mill', 'CNC', 'laser', '3D printer', 'bench grinder', 'pillar drill', 'polisher', 'blower', 'strimmer', 'hedge trimmer', 'chainsaw', 'pressure washer'], { showOnLabel: 1, inName: true }), tx('brand', 'Brand', { showOnLabel: 1, inName: true }), tx('model', 'Model', { showOnLabel: 2, inName: true }), tx('voltage', 'Voltage / power', { showOnLabel: 2 }), tx('serial', 'Serial number'), tx('purchased', 'Purchased'), tx('manual_url', 'Manual URL', { type: 'url' })] },
    { code: 'TLACC', name: 'Tool accessories & consumables', noun: 'Tool accessory', synonyms: ['sanding pad', 'backing pad', 'collet', 'chuck', 'arbor', 'mandrel', 'guide rail', 'dust bag', 'vacuum bag', 'filter', 'battery adapter', 'carbon brushes', 'soldering tip', 'tip'], paramSchema: [en('acc_type', 'Type', ['soldering tip', 'collet', 'chuck', 'arbor/mandrel', 'backing pad', 'guide rail', 'dust bag', 'vacuum filter', 'carbon brushes', 'battery', 'charger', 'case', 'spare part', 'nozzle', 'fence', 'jig'], { showOnLabel: 1, inName: true }), tx('for_tool', 'For tool', { showOnLabel: 1, inName: true }), tx('size', 'Size / part no.', { showOnLabel: 2, inName: true }), tx('brand', 'Brand')] },
  ],
};

const OFFICE: CategorySeed = {
  code: 'OFFICE', name: 'General office', labelStyle: 'outline', synonyms: ['office', 'stationery', 'stationary'],
  children: [
    { code: 'OFF', name: 'Office supplies', noun: 'Office supply', synonyms: ['paper', 'staples', 'stapler', 'pen', 'pens', 'pencil', 'marker', 'sharpie', 'notebook', 'envelope', 'envelopes', 'folder', 'binder', 'sticky notes', 'post-it', 'paperclip', 'tape dispenser', 'ink', 'toner', 'cartridge', 'batteries', 'scissors', 'label maker'], paramSchema: [en('office_type', 'Type', ['paper', 'envelopes', 'pen', 'pencil', 'marker', 'notebook', 'folder', 'binder', 'staples', 'stapler', 'paper clips', 'sticky notes', 'tape', 'scissors', 'ink cartridge', 'toner', 'label maker tape', 'laminating pouch', 'rubber bands', 'drawing pins', 'whiteboard marker', 'eraser', 'ruler', 'calculator', 'desk accessory'], { showOnLabel: 1, inName: true }), tx('size', 'Size / spec', { showOnLabel: 1, inName: true }), tx('colour', 'Colour', { showOnLabel: 2, inName: true }), tx('brand', 'Brand', { showOnLabel: 2 }), tx('model', 'Model / compatible with')] },
    { code: 'PACK', name: 'Packaging & shipping', noun: 'Packaging', synonyms: ['box', 'boxes', 'cardboard box', 'mailer', 'bubble wrap', 'padded envelope', 'jiffy bag', 'packing tape', 'anti-static bag', 'esd bag', 'zip bag', 'grip seal', 'poly bag', 'foam', 'void fill', 'shipping label'], paramSchema: [en('pack_type', 'Type', ['cardboard box', 'mailer box', 'padded envelope', 'poly mailer', 'bubble wrap', 'anti-static bag', 'grip seal bag', 'zip bag', 'foam', 'void fill', 'packing tape', 'shipping labels', 'tube', 'pallet wrap', 'desiccant', 'component bag', 'organiser box'], { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 1, inName: true }), num('count', 'Count per pack', '')] },
  ],
};

const MISC: CategorySeed = {
  code: 'MISC', name: 'Misc / unsorted', labelStyle: 'solid', noun: 'Item', synonyms: ['misc', 'miscellaneous', 'unsorted', 'other', 'unknown'],
  paramSchema: [tx('what', 'What is it', { showOnLabel: 1, inName: true }), tx('size', 'Size', { showOnLabel: 2, inName: true }), tx('brand', 'Brand')],
  children: [
    { code: 'KIT', name: 'Kits & assortments', noun: 'Kit', synonyms: ['kit', 'kits', 'assortment', 'assorted', 'starter kit', 'sample book', 'resistor kit', 'capacitor kit', 'screw kit'], paramSchema: [tx('kit_type', 'Kit type', { showOnLabel: 1, inName: true }), tx('contents', 'Contents summary', { showOnLabel: 2 }), tx('brand', 'Brand'), num('pieces', 'Pieces', '')] },
    { code: 'TOY', name: 'Hobby & craft', noun: 'Hobby item', synonyms: ['craft', 'hobby', 'model', 'lego', 'rc', 'drone', 'servo horn', 'prop', 'propeller', 'esc', 'brushless', 'fpv'], paramSchema: [tx('hobby_type', 'Type', { showOnLabel: 1, inName: true }), tx('size', 'Size / spec', { showOnLabel: 1, inName: true }), tx('brand', 'Brand', { showOnLabel: 2 })] },
    { code: 'HOME', name: 'Household', noun: 'Household item', synonyms: ['household', 'kitchen', 'bathroom', 'garden', 'cleaning', 'bulb', 'filter', 'vacuum bag', 'spare'], paramSchema: [tx('item_type', 'Type', { showOnLabel: 1, inName: true }), tx('for', 'For appliance / use', { showOnLabel: 2, inName: true }), tx('size', 'Size', { showOnLabel: 2 }), tx('brand', 'Brand')] },
    { code: 'AUTO', name: 'Automotive & bike', noun: 'Automotive part', synonyms: ['car', 'automotive', 'bike', 'bicycle', 'motorbike', 'wiper', 'bulb h7', 'fuse blade', 'inner tube', 'brake pad', 'chain', 'spark plug', 'oil filter'], paramSchema: [tx('part_type', 'Type', { showOnLabel: 1, inName: true }), tx('vehicle', 'Vehicle / fits', { showOnLabel: 2, inName: true }), tx('size', 'Size / spec', { showOnLabel: 2 }), tx('brand', 'Brand'), tx('part_number', 'Part number')] },
  ],
};

export const TAXONOMY_SEED: CategorySeed[] = [ELECTRONICS, FASTENERS, MECH, HARDWARE, TOOLS, PRINT3D, CHEMICALS, COMPUTER, OFFICE, MISC];

/** Flatten the seed into (code, path, seed, parentCode) rows in pre-order. */
export function flattenSeed(nodes: CategorySeed[] = TAXONOMY_SEED, parentPath: string[] = [], parentCode: string | null = null): Array<{ seed: CategorySeed; path: string[]; parentCode: string | null; depth: number }> {
  const out: Array<{ seed: CategorySeed; path: string[]; parentCode: string | null; depth: number }> = [];
  for (const n of nodes) {
    const path = [...parentPath, n.name];
    out.push({ seed: n, path, parentCode, depth: path.length - 1 });
    if (n.children) out.push(...flattenSeed(n.children, path, n.code));
  }
  return out;
}

/** Build the synonym → category code map from a seed or from DB rows with the same shape. */
export function buildSynonymMap(rows: Array<{ code: string; name: string; synonyms?: string[] | null }>): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const add = (word: string, code: string) => {
    const w = word.toLowerCase().trim();
    if (!w) return;
    const arr = map.get(w) ?? [];
    if (!arr.includes(code)) arr.push(code);
    map.set(w, arr);
  };
  for (const r of rows) {
    add(r.name, r.code);
    add(r.code, r.code);
    for (const s of r.synonyms ?? []) add(s, r.code);
  }
  return map;
}

/** Package tokens the query parser recognises as `package` regardless of category. */
export const KNOWN_PACKAGES = new Set([
  ...SMD_PACKAGES, ...IC_PACKAGES, '3mm', '5mm', '8mm', '10mm', '3528', '5050', '5730', '2835', 'PLCC-2', 'PLCC-4', 'HC-49S', 'HC-49U', '3225', '5032', '7050', '2016', '3215',
  'SOD-80', 'DO-214', 'DO-214AC', 'DO-214AA', 'DO-214AB', 'SOT-363', 'SOT-563', 'SC-70', 'TO-3', 'TO-18', 'TO-39', 'TO-126', 'TO-251', 'TO-262', 'DPAK', 'D2PAK', 'IPAK', 'TSOP', 'VSSOP', 'WSON', 'LGA', 'CSP', 'WLCSP',
].map((s) => s.toUpperCase()));
