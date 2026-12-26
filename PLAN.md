# Otenvi — Build Plan

The plan the first version was built from (October 2026), kept for the reasoning. The product was called
"Workshop Inventory" then. Two written briefs were the source: one for architecture, stack, API and the iOS app,
one for label output (primitive-list label engine, vector-only rendering, pictograms, guided entry with
usage-ranked choices). They are not part of the repository.

## Guiding principle: flexible data, no hassle

The taxonomy and the set of item attributes **will** change. Everything is designed so that:

1. **Any attribute can be stored on any item right now.** `items.params` is a free JSON object.
   Category `param_schema` is *advisory*: it drives forms, label ordering, unit normalisation
   and search, but it never rejects a key it doesn't know. Unknown keys are kept, indexed and
   shown as "other fields".
2. **Schemas learn from use.** A global `field_registry` records every param key ever used
   (label, inferred type, unit, SI base, the enum values seen and how often). Forms rank
   chips by frequency per category (`choice_usage`), so the second screw takes two taps.
   A one-click "add to category schema" promotes an ad-hoc field into the taxonomy.
3. **Taxonomy is data.** Categories are unlimited-depth rows, editable in the web UI
   (rename, re-parent, merge, edit schema/synonyms/label style). `packages/shared/taxonomy.ts`
   is only the first-run seed plus a "restore missing defaults" action.
4. **Every entity has an `extra` JSON column** (items, containers, suppliers, printers) for
   data we did not anticipate, and `tags` on items and containers.
5. **Units are forgiving.** A param value may be `"4k7"`, `"4.7 kΩ"`, `4700`, or `"M3x10"`;
   the normaliser stores the raw text *and* a parsed SI number so range/nearest search works
   on whatever was typed. Imperial/fractional inputs are accepted and kept alongside mm.
6. **Nothing is required except a name** (and even that is auto-composed from params).

## Architecture (unchanged from the primary brief)

- pnpm monorepo: `apps/server` (Fastify 5 + better-sqlite3), `apps/web` (Vite + React 19),
  `apps/mobile` (Expo SDK 54+, expo-router), `packages/shared` (types, units, query parser,
  taxonomy seed, barcode parsing, name composition), `packages/zpl` (primitive-list label
  engine: ZPL emitter + SVG renderer + designs + pictograms + lint).
- Single SQLite file at `/data/inventory.db`, WAL, hand-written migrations.
- Labels: native ZPL vectors only (`^A0`, `^GB`, `^GC`, `^GD`, `^GE`, `^FR`, `^BQ`, `^BC`,
  `^BX`). No `^GF` at all (the labels brief forbids bitmaps; pictograms are composed from
  primitives). Preview via local SVG (instant, offline) and Labelary PNG (accurate).
- Printing: raw TCP 9100, media-match check with non-blocking override.
- Suppliers: adapter per supplier with `scrape` (curl-impersonate) and `api` modes; LCSC and
  RS first.
- AI identify: Anthropic + Google, keys encrypted at rest, spend tracked per day/week/month.
- No app auth; Caddy does access control. CORS `*`.

## Milestones

| # | Milestone | Status |
|---|-----------|--------|
| 1 | Skeleton & infra: workspace, server, migrations, settings + secrets, printers CRUD, Docker/Compose/Caddy snippet | done 2026-10-16 |
| 2 | Core model & search: containers tree, items, taxonomy seed, field registry, params normalisation, FTS trigram, parametric search, short codes, demo seed, tests | done 2026-10-16 |
| 3 | ZPL engine & printing: `packages/zpl`, all designs, pictograms, SVG + Labelary preview, TCP print, test sheet, bulk export | done 2026-10-16 — **awaiting physical test print** |
| 4 | Supplier lookup: adapters, orchestrator, SSE stream, image proxy, classifier | done 2026-10-16 (LCSC live; RS/Digi-Key/Mouser blocked without keys) |
| 5 | AI identify: Claude + Gemini, spend tracking | done 2026-10-16 (needs API keys in Settings) |
| 6 | Web front end: search, items, containers, labels, taxonomy, import/export, settings | done 2026-10-16 |
| 7 | iOS app: Quick Add, Scan/Move, Find, Places, Settings, universal links, EAS config | code done 2026-10-16 — needs `eas build` on a Mac/EAS account |
| 8 | Polish & docs | in progress |

**Checkpoint after milestone 3 (needs the user):** print `scripts/print-test-sheet.ts` output on
the real ZD621t printers and feed back darkness/speed/glyph/size observations. Everything after
milestone 3 is independent of that feedback, so the build continues; adjustments land in
`packages/zpl` config.

## Label designs (data-driven; variant chosen by size)

| Design | Dots | Use |
|--------|------|-----|
| `item-1x1` | 300×300 | default item label |
| `item-2x1` | 600×300 | pictorial item label (the "must look superb" one) |
| `item-1x0.5` | 300×150 | organiser compartments |
| `container-4x2` | 1200×600 | compact container |
| `container-3x3` | 900×900 | box (ported from `box_3x3.zpl`) |
| `container-4x6` | 1200×1800 | storage/crate (ported from `storage_4x6.zpl`) |
| `shelf-4x1` | 1200×300 | shelf strip |
| custom | any | nearest variant by area/aspect; layout computed from W×H |

See `DECISIONS.md` for the choices made where the two briefs disagree.
