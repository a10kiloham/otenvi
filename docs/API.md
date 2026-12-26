# Otenvi — API contract

All JSON. Errors: `{ error, code, details? }`. No auth. CORS `*`. Base: the server's address, e.g. `http://192.168.1.20:4949`.
Types live in `packages/shared/src/types.ts` — **treat that file as the source of truth**; this page lists routes.

## Core
| Route | Notes |
|---|---|
| `GET /api/health` | `{ok, version, time, publicUrl, counts}` |
| `GET /api/stats` | dashboard counters |
| `GET /api/search?q=&category=&container=&limit=&status=` | `SearchResponse` (results, containers, facets, parsed) |
| `GET /api/offline?have=<rev>` | the whole catalogue in one piece, for the phone to keep (`OfflineSnapshot` in `packages/shared/src/offline.ts`): every item with the text and parameter values search uses, every container with its contents line, the categories' words, the kinds, old container codes. `rev` changes whenever anything in it does; with `have` equal to it the answer is only `{v, rev, at, unchanged: true}`. Sent gzip-compressed to a client that accepts it (about 90 KB for 690 items) |
| `GET /api/parse?q=` | `ParsedQuery` (used by "Add manually"); numeric params are SI (lengths in metres) — convert to mm for `params` |
| `GET /api/resolve/:code` (accepts `I-7KD3M`, `7KD3M`, `US-B001`, `us b001`; old container codes resolve as aliases) | `{kind:'item'|'container', id, short_code, name}` |
| `GET /api/by-code/:code` | `{kind, item}` or `{kind, container}` fully hydrated |
| `GET /q/:code` | 302 → `/items/:id` or `/containers/:id` |
| `GET /.well-known/apple-app-site-association` | universal links (needs `APPLE_TEAM_ID` env) |
| `GET /api/events?limit=&before=` / `POST /api/events/:id/undo` | activity + undo (moves, qty) |

## Items
| Route | Notes |
|---|---|
| `GET /api/items?category_id&subtree=1&container_id(=none)&status&unprinted=1&q&limit&offset&sort&created_after&low_stock=1` | `{items, total}`; `sort` = `updated` (default) \| `created` \| `name` \| `qty` \| `category` |
| `POST /api/items` | body `ItemInput` (see `routes/items.ts` zod schema). `params` is a free object. `category_code` accepted instead of `category_id`. Name auto-composed when omitted. Optional `image_url` (any URL or `/api/img/<hash>`) is fetched server-side and stored as the item image. |
| `GET /api/items/:id` | `Item & {schema: ParamDef[], form: {fields, extraKeys}}` — `form` has ranked value suggestions per field |
| `PATCH /api/items/:id` | partial `ItemInput` |
| `DELETE /api/items/:id` |  |
| `POST /api/items/:id/move` `{container_id}` | returns the item plus `event_id` (for `POST /api/events/:id/undo`) |
| `POST /api/items/:id/quantity` `{delta}` or `{set}` |  |
| `POST /api/items/:id/duplicate` `{clear_primary?, quantity?}` | "Repeat last" |
| `POST /api/items/:id/image` | multipart `file`, or JSON `{image_base64}` or `{image_token}` (from identify) |
| `GET /api/items/:id/image?w=160` | JPEG (thumb when `w`) |
| `GET /api/items/:id/suppliers` / `DELETE /api/items/:id/suppliers/:sid` |  |
| `POST /api/items/:id/refresh-suppliers` | (lookup milestone) re-run supplier lookup for the item's MPN/PNs |

## Containers
| Route | Notes |
|---|---|
| `GET /api/containers` / `?parent_id=` | flat list with `item_count`, `child_count` |
| `GET /api/containers/tree` | nested `{...Container, children, subtree_item_count}` |
| `GET /api/containers/kinds` / `POST` / `DELETE /:id` | editable kinds |
| `POST /api/containers` | `{name, kind?, parent_id?, content_hint?, zone_code?, label_size_id?, tags?, extra?}` |
| `GET /api/containers/:id` | `Container & {crumbs, summary}` |
| `PATCH /api/containers/:id` / `DELETE /api/containers/:id?move_to=&force=1` |  |
| `POST /api/containers/:id/move` `{parent_id}` | re-materialises subtree paths; returns `event_id` |
| `GET /api/containers/:id/contents?subtree=1&sort=` | `{container, crumbs, children, items, total}` |
| `GET /api/containers/:id/summary` | `{children, groups, item_count, subtree_item_count}` — used for container label contents |

## Several things at once
Both take any mix of item ids and container ids (up to 1000 of each) and do all of it or none of it. They are what the phone's select mode calls.

| Route | Notes |
|---|---|
| `POST /api/move` `{to, items?, containers?}` | `to: null` takes things out of every container. Returns `{to, items: [{id, from}], containers: [{id, from}], unchanged, recoded}`; sending each `from` back as `to` undoes it. |
| `POST /api/delete` `{items?, containers?}` | Each thing is deleted as it would be on its own: an item for good, a container with its contents moved up to the place it was in (nothing inside is deleted unless it was listed too). Returns `{items: [{id, from}], containers: [{id, from}], missing}`; `missing` counts ids that were already gone. There is no undo: each deletion is an `item.deleted` (with a snapshot of the item) or `container.deleted` event. |

## Taxonomy & fields
| Route | Notes |
|---|---|
| `GET /api/taxonomy` | `{tree, flat, fields}` |
| `GET /api/categories?counts=1` / `POST` / `GET|PATCH|DELETE /api/categories/:id` | `?counts=1` (and `/api/taxonomy`) adds `item_count` and `last_used` (ISO `created_at` of the newest live item, null when unused) per category; `DELETE ?merge_into=` |
| `GET /api/categories/:id/form` (`:id` may be `none`) | `{schema, meta, fields[{...ParamDef, suggestions[{value,count}], usage}], extraKeys[]}` — build entry forms from this |
| `POST /api/categories/:id/adopt-field` body `ParamDef` | promote an ad-hoc field |
| `POST /api/categories/restore-defaults` |  |
| `GET /api/fields` / `GET|PATCH /api/fields/:key` / `GET /api/fields/:key/suggest?category_id=` | field registry |

## Settings, printers, label sizes
| Route | Notes |
|---|---|
| `GET /api/settings` | `{settings: SettingPublic[], defs, spend}` — secrets only as `configured/last4/needs_reentry` |
| `PATCH /api/settings` `{key: value|null}` | null/empty removes |
| `POST /api/settings/test/:provider` | `anthropic|google|openrouter|digikey|mouser|octopart|lcsc|rs|labelary` |
| `GET /api/ai/spend` | today/week/month/all-time |
| `GET /api/items/:id/photos` / `POST` | Any number of photos per item (multipart file, raw body or JSON `image_base64`); returns `Photo[]` (`{ id, url, is_main, created_at }`, main first). The first photo becomes the main one (`items.image_path`, used by list thumbnails); images stored via `/api/items/:id/image` are adopted on first listing |
| `POST /api/items/:id/photos/:pid/main` | Make a photo the item's main photo |
| `GET /api/photos/:id?w=` / `DELETE /api/photos/:id` | Photo file or cached thumbnail; deleting the main photo promotes the oldest remaining one |
| `POST /api/items/:id/suggest-name` | AI reads up to 6 stored photos plus the current name → `NameSuggestion` (`suggested_name` null when the current name stands, `reason`, `confidence`, `category_path_guess`, `usage`). Changes nothing. 400 `no_photos`, 409 `no_api_key` |
| `GET /api/containers/:id/label-summary` / `POST` | The AI-written contents text for the container label: `{ summary: { long_text, short_text, hash, model, generated_at } | null, fresh }`. `long_text` (≤ 480 chars) prints on the portrait 4x6, `short_text` (≤ 300) on the 3x3 and landscape 4x6; both come from one model call. `POST` rewrites it now; otherwise a background sweep rewrites it about 20 s after the contents stop changing. While stale or absent the label prints the plain list |
| `GET|POST|DELETE /api/containers/:id/photo` | One photo of its own per container at every level, shown on its page; also `photo` on `GET /api/containers/:id`. A new upload takes its place there and the earlier one stays among the container's kept photos (below); `DELETE` likewise only takes it off the page (`{ ok, kept }`). It is deleted through `POST /api/contents-photos/delete` or `DELETE /api/photos/:id` |
| `POST /api/containers/:id/contents-photos` | A photo added to the container only to be kept (multipart file or `image_base64`): stored, not read, no AI call → `{ photo: ContentsPhoto }` with `last_read: { n: 0, kept_only: true }`. It can be read later through `POST /api/photos/:id/read` |
| `POST /api/containers/:id/items-from-photo` | Image (+ `provider`, `hint`, `dry_run=1`) → AI lists every distinct thing visible and one item is created per entry in that container (`source: 'photo'`, best-guess name or the category name when unsure, quantity estimate, confidence in `extra.detected`). Names already in the container are sent to the model and skipped, so repeat photos only add new things. A zipper bag with a label is one item, "Zipper bag of <label>", and what is inside it is not listed. The photo is kept with the container (not on a dry run) **before** it is read, and each created item carries `extra.detected.photo_id`. When the reading fails the photo stays: the error (the provider's own status, or 500 `read_failed`) has `details.photo_id`, and the photo can be read again. Returns `ItemsFromPhotoResponse` (`detected[]` with `item` or `skipped`, `created`, `photo`, `usage`) |
| `GET /api/contents-photos` (`?container=`) / `GET /api/containers/:id/contents-photos` | `{ photos: ContentsPhoto[] }`: the photos kept with containers, newest first: every one, or one container's. They are the photos items were read from, photos added only to be kept, and each container's own photo (`is_main: true`, `owner_kind: 'container'`). Each is a `Photo` (`owner_kind: 'contents'`, served by `GET /api/photos/:id`, removed by `DELETE /api/photos/:id`, which leaves the items) with `items` (what was added from it and still exists, with `container_id` / `container_name` of where each is now), `added` (how many were added in all, including ones deleted since), `container_name` / `container_code` / `container_kind` of the container it is kept with, `bytes`, and `last_read` (`PhotoRead`: `n` readings so far, `at`, `provider`, `model`, `found`, `added`, `removed`, or `error`; `n: 0` stored but not read yet; null on a photo kept before readings were recorded). Stored at up to 2400 px. When a container is deleted these photos move up with its contents |
| `POST /api/photos/:id/read` | The AI reads a kept contents photo again. Body `{ provider?, hint?, replace?, dry_run? }`. Default: everything recorded stays, the model is told those names, and only things not yet listed are created. `replace: true` reads it afresh: the model is not told what this photo gave before, and afterwards an earlier item of this photo that is still in this container is kept when its name comes back and deleted when it does not; items added by hand or moved elsewhere are never touched, and an answer that lists nothing deletes nothing. Nothing changes until the model has answered. One reading per photo at a time (409 otherwise). Returns `ItemsFromPhotoResponse` (+ `removed` when reading afresh) |
| `POST /api/contents-photos/delete` | `{ ids: [...] }` → `{ deleted: [...], missing }`: several of the containers' photos deleted in one step (a container's own photo included). The items they produced stay; ids of other photos (an item's) are counted as `missing` and left alone |
| `GET /api/ai/models/:provider` | `anthropic|google|openrouter` → `{ provider, models: [{ id, name, context_length, input_per_m, output_per_m, image_per_k, vision, created }], source: 'provider'|'pricing-table', fetched_at, error? }`. USD per million tokens. OpenRouter's public catalogue needs no key; Anthropic/Google list once a key is set (prices from the pricing table); otherwise the ids with known prices. Cached 1 h in memory. Feeds the Settings → AI model autocomplete |
| `GET|POST /api/printers`, `GET|PATCH|DELETE /api/printers/:id` | `Printer` |
| `POST /api/printers/:id/test` / `GET /api/printers/:id/status` | (label milestone) |
| `GET|POST /api/label-sizes`, `PATCH|DELETE /api/label-sizes/:id` |  |

## Labels & printing (label milestone — implement exactly these)
| Route | Notes |
|---|---|
| `GET /api/labels/:kind/:id.zpl?size=&printer_id=` | raw ZPL (`kind` = item|container) |
| `GET /api/labels/:kind/:id.svg?size=` | local vector preview (SVG) |
| `GET /api/labels/:kind/:id/preview.png?size=` | Labelary PNG, cached; 503 `{error, zpl}` when Labelary unreachable |
| `GET /api/labels/:kind/:id/fields?size=` | `LabelFields` used for the label (debug + CSV parity) |
| `POST /api/print` `{targets:[{kind,id}], printer_id?, size_id?, copies?, confirm_mismatch?}` | `{job_ids, printer, media_mismatch, sent, error?}`; when media mismatches and `confirm_mismatch` is not true → 409 `{error, code:'media_mismatch', printer, loaded, requested}` |
| `POST /api/print/raw` `{zpl, printer_id}` | send arbitrary ZPL (test sheet, debugging) |
| `GET /api/print/queue?category=&container=&created_after=` | `{groups:[{size, items[], containers[]}], total_items, total_containers}` |
| `GET /api/print/jobs?limit=` | send log |
| `GET /api/print/stream?targets=item:ID,container:ID&printer_id=&size_id=&copies=&confirm_mismatch=1` | SSE: `start{total,batches,printer}`, `batch{batch,sent,total,bytes,ms}`, `error`, `done{sent,failed,total,job_ids}`, then `result` or `mismatch` |
| `GET /api/labels/export.zpl?ids=item:ID,container:ID,...&size=` | one file |
| `GET /api/labels/export.csv?ids=...` | one row per label, columns = `LabelFields` keys |
| `GET /api/labels/test-sheet.zpl?size=` / `POST /api/printers/:id/test?size=` | calibration sheet |
| `GET /api/labels/designs` | `{designs, sizes, pictograms, styles}` for the gallery |
| `GET /api/labels/gallery.svg?pictogram=&params=&size=&rev=` | one pictogram rendered large |
| `GET /api/printers/:id/status` | TCP probe + parsed `~HS` host status |
| `GET /api/printers/:id/jobs` | recent jobs for one printer |

## Supplier lookup (lookup milestone)
| Route | Notes |
|---|---|
| `POST /api/lookup` `{query, hint?, fresh?}` | `LookupResponse` (`fresh` bypasses the cache) |
| `GET /api/lookup/stream?q=&hint=` | SSE: `event: detected`, `event: card` (one per `LookupCard`, may repeat with merged data), `event: error`, `event: done` |
| `GET /api/suppliers/status` | `SupplierStatus[]` |
| `POST /api/suppliers/:id/reset` | clear a cooldown |
| `POST /api/items/:id/refresh-suppliers` | re-run lookup for the item's MPN / supplier PNs, upsert prices |
| `POST /api/barcode/parse` `{raw}` | `ParsedBarcode` (shared parser, server-side convenience) |
| `GET /api/img/:hash?w=` | cached/proxied supplier image. Lookup results carry `imageUrl` already rewritten to `/api/img/<hash>` |
| `POST /api/classify` `{part: NormalizedPart, llm?: boolean}` | `ClassifyResult` (rules + optional LLM) |

## AI identify (identify milestone)
| Route | Notes |
|---|---|
| `POST /api/identify` multipart `image` (+ `provider`, `hint`) or JSON `{image_base64, provider?, hint?}` | `IdentifyResponse`; `image_token` can be passed to `POST /api/items/:id/image`; 409 `{code:'no_api_key', details:{provider, alternative}}` |
| `GET /api/identify/providers` | which providers have keys configured |

## Import / export
| Route | Notes |
|---|---|
| `GET /api/import/columns` |  |
| `POST /api/import/csv?dry_run=1` multipart `file` (+`mapping` JSON, `default_container_id`) | or JSON `{csv, mapping, dry_run}` |
| `GET /api/export.csv` / `GET /api/export.json` |  |

## Backups

- `GET /api/backups` — status: `enabled`, `dir`, `last`, `next`, `retention`, `total_size`, `backups[] { name, at, size }`.
- `POST /api/backups` — take a backup now (also thins out old ones).
- `GET /api/backups/:name` — download one (`inventory-YYYYMMDDTHHMMSSZ.db.gz`, a gzipped SQLite file).

The server takes one every 24 hours while the `backup_enabled` setting is on. Kept: every backup of the last 7 days, one per week for the 5 weeks before that, one per month up to 1 year. Stored in `<data>/backups`, or in `BACKUP_DIR` when that environment variable is set. Restore: stop the server, gunzip the file over `<data>/inventory.db`, start it again (the same `INVENTORY_SECRET` is needed to read saved API keys). Photos and images are files under the data directory and are not in the snapshot.

## Places have no label

Container kinds carry `has_label` (0 for building, room, workspace, vehicle). Containers of those kinds are left out of the print queue and of the AI label text, and `GET /api/containers/:id` returns `has_label: false` so clients hide the label preview and Print button.

## Label text follows the categories (2026-11-19)

The contents text under a container's name is organised by theme, read from the categories of what is inside
(`services/contentThemes.ts`): things are gathered by the group their category belongs to; a group with two or more of
its categories present is one theme under the group's name (screws and nuts: "Fasteners"), a group with one category
present is a theme under that category's name; the theme holding more than half of everything is the main theme; things
without a category, or in "Unsorted", belong to none. The model that writes the text (`services/labelSummary.ts`) is
given the themes and told to lead with them ("Fasteners: M3 to M6 socket screws, nyloc nuts, washers"), using the theme
names as given. Without a written text the plain list puts the themes of two or more things ahead of the item names.
Raising `SUMMARY_VERSION` makes every stored text stale so the sweeper writes it again.

## A container's code follows the place it is in (2026-11-20)

A structured code is `<zone>-<kind letter><NNN>`, the zone being the nearest ancestor's zone code (`US-B001`: a box
under the stairs). The code used to be given at creation and never again, so a box moved from under the stairs to
Rack Left stayed `US-`. Now `alignContainerCodes` (`services/containers.ts`) runs after every move, and when a zone code
or a kind is changed, over the container and everything inside it:

- A container whose prefix no longer fits gets a code with the right one. A code it has had before in that zone is used
  again (moving back, or Undo, restores the old identifier); otherwise the next free number is issued.
- The old code stays in `short_codes`: a printed label still scans and `GET /api/resolve/<old code>` still finds it.
- The label shows the code, so `label_printed_at` is cleared when the code changes (the container shows as not printed
  and is in the print queue again). What was printed is kept in `extra.label_was` and restored if the code returns to
  the one the label was printed for; printing a label clears it.
- Each change is a `container.recoded` event. `POST /api/move` returns them as `recoded: [{ id, from, to }]`.
- Existing containers were brought in line once at start-up (`0010_container_codes_follow_place`).
