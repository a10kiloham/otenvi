/**
 * Rules-based classifier: supplier category strings and attribute tables → our category
 * code + params. The LLM fallback lives on the server; this module is pure.
 */
import { canonicalPackage, parseQuery } from './query-parser.js';
import type { ClassifyResult, NormalizedPart } from './types.js';
import { KNOWN_PACKAGES } from './taxonomy.js';

interface Rule { re: RegExp; code: string; weight?: number }

/** Order matters: more specific first. Tested against "categoryHints + description" lowercased. */
const RULES: Rule[] = [
  { re: /\b(socket head|cap screw|shcs|din ?912|iso ?4762)\b/, code: 'SHC' },
  { re: /\b(button head|iso ?7380|bhcs)\b/, code: 'BHC' },
  { re: /\b(countersunk|flat head screw|csk|din ?7991|iso ?10642)\b/, code: 'CSK' },
  { re: /\b(hex(agon)? (head )?bolt|hex head|din ?93[13]|iso ?401[47])\b/, code: 'HEX' },
  { re: /\b(pan head|machine screw|din ?7985|iso ?7045)\b/, code: 'PAN' },
  { re: /\b(grub screw|set screw|din ?916)\b/, code: 'SET' },
  { re: /\b(self[- ]tapping|wood screw|chipboard|drywall|tapping screw|sheet metal screw)\b/, code: 'STP' },
  { re: /\b(thumb ?screw|knurled)\b/, code: 'THM' },
  { re: /\b(nyloc|lock ?nut|hex nut|wing nut|flange nut|t-nut|nuts?)\b/, code: 'NUT' },
  { re: /\bwashers?\b/, code: 'WSH' },
  { re: /\b(threaded insert|heat[- ]set|rivnut|helicoil)\b/, code: 'INS' },
  { re: /\b(standoff|spacer|pillar)s?\b/, code: 'STO' },
  { re: /\brivets?\b/, code: 'RIV' },
  { re: /\b(circlip|e-clip|cotter|dowel pin|roll pin|spring pin|retaining ring)\b/, code: 'PIN' },
  { re: /\b(wall plug|anchor)\b/, code: 'ANC' },
  { re: /\bscrews?\b/, code: 'SCRO', weight: 0.5 },

  { re: /\b(chip resistor|resistors?|thick film|thin film|metal film|wirewound|current sense)\b/, code: 'RES' },
  { re: /\b(potentiometer|trimmer|trimpot|rotary encoder)\b/, code: 'POT' },
  { re: /\b(mlcc|ceramic capacitor|capacitors?|electrolytic|tantalum|film cap|supercap)\b/, code: 'CAP' },
  { re: /\b(ferrite bead|ferrite|emi filter|chip bead)\b/, code: 'FER' },
  { re: /\b(inductors?|power inductor|choke|coil)\b/, code: 'IND' },
  { re: /\b(crystal|oscillator|resonator|xtal|tcxo)\b/, code: 'XTL' },
  { re: /\b(zener|schottky|rectifier|tvs|diodes?|bridge)\b/, code: 'DIO' },
  { re: /\b(leds?|light emitting|neopixel|ws2812)\b/, code: 'LED' },
  { re: /\b(mosfet|n-channel|p-channel|jfet|fets?)\b/, code: 'FET' },
  { re: /\b(bjt|npn|pnp|darlington|bipolar|transistors?\b(?!.*mosfet))/, code: 'BJT' },
  { re: /\b(ldo|linear regulator|voltage regulator|dc-dc converter|buck|boost|switching regulator|pmic)\b/, code: 'REG' },
  { re: /\b(optocoupler|optoisolator|photodiode|phototransistor|photocoupler)\b/, code: 'OPT' },
  { re: /\b(connectors?|header|receptacle|terminal block|jst|molex|usb|barrel|socket strip|pin strip|idc|ffc|fpc|rj45|d-sub)\b/, code: 'CON' },
  { re: /\b(hook-?up wire|wire|cable|awg|ribbon)\b/, code: 'WIR' },
  { re: /\b(tactile|switch|relay|pushbutton|microswitch|dip switch|toggle|rocker)\b/, code: 'SW' },
  { re: /\b(fuse|ptc|resettable|varistor|mov|gdt|circuit breaker|esd)\b/, code: 'PROT' },
  { re: /\b(sensor|thermistor|ntc|accelerometer|gyro|imu|hall effect|humidity|pressure|pir)\b/, code: 'SEN' },
  { re: /\b(display|oled|lcd|tft|e-?paper|7-segment|seven segment)\b/, code: 'DISP' },
  { re: /\b(development board|dev ?board|evaluation|module|breakout|arduino|raspberry|esp32|esp8266|nucleo|pico)\b/, code: 'MOD' },
  { re: /\b(battery|batteries|charger|power supply|psu|bms|18650|lipo|coin cell)\b/, code: 'PWR' },
  { re: /\b(transformer)\b/, code: 'XFR' },
  { re: /\b(speaker|buzzer|piezo|microphone|audio)\b/, code: 'AUD' },
  { re: /\b(antenna|rf module|lora|sma|u\.fl|coaxial)\b/, code: 'RF' },
  { re: /\b(heatsink|heat sink|fan|thermal pad|thermal paste|peltier)\b/, code: 'THRM' },
  { re: /\b(solder|flux|desolder)\b/, code: 'SOLDER' },
  { re: /\b(heat ?shrink|heatshrink|sleeving)\b/, code: 'HS' },
  { re: /\b(isopropyl|ipa|contact cleaner|conformal)\b/, code: 'CHEM' },
  { re: /\b(op-?amp|operational amplifier|comparator|logic|microcontroller|mcu|eeprom|flash memory|sram|interface ic|transceiver|driver ic|adc|dac|timer|integrated circuit|\bics?\b)\b/, code: 'IC' },

  { re: /\bbearings?\b/, code: 'BRG' },
  { re: /\bsprings?\b/, code: 'SPR' },
  { re: /\b(gear|pulley|gt2|timing belt|sprocket)\b/, code: 'GEAR' },
  { re: /\b(shaft|coupler|coupling|collar)\b/, code: 'SHFT' },
  { re: /\b(magnet|neodymium)\b/, code: 'MAG' },
  { re: /\b(hinge|latch|handle|caster|castor)\b/, code: 'HNG' },
  { re: /\b(linear rail|lead ?screw|linear bearing|stepper|nema|servo|motor)\b/, code: 'LIN' },
  { re: /\b(filament|pla|petg|abs|tpu)\b/, code: 'FIL' },
  { re: /\b(resin)\b/, code: 'RESIN' },
  { re: /\b(nozzle|hotend|extruder|ptfe tube|build plate)\b/, code: '3DACC' },
  { re: /\b(adhesive|glue|epoxy|cyanoacrylate|threadlocker|loctite|sealant)\b/, code: 'ADH' },
  { re: /\b(grease|lubricant|oil|wd-?40)\b/, code: 'LUB' },
  { re: /\b(tape|kapton|vhb)\b/, code: 'TAPE' },
  { re: /\b(cable tie|zip tie|cable gland|grommet|p-clip)\b/, code: 'TIES' },
  { re: /\b(label|ribbon)\b/, code: 'LBL' },
  { re: /\b(sandpaper|abrasive|grit|flap disc|cutting disc)\b/, code: 'ABR' },
  { re: /\b(paint|primer|varnish|lacquer)\b/, code: 'PAINT' },
  { re: /\b(gloves|safety glasses|respirator|mask)\b/, code: 'PPE' },
  { re: /\b(bracket|brace|plate)\b/, code: 'BRKT' },
  { re: /\b(plumbing|bsp|npt|pipe fitting|elbow|tee|hose|valve|barb|push-?fit|compression)\b/, code: 'PL' },
  { re: /\b(o-?ring|gasket|oil seal)\b/, code: 'SEAL' },
  { re: /\b(drill bit|hss|forstner|hole saw|step drill)\b/, code: 'DRL' },
  { re: /\b(driver bit|torx bit|screwdriver bit|bit set)\b/, code: 'BIT' },
  { re: /\b(tap|die)\b.*\bthread/, code: 'TAP' },
  { re: /\b(blade|router bit|end mill|burr)\b/, code: 'BLD' },
  { re: /\b(caliper|micrometer|multimeter|gauge|tape measure)\b/, code: 'MEAS' },
  { re: /\b(makita)\b/, code: 'MAKITA' },
  { re: /\b(angle grinder|impact driver|circular saw|jigsaw|power tool)\b/, code: 'TOOLS' },
  { re: /\b(pliers|screwdriver|spanner|wrench|hammer|hex key|allen key|tweezers|cutters|crimp)\b/, code: 'HAND' },
  { re: /\b(ram|ddr4|ddr5|ssd|nvme|gpu|graphics card|cpu)\b/, code: 'PCPARTS' },
  { re: /\b(mouse|keyboard|usb hub|flash drive|sd card|webcam)\b/, code: 'USB' },
  { re: /\b(paper|staples|pen|envelope|notebook|toner|ink cartridge)\b/, code: 'OFF' },
  { re: /\b(box|mailer|bubble wrap|anti-static bag|grip seal)\b/, code: 'PACK' },
];

/** Supplier attribute names → our param keys (lowercased, punctuation stripped). */
const ATTR_MAP: Array<[RegExp, string]> = [
  [/^resistance$/, 'resistance'],
  [/^capacitance$/, 'capacitance'],
  [/^inductance$/, 'inductance'],
  [/^(power|power \(watts\)|power rating|rated power|power dissipation)$/, 'power'],
  [/^(tolerance)$/, 'tolerance'],
  [/^(voltage ?-? ?rated|voltage rating|rated voltage|voltage|voltage - rated|voltage rating dc|voltage rating - dc)$/, 'voltage'],
  [/^(temperature coefficient|tempco)$/, 'temp_coefficient'],
  [/^(package ?\/ ?case|package|case|package case|supplier device package|case code - in|case code - mm|footprint)$/, 'package'],
  [/^(composition|technology|resistor type)$/, 'technology'],
  [/^(dielectric|temperature coefficient \(ceramic\)|dielectric material|capacitor type|type)$/, 'dielectric'],
  [/^(current ?-? ?rating|rated current|current rating|current - rating|current|saturation current|current - saturation|output current|current - output)$/, 'current'],
  [/^(dc resistance \(dcr\)|dcr|dc resistance)$/, 'dcr'],
  [/^(esr|equivalent series resistance)$/, 'esr'],
  [/^(frequency|frequency - oscillator|frequency tolerance)$/, 'frequency'],
  [/^(load capacitance)$/, 'load_capacitance'],
  [/^(voltage - dc reverse \(vr\) \(max\)|reverse voltage|vr|voltage - reverse|dc reverse voltage)$/, 'vr'],
  [/^(voltage - zener \(nom\) \(vz\)|zener voltage|vz)$/, 'vz'],
  [/^(current - average rectified \(io\)|forward current|if|current - forward \(if\)|if \(max\)|forward current if)$/, 'if'],
  [/^(voltage - forward \(vf\)|voltage - forward \(vf\) \(max\) @ if|forward voltage|vf)$/, 'vf'],
  [/^(drain to source voltage \(vdss\)|vds|drain-source voltage|vdss)$/, 'vds'],
  [/^(current - continuous drain \(id\) @ 25°c|id|continuous drain current|drain current)$/, 'id'],
  [/^(rds on \(max\) @ id, vgs|rds\(on\)|rds on|on-resistance)$/, 'rds_on'],
  [/^(voltage - collector emitter breakdown \(max\)|vce|vceo|collector-emitter voltage)$/, 'vce'],
  [/^(current - collector \(ic\) \(max\)|ic|collector current)$/, 'ic'],
  [/^(voltage - output \(min\/fixed\)|output voltage|vout|voltage - output)$/, 'vout'],
  [/^(voltage - input \(max\)|input voltage|vin|maximum input voltage)$/, 'vin_max'],
  [/^(color|colour|led colour|led color|emitted color)$/, 'colour'],
  [/^(pitch|pitch - mating|contact pitch)$/, 'pitch'],
  [/^(number of positions|positions|number of contacts|number of pins|pins|no\. of pins|number of ways|ways)$/, 'positions'],
  [/^(connector type|series|connector series)$/, 'family'],
  [/^(gender|connector gender)$/, 'gender'],
  [/^(mounting type|mounting style|mount|mounting)$/, 'mount'],
  [/^(wire gauge|awg|conductor size|cross sectional area|cross-sectional area)$/, 'gauge'],
  [/^(length|overall length|thread length|cable length)$/, 'length'],
  [/^(thread size|thread|thread diameter|screw size)$/, 'thread'],
  [/^(head type|head style|head)$/, 'head'],
  [/^(drive type|drive style|drive|recess type)$/, 'drive'],
  [/^(material|finish|plating|material\/finish|body material)$/, 'material'],
  [/^(diameter|outer diameter|od|shank diameter|drill size|bit diameter)$/, 'diameter'],
  [/^(inner diameter|bore|bore diameter|id)$/, 'id'],
  [/^(width|thickness)$/, 'width'],
  [/^(interface|output type|output)$/, 'interface'],
  [/^(function|logic function|type of ic|amplifier type|device function)$/, 'function'],
  [/^(manufacturer part number|mpn)$/, '__mpn'],
  [/^(supply voltage|voltage - supply|operating voltage|vcc)$/, 'voltage'],
  [/^(shrink ratio)$/, 'ratio'],
  [/^(alloy|solder alloy)$/, 'alloy'],
  [/^(grade|magnet grade)$/, 'grade'],
  [/^(standard|din|iso)$/, 'standard'],
];

export function mapAttributeName(name: string): string | null {
  const n = name.toLowerCase().replace(/\s+/g, ' ').replace(/[:]/g, '').trim();
  for (const [re, key] of ATTR_MAP) if (re.test(n)) return key;
  return null;
}

export function classifyPart(part: Pick<NormalizedPart, 'categoryHints' | 'description' | 'parameters'> & { mpn?: string | null }): ClassifyResult {
  const hay = [...(part.categoryHints ?? []), part.description ?? ''].join(' | ').toLowerCase();
  let best: { code: string; score: number } | null = null;
  // category hints are stronger than description text
  const hints = (part.categoryHints ?? []).join(' | ').toLowerCase();
  for (const r of RULES) {
    const w = r.weight ?? 1;
    if (r.re.test(hints)) { const s = 2 * w; if (!best || s > best.score) best = { code: r.code, score: s }; }
    else if (r.re.test(hay)) { const s = 1 * w; if (!best || s > best.score) best = { code: r.code, score: s }; }
  }
  const params: Record<string, unknown> = {};
  let pkg: string | null = null;
  for (const [name, value] of Object.entries(part.parameters ?? {})) {
    if (!value || value === '-') continue;
    const key = mapAttributeName(name);
    if (!key || key === '__mpn') continue;
    if (key === 'package') {
      const cands = String(value).split(/[,(]/)[0].trim();
      pkg = canonicalPackage(cands);
      if (!KNOWN_PACKAGES.has(pkg)) pkg = String(value).trim();
      continue;
    }
    if (!(key in params)) params[key] = String(value).trim();
  }
  // mine the description for anything the attribute table lacked
  const pq = parseQuery(part.description ?? '');
  for (const [k, v] of Object.entries(pq.params)) if (!(k in params)) params[k] = v.raw;
  for (const [k, v] of Object.entries(pq.textParams)) if (!(k in params)) params[k] = v;
  if (!pkg && pq.packages.length) pkg = pq.packages[0];
  if (!best && pq.categoryCodes.length) best = { code: pq.categoryCodes[0], score: 0.5 };

  const confidence = best ? Math.min(0.95, 0.4 + best.score * 0.25 + (Object.keys(params).length ? 0.1 : 0)) : 0;
  return { categoryCode: best?.code ?? null, params, package: pkg, confidence, via: best ? 'rules' : 'none' };
}
