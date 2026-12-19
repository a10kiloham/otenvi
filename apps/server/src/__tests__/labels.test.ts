import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import net from 'node:net';
import { testApp } from './helpers.js';
import { lintZpl } from '@inventory/zpl';
import { setSetting } from '../services/settings.js';
import { parseHostStatus, sendZpl } from '../services/print.js';
import { seedLabelSizes } from '../services/labelSizes.js';

let t: Awaited<ReturnType<typeof testApp>>;
/** fake Zebra: records every connection's bytes, answers ~HS, closes when the client ends */
const fake = { server: null as net.Server | null, port: 0, connections: [] as string[], hsReplies: 0 };
const HS = '\x02030,0,0,1800,000,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,1,2,6,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n';

beforeAll(async () => {
  t = await testApp();
  await new Promise<void>((resolve) => {
    fake.server = net.createServer((sock) => {
      let buf = '';
      sock.on('data', (d) => { buf += d.toString('utf8'); if (buf.includes('~HS')) { fake.hsReplies++; sock.write(HS); } });
      sock.on('end', () => { fake.connections.push(buf); });
      sock.on('error', () => {});
    });
    fake.server.listen(0, '127.0.0.1', () => { fake.port = (fake.server!.address() as net.AddressInfo).port; resolve(); });
  });
});
afterAll(async () => { fake.server?.close(); await t.close(); });

async function seed() {
  const root = (await t.api('GET', '/api/containers?parent_id=null')).body[0];
  const shelf = (await t.api('POST', '/api/containers', { name: 'Shelf 1', kind: 'shelf', parent_id: root.id, zone_code: 'S1' })).body;
  const crate = (await t.api('POST', '/api/containers', { name: 'Crate 5', kind: 'crate', parent_id: shelf.id, zone_code: 'C5', content_hint: 'SMD passives 0402-1206' })).body;
  const bag = (await t.api('POST', '/api/containers', { name: 'Bag 1', kind: 'bag', parent_id: crate.id })).body;
  const res = (await t.api('POST', '/api/items', { category_code: 'RES', params: { resistance: '10k', power: '0.1', tolerance: '1%', package: '0603', technology: 'thick film' }, quantity: 50, container_id: bag.id, mpn: 'RC0603FR-0710KL', manufacturer: 'Yageo' })).body;
  const screw = (await t.api('POST', '/api/items', { category_code: 'SHC', params: { thread: 'M3', length: '10', drive: 'hex socket', material: 'A2 stainless' }, quantity: 100, container_id: crate.id })).body;
  return { root, shelf, crate, bag, res, screw };
}
let S: Awaited<ReturnType<typeof seed>>;

describe('label fields and rendering', () => {
  it('builds item fields from the effective schema', async () => {
    S = await seed();
    const r = await t.api('GET', `/api/labels/item/${S.res.id}/fields`);
    expect(r.status).toBe(200);
    const f = r.body.fields;
    expect(f.kind).toBe('item');
    expect(f.short_code).toBe('I-' + S.res.short_code);
    expect(f.qr_url).toMatch(new RegExp('/q/' + S.res.short_code + '$'));
    expect(f.primary_value).toBe('10 kΩ');
    expect(f.line2).toContain('100 mW');
    expect(f.line2).toContain('1%');
    expect(f.category_code).toBe('RES');
    expect(f.qty).toBe('×50');
    expect(f.mpn).toBe('RC0603FR-0710KL');
    expect(f.pictogram).toBe('resistor');
    expect(f.parent_path).toBe('');
    expect(r.body.size.name).toBe('1x1');
    expect(r.body.design).toBe('item-1x1');
    expect(r.body.problems).toEqual([]);
  });
  it('builds container fields: parent path, contents (hint, children, groups), zone cells, date', async () => {
    const r = await t.api('GET', `/api/labels/container/${S.crate.id}/fields`);
    const f = r.body.fields;
    expect(f.kind).toBe('container');
    expect(f.parent_path).toBe('Workshop > Shelf 1');
    expect(f.zone_code).toBe('C5');
    expect(f.zone_cells.slice(-2)).toEqual([{ label: 'shelf', code: 'S1' }, { label: 'crate', code: 'C5' }]);
    expect(f.contents[0]).toEqual({ text: 'SMD passives 0402-1206', qty: '' });
    expect(f.contents.some((c: any) => c.isChild && c.text === 'Bag 1')).toBe(true);
    expect(f.contents.some((c: any) => !c.isChild && /Socket head cap/.test(c.text))).toBe(true);
    expect(f.printed_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.header_text).toBe(''); // header text is off unless label_show_header
    expect(f.owner_initials).toBe('');
    expect(r.body.size.name).toBe('3x3'); // crate kind default
    expect(r.body.design).toBe('container-3x3');
    setSetting(t.ctx, 'label_show_header', '1');
    expect((await t.api('GET', `/api/labels/container/${S.crate.id}/fields`)).body.fields.header_text).toBe('WORKSHOP');
    setSetting(t.ctx, 'label_show_header', '0');
  });
  it('offers exactly 4x6, 4x6 landscape, 3x3 and Quarter 3x3; hidden built-ins stay in the full list and can be unhidden', async () => {
    const offered = (await t.api('GET', '/api/label-sizes?offered=1')).body;
    expect(offered.map((z: any) => z.id)).toEqual(['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_3x3q']);
    expect(offered.find((z: any) => z.id === 'ls_4x6l')).toMatchObject({ orientation: 'landscape', width_dots: 1200, height_dots: 1800, hidden: 0 });
    const all = (await t.api('GET', '/api/label-sizes')).body;
    expect(all.find((z: any) => z.id === 'ls_1x1')).toMatchObject({ hidden: 1, orientation: 'portrait' });
    expect(all.length).toBeGreaterThan(offered.length);
    expect((await t.api('PATCH', '/api/label-sizes/ls_1x1', { hidden: 0 })).body.hidden).toBe(0);
    expect((await t.api('GET', '/api/label-sizes?offered=1')).body.map((z: any) => z.id)).toContain('ls_1x1');
    await t.api('PATCH', '/api/label-sizes/ls_1x1', { hidden: 1 });
    const kinds = (await t.api('GET', '/api/containers/kinds')).body;
    expect(kinds.slice(0, 3).map((k: any) => k.id)).toEqual(['building', 'room', 'container']);
    const by = Object.fromEntries(kinds.map((k: any) => [k.id, k.default_label_size_id]));
    expect(by).toMatchObject({ building: 'ls_4x6', room: 'ls_4x6', container: 'ls_3x3', box: 'ls_3x3', crate: 'ls_3x3', drawer: 'ls_3x3', shelf: 'ls_4x6', cabinet: 'ls_4x6' });
    expect((await t.api('GET', '/api/labels/designs')).body.sizes.map((z: any) => z.id)).toEqual(['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_3x3q']);
  });
  it('resolves sizes: explicit → container label_size_id → kind default → 3x3; items use the default setting', async () => {
    expect((await t.api('GET', `/api/labels/container/${S.crate.id}/fields?size=4x6`)).body.design).toBe('container-4x6');
    const l = await t.api('GET', `/api/labels/container/${S.crate.id}/fields?size=ls_4x6l`);
    expect(l.body.size.name).toBe('4x6 landscape');
    expect(l.body.design).toBe('container-4x6l');
    expect(l.body.problems).toEqual([]);
    await t.api('PATCH', `/api/containers/${S.crate.id}`, { label_size_id: 'ls_4x2' });
    expect((await t.api('GET', `/api/labels/container/${S.crate.id}/fields`)).body.size.name).toBe('4x2'); // hidden sizes still honoured
    expect((await t.api('GET', `/api/labels/container/${S.bag.id}/fields`)).body.size.name).toBe('3x3');
    expect((await t.api('GET', `/api/labels/container/${S.bag.id}/fields`)).body.design).toBe('container-3x3');
    setSetting(t.ctx, 'default_item_label_size_id', 'ls_2x1');
    expect((await t.api('GET', `/api/labels/item/${S.screw.id}/fields`)).body.design).toBe('item-2x1');
    setSetting(t.ctx, 'default_item_label_size_id', 'ls_1x1');
    expect((await t.api('GET', `/api/labels/item/${S.screw.id}/fields?size=nope`)).status).toBe(400);
  });
  it('Quarter 3x3: the 3x3 media with only its top-left quarter printed, between 3x3 and the hidden sizes', async () => {
    const q = (await t.api('GET', '/api/label-sizes')).body.find((z: any) => z.id === 'ls_3x3q');
    expect(q).toMatchObject({ name: 'Quarter 3x3', width_dots: 900, height_dots: 900, variant: 'container-quarter', orientation: 'portrait', hidden: 0, is_builtin: 1, sort_order: 25 });
    const r = await t.api('GET', `/api/labels/container/${S.crate.id}/fields?size=ls_3x3q`);
    expect(r.body.size.name).toBe('Quarter 3x3');
    expect(r.body.design).toBe('container-quarter');
    expect(r.body.problems).toEqual([]);
    expect((await t.api('GET', `/api/labels/container/${S.crate.id}/fields?size=Quarter 3x3`)).body.design).toBe('container-quarter'); // by name too
    const zpl = String((await t.api('GET', `/api/labels/container/${S.crate.id}.zpl?size=ls_3x3q`)).body);
    expect(zpl).toContain('^PW900');
    expect(zpl).toContain('^LL900');
    expect(zpl).toContain('C5');
    expect(lintZpl(zpl, { size: { w: 900, h: 900 } }).errors).toEqual([]);
    // a container can keep it as its own size
    await t.api('PATCH', `/api/containers/${S.bag.id}`, { label_size_id: 'ls_3x3q' });
    expect((await t.api('GET', `/api/labels/container/${S.bag.id}/fields`)).body.design).toBe('container-quarter');
    await t.api('PATCH', `/api/containers/${S.bag.id}`, { label_size_id: null });
  });
  it('a database from before Quarter 3x3 gets the size at the next start, after 3x3, without touching the other rows', async () => {
    const db = t.ctx.db;
    db.prepare("DELETE FROM label_sizes WHERE id = 'ls_3x3q'").run();
    db.prepare("UPDATE label_sizes SET name = 'Square', sort_order = 5 WHERE id = 'ls_3x3'").run(); // an edit the user made
    seedLabelSizes(db);
    seedLabelSizes(db); // and nothing more the second time
    const rows = db.prepare('SELECT id, name, sort_order FROM label_sizes ORDER BY sort_order').all() as Array<{ id: string; name: string; sort_order: number }>;
    expect(rows.filter((x) => x.id === 'ls_3x3q')).toEqual([{ id: 'ls_3x3q', name: 'Quarter 3x3', sort_order: 25 }]);
    expect(rows.find((x) => x.id === 'ls_3x3')).toMatchObject({ name: 'Square', sort_order: 5 });
    db.prepare("UPDATE label_sizes SET name = '3x3', sort_order = 20 WHERE id = 'ls_3x3'").run();
    expect((await t.api('GET', '/api/label-sizes?offered=1')).body.map((z: any) => z.id)).toEqual(['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_3x3q']);
  });
  it('serves lint-clean ZPL and an SVG preview', async () => {
    const z = await t.api('GET', `/api/labels/item/${S.screw.id}.zpl?size=2x1`);
    expect(z.status).toBe(200);
    expect(typeof z.body).toBe('string');
    expect(lintZpl(z.body, { size: { w: 600, h: 300 } }).errors).toEqual([]);
    expect(z.body).toContain('I-' + S.screw.short_code);
    expect(z.body).toContain('M3');
    expect(z.body).not.toContain('Crate 5'); // items never show location
    const svg = await t.api('GET', `/api/labels/container/${S.crate.id}.svg?size=3x3`);
    expect(svg.status).toBe(200);
    expect(String(svg.body).startsWith('<svg')).toBe(true);
    expect(String(svg.body)).toContain('viewBox="0 0 900 900"');
    expect((await t.api('GET', `/api/labels/item/nonexistent.zpl`)).status).toBe(404);
    expect((await t.api('GET', `/api/labels/thing/${S.screw.id}.zpl`)).status).toBe(400);
  });
  it('preview.png returns 503 with the ZPL when Labelary is disabled', async () => {
    setSetting(t.ctx, 'labelary_enabled', '0');
    const r = await t.api('GET', `/api/labels/item/${S.res.id}/preview.png`);
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('preview_unavailable');
    expect(r.body.zpl).toContain('^XA');
    setSetting(t.ctx, 'labelary_enabled', '1');
  });
  it('lists designs, sizes and the pictogram catalog; renders the gallery SVG', async () => {
    const d = await t.api('GET', '/api/labels/designs');
    expect(d.body.designs.map((x: any) => x.id)).toContain('item-2x1');
    expect(d.body.pictograms.some((p: any) => p.name === 'screw-cap')).toBe(true);
    expect(d.body.sizes.length).toBe(4); // offered sizes only
    const g = await t.api('GET', '/api/labels/gallery.svg?pictogram=screw-cap&params=thread%3DM3%2Clength%3D0.01%2Cdrive%3Dhex%20socket&size=300');
    expect(g.status).toBe(200);
    expect(String(g.body)).toContain('<svg');
  });
  it('exports ZPL and CSV for a selection', async () => {
    const ids = `item:${S.res.id},container:${S.crate.id}`;
    const z = await t.api('GET', `/api/labels/export.zpl?ids=${encodeURIComponent(ids)}`);
    expect(z.status).toBe(200);
    expect(lintZpl(z.body).labels).toBe(2);
    const c = await t.api('GET', `/api/labels/export.csv?ids=${encodeURIComponent(ids)}`);
    expect(c.status).toBe(200);
    const lines = String(c.body).trim().split(/\r?\n/);
    expect(lines).toHaveLength(3);
    expect(lines[0].split(',')).toEqual(expect.arrayContaining(['short_code', 'qr_url', 'name', 'primary_value', 'line2', 'category_code', 'package', 'qty', 'mpn', 'manufacturer']));
    expect(lines[1]).toContain('10 kΩ');
  });
  it('test sheet ZPL lints (QR mag 3 allowed)', async () => {
    const r = await t.api('GET', '/api/labels/test-sheet.zpl?size=4x6');
    expect(r.status).toBe(200);
    expect(lintZpl(r.body, { size: { w: 1200, h: 1800 }, minQrMag: 3 }).errors).toEqual([]);
    expect(r.body).toContain('Ω µ ×');
  });
  it('print queue groups unprinted containers by label size; items only when item_labels_enabled', async () => {
    const r = await t.api('GET', '/api/print/queue');
    expect(r.status).toBe(200);
    expect(r.body.item_labels_enabled).toBe(false);
    expect(r.body.total_items).toBe(0);
    expect(r.body.groups.flatMap((g: any) => g.items)).toEqual([]);
    const g3 = r.body.groups.find((g: any) => g.size.name === '3x3');
    expect(g3.containers.map((c: any) => c.id)).toContain(S.bag.id);
    expect(r.body.groups.find((g: any) => g.size.name === '4x2').containers.map((c: any) => c.id)).toContain(S.crate.id);
    setSetting(t.ctx, 'item_labels_enabled', '1');
    const on = await t.api('GET', '/api/print/queue');
    const g1 = on.body.groups.find((g: any) => g.size.name === '1x1');
    expect(g1.items.map((i: any) => i.id)).toEqual(expect.arrayContaining([S.res.id, S.screw.id]));
    const filtered = await t.api('GET', `/api/print/queue?category=${(await t.api('GET', '/api/categories')).body.find((c: any) => c.code === 'RES').id}`);
    expect(filtered.body.groups.flatMap((g: any) => g.items).map((i: any) => i.id)).toEqual([S.res.id]);
    setSetting(t.ctx, 'item_labels_enabled', '0');
    expect((await t.api('GET', '/api/print/queue?items=1')).body.total_items).toBeGreaterThan(0);
  });
});

describe('printing against a fake printer', () => {
  let printerId: string;
  it('creates the printer and reads its status (~HS parsed)', async () => {
    // the base seed adds two LAN printers; make ours the default so selection by loaded size is deterministic
    const pr = await t.api('POST', '/api/printers', { name: 'Fake', host: '127.0.0.1', port: fake.port, loaded_label_size_id: 'ls_1x1', is_default: true, darkness: 18, print_speed_ips: 4 });
    expect(pr.status).toBe(201);
    printerId = pr.body.id;
    const st = await t.api('GET', `/api/printers/${printerId}/status`);
    expect(st.status).toBe(200);
    expect(st.body.reachable).toBe(true);
    expect(st.body.host_status).toBeTruthy();
    expect(st.body.host_status.paper_out).toBe(false);
    expect(st.body.host_status.labels_remaining).toBe(0);
    expect(st.body.host_status.thermal_transfer).toBe(true);
    expect((await t.api('GET', `/api/printers/${printerId}`)).body.last_ok_at).toBeTruthy();
  });
  it('prints a single item label: job logged, label_printed_at set, event written, printer settings applied', async () => {
    await new Promise((res) => setTimeout(res, 50));
    const labelConns = () => fake.connections.filter((c) => c.includes('^XA'));
    const before = labelConns().length;
    const r = await t.api('POST', '/api/print', { targets: [{ kind: 'item', id: S.res.id }] });
    expect(r.status).toBe(200);
    expect(r.body.sent).toBe(1);
    expect(r.body.media_mismatch).toBe(false);
    expect(r.body.printer.id).toBe(printerId);
    expect(r.body.job_ids).toHaveLength(1);
    await new Promise((res) => setTimeout(res, 50));
    expect(labelConns().length).toBe(before + 1);
    const zpl = labelConns()[labelConns().length - 1];
    expect(zpl).toContain('^XA');
    expect(zpl).toContain('~SD18');
    expect(zpl).toContain('^PR4');
    expect(zpl).toContain('^PW300');
    const item = (await t.api('GET', `/api/items/${S.res.id}`)).body;
    expect(item.label_printed_at).toBeTruthy();
    const jobs = (await t.api('GET', '/api/print/jobs')).body;
    expect(jobs[0].status).toBe('sent');
    expect(jobs[0].target_id).toBe(S.res.id);
    // the list names what each label was for, with the code printed on it
    expect(jobs[0].target_name).toBe(item.name);
    expect(jobs[0].target_code).toContain(item.short_code);
    const ev = (await t.api('GET', '/api/events?limit=20')).body.find((e: any) => e.kind === 'label.printed' && e.target_id === S.res.id);
    expect(ev).toBeTruthy();
  });
  it('returns 409 media_mismatch unless confirmed', async () => {
    const r = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.crate.id }], printer_id: printerId });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('media_mismatch');
    expect(r.body.loaded.name).toBe('1x1');
    expect(r.body.requested.name).toBe('4x2');
    expect(r.body.printer.id).toBe(printerId);
    expect((await t.api('GET', `/api/containers/${S.crate.id}`)).body.label_printed_at).toBeNull();
    const ok = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.crate.id }], printer_id: printerId, confirm_mismatch: true, copies: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body.media_mismatch).toBe(true);
    expect(ok.body.sent).toBe(1);
    await new Promise((res) => setTimeout(res, 50));
    expect(fake.connections[fake.connections.length - 1]).toContain('^PQ2');
    expect((await t.api('GET', `/api/containers/${S.crate.id}`)).body.label_printed_at).toBeTruthy();
  });
  it('4x6 landscape matches a printer loaded with 4x6 media (same roll, rotated content)', async () => {
    const pr = (await t.api('POST', '/api/printers', { name: 'Big', host: '127.0.0.1', port: fake.port, loaded_label_size_id: 'ls_4x6' })).body;
    await new Promise((res) => setTimeout(res, 50));
    const r = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.shelf.id }], size_id: 'ls_4x6l' });
    expect(r.status).toBe(200);
    expect(r.body.printer.id).toBe(pr.id); // auto-selected by media, not by id
    expect(r.body.media_mismatch).toBe(false);
    await new Promise((res) => setTimeout(res, 50));
    const zpl = fake.connections[fake.connections.length - 1];
    expect(zpl).toContain('^PW1200');
    expect(zpl).toContain('^LL1800');
    expect(zpl).toMatch(/\^A0R,/);
    expect(lintZpl(zpl, { size: { w: 1200, h: 1800 } }).errors).toEqual([]);
    // the portrait 4x6 on the same printer: no mismatch either; 3x3 on it: mismatch
    expect((await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.shelf.id }], printer_id: pr.id, size_id: 'ls_4x6' })).body.media_mismatch).toBe(false);
    const mm = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.bag.id }], printer_id: pr.id });
    expect(mm.status).toBe(409);
    expect(mm.body.requested.name).toBe('3x3');
    await t.api('DELETE', `/api/printers/${pr.id}`);
  });
  it('Quarter 3x3 prints on the printer loaded with 3x3 (same roll), and is a mismatch on the 4x6 printer', async () => {
    const small = (await t.api('POST', '/api/printers', { name: 'Small', host: '127.0.0.1', port: fake.port, loaded_label_size_id: 'ls_3x3' })).body;
    const big = (await t.api('POST', '/api/printers', { name: 'Big', host: '127.0.0.1', port: fake.port, loaded_label_size_id: 'ls_4x6' })).body;
    await new Promise((res) => setTimeout(res, 50));
    const r = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.bag.id }], printer_id: small.id, size_id: 'ls_3x3q' });
    expect(r.status).toBe(200);
    expect(r.body.media_mismatch).toBe(false);
    await new Promise((res) => setTimeout(res, 50));
    const zpl = fake.connections.filter((c) => c.includes('^XA')).pop()!; // the last label sent, not a status question
    expect(zpl).toContain('^PW900');
    expect(zpl).toContain('^LL900');
    const mm = await t.api('POST', '/api/print', { targets: [{ kind: 'container', id: S.bag.id }], printer_id: big.id, size_id: 'ls_3x3q' });
    expect(mm.status).toBe(409);
    expect(mm.body.requested.name).toBe('Quarter 3x3');
    await t.api('DELETE', `/api/printers/${small.id}`);
    await t.api('DELETE', `/api/printers/${big.id}`);
  });
  it('sends bulk jobs in batches of 50 per connection and streams progress over SSE', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 55; i++) ids.push((await t.api('POST', '/api/items', { name: `Bulk ${i}`, category_code: 'RES', params: { resistance: `${i + 1}k` }, quantity: 1, container_id: S.bag.id })).body.id);
    await new Promise((res) => setTimeout(res, 50));
    const labelConns = () => fake.connections.filter((c) => c.includes('^XA'));
    const before = labelConns().length;
    const r = await t.api('POST', '/api/print', { targets: ids.map((id) => ({ kind: 'item', id })) });
    expect(r.status).toBe(200);
    expect(r.body.sent).toBe(55);
    expect(r.body.batches).toBe(2);
    await new Promise((res) => setTimeout(res, 50));
    expect(labelConns().length).toBe(before + 2);
    expect((labelConns()[before].match(/\^XA/g) ?? []).length).toBe(50);
    expect((labelConns()[before + 1].match(/\^XA/g) ?? []).length).toBe(5);
    const sse = await t.app.inject({ method: 'GET', url: `/api/print/stream?targets=${ids.slice(0, 3).map((i) => 'item:' + i).join(',')}` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    expect(sse.body).toContain('event: start');
    expect(sse.body).toContain('event: batch');
    expect(sse.body).toContain('event: done');
    expect(sse.body).toContain('event: result');
  });
  it('prints the test sheet and raw ZPL; rejects bitmaps', async () => {
    const r = await t.api('POST', `/api/printers/${printerId}/test`);
    expect(r.status).toBe(200);
    expect(r.body.size).toBe('1x1');
    await new Promise((res) => setTimeout(res, 50));
    expect(fake.connections[fake.connections.length - 1]).toContain('TEST 1x1');
    const raw = await t.api('POST', '/api/print/raw', { printer_id: printerId, zpl: '^XA^CI28^PW300^LL300^FO20,20^A0N,30,30^FDhello^FS^XZ' });
    expect(raw.status).toBe(200);
    expect(raw.body.job_id).toBeTruthy();
    const bad = await t.api('POST', '/api/print/raw', { printer_id: printerId, zpl: '^XA^CI28^PW300^LL300^FO20,20^GFA,1,1,1,00^FS^XZ' });
    expect(bad.status).toBe(400);
    const jobs = (await t.api('GET', `/api/printers/${printerId}/jobs`)).body;
    expect(jobs.filter((j: any) => j.target_kind === 'test').length).toBeGreaterThanOrEqual(2);
  });
  it('marks jobs failed and records last_error when the printer is unreachable', async () => {
    const dead = (await t.api('POST', '/api/printers', { name: 'Dead', host: '127.0.0.1', port: 1, loaded_label_size_id: 'ls_1x1' })).body;
    const r = await t.api('POST', '/api/print', { targets: [{ kind: 'item', id: S.screw.id }], printer_id: dead.id });
    expect(r.status).toBe(200);
    expect(r.body.sent).toBe(0);
    expect(r.body.failed).toBe(1);
    expect(r.body.error).toMatch(/ECONNREFUSED|refused/i);
    const job = (await t.api('GET', '/api/print/jobs')).body.find((j: any) => j.id === r.body.job_ids[0]);
    expect(job.status).toBe('failed');
    expect((await t.api('GET', `/api/printers/${dead.id}`)).body.last_error).toBeTruthy();
    const st = await t.api('GET', `/api/printers/${dead.id}/status`);
    expect(st.body.reachable).toBe(false);
  });
});

describe('transport helpers', () => {
  it('sendZpl rejects on connect timeout to a blackhole address quickly', async () => {
    const started = Date.now();
    await expect(sendZpl('10.255.255.1', 9100, '^XA^XZ', { connectTimeoutMs: 300, totalTimeoutMs: 1000 })).rejects.toThrow(/timed out|unreachable|EHOSTUNREACH|ENETUNREACH/);
    expect(Date.now() - started).toBeLessThan(1500);
  });
  it('parseHostStatus reads the flags', () => {
    const hs = parseHostStatus('\x02030,1,0,1800,002,0,0,0,000,0,0,0\x03\r\n\x02000,0,1,1,1,2,6,0,00000012,1,000\x03\r\n\x021234,0\x03\r\n');
    expect(hs).toMatchObject({ paper_out: true, paused: false, formats_in_buffer: 2, head_up: true, ribbon_out: true, labels_remaining: 12, label_length: 1800 });
    expect(parseHostStatus('garbage')).toBeNull();
  });
});

describe('container contents use the names the user typed', () => {
  it('lists named items by name (category tag stripped), never "Uncategorised"', async () => {
    const box = (await t.api('POST', '/api/containers', { name: 'Light Bulbs', kind: 'box' })).body;
    const cat = (await t.api('GET', '/api/categories')).body.find((c: any) => c.code === 'BULB');
    await t.api('POST', '/api/items', { name: 'Hue white old', container_id: box.id });
    await t.api('POST', '/api/items', { name: `Led bulbs · ${cat.name}`, category_id: cat.id, container_id: box.id });
    const texts = (await t.api('GET', `/api/labels/container/${box.id}/fields`)).body.fields.contents.map((c: any) => c.text);
    expect(texts).toContain('Hue white old');
    expect(texts).toContain('Led bulbs');
    expect(JSON.stringify(texts)).not.toMatch(/uncategori/i);
    const groups = (await t.api('GET', `/api/containers/${box.id}`)).body.summary.groups.map((g: any) => g.label);
    expect(groups).toEqual(expect.arrayContaining(['Hue white old', 'Led bulbs']));
  });
});
