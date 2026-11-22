/**
 * The offline copy for the phone: the whole catalogue in one piece, so the app can search it and say
 * where a thing is when it cannot reach this server (`packages/shared/src/offline.ts` answers from it).
 */
import { createHash } from 'node:crypto';
import { OFFLINE_VERSION } from '@inventory/shared';
import type { CategoryVariant, OfflineCategory, OfflineItem, OfflineParam, OfflineSnapshot } from '@inventory/shared';
import { all } from '../db/index.js';
import type { DB } from '../db/index.js';
import { parseJson } from '../lib/json.js';
import { nowIso } from '../lib/time.js';
import { contentsPreview, listContainers, listKinds } from './containers.js';
import { rowToItem } from './items.js';

export function offlineSnapshot(db: DB): OfflineSnapshot {
  // the text the search index holds beside the row itself, so the phone searches the same words
  const fts = new Map(all<any>(db, 'SELECT item_id, category_path, params_text FROM items_fts').map((r) => [r.item_id as string, [r.category_path ?? '', r.params_text ?? ''] as [string, string]]));
  const pns = new Map<string, string[]>();
  for (const r of all<any>(db, "SELECT item_id, supplier_part_number pn FROM item_suppliers WHERE supplier_part_number IS NOT NULL AND supplier_part_number != ''")) {
    const l = pns.get(r.item_id);
    if (l) l.push(r.pn); else pns.set(r.item_id, [r.pn]);
  }
  const pv = new Map<string, OfflineParam[]>();
  for (const r of all<any>(db, 'SELECT item_id, key, text_value, numeric_value, unit FROM item_params')) {
    const row: OfflineParam = [r.key, r.text_value ?? null, r.numeric_value ?? null, r.unit ?? null];
    const l = pv.get(r.item_id);
    if (l) l.push(row); else pv.set(r.item_id, [row]);
  }
  const items: OfflineItem[] = all<any>(db, 'SELECT * FROM items ORDER BY rowid').map((r) => ({ ...rowToItem(r), fts: fts.get(r.id) ?? ['', ''], pns: pns.get(r.id) ?? [], pv: pv.get(r.id) ?? [] }));
  const preview = contentsPreview(db);
  const containers = listContainers(db).map((c) => ({ ...c, contents: preview.get(c.id) ?? [] }));
  const categories: OfflineCategory[] = all<any>(db, 'SELECT id, parent_id, code, name, path, synonyms, extra FROM categories ORDER BY path').map((r) => {
    const variants = parseJson<{ variants?: CategoryVariant[] }>(r.extra, {}).variants;
    return { id: r.id, parent_id: r.parent_id ?? null, code: r.code, name: r.name, path: r.path, synonyms: parseJson<string[]>(r.synonyms, []), ...(variants?.length ? { variants } : {}) };
  });
  // codes printed on labels before a container was given its present code still open it
  const current = new Map(containers.map((c) => [c.id, c.short_code]));
  const aliases: Record<string, string> = {};
  for (const r of all<any>(db, "SELECT code, target_id FROM short_codes WHERE kind = 'container' ORDER BY code")) if (current.has(r.target_id) && current.get(r.target_id) !== r.code) aliases[r.code] = r.target_id;
  const body = { v: OFFLINE_VERSION, items, containers, categories, kinds: listKinds(db), aliases };
  const rev = createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { ...body, rev, at: nowIso() };
}
