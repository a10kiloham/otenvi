/**
 * Print or export the calibration test sheet.
 *
 *   pnpm --filter @inventory/server print:test-sheet                      # write ZPL (+PNG via Labelary) for every size to data/tmp/
 *   pnpm --filter @inventory/server print:test-sheet -- --size 1x1        # one size
 *   pnpm --filter @inventory/server print:test-sheet -- --printer <id|host> --size 4x6   # PRINT it (never prints unless --printer is given)
 *   --out <dir>   output directory (default <dataDir>/tmp)
 *   --no-png      skip Labelary
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { openDb } from '../db/index.js';
import { SecretBox } from '../lib/crypto.js';
import type { Ctx } from '../context.js';
import { seedBase } from '../services/seed.js';
import { listLabelSizes, getLabelSize } from '../services/labelSizes.js';
import { listPrinters, getPrinter } from '../services/printers.js';
import { assertZplOk, labelaryPng, testSheetZpl } from '../services/labels.js';
import { printRaw } from '../services/print.js';

function arg(name: string): string | undefined { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; }
const flag = (name: string) => process.argv.includes(`--${name}`);

const config = loadConfig();
const db = openDb(config.dbPath);
const log: any = { info: console.log, warn: console.warn, error: console.error, debug: () => {}, trace: () => {}, fatal: console.error, child: () => log, level: 'info', silent: () => {} };
const ctx: Ctx = { db, config, secrets: new SecretBox(config.secret), log };
seedBase(ctx);

const sizeArg = arg('size');
const printerArg = arg('printer');
const outDir = arg('out') ?? path.join(config.dataDir, 'tmp');
const sizes = sizeArg ? [getLabelSize(db, sizeArg)].filter(Boolean) as ReturnType<typeof listLabelSizes> : listLabelSizes(db);
if (!sizes.length) { console.error(`unknown size ${sizeArg}; known: ${listLabelSizes(db).map((s) => s.name).join(', ')}`); process.exit(1); }

if (printerArg) {
  const pr = getPrinter(db, printerArg) ?? listPrinters(db).find((x) => x.host === printerArg || x.name === printerArg);
  if (!pr) { console.error(`printer ${printerArg} not found; known: ${listPrinters(db).map((x) => `${x.id} (${x.name} @ ${x.host})`).join(', ')}`); process.exit(1); }
  const s = sizeArg ? sizes[0] : getLabelSize(db, pr.loaded_label_size_id ?? 'ls_1x1') ?? sizes[0];
  const zpl = testSheetZpl(ctx, s, pr);
  assertZplOk(zpl, s, { minQrMag: 3 });
  console.log(`printing test sheet ${s.name} (${s.width_dots}x${s.height_dots}) to ${pr.name} @ ${pr.host}:${pr.port} (darkness ${pr.darkness}, speed ${pr.print_speed_ips} ips, ascii_safe ${pr.ascii_safe ? 'yes' : 'no'})`);
  const r = await printRaw(ctx, pr, zpl, 'test', s.id);
  console.log(`sent ${r.bytes} bytes in ${r.ms} ms (job ${r.job_id})`);
} else {
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of sizes) {
    const zpl = testSheetZpl(ctx, s, null);
    assertZplOk(zpl, s, { minQrMag: 3 });
    const base = path.join(outDir, `test-sheet-${s.name}`);
    fs.writeFileSync(base + '.zpl', zpl);
    console.log(`wrote ${base}.zpl`);
    if (!flag('no-png')) {
      try { fs.writeFileSync(base + '.png', await labelaryPng(zpl, s.width_in, s.height_in)); console.log(`wrote ${base}.png`); await new Promise((r) => setTimeout(r, 600)); }
      catch (e: any) { console.warn(`Labelary PNG skipped for ${s.name}: ${e?.message ?? e}`); }
    }
  }
  console.log('Nothing was printed. Add --printer <id|host> to print, e.g. --printer 192.168.1.51 --size 1x1');
}
db.close();
