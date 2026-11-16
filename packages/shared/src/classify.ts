/**
 * Rules-based classifier: supplier category strings and attribute tables → our category
 * code + params. The LLM fallback lives on the server; this module is pure.
 */
import { canonicalPackage, parseQuery } from './query-parser.js';
import type { ClassifyResult, NormalizedPart } from './types.js';
import { KNOWN_PACKAGES } from './taxonomy.js';

interface Rule { re: RegExp; code: string; weight?: number; /** params the match implies (a "socket head" screw has head: socket cap) */ params?: Record<string, string> }

/**
 * Order matters: on equal score the earlier rule wins, so whole-house things that share a word with a
 * component come first ("LED bulb" is a bulb, "network switch" is networking, "light switch" is a
 * wiring accessory). Tested against "categoryHints + description" lowercased.
 */
const RULES: Rule[] = [
  // electrical, lighting and smart home
  { re: /\b(light ?bulbs?|bulbs?|gu10|e27|e14|b22|mr16|led lamp|filament lamp)\b/, code: 'BULB' },
  { re: /\b(downlights?|led strip|led tape|led driver|lamp ?holder|batten|floodlight|light fitting|pendant)\b/, code: 'LIGHT' },
  { re: /\b(light switch|dimmer switch|socket outlet|switched socket|faceplate|fused spur|grid plate|wiring accessor(y|ies))\b/, code: 'SOCK' },
  { re: /\b(back ?box|pattress|junction box|adaptable box)\b/, code: 'EBOX' },
  { re: /\b(twin (and|&) earth|mains cable|mains flex|armoured cable|conduit|trunking)\b/, code: 'CABLE' },
  { re: /\b(wago|connector block|terminal strip|crimp terminal|ferrules?|quickwire)\b/, code: 'TERM' },
  { re: /\b(mains plug|plug top|13 ?a fuse|extension (lead|reel)|travel adapter|iec lead|kettle lead)\b/, code: 'PLUG' },
  { re: /\b(mcb|rcd|rcbo|consumer unit|din rail|contactor)\b/, code: 'DIN' },
  { re: /\b(smart plug|zigbee|z-?wave|philips hue|motion sensor|contact sensor|smoke alarm|doorbell)\b/, code: 'SMART' },
  { re: /\b(network switch|ethernet switch|router|access point|poe (injector|splitter|switch)|sfp|patch (cable|panel|lead)|cat ?[56]e?|modem)\b/, code: 'NET' },
  // heating, ventilation and plumbing
  { re: /\b(radiator|trv|boiler|immersion heater|underfloor heating)\b/, code: 'HEAT' },
  { re: /\b(extractor fan|inline fan|ducting|flexible duct|louvre)\b/, code: 'VENT' },
  { re: /\b(air condition\w*|refrigerant|condensate pump|heat pump|dehumidifier)\b/, code: 'AIRCON' },
  { re: /\b(thermostat|room stat|heating programmer)\b/, code: 'TSTAT' },
  { re: /\b(air filter|hepa filter|carbon filter|pipe lagging|loft insulation)\b/, code: 'FILT' },
  { re: /\b(valve|stopcock|tap cartridge|ballcock)\b/, code: 'VALVE' },
  { re: /\b(hose|sprinkler|irrigation|jubilee clip)\b/, code: 'HOSE' },
  { re: /\b(bottle trap|p-?trap|waste (pipe|fitting)|soil pipe|gutter|downpipe|drainage)\b/, code: 'WASTE' },
  { re: /\b((circulation|submersible|booster|water|pond|pool) pump|impeller|water softener|filter cartridge)\b/, code: 'PUMP' },
  { re: /\b(copper pipe|plastic pipe|pex pipe|mdpe)\b/, code: 'PIPE' },

  // fasteners
  { re: /\b(socket head|cap screw|shcs|din ?912|iso ?4762)\b/, code: 'SCR', params: { head: 'socket cap' } },
  { re: /\b(button head|iso ?7380|bhcs)\b/, code: 'SCR', params: { head: 'button' } },
  { re: /\b(countersunk|flat head screw|csk|din ?7991|iso ?10642)\b/, code: 'SCR', params: { head: 'countersunk' } },
  { re: /\b(hex(agon)? (head )?bolt|hex head|din ?93[13]|iso ?401[47])\b/, code: 'SCR', params: { head: 'hex' } },
  { re: /\b(pan head|machine screw|din ?7985|iso ?7045)\b/, code: 'SCR', params: { head: 'pan' } },
  { re: /\b(grub screw|set screw|din ?916)\b/, code: 'SCR', params: { screw_type: 'set/grub' } },
  { re: /\b(self[- ]tapping|wood screw|chipboard|drywall|tapping screw|sheet metal screw)\b/, code: 'STP' },
  { re: /\b(thumb ?screw|knurled)\b/, code: 'SCR', params: { head: 'thumb' } },
  { re: /\b(nyloc|lock ?nut|hex nut|wing nut|flange nut|t-nut|nuts?)\b/, code: 'NUT' },
  { re: /\bwashers?\b/, code: 'WSH' },
  { re: /\b(threaded insert|heat[- ]set|rivnut|helicoil)\b/, code: 'STO' },
  { re: /\b(standoff|spacer|pillar)s?\b/, code: 'STO' },
  { re: /\brivets?\b/, code: 'RIV' },
  { re: /\b(circlip|e-clip|cotter|dowel pin|roll pin|spring pin|retaining ring)\b/, code: 'RIV' },
  { re: /\b(wall plug|anchor|panel pins?|picture hooks?|masonry nails?)\b/, code: 'ANC' },
  { re: /\bscrews?\b/, code: 'SCR', weight: 0.5 },

  // electronics
  { re: /\b(chip resistor|resistors?|thick film|thin film|metal film|wirewound|current sense)\b/, code: 'RES' },
  { re: /\b(potentiometer|trimmer|trimpot|rotary encoder)\b/, code: 'RES' },
  { re: /\b(mlcc|ceramic capacitor|capacitors?|electrolytic|tantalum|film cap|supercap)\b/, code: 'CAP' },
  { re: /\b(ferrite bead|ferrite|emi filter|chip bead)\b/, code: 'IND' },
  { re: /\b(inductors?|power inductor|choke|coil)\b/, code: 'IND' },
  { re: /\b(crystal|oscillator|resonator|xtal|tcxo)\b/, code: 'IND' },
  { re: /\b(zener|schottky|rectifier|tvs|diodes?|bridge)\b/, code: 'DIO' },
  { re: /\b(leds?|light emitting|neopixel|ws2812)\b/, code: 'DIO' },
  { re: /\b(mosfet|n-channel|p-channel|jfet|fets?)\b/, code: 'FET' },
  { re: /\b(bjt|npn|pnp|darlington|bipolar|transistors?\b(?!.*mosfet))/, code: 'FET' },
  { re: /\b(ldo|linear regulator|voltage regulator|dc-dc converter|buck|boost|switching regulator|pmic)\b/, code: 'IC' },
  { re: /\b(optocoupler|optoisolator|photodiode|phototransistor|photocoupler)\b/, code: 'DIO' },
  { re: /\b(connectors?|header|receptacle|terminal block|jst|molex|usb|barrel|socket strip|pin strip|idc|ffc|fpc|rj45|d-sub)\b/, code: 'CON' },
  { re: /\b(hook-?up wire|wire|cable|awg|ribbon)\b/, code: 'WIR' },
  { re: /\b(tactile|switch|relay|pushbutton|microswitch|dip switch|toggle|rocker)\b/, code: 'SW' },
  { re: /\b(fuse|ptc|resettable|varistor|mov|gdt|circuit breaker|esd)\b/, code: 'SW' },
  { re: /\b(sensor|thermistor|ntc|accelerometer|gyro|imu|hall effect|humidity|pressure|pir)\b/, code: 'MOD' },
  { re: /\b(display|oled|lcd|tft|e-?paper|7-segment|seven segment)\b/, code: 'MOD' },
  { re: /\b(development board|dev ?board|evaluation|module|breakout|arduino|raspberry|esp32|esp8266|nucleo|pico)\b/, code: 'MOD' },
  { re: /\b(battery|batteries|charger|bms|18650|lipo|coin cell)\b/, code: 'BAT' },
  { re: /\b(power supply|psu|power adapter|mains adapter|wall adapter)\b/, code: 'PWR' },
  { re: /\b(transformer)\b/, code: 'IND' },
  { re: /\b(speaker|buzzer|piezo|microphone|audio)\b/, code: 'MOD' },
  { re: /\b(antenna|rf module|lora|sma|u\.fl|coaxial)\b/, code: 'MOD' },
  { re: /\b(heatsink|heat sink|fan|thermal pad|thermal paste|peltier)\b/, code: 'THRM' },
  { re: /\b(solder|flux|desolder)\b/, code: 'SOLDER' },
  { re: /\b(heat ?shrink|heatshrink|sleeving)\b/, code: 'HS' },
  { re: /\b(isopropyl|ipa|contact cleaner|conformal)\b/, code: 'LUB' },
  { re: /\b(op-?amp|operational amplifier|comparator|logic|microcontroller|mcu|eeprom|flash memory|sram|interface ic|transceiver|driver ic|adc|dac|timer|integrated circuit|\bics?\b)\b/, code: 'IC' },

  // mechanical, materials, supplies, tools
  { re: /\bbearings?\b/, code: 'BRG' },
  { re: /\bsprings?\b/, code: 'SPR' },
  { re: /\b(gear|pulley|gt2|timing belt|sprocket)\b/, code: 'GEAR' },
  { re: /\b(shaft|coupler|coupling|collar)\b/, code: 'GEAR' },
  { re: /\b(magnet|neodymium)\b/, code: 'SPR' },
  { re: /\b(hinge|latch|handle|caster|castor)\b/, code: 'BRKT' },
  { re: /\b(stepper|nema ?\d+|servo|motor)\b/, code: 'MOT' },
  { re: /\b(linear rail|lead ?screw|linear bearing)\b/, code: 'BRG' },
  { re: /\b(filament|pla|petg|abs|tpu)\b/, code: 'FIL' },
  { re: /\b(resin)\b/, code: 'FIL' },
  { re: /\b(nozzle|hotend|extruder|ptfe tube|build plate)\b/, code: '3DACC' },
  { re: /\b(adhesive|glue|epoxy|cyanoacrylate|threadlocker|loctite|sealant)\b/, code: 'ADH' },
  { re: /\b(grease|lubricant|oil|wd-?40)\b/, code: 'LUB' },
  { re: /\b(tape|kapton|vhb)\b/, code: 'TAPE' },
  { re: /\b(cable tie|zip tie|cable gland|grommet|p-clip)\b/, code: 'TIES' },
  { re: /\b(label|ribbon|ink cartridge|toner)\b/, code: 'LBL' },
  { re: /\b(sandpaper|abrasive|grit|flap disc|cutting disc)\b/, code: 'PAINT' },
  { re: /\b(paint|primer|varnish|lacquer)\b/, code: 'PAINT' },
  { re: /\b(gloves|safety glasses|respirator|mask)\b/, code: 'PPE' },
  { re: /\b(bracket|brace|plate)\b/, code: 'BRKT' },
  { re: /\b(plumbing|bsp|npt|pipe fitting|elbow|tee|barb|push-?fit|compression)\b/, code: 'PFIT' },
  { re: /\b(o-?ring|gasket|oil seal)\b/, code: 'SPR' },
  { re: /\b(drill bit|hss|forstner|hole saw|step drill)\b/, code: 'DRL' },
  { re: /\b(driver bit|torx bit|screwdriver bit|bit set)\b/, code: 'BIT' },
  { re: /\b(tap|die)\b.*\bthread/, code: 'BLD' },
  { re: /\b(blade|router bit|end mill|burr)\b/, code: 'BLD' },
  { re: /\b(caliper|micrometer|multimeter|gauge|tape measure)\b/, code: 'MEAS' },
  { re: /\b(makita)\b/, code: 'TOOLS' },
  { re: /\b(angle grinder|impact driver|circular saw|jigsaw|power tool)\b/, code: 'TOOLS' },
  { re: /\b(pliers|screwdriver|spanner|wrench|hammer|hex key|allen key|tweezers|cutters|crimp)\b/, code: 'HAND' },

  // computer, household, office
  { re: /\b(ram|ddr[345]|so-?dimm|cpu|processor|motherboard)\b/, code: 'MBD' },
  { re: /\b(ssd|nvme|hdd|hard drive|flash drive|sd card|microsd)\b/, code: 'STOR' },
  { re: /\b(gpu|graphics card|network card|capture card)\b/, code: 'GPU' },
  { re: /\b(pc case|atx|sfx)\b/, code: 'CASE' },
  { re: /\b(mouse|keyboard|usb hub|webcam|docking station)\b/, code: 'USB' },
  { re: /\b(headphones?|earbuds?|remote control|hdmi (switch|splitter)|soundbar)\b/, code: 'AV' },
  { re: /\b(padlock|door lock|euro cylinder|key safe|key blank)\b/, code: 'LOCK' },
  { re: /\b(detergent|descaler|bleach|bin bags?|cleaning cloths?|vacuum bags?)\b/, code: 'CLEAN' },
  { re: /\b(washing machine|dishwasher|fridge|freezer|cooker hood|vacuum cleaner|appliance)\b/, code: 'APPL' },
  { re: /\b(garden|fertiliser|weed ?killer|barbecue|bbq)\b/, code: 'GARDEN' },
  { re: /\b(paper|staples|pen|envelope|notebook)\b/, code: 'OFF' },
  { re: /\b(box|mailer|bubble wrap|anti-static bag|grip seal)\b/, code: 'OFF' },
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
  let best: { code: string; score: number; implied?: Record<string, string> } | null = null;
  // category hints are stronger than description text
  const hints = (part.categoryHints ?? []).join(' | ').toLowerCase();
  for (const r of RULES) {
    const w = r.weight ?? 1;
    if (r.re.test(hints)) { const s = 2 * w; if (!best || s > best.score) best = { code: r.code, score: s, implied: r.params }; }
    else if (r.re.test(hay)) { const s = 1 * w; if (!best || s > best.score) best = { code: r.code, score: s, implied: r.params }; }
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
  // what the matched rule implies (the head of a "socket head" screw), unless the attributes already said
  for (const [k, v] of Object.entries(best?.implied ?? {})) if (!(k in params)) params[k] = v;

  const confidence = best ? Math.min(0.95, 0.4 + best.score * 0.25 + (Object.keys(params).length ? 0.1 : 0)) : 0;
  return { categoryCode: best?.code ?? null, params, package: pkg, confidence, via: best ? 'rules' : 'none' };
}
