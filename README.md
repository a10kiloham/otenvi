# Workshop Inventory

Self-hosted catalogue for a hobbyist workshop: electronics, fasteners, mechanical parts, consumables and tools.
Fuzzy + parametric search ("10k 0603", "M3x10 socket cap", "schottky 40V 1A"), nested labelled containers,
native-ZPL labels for 300 dpi Zebra printers, supplier lookup, AI photo identification, and an iOS app for fast entry.

- Server: Node 22 / Fastify 5 / SQLite (`apps/server`)
- Web UI: Vite + React (`apps/web`)
- iOS app: Expo (`apps/mobile`)
- Shared: types, units, query parser, taxonomy seed, barcode parsing (`packages/shared`); label engine (`packages/zpl`)

Read `PLAN.md` for the design, `DECISIONS.md` for the choices made, `docs/API.md` for the HTTP API and `deploy/README.md` for operations.

## Flexibility first

The taxonomy and item attributes are data, not code. Any item can carry any `params` keys; category schemas only
*suggest* fields and drive labels/search. The system records every key and value used (`field_registry`, `choice_usage`)
so forms rank the choices you actually make and a new ad-hoc field can be promoted to a category with one click.
Categories, container kinds, label sizes, synonyms and label styles are all editable in the web UI.

## Development

```bash
pnpm install
pnpm dev            # server on :4949 (tsx watch) + web on :5173 (proxying /api)
pnpm seed:demo      # ~400 realistic items in a Workshop → shelves → crates → bags hierarchy
pnpm test           # vitest across packages and server
pnpm db:reset       # wipe data/inventory.db
```

The dev server stores data in `./data` and generates a dev secret in `data/.dev-secret` when `INVENTORY_SECRET` is unset.

## Production

See `deploy/README.md` (Docker Compose on `proxy`, Caddy snippet, backups, access control notes).
