/**
 * Render the container-label fixtures through Labelary and write .zpl/.svg/.png next to each other.
 *   pnpm --filter @inventory/zpl exec tsx scripts/render-samples.ts [outDir] [fixture,...] [size,...]
 * Default out dir: docs/label-samples/containers. Needs internet (api.labelary.com).
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildLabel, renderSvg } from '../src/index.js';
import { FIXTURES } from '../src/__tests__/fixtures.js';

const out = process.argv[2] ?? path.resolve(import.meta.dirname, '../../../docs/label-samples/containers');
const fixtures = (process.argv[3] ?? 'hintbox,groupcrate,room,longbox').split(',');
const sizeNames = (process.argv[4] ?? '4x6,4x6l,3x3,quarter').split(',');
const SIZES: Record<string, { w: number; h: number; variant: string; orientation?: 'portrait' | 'landscape'; in: [number, number] }> = {
  '4x6': { w: 1200, h: 1800, variant: 'container-large', in: [4, 6] },
  '4x6l': { w: 1200, h: 1800, variant: 'container-large', orientation: 'landscape', in: [4, 6] },
  '3x3': { w: 900, h: 900, variant: 'container-small', in: [3, 3] },
  quarter: { w: 900, h: 900, variant: 'container-quarter', in: [3, 3] },
};
fs.mkdirSync(out, { recursive: true });
for (const sn of sizeNames) {
  const size = SIZES[sn];
  for (const fx of fixtures) {
    const f = FIXTURES[fx];
    if (!f || !size) { console.error('unknown', fx, sn); continue; }
    const b = buildLabel(f, size, { darkness: 20, speed: 3 });
    const base = path.join(out, `${b.design.id}-${fx}`);
    fs.writeFileSync(base + '.zpl', b.zpl);
    fs.writeFileSync(base + '.svg', renderSvg(b.primitives, b.size));
    if (b.problems.length) console.error(fx, sn, 'PROBLEMS', b.problems);
    let res: Response | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((r) => setTimeout(r, attempt ? 1500 * attempt : 350)); // Labelary rate limit
      res = await fetch(`https://api.labelary.com/v1/printers/12dpmm/labels/${size.in[0]}x${size.in[1]}/0/`, { method: 'POST', headers: { Accept: 'image/png', 'Content-Type': 'application/x-www-form-urlencoded' }, body: b.zpl });
      if (res.status !== 429) break;
    }
    if (!res || !res.ok) { console.error(fx, sn, 'labelary', res?.status, (await res?.text())?.slice(0, 200)); continue; }
    fs.writeFileSync(base + '.png', Buffer.from(await res.arrayBuffer()));
    console.log('wrote', base + '.png');
  }
}
