/**
 * A sample catalogue to look around with: a house with a workshop, a garage and a loft, shelves, crates,
 * boxes, bags and drawers under them, about 380 items and a few photos. Every name is invented.
 *
 *   pnpm seed:demo                      development (data in ./data)
 *   node dist/scripts/seed-demo.js      inside the Docker image (data in /data)
 *
 * It only runs on a catalogue that has no items yet, so it can never be mixed into a real one by
 * accident; `--force` (or SEED_DEMO_FORCE=1) adds the sample anyway. The same sample is produced every
 * time: quantities come from a fixed pseudo-random sequence, not from Math.random.
 *
 * The photos are in `apps/server/demo/photos` (in the image: `/app/demo/photos`); their sources and
 * licences are listed in `apps/server/demo/CREDITS.md`. A photo whose file is missing is skipped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../app.js';
import { all, one, run } from '../db/index.js';
import { createContainer, listContainers, updateContainer } from '../services/containers.js';
import { createItem, reindexItemsInContainers, upsertItemSupplier } from '../services/items.js';
import { getCategoryByCode } from '../services/categories.js';
import { addPhoto } from '../services/photos.js';

const force = process.argv.includes('--force') || process.env.SEED_DEMO_FORCE === '1';
const { app, ctx } = await buildApp();
const { db } = ctx;

const have = one<{ n: number }>(db, 'SELECT COUNT(*) n FROM items')?.n ?? 0;
if (have > 0 && !force) {
  console.log(`This catalogue already has ${have} items. The sample is only added to an empty one (use --force to add it anyway).`);
  await app.close();
  process.exit(1);
}

/* ---------- a repeatable "random" ---------- */
let seed = 20260101;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** a whole number from `a` to `b`, rounded to `step` */
const between = (a: number, b: number, step = 1) => Math.round((a + rand() * (b - a)) / step) * step;

/* ---------- places ---------- */
const reindex = (ids: Array<string | null>) => reindexItemsInContainers(db, ids);
const mk = (name: string, kind: string, parent: string | null, extra: Record<string, unknown> = {}) => createContainer(db, { name, kind, parent_id: parent, ...extra }, reindex).id;

// a new catalogue starts with one place, "Workshop": the sample turns it into the building
const existing = listContainers(db);
const only = existing.length === 1 && existing[0]!.parent_id == null ? existing[0]! : null;
const house = only ? updateContainer(db, only.id, { name: 'House', kind: 'building', zone_code: 'H' }, reindex).id : mk('House', 'building', null, { zone_code: 'H' });

const workshop = mk('Workshop', 'room', house, { zone_code: 'WS', content_hint: 'Electronics, fasteners, 3D printing' });
const garage = mk('Garage', 'room', house, { zone_code: 'GA', content_hint: 'Power tools, plumbing, mains wiring, paint' });
const loft = mk('Loft', 'room', house, { zone_code: 'LF', content_hint: 'Computer parts and spares' });

// workshop: electronics
const elecShelf = mk('Electronics shelf', 'shelf', workshop, { content_hint: 'Components, modules and wire' });
const cratePassives = mk('Passives crate', 'crate', elecShelf, { content_hint: 'SMD and through-hole passives' });
const bagR = mk('Resistors 0603', 'bag', cratePassives);
const bagRtht = mk('Resistors through-hole', 'bag', cratePassives);
const bagC = mk('Capacitors', 'bag', cratePassives);
const bagL = mk('Inductors & crystals', 'bag', cratePassives);
const crateSemi = mk('Semiconductors crate', 'crate', elecShelf);
const boxD = mk('Diodes & LEDs', 'box', crateSemi);
const boxT = mk('Transistors', 'box', crateSemi);
const boxI = mk('ICs & regulators', 'box', crateSemi);
const crateMod = mk('Modules crate', 'crate', elecShelf, { content_hint: 'Dev boards, sensors, displays' });
const boxM = mk('Dev boards', 'box', crateMod);
const boxS = mk('Sensors & displays', 'box', crateMod);
const boxCon = mk('Connectors', 'box', elecShelf);
const boxWire = mk('Wire & batteries', 'box', elecShelf);
// workshop: bench
const bench = mk('Workbench', 'cabinet', workshop, { content_hint: 'Four drawers under the bench' });
const drawerSolder = mk('Soldering drawer', 'drawer', bench);
const drawerTools = mk('Bits & blades drawer', 'drawer', bench);
const drawerGlue = mk('Glue & tape drawer', 'drawer', bench);
const drawerMeas = mk('Measuring drawer', 'drawer', bench);
// workshop: fasteners
const rack = mk('Fastener rack', 'rack', workshop, { content_hint: 'Metric screws, nuts, washers' });
const org1 = mk('M3 organiser', 'organiser', rack);
const org2 = mk('M4 to M6 organiser', 'organiser', rack);
const org3 = mk('Nuts & washers organiser', 'organiser', rack);
const org4 = mk('Wood screws & plugs', 'organiser', rack);
const mechBox = mk('Motion parts', 'box', rack, { content_hint: 'Bearings, belts, pulleys, magnets' });
// workshop: 3D printing
const printShelf = mk('3D printing shelf', 'shelf', workshop);
const filBox = mk('Filament dry box', 'box', printShelf);
const spareBox = mk('Printer spares', 'box', printShelf);
// garage
const garageShelf = mk('Garage shelving', 'shelf', garage, { content_hint: 'Crates by trade' });
const cratePlumb = mk('Plumbing crate', 'crate', garageShelf);
const crateMains = mk('Mains wiring crate', 'crate', garageShelf);
const cratePaint = mk('Paint & sanding crate', 'crate', garageShelf);
const boxBike = mk('Car & bike', 'box', garageShelf);
const toolWall = mk('Tool cupboard', 'cabinet', garage);
const caseDrill = mk('Cordless tools case', 'toolbox', toolWall);
const handBox = mk('Hand tools', 'toolbox', toolWall);
const stock = mk('Sheet & bar stock', 'rack', garage);
// loft
const boxPc = mk('PC parts', 'box', loft);
const boxCables = mk('Cables & adapters', 'box', loft);
const boxNet = mk('Networking', 'box', loft);
const boxBulbs = mk('Spare bulbs', 'box', loft);

/* ---------- items ---------- */
const cat = (code: string) => getCategoryByCode(db, code)?.id ?? null;
const byKey = new Map<string, string>();
let n = 0;
/** `extra.key` names an item so a photo can be attached to it further down */
const add = (code: string, params: Record<string, unknown>, container: string | null, qty: number, extra: Record<string, any> = {}) => {
  const { key, ...rest } = extra;
  const it = createItem(db, { category_id: cat(code), params, container_id: container, quantity: qty, source: 'import', ...rest });
  if (key) byKey.set(key, it.id);
  n++;
  return it;
};

// resistors: E12 decades in 0603, a through-hole assortment
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
for (const dec of [10, 100, 1000, 10000, 100000]) for (const m of E12) {
  const r = dec * m;
  if (r === 10000) continue; // the 10 k one is added below with its part number
  add('RES', { resistance: r, power: '0.1W', tolerance: '1%', package: '0603', technology: 'thick film' }, bagR, between(50, 200, 10));
}
const r10k = add('RES', { resistance: 10000, power: '0.1W', tolerance: '1%', package: '0603', technology: 'thick film' }, bagR, 4800, { mpn: 'RC0603FR-0710KL', manufacturer: 'Yageo', min_quantity: 500 });
upsertItemSupplier(db, r10k.id, { supplier: 'digikey', supplier_part_number: '311-10.0KHRCT-ND', unit_price: 0.01, currency: 'GBP', price_qty: 10 });
upsertItemSupplier(db, r10k.id, { supplier: 'lcsc', supplier_part_number: 'C98220', unit_price: 0.0009, currency: 'USD' });
for (const r of [0.1, 0.47, 1, 10, 47, 100, 220, 330, 470, 1000, 4700, 10000, 100000]) add('RES', { resistance: r, power: '0.25W', tolerance: '5%', package: 'THT', technology: 'carbon film' }, bagRtht, between(20, 100, 5), r === 220 ? { key: 'resistor' } : {});
add('RES', { resistance: 0.01, power: '1W', tolerance: '1%', package: '2512', technology: 'current sense' }, bagR, 10);
// capacitors
for (const [c, v, d, pk] of [[100e-12, 50, 'C0G/NP0', '0603'], [1e-9, 50, 'X7R', '0603'], [10e-9, 50, 'X7R', '0603'], [100e-9, 50, 'X7R', '0603'], [100e-9, 25, 'X7R', '0402'], [1e-6, 25, 'X5R', '0603'], [4.7e-6, 16, 'X5R', '0805'], [10e-6, 25, 'X5R', '1206'], [22e-6, 16, 'X5R', '1206'], [22e-12, 50, 'C0G/NP0', '0603'], [2.2e-9, 50, 'X7R', '0603']] as const)
  add('CAP', { capacitance: c, voltage: v, dielectric: d, package: pk }, bagC, between(100, 500, 10));
const c100n = add('CAP', { capacitance: 100e-9, voltage: 50, dielectric: 'X7R', package: '0805' }, bagC, 1000, { mpn: 'CL21B104KBCNNNC', manufacturer: 'Samsung' });
upsertItemSupplier(db, c100n.id, { supplier: 'lcsc', supplier_part_number: 'C1711', unit_price: 0.0021, currency: 'USD', price_qty: 100 });
for (const [c, v] of [[10e-6, 50], [47e-6, 25], [100e-6, 25], [220e-6, 16], [470e-6, 100], [1000e-6, 16], [2200e-6, 25]] as const) add('CAP', { capacitance: c, voltage: v, dielectric: 'electrolytic', package: 'radial 5mm' }, bagC, between(10, 40), c === 470e-6 ? { key: 'capacitor' } : c === 2200e-6 ? { min_quantity: 10, quantity: 4 } : {});
// inductors, ferrites, crystals
for (const l of [1e-6, 2.2e-6, 4.7e-6, 10e-6, 22e-6, 47e-6, 100e-6]) add('IND', { inductance: l, current: '1.5A', package: '0630', shielded: true }, bagL, 20);
add('FER', { impedance: 600, current: '2A', package: '0805', ferrite_type: 'chip bead' }, bagL, 100);
add('XTL', { frequency: 16e6, load_capacitance: 18e-12, package: '3225' }, bagL, 20);
add('XTL', { frequency: 32768, package: 'cylinder 2x6' }, bagL, 15);
add('XTL', { frequency: 8e6, package: 'HC-49S' }, bagL, 10);
// diodes & LEDs
add('DIO', { diode_type: 'Schottky', vr: 40, if: 1, package: 'SOD-123' }, boxD, 80, { mpn: '1N5819HW', manufacturer: 'Diodes Inc' });
add('DIO', { diode_type: 'Schottky', vr: 40, if: 3, package: 'SMA' }, boxD, 40, { mpn: 'SS34', manufacturer: 'onsemi' });
add('DIO', { diode_type: 'signal', vr: 100, if: 0.2, package: 'SOD-123' }, boxD, 100, { mpn: '1N4148W' });
add('DIO', { diode_type: 'rectifier', vr: 1000, if: 1, package: 'DO-41' }, boxD, 50, { mpn: '1N4007' });
for (const vz of [3.3, 5.1, 6.2, 12]) add('DIO', { diode_type: 'Zener', vz, power: '0.5W', package: 'SOD-123' }, boxD, 20);
add('DIO', { diode_type: 'TVS', vr: 5, package: 'SOD-323' }, boxD, 30, { mpn: 'PESD5V0S1BA', manufacturer: 'Nexperia' });
add('LED', { colour: 'red', package: '5mm', vf: 2.0, if: 0.02, lens: 'diffused' }, boxD, 60);
add('LED', { colour: 'red', package: '0603', vf: 2.0, if: 0.02 }, boxD, 100);
add('LED', { colour: 'green', package: '0603', vf: 2.2, if: 0.02 }, boxD, 100);
add('LED', { colour: 'blue', package: '0805', vf: 3.0, if: 0.02 }, boxD, 60);
add('LED', { colour: 'white', package: '5mm', vf: 3.2, if: 0.02, lens: 'clear' }, boxD, 40);
add('LED', { colour: 'RGB', package: '5050', addressable: true }, boxD, 200, { mpn: 'WS2812B', manufacturer: 'Worldsemi' });
add('OPT', { opto_type: 'optocoupler transistor', channels: 1, package: 'DIP-4' }, boxD, 20, { mpn: 'PC817', manufacturer: 'Sharp' });
// transistors
add('BJT', { transistor_type: 'NPN', vce: 45, ic: 0.1, package: 'SOT-23' }, boxT, 100, { mpn: 'BC847B', manufacturer: 'Nexperia' });
add('BJT', { transistor_type: 'PNP', vce: 45, ic: 0.1, package: 'SOT-23' }, boxT, 100, { mpn: 'BC857B', manufacturer: 'Nexperia' });
add('BJT', { transistor_type: 'NPN', vce: 40, ic: 0.2, package: 'TO-92' }, boxT, 50, { mpn: '2N3904' });
add('FET', { fet_type: 'N-MOS', vds: 30, id: 5.8, rds_on: 0.028, package: 'SOT-23', logic_level: true }, boxT, 60, { mpn: 'AO3400A', manufacturer: 'Alpha & Omega' });
add('FET', { fet_type: 'P-MOS', vds: -30, id: -4, package: 'SOT-23', logic_level: true }, boxT, 60, { mpn: 'AO3401A', manufacturer: 'Alpha & Omega' });
add('FET', { fet_type: 'N-MOS', vds: 55, id: 49, rds_on: 0.022, package: 'TO-220', logic_level: true }, boxT, 3, { mpn: 'IRLZ44N', manufacturer: 'Infineon', min_quantity: 5, notes: 'Used for the heated bed switch. Reorder with the next parts order.' });
add('FET', { fet_type: 'N-MOS', vds: 60, id: 0.3, package: 'SOT-23' }, boxT, 100, { mpn: '2N7002', manufacturer: 'Nexperia' });
// regulators & ICs
add('REG', { vout: 3.3, reg_type: 'LDO', iout: 1, package: 'SOT-223' }, boxI, 40, { mpn: 'AMS1117-3.3', manufacturer: 'AMS' });
add('REG', { vout: 5, reg_type: 'linear', iout: 1.5, package: 'TO-220' }, boxI, 10, { mpn: 'L7805CV', manufacturer: 'ST' });
add('REG', { vout: 3.3, reg_type: 'LDO', iout: 0.5, package: 'SOT-23-5', vin_max: 6 }, boxI, 30, { mpn: 'XC6206P332MR', manufacturer: 'Torex' });
add('REG', { vout: 5, reg_type: 'switching buck', iout: 3, package: 'TO-263', adjustable: true }, boxI, 5, { mpn: 'LM2596S-ADJ', manufacturer: 'TI' });
add('REG', { vout: 3.3, reg_type: 'switching buck', iout: 2, package: 'SOT-23-6' }, boxI, 20, { mpn: 'TPS563200', manufacturer: 'TI' });
add('IC', { function: 'op-amp', family: 'LM358', package: 'SOIC-8', channels: 2 }, boxI, 20, { mpn: 'LM358DR', manufacturer: 'TI' });
add('IC', { function: 'op-amp', family: 'MCP6002', package: 'SOIC-8', channels: 2 }, boxI, 10, { mpn: 'MCP6002-I/SN', manufacturer: 'Microchip' });
add('IC', { function: 'timer', family: '555', package: 'DIP-8' }, boxI, 15, { mpn: 'NE555P', manufacturer: 'TI' });
add('IC', { function: 'MCU', family: 'ATmega328P', package: 'TQFP-32', interface: 'SPI' }, boxI, 5, { mpn: 'ATMEGA328P-AU', manufacturer: 'Microchip' });
add('IC', { function: 'MCU', family: 'STM32F103', package: 'LQFP-48' }, boxI, 4, { mpn: 'STM32F103C8T6', manufacturer: 'ST' });
add('IC', { function: 'interface', family: 'CH340', package: 'SOIC-16', interface: 'USB' }, boxI, 10, { mpn: 'CH340G', manufacturer: 'WCH' });
add('IC', { function: 'shift register', family: '74HC595', package: 'SOIC-16' }, boxI, 20, { mpn: '74HC595D', manufacturer: 'Nexperia' });
add('IC', { function: 'logic', family: '74HC14', package: 'SOIC-14' }, boxI, 10, { mpn: '74HC14D' });
add('IC', { function: 'memory', family: '24LC256', package: 'SOIC-8', interface: 'I2C' }, boxI, 10, { mpn: '24LC256-I/SN', manufacturer: 'Microchip' });
add('IC', { function: 'motor driver', family: 'DRV8833', package: 'TSSOP-16' }, boxI, 6, { mpn: 'DRV8833PWP', manufacturer: 'TI' });
add('IC', { function: 'RTC', family: 'DS3231', package: 'SOIC-16', interface: 'I2C' }, boxI, 4, { mpn: 'DS3231SN', manufacturer: 'Analog Devices' });
add('IC', { function: 'LED driver', family: 'WS2811', package: 'SOIC-8' }, boxI, 20, { mpn: 'WS2811' });
// dev boards and modules
add('MOD', { function: 'MCU board', chipset: 'ATmega328P', interface: 'USB' }, boxM, 2, { mpn: 'Arduino Uno R3', manufacturer: 'Arduino', key: 'arduino', notes: 'One has the bootloader replaced: marked with a dot.' });
add('MOD', { function: 'MCU board', chipset: 'ESP32-S3', interface: 'USB-C' }, boxM, 4, { mpn: 'ESP32-S3-DevKitC-1', manufacturer: 'Espressif' });
add('MOD', { function: 'MCU board', chipset: 'RP2040', interface: 'micro USB' }, boxM, 6, { mpn: 'Raspberry Pi Pico W', manufacturer: 'Raspberry Pi' });
add('MOD', { function: 'SBC', chipset: 'BCM2837', interface: 'micro USB' }, boxM, 1, { mpn: 'Raspberry Pi 3 Model B', manufacturer: 'Raspberry Pi', key: 'raspi' });
add('MOD', { function: 'SBC', chipset: 'BCM2835', interface: 'micro USB' }, boxM, 2, { mpn: 'Raspberry Pi Zero', manufacturer: 'Raspberry Pi', key: 'pizero' });
add('MOD', { function: 'MCU board', chipset: 'ESP8266', interface: 'micro USB' }, boxM, 3, { mpn: 'NodeMCU v3' });
add('MOD', { function: 'MCU board', chipset: 'ATmega328P', interface: 'USB' }, boxM, 2, { mpn: 'Arduino Nano' });
add('MOD', { function: 'wireless', chipset: 'nRF24L01+', interface: 'SPI' }, boxM, 4);
add('MOD', { function: 'USB serial', chipset: 'CP2102', interface: 'USB' }, boxM, 2);
add('MOD', { function: 'power', chipset: 'TP4056', interface: 'USB-C' }, boxM, 10, { description: 'Li-ion charger module with protection' });
add('MOD', { function: 'power', chipset: 'MP1584', interface: 'adjustable' }, boxM, 5, { description: 'Mini buck converter 3A' });
add('PCB', { proto_type: 'solderless breadboard', pitch: 2.54, dims: '165x55 mm' }, boxM, 3, { name: 'Breadboard 830 points', key: 'breadboard' });
add('MOD', { function: 'sensor breakout', chipset: 'BME280', interface: 'I2C' }, boxS, 3);
add('SEN', { measurand: 'temperature', part: 'DS18B20', interface: '1-Wire', form: 'probe' }, boxS, 5);
add('SEN', { measurand: 'distance', part: 'HC-SR04', interface: 'digital', form: 'breakout module' }, boxS, 3);
add('SEN', { measurand: 'acceleration/IMU', part: 'MPU-6050', interface: 'I2C', form: 'breakout module' }, boxS, 2);
add('DISP', { display_type: 'OLED', size_in: 0.96, resolution: '128x64', interface: 'I2C', driver: 'SSD1306', colour: 'mono white' }, boxS, 4, { name: 'OLED display 0.96" 128x64 I2C' });
add('DISP', { display_type: 'TFT', size_in: 1.8, resolution: '160x128', interface: 'SPI', driver: 'ST7735' }, boxS, 2, { name: 'TFT display 1.8" 160x128 SPI' });
add('MISC', { what: 'Mystery PCB from an old printer', size: '80x40 mm' }, boxS, 1, { name: 'Mystery PCB from an old printer' });
// connectors & switches
add('CON', { family: 'JST-XH', pitch: 2.5, positions: 2, gender: 'housing' }, boxCon, 50);
add('CON', { family: 'JST-XH', pitch: 2.5, positions: 3, gender: 'housing' }, boxCon, 50);
add('CON', { family: 'JST-XH', pitch: 2.5, positions: 4, gender: 'housing' }, boxCon, 30);
add('CON', { family: 'JST-XH', pitch: 2.5, positions: 2, gender: 'male', mount: 'THT' }, boxCon, 50);
add('CON', { family: 'JST-PH', pitch: 2.0, positions: 2, gender: 'housing' }, boxCon, 90);
add('CON', { family: 'JST-SH', pitch: 1.0, positions: 4, gender: 'male', mount: 'SMD' }, boxCon, 20);
add('CON', { family: 'pin header 2.54', pitch: 2.54, positions: 40, gender: 'male', rows: 1 }, boxCon, 25);
add('CON', { family: 'socket header', pitch: 2.54, positions: 40, gender: 'female', rows: 1 }, boxCon, 10);
add('CON', { family: 'USB-C', positions: 16, gender: 'receptacle', mount: 'SMD' }, boxCon, 20);
add('CON', { family: 'DC barrel', positions: 3, mount: 'THT' }, boxCon, 10, { description: '5.5x2.1 mm' });
add('CON', { family: 'terminal block', pitch: 5.08, positions: 2, mount: 'THT' }, boxCon, 20);
add('CON', { family: 'XT60', gender: 'pair' }, boxCon, 5);
add('CON', { family: 'Dupont 2.54', positions: 1, gender: 'crimp' }, boxCon, 200);
add('SW', { switch_type: 'tactile', dims: '6x6x4.3 mm', mount: 'THT', poles_throws: 'SPST' }, boxCon, 120);
add('SW', { switch_type: 'tactile', dims: '3x6x2.5 mm', mount: 'SMD' }, boxCon, 50);
add('SW', { switch_type: 'slide', poles_throws: 'SPDT', mount: 'THT' }, boxCon, 20);
add('SW', { switch_type: 'relay', coil_voltage: 5, current: 10, voltage: 250, poles_throws: 'SPDT' }, boxCon, 8, { mpn: 'SRD-05VDC-SL-C', manufacturer: 'Songle' });
add('PROT', { prot_type: 'PTC resettable', current: 0.5, voltage: 16, package: '1206' }, boxCon, 20);
add('PROT', { prot_type: 'glass fuse', current: 2, voltage: 250, speed: 'fast', package: '5x20mm' }, boxCon, 10);
// wire & batteries
add('WIR', { gauge: '22 AWG', colour: 'red', wire_type: 'silicone', length: 5 }, boxWire, 1);
add('WIR', { gauge: '22 AWG', colour: 'black', wire_type: 'silicone', length: 5 }, boxWire, 1);
add('WIR', { gauge: '26 AWG', colour: 'multi', wire_type: 'silicone', length: 2 }, boxWire, 6);
add('WIR', { gauge: '18 AWG', colour: 'red', wire_type: 'silicone', length: 3 }, boxWire, 1);
add('WIR', { wire_type: 'jumper wires', length: 0.2, colour: 'multi', connector_a: 'Dupont male', connector_b: 'Dupont male' }, boxWire, 120, { name: 'Jumper wires male to male 20 cm' });
add('BAT', { power_type: 'battery holder', cell_size: '18650', voltage: 3.7 }, boxWire, 8);
add('BAT', { power_type: 'battery cell', chemistry: 'Li-ion', cell_size: '18650', voltage: 3.7, capacity: '3000mAh' }, boxWire, 6, { manufacturer: 'Samsung', mpn: 'INR18650-30Q' });
add('BAT', { power_type: 'battery cell', chemistry: 'coin lithium', cell_size: 'CR2032', voltage: 3 }, boxWire, 2, { min_quantity: 6 });
add('BAT', { power_type: 'battery cell', chemistry: 'alkaline', cell_size: 'AA', voltage: 1.5 }, boxWire, 16);
// fasteners
for (const l of [6, 8, 10, 12, 16, 20, 25, 30]) add('SCR', { thread: 'M3', length: l, head: 'socket cap', drive: 'hex socket', drive_size: '2.5 mm', material: 'A2 stainless', standard: 'DIN 912', screw_type: 'machine' }, org1, l === 12 ? 8 : between(20, 100, 5), l === 10 ? { key: 'screws' } : l === 12 ? { min_quantity: 20 } : {});
for (const l of [8, 10, 12, 16, 20, 25, 30, 40]) add('SCR', { thread: 'M4', length: l, head: 'socket cap', drive: 'hex socket', drive_size: '3 mm', material: 'A2 stainless', standard: 'DIN 912', screw_type: 'machine' }, org2, between(20, 80, 5));
for (const l of [6, 8, 10, 12, 16]) add('SCR', { thread: 'M3', length: l, head: 'button', drive: 'hex socket', drive_size: '2 mm', material: 'black oxide steel', standard: 'ISO 7380' }, org1, 30);
for (const l of [8, 10, 16, 20]) add('SCR', { thread: 'M3', length: l, head: 'countersunk', drive: 'hex socket', material: 'A2 stainless', standard: 'DIN 7991' }, org1, 25);
for (const l of [10, 16, 20, 25]) add('SCR', { thread: 'M4', length: l, head: 'countersunk', drive: 'hex socket', material: 'A2 stainless', standard: 'DIN 7991' }, org2, 25);
for (const l of [12, 16, 20, 30]) add('SCR', { thread: 'M6', length: l, head: 'hex', drive: 'hex external', material: 'zinc-plated steel', standard: 'DIN 933' }, org2, 15, l === 20 ? { key: 'bolts' } : {});
for (const l of [6, 10, 16]) add('SCR', { thread: 'M2.5', length: l, head: 'pan', drive: 'Phillips', drive_size: 'PH1', material: 'zinc-plated steel', standard: 'DIN 7985' }, org1, 40);
add('SCR', { thread: 'M5', length: 10, head: 'pan', drive: 'Torx', drive_size: 'T25', material: 'A2 stainless', screw_type: 'machine', standard: 'DIN 7985' }, org2, 30);
add('SCR', { thread: 'M3', length: 4, head: 'none', screw_type: 'set/grub', drive: 'hex socket', material: 'black oxide steel', point: 'cup', standard: 'DIN 916' }, org1, 50);
for (const [t, l] of [['M2', 3], ['M2.5', 3.5], ['M3', 4], ['M3', 5.7], ['M4', 6], ['M5', 6.7]] as const) add('INS', { thread: t, insert_type: 'heat-set', length: l, material: 'brass' }, org1, 50);
for (const l of [6, 10, 15, 20, 25]) add('STO', { thread: 'M3', length: l, gender: 'F-F', shape: 'hex', material: 'brass' }, org1, 20);
for (const l of [5, 10, 15]) add('STO', { thread: 'M3', length: l, gender: 'M-F', shape: 'hex', material: 'brass' }, org1, 20);
add('STO', { thread: 'M2.5', length: 11, gender: 'F-F', shape: 'hex', material: 'brass' }, org1, 20, { description: 'For single-board computers' });
for (const t of ['M2.5', 'M3', 'M4', 'M5', 'M6', 'M8']) add('NUT', { thread: t, nut_type: 'hex', material: 'A2 stainless', standard: 'DIN 934' }, org3, between(50, 150, 10), t === 'M6' ? { key: 'nuts' } : {});
for (const t of ['M3', 'M4', 'M5', 'M6']) add('NUT', { thread: t, nut_type: 'nyloc', material: 'A2 stainless', standard: 'DIN 985' }, org3, 40);
add('NUT', { thread: 'M3', nut_type: 'square', material: 'zinc-plated steel' }, org3, 100, { description: 'For 3D printed parts' });
add('NUT', { thread: 'M5', nut_type: 'T-nut', material: 'zinc-plated steel' }, org3, 60, { description: '2020 extrusion drop-in' });
for (const t of ['M3', 'M4', 'M5', 'M6', 'M8']) add('WSH', { thread: t, washer_type: 'flat', material: 'A2 stainless', standard: 'DIN 125' }, org3, 100);
for (const t of ['M3', 'M4', 'M5']) add('WSH', { thread: t, washer_type: 'spring/split', material: 'A2 stainless', standard: 'DIN 127' }, org3, 50);
add('WSH', { thread: 'M4', washer_type: 'fender/penny', od: 16, material: 'zinc-plated steel', standard: 'DIN 9021' }, org3, 40);
add('STP', { thread: '4.0', length: 30, head: 'countersunk', drive: 'Pozi', drive_size: 'PZ2', material: 'zinc-plated steel', screw_type: 'chipboard' }, org4, 150);
add('STP', { thread: '4.0', length: 40, head: 'countersunk', drive: 'Pozi', drive_size: 'PZ2', material: 'zinc-plated steel', screw_type: 'chipboard' }, org4, 200);
add('STP', { thread: '5.0', length: 60, head: 'countersunk', drive: 'Torx', drive_size: 'T25', material: 'zinc-plated steel', screw_type: 'wood' }, org4, 80);
add('STP', { thread: '#6', length: '3/4"', drive: 'Phillips', drive_size: 'PH2', material: 'zinc-plated steel', screw_type: 'wood', thread_type: 'imperial UNC' }, org4, 100);
add('SCR', { thread: '1/4-20', length: '1"', head: 'hex', drive: 'hex external', material: 'zinc-plated steel', thread_type: 'imperial UNC' }, org4, 12);
add('RIV', { diameter: 3.2, length: 8, rivet_type: 'blind/pop', material: 'aluminium' }, org4, 100);
add('RIV', { diameter: 4, length: 10, rivet_type: 'blind/pop', material: 'aluminium' }, org4, 100);
add('PIN', { pin_type: 'circlip external', diameter: 8, material: 'steel' }, org4, 20);
add('PIN', { pin_type: 'E-clip', diameter: 5, material: 'steel' }, org4, 30);
add('ANC', { anchor_type: 'wall plug', diameter: 6, length: 30, material: 'nylon' }, org4, 50);
add('ANC', { anchor_type: 'plasterboard', diameter: 8, material: 'nylon' }, org4, 20);
// motion parts
add('BRG', { bearing_size: '8×22×7', designation: '608', bearing_type: 'deep groove ball', seals: '2RS', material: 'chrome steel' }, mechBox, 20, { key: 'bearing' });
add('BRG', { bearing_size: '5×16×5', designation: '625', bearing_type: 'deep groove ball', seals: 'ZZ' }, mechBox, 10);
add('BRG', { bearing_size: '3×10×4', designation: '623', bearing_type: 'deep groove ball', seals: 'ZZ' }, mechBox, 10);
add('BRG', { bearing_size: '8×15×24', designation: 'LM8UU', bearing_type: 'linear' }, mechBox, 8);
add('BRG', { bearing_size: '4×13×5', designation: 'F624', bearing_type: 'flanged', seals: 'ZZ' }, mechBox, 10);
add('GEAR', { drive_type: 'GT2 pulley', teeth: 20, module_pitch: 'GT2 2mm', bore: '5 mm', width: 6, material: 'aluminium' }, mechBox, 6);
add('GEAR', { drive_type: 'GT2 pulley', teeth: 16, module_pitch: 'GT2 2mm', bore: '5 mm', width: 6, material: 'aluminium' }, mechBox, 4);
add('GEAR', { drive_type: 'idler', teeth: 20, module_pitch: 'GT2 2mm', bore: '3 mm', width: 6 }, mechBox, 6);
add('GEAR', { drive_type: 'timing belt', module_pitch: 'GT2 2mm', width: 6, length: 5000, material: 'rubber/fibreglass' }, mechBox, 1, { name: 'Timing belt GT2 6 mm, 5 m open length' });
add('GEAR', { drive_type: 'timing belt', module_pitch: 'GT2 2mm', width: 6, length: 200, material: 'rubber/fibreglass' }, mechBox, 4, { name: 'Timing belt GT2 6 mm, 200 mm closed loop' });
add('MAG', { dims: '10×3', shape: 'disc', grade: 'N52', coating: 'Ni-Cu-Ni' }, mechBox, 50);
add('MAG', { dims: '6×3', shape: 'disc', grade: 'N42' }, mechBox, 100);
add('MAG', { dims: '10×5×2', shape: 'block', grade: 'N52' }, mechBox, 20);
add('SHFT', { shaft_type: 'flexible coupler', diameter: 5, bore2: 8, length: 25, material: 'aluminium' }, mechBox, 3);
add('SHFT', { shaft_type: 'smooth shaft', diameter: 8, length: 400, material: 'hardened steel' }, mechBox, 4);
add('SPR', { spring_type: 'compression', od: 8, length: 20, wire_d: 0.8, material: 'music wire' }, mechBox, 20);
add('MOT', { lin_type: 'stepper motor', size: 'NEMA 17', current: 1.5, torque: '0.4 Nm', steps: '200' }, mechBox, 3, { mpn: '17HS4401' });
add('MOT', { lin_type: 'servo', size: 'SG90', voltage: 5 }, mechBox, 4);
add('BRG', { lin_type: 'linear rail', size: 'MGN12', length: 300 }, mechBox, 2);
add('BRG', { lin_type: 'lead screw', size: 'T8 8mm lead', length: 300, diameter: 8 }, mechBox, 2);
add('SEAL', { seal_type: 'O-ring', dims: '10×2', material: 'NBR/nitrile' }, mechBox, 30);
// soldering
add('SOLDER', { solder_type: 'solder wire', alloy: 'Sn63Pb37', diameter: 0.6, flux_type: 'rosin RMA', mass: 500 }, drawerSolder, 1);
add('SOLDER', { solder_type: 'solder wire', alloy: 'SAC305', diameter: 0.8, flux_type: 'no-clean', mass: 100 }, drawerSolder, 1, { key: 'solder' });
add('SOLDER', { solder_type: 'solder paste', alloy: 'Sn42Bi58', flux_type: 'no-clean', mass: 50, temperature: 138 }, drawerSolder, 2);
add('SOLDER', { solder_type: 'flux pen', flux_type: 'no-clean' }, drawerSolder, 2);
add('SOLDER', { solder_type: 'desolder wick', diameter: 2.5 }, drawerSolder, 1, { min_quantity: 2 });
add('HAND', { tool_type: 'soldering iron', size: '40 W' }, drawerSolder, 1, { name: 'Soldering iron 40 W with stand', key: 'soldering' });
for (const [d, c] of [[1.5, 'black'], [2.5, 'black'], [3, 'black'], [4, 'black'], [6, 'black'], [3, 'red'], [6, 'clear'], [10, 'black'], [13, 'black']] as const) add('HS', { diameter: d, ratio: '2:1', colour: c, length: 1 }, drawerSolder, between(3, 8));
add('HS', { diameter: 6, ratio: '3:1', colour: 'black', adhesive_lined: true, length: 1 }, drawerSolder, 2);
add('CHEM', { chem_type: 'isopropyl alcohol', volume: 1 }, drawerSolder, 1, { name: 'Isopropyl alcohol 1 l' });
add('CHEM', { chem_type: 'contact cleaner', volume: 0.4 }, drawerSolder, 1, { name: 'Contact cleaner spray 400 ml' });
// bits & blades
for (const d of [1, 1.5, 2, 2.5, 3, 3.2, 3.3, 4, 4.2, 5, 6, 6.5, 8, 10]) add('DRL', { diameter: d, drill_type: 'HSS twist', shank: 'straight', coating: 'TiN' }, drawerTools, between(2, 6));
add('DRL', { diameter: 6, drill_type: 'masonry', shank: 'SDS-plus', length: 160 }, drawerTools, 2);
add('DRL', { diameter: 20, drill_type: 'Forstner', shank: 'straight' }, drawerTools, 1);
add('DRL', { diameter: 4, drill_type: 'step', shank: '1/4" hex' }, drawerTools, 1, { description: '4-32 mm step drill' });
for (const s of ['T10', 'T15', 'T20', 'T25', 'T30', 'PH1', 'PH2', 'PZ2', 'H2.5', 'H3', 'H4', 'H5']) add('BIT', { bit_type: s.startsWith('T') ? 'Torx' : s.startsWith('PH') ? 'Phillips' : s.startsWith('PZ') ? 'Pozi' : 'hex', size: s, length: 25, shank: '1/4" hex' }, drawerTools, 3);
add('TAP', { thread: 'M3', tap_type: 'taper tap', material: 'HSS' }, drawerTools, 2);
add('TAP', { thread: 'M4', tap_type: 'taper tap', material: 'HSS' }, drawerTools, 2);
add('TAP', { thread: 'M5', tap_type: 'plug/second tap', material: 'HSS' }, drawerTools, 1);
add('BLD', { blade_type: 'jigsaw blade', fit: 'T-shank', teeth: '10 TPI', material: 'wood' }, drawerTools, 5);
add('BLD', { blade_type: 'utility blade', size: '60 mm' }, drawerTools, 50);
add('BLD', { blade_type: 'scalpel blade', fit: 'No. 11', size: '#11' }, drawerTools, 100);
// glue & tape
add('ADH', { adhesive_type: 'cyanoacrylate', viscosity: 'medium', mass: 20 }, drawerGlue, 2);
add('ADH', { adhesive_type: 'epoxy 2-part', mass: 24 }, drawerGlue, 1);
add('ADH', { adhesive_type: 'threadlocker', viscosity: 'medium strength, blue', volume: 0.01 }, drawerGlue, 1);
add('ADH', { adhesive_type: 'hot melt', mass: 1000 }, drawerGlue, 1, { description: '11 mm glue sticks' });
add('TAPE', { tape_type: 'Kapton/polyimide', width: 10, length: 33, colour: 'amber' }, drawerGlue, 2);
add('TAPE', { tape_type: 'Kapton/polyimide', width: 50, length: 33, colour: 'amber' }, drawerGlue, 1);
add('TAPE', { tape_type: 'electrical/PVC', width: 19, length: 20, colour: 'black' }, drawerGlue, 4);
add('TAPE', { tape_type: 'double-sided', width: 12, length: 10 }, drawerGlue, 1);
add('TAPE', { tape_type: 'PTFE thread seal', width: 12, length: 12, colour: 'white' }, drawerGlue, 3);
add('TIES', { tie_type: 'cable tie nylon', length: 100, width: 2.5, colour: 'black' }, drawerGlue, 500);
add('TIES', { tie_type: 'cable tie nylon', length: 200, width: 4.8, colour: 'black' }, drawerGlue, 200);
add('TIES', { tie_type: 'hook & loop strap', length: 150, width: 12, colour: 'black' }, drawerGlue, 30);
add('LUB', { lube_type: 'PTFE dry lube', volume: 0.4 }, drawerGlue, 1);
add('LUB', { lube_type: 'lithium grease', mass: 100 }, drawerGlue, 1);
add('LBL', { label_type: 'thermal transfer roll', size: '3x3"', material: 'polypropylene', count: 500 }, drawerGlue, 2);
add('LBL', { label_type: 'thermal transfer roll', size: '4x6"', material: 'paper', count: 500 }, drawerGlue, 1);
add('LBL', { label_type: 'thermal transfer ribbon', size: '110 mm × 74 m', material: 'wax/resin ribbon' }, drawerGlue, 1, { min_quantity: 2 });
add('PACK', { pack_type: 'anti-static bag', size: '100x150 mm', count: 100 }, drawerGlue, 1);
add('PACK', { pack_type: 'grip seal bag', size: '75x100 mm', count: 500 }, drawerGlue, 1);
// measuring
add('MEAS', { meas_type: 'multimeter', range: '600 V true RMS' }, drawerMeas, 1, { name: 'Digital multimeter', key: 'multimeter', notes: 'Fuses are 5x20 mm fast: spares are in the Connectors box.' });
add('MEAS', { meas_type: 'caliper', range: '150 mm' }, drawerMeas, 1, { name: 'Digital caliper 150 mm' });
add('MEAS', { meas_type: 'rule', range: '300 mm' }, drawerMeas, 2, { name: 'Steel rule 300 mm' });
add('MEAS', { meas_type: 'feeler gauge', range: '0.05-1 mm' }, drawerMeas, 1, { name: 'Feeler gauge set 0.05-1 mm' });
add('MEAS', { meas_type: 'logic analyser', range: '8 channel 24 MHz' }, drawerMeas, 1, { name: 'Logic analyser 8 channel 24 MHz' });
add('STAT', { office_type: 'marker', colour: 'black' }, drawerMeas, 4, { name: 'Permanent marker black' });
// 3D printing
for (const [m, c] of [['PLA', 'black'], ['PLA', 'white'], ['PLA', 'grey'], ['PLA', 'orange'], ['PETG', 'black'], ['PETG', 'clear'], ['TPU', 'black'], ['ASA', 'black']] as const) add('FIL', { material: m, colour: c, diameter: 1.75, mass: 1000, spool_type: 'plastic' }, filBox, 1);
add('3DACC', { part_type: 'nozzle', size: '0.4 mm', material: 'hardened steel', thread: 'M6' }, spareBox, 2);
add('3DACC', { part_type: 'nozzle', size: '0.6 mm', material: 'brass', compat: 'V6', thread: 'M6' }, spareBox, 3);
add('3DACC', { part_type: 'PTFE tube', size: '2x4 mm', compat: 'Bowden' }, spareBox, 1, { description: '1 m length' });
add('3DACC', { part_type: 'build plate', size: '235x235 mm', material: 'textured PEI' }, spareBox, 1);
add('3DACC', { part_type: 'thermistor', size: '100K NTC 3950' }, spareBox, 4);
// garage: plumbing
add('PFIT', { fitting_type: 'elbow', size: '1/2"', thread_standard: 'BSP', gender: 'F-F', material: 'brass', application: 'water' }, cratePlumb, 4);
add('PFIT', { fitting_type: 'hose barb', size: '1/2"', size2: '12 mm', thread_standard: 'BSP', gender: 'male', material: 'brass' }, cratePlumb, 4);
add('PFIT', { fitting_type: 'pneumatic push-in', size: '6 mm', size2: '1/8"', thread_standard: 'BSPT (R)', gender: 'male', material: 'nylon', application: 'pneumatic' }, cratePlumb, 10);
add('PFIT', { fitting_type: 'hose clip', size: '12-20 mm', material: 'stainless' }, cratePlumb, 10);
add('PFIT', { fitting_type: 'adapter', size: '3/4"', size2: '1/2"', thread_standard: 'BSP', gender: 'M-F', material: 'brass' }, cratePlumb, 2);
add('PFIT', { fitting_type: 'compression coupler', size: '15 mm', material: 'brass', application: 'water' }, cratePlumb, 6);
add('PFIT', { fitting_type: 'copper pipe', size: '15 mm', length: 2000, material: 'copper' }, cratePlumb, 2);
add('VALVE', { fitting_type: 'isolating valve', size: '15 mm', material: 'chrome-plated brass' }, cratePlumb, 3);
add('VALVE', { fitting_type: 'ball valve', size: '1/2"', thread_standard: 'BSP', material: 'brass' }, cratePlumb, 1);
add('HOSE', { fitting_type: 'hose connector', size: '1/2"' }, cratePlumb, 4);
// garage: mains wiring
add('TERM', { elec_type: 'lever connector', positions: 3, rating: '32A' }, crateMains, 30, { mpn: '221-413', manufacturer: 'Wago' });
add('TERM', { elec_type: 'lever connector', positions: 2, rating: '32A' }, crateMains, 24, { mpn: '221-412', manufacturer: 'Wago' });
add('SOCK', { elec_type: 'socket', gang: 2, rating: '13A', colour: 'white' }, crateMains, 2);
add('SOCK', { elec_type: 'light switch', gang: 1, rating: '10A', colour: 'white' }, crateMains, 3);
add('EBOX', { elec_type: 'back box', gang: 2, depth: 35 }, crateMains, 4);
add('EBOX', { elec_type: 'junction box', size: '100x100 mm', ip_rating: 'IP65' }, crateMains, 2);
add('CABLE', { elec_type: 'twin & earth', size: '2.5 mm²', cores: 3, length: 25, colour: 'grey' }, crateMains, 1);
add('CABLE', { elec_type: 'flex', size: '1.5 mm²', cores: 3, length: 10, colour: 'white' }, crateMains, 1);
add('PLUG', { elec_type: 'extension lead', sockets: 4, length: 5, colour: 'white' }, crateMains, 2);
add('DIN', { elec_type: 'MCB', rating: '16A', poles: 1, curve: 'B' }, crateMains, 2);
// garage: paint & sanding
add('PAINT', { paint_type: 'spray primer', colour: 'grey', volume: 0.4 }, cratePaint, 2);
add('PAINT', { paint_type: 'spray paint', colour: 'matt black', volume: 0.4 }, cratePaint, 1, { min_quantity: 2 });
add('PAINT', { paint_type: 'wood varnish', finish: 'satin', volume: 0.75 }, cratePaint, 1);
for (const g of [80, 120, 240, 400]) add('PAINT', { abrasive_type: 'sanding disc', grit: g, diameter: 125 }, cratePaint, between(5, 25, 5));
add('PAINT', { abrasive_type: 'wet & dry sheet', grit: 1000 }, cratePaint, 10);
add('PPE', { ppe_type: 'dust mask', rating: 'FFP2' }, cratePaint, 12);
add('PPE', { ppe_type: 'nitrile gloves', size: 'L' }, cratePaint, 100);
add('PPE', { ppe_type: 'safety glasses' }, cratePaint, 2);
// garage: car & bike
add('AUTO', { part_type: 'inner tube', size: '700x28C' }, boxBike, 2, { name: 'Bike inner tube 700x28C' });
add('AUTO', { part_type: 'brake pads', vehicle: 'bike, disc' }, boxBike, 0, { name: 'Bike disc brake pads', min_quantity: 1 });
add('AUTO', { part_type: 'blade fuse assortment', size: 'standard' }, boxBike, 1, { name: 'Car blade fuse assortment' });
add('AUTO', { part_type: 'wiper blades', size: '600 mm' }, boxBike, 2, { name: 'Wiper blades 600 mm' });
add('LUB', { lube_type: 'chain lube', volume: 0.12 }, boxBike, 1);
// garage: tools
add('TOOLS', { tool_type: 'drill driver', voltage: '18V' }, caseDrill, 1, { name: 'Cordless drill driver 18 V' });
add('TOOLS', { tool_type: 'impact driver', voltage: '18V' }, caseDrill, 1, { name: 'Cordless impact driver 18 V' });
add('TOOLS', { acc_type: 'battery', platform: '18V', capacity: '5.0' }, caseDrill, 2, { name: 'Tool battery 18 V 5.0 Ah' });
add('TOOLS', { acc_type: 'charger', platform: '18V' }, caseDrill, 1, { name: 'Tool battery charger 18 V' });
add('TOOLS', { tool_type: 'angle grinder', size: '125 mm', voltage: '230V' }, toolWall, 1, { name: 'Angle grinder 125 mm' });
add('TOOLS', { tool_type: 'jigsaw', voltage: '230V' }, toolWall, 1, { name: 'Jigsaw' });
add('TOOLS', { tool_type: 'random orbit sander', size: '125 mm', voltage: '230V' }, toolWall, 1, { name: 'Random orbit sander 125 mm' });
for (const [t, s] of [['combination spanner set', '8-19 mm'], ['hex key set', '1.5-10 mm'], ['screwdriver set', '6 piece'], ['long nose pliers', '160 mm'], ['side cutters', '125 mm'], ['adjustable spanner', '200 mm'], ['claw hammer', '450 g'], ['tape measure', '5 m'], ['spirit level', '600 mm'], ['wire stripper', '0.2-6 mm²'], ['crimping tool', 'JST / Dupont'], ['hacksaw', '300 mm']] as const) add('HAND', { tool_type: t, size: s }, handBox, 1, { name: `${t[0]!.toUpperCase()}${t.slice(1)} ${s}`, ...(t === 'combination spanner set' ? { key: 'spanners' } : t === 'screwdriver set' ? { key: 'screwdrivers' } : {}) });
// garage: stock
add('SHEET', { material: 'acrylic', thickness: 3, dims: '300x200', colour: 'clear' }, stock, 2);
add('SHEET', { material: 'plywood', thickness: 6, dims: '600x400', colour: 'birch' }, stock, 1);
add('SHEET', { material: 'aluminium', thickness: 2, dims: '500x250' }, stock, 1);
add('ROD', { stock_type: '2020 extrusion', material: 'aluminium', dims: '20x20', length: 500 }, stock, 4);
add('ROD', { stock_type: 'round tube', material: 'carbon fibre', dims: '10x8', length: 1000 }, stock, 2);
add('ROD', { stock_type: 'threaded rod', material: 'zinc-plated steel', dims: 'M8', length: 1000 }, stock, 3);
add('BRKT', { bracket_type: 'angle bracket', dims: '40x40x20', material: 'zinc steel', hole_size: '5 mm' }, stock, 12);
add('BRKT', { bracket_type: 'T-slot corner', dims: '2020', material: 'aluminium' }, stock, 20);
// loft
add('MBD', { part_type: 'RAM', capacity: '16 GB', interface: 'DDR4', speed: '3200' }, boxPc, 2);
add('STOR', { part_type: 'SSD', capacity: '1 TB', interface: 'NVMe M.2' }, boxPc, 1);
add('STOR', { part_type: 'hard drive', capacity: '4 TB', interface: 'SATA', form_factor: '3.5"' }, boxPc, 2);
add('MBD', { part_type: 'graphics card', interface: 'PCIe' }, boxPc, 1, { notes: 'Works. Kept as a spare for testing.' });
add('THRM', { thermal_type: 'fan', dims: '120x25 mm', voltage: 12, connector: '4-pin PWM' }, boxPc, 3);
add('STOR', { part_type: 'microSD card', capacity: '64 GB' }, boxPc, 3);
add('STOR', { part_type: 'USB stick', capacity: '32 GB' }, boxPc, 4);
add('PCTOOLS', { from: 'USB-C', to: 'HDMI', adapter_type: 'video adapter' }, boxCables, 1);
add('PCTOOLS', { from: 'USB-A', to: 'USB-C', cable_type: 'USB cable', length: 1 }, boxCables, 5, { name: 'USB cable A to C 1 m' });
add('PCTOOLS', { from: 'USB-A', to: 'micro USB', cable_type: 'USB cable', length: 1 }, boxCables, 8, { name: 'USB cable A to micro USB 1 m' });
add('PCTOOLS', { from: 'HDMI', to: 'HDMI', cable_type: 'video cable', length: 2 }, boxCables, 3, { name: 'HDMI cable 2 m' });
add('PCTOOLS', { from: 'DisplayPort', to: 'DisplayPort', cable_type: 'video cable', length: 2 }, boxCables, 2, { name: 'DisplayPort cable 2 m' });
add('PCTOOLS', { from: 'IEC C13', to: 'mains plug', cable_type: 'power lead', length: 1.8 }, boxCables, 6, { name: 'Mains lead IEC C13 1.8 m' });
add('NET', { net_type: 'patch cable', length: 1, speed: 'Cat 6' }, boxNet, 10, { name: 'Patch cable Cat 6 1 m' });
add('NET', { net_type: 'patch cable', length: 5, speed: 'Cat 6' }, boxNet, 4, { name: 'Patch cable Cat 6 5 m' });
add('NET', { net_type: 'switch', ports: 8, speed: 'gigabit' }, boxNet, 1, { name: 'Network switch 8 port gigabit' });
add('NET', { net_type: 'Wi-Fi access point', speed: 'Wi-Fi 6', poe: true }, boxNet, 1, { name: 'Wi-Fi 6 access point, PoE' });
add('NET', { net_type: 'RJ45 plug', speed: 'Cat 6' }, boxNet, 40, { name: 'RJ45 plug Cat 6' });
add('BULB', { fitting: 'E27', bulb_type: 'LED', power: 9, colour_temp: 2700, dimmable: true }, boxBulbs, 4);
add('BULB', { fitting: 'GU10', bulb_type: 'LED', power: 5, colour_temp: 3000 }, boxBulbs, 1, { min_quantity: 4 });
add('BULB', { fitting: 'E14', bulb_type: 'LED', power: 5, colour_temp: 2700 }, boxBulbs, 3);
add('BULB', { fitting: 'B22', bulb_type: 'LED', power: 9, colour_temp: 4000 }, boxBulbs, 2);
// one mixed kit on the shelf itself, and one thing that has no place yet
add('KIT', { kit_type: 'resistor kit', contents: '0603 E24 1% 10R-1M', pieces: 4000 }, cratePassives, 1);
add('MOD', { function: 'SBC', chipset: 'BCM2712', interface: 'USB-C' }, null, 1, { mpn: 'Raspberry Pi 5 8GB', manufacturer: 'Raspberry Pi', source: 'manual' });

/* ---------- dates: the sample was "built up" over three months, in no particular order ---------- */
const DAY = 86400000;
const ids = all<{ id: string }>(db, 'SELECT id FROM items ORDER BY rowid').map((r) => r.id);
for (let i = ids.length - 1; i > 0; i--) { const k = Math.floor(rand() * (i + 1)); [ids[i], ids[k]] = [ids[k]!, ids[i]!]; }
const now = Date.now();
ids.forEach((id, i) => {
  const fromEnd = ids.length - 1 - i;
  // the last twelve within the past five days, the rest spread back over ninety days
  const ago = fromEnd < 12 ? fromEnd * 0.4 * DAY + 3600000 : 5 * DAY + ((fromEnd - 12) / Math.max(1, ids.length - 12)) * 85 * DAY;
  const at = new Date(now - ago).toISOString();
  run(db, 'UPDATE items SET created_at = ?, updated_at = ? WHERE id = ?', at, at, id);
});

/* ---------- photos ---------- */
const here = path.dirname(fileURLToPath(import.meta.url));
const photoDir = [path.resolve(here, '../../demo/photos'), path.resolve(here, '../demo/photos'), path.resolve(process.cwd(), 'demo/photos')].find((d) => fs.existsSync(d)) ?? null;
/** file name (without .jpg) → the item it is a photo of */
const ITEM_PHOTOS: Record<string, string> = {
  resistor: 'resistor', capacitor: 'capacitor', arduino: 'arduino', raspi: 'raspi', pizero: 'pizero', breadboard: 'breadboard', solder: 'solder', soldering: 'soldering',
  multimeter: 'multimeter', nuts: 'nuts', screws: 'screws', bolts: 'bolts', bearing: 'bearing', spanners: 'spanners', screwdrivers: 'screwdrivers',
};
/** file name → the place it is a photo of (shown at the top of its page) */
const PLACE_PHOTOS: Record<string, string> = { 'place-bins': garageShelf, 'place-pegboard': toolWall, 'place-partsbox': cratePassives };
/** file name → the container it is kept with (the container's photos, "Photos of containers" in the app) */
const KEPT_PHOTOS: Array<[file: string, container: string]> = [['kept-tools', handBox], ['bolts', org2], ['nuts', org3]];
let photos = 0;
const read = (file: string) => { const p = photoDir ? path.join(photoDir, `${file}.jpg`) : ''; return p && fs.existsSync(p) ? fs.readFileSync(p) : null; };
for (const [file, key] of Object.entries(ITEM_PHOTOS)) {
  const id = byKey.get(key);
  const buf = read(file);
  if (id && buf) { await addPhoto(ctx, 'item', id, buf); photos++; }
}
for (const [file, id] of Object.entries(PLACE_PHOTOS)) {
  const buf = read(file);
  if (buf) { await addPhoto(ctx, 'container', id, buf); photos++; }
}
for (const [file, id] of KEPT_PHOTOS) {
  const buf = read(file);
  if (buf) { await addPhoto(ctx, 'contents', id, buf, { keptOnly: true }); photos++; }
}

console.log(`Sample catalogue added: ${n} items in ${listContainers(db).length} places, ${photos} photos${photoDir ? '' : ' (no photo folder found)'}.`);
await app.close();
