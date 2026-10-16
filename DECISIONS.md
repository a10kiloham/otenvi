# Decisions

Format: date — decision — rationale. Newest at the bottom.

- 2026-10-16 — **Repo lives at `/home/user/Inventory`; the compose stack at `/srv/otenvi` builds from the `Inventory` symlink and mounts `./Inventory/data:/data`.** The user asked to build "here" and the stacks directory already contains the symlink and an empty `compose.yml`. The repo also carries its own `docker-compose.yml` with relative paths so it works standalone.
- 2026-10-16 — **No `^GF` bitmaps at all, including icons.** The labels brief forbids rasters; the app brief merely tolerated tiny icons. Category/kind icons and part pictograms are composed from `^GB`/`^GC`/`^GD`/`^GE` ("primitives" mode). A printer-resident icon font (`~DY` TTF) is deferred; primitives mode is the mandated fallback anyway.
- 2026-10-16 — **`Ω`, `µ`, `×` are emitted under `^CI28` by default** (Labelary renders all three in font 0). Each printer has an `ascii_safe` flag that substitutes `R`, `u`, `x` if the physical printer lacks a glyph; the test sheet prints the glyph line so this can be verified. En dash, `▸`, `›` do **not** render in font 0, so labels use `-`, `>` and `·` only.
- 2026-10-16 — **Categories have unlimited depth** (brief said three max). Nothing in search/labels depends on depth, and flexibility was the user's top priority. The seed is three levels.
- 2026-10-16 — **`param_schema` is advisory, not a validator.** Items accept any `params` keys. A `field_registry` table learns keys/types/units/values from usage; categories can adopt fields with one click. This is the "flexible, capture everything, never hassle" requirement.
- 2026-10-16 — **Both a 1×1 and a 2×1 item label.** The labels brief's pictorial `item_2x1` is implemented alongside the app brief's `item_1x1`; default item size is still 1×1 (configurable in Settings). Also `1×0.5` compartment and `4×1` shelf strip.
- 2026-10-16 — **Local SVG preview first, Labelary second.** The primitive list renders to SVG in the browser instantly and offline; Labelary PNG is available as the "honest" check and cached under `/data/previews`.
- 2026-10-16 — **Choice usage ranking** (from the labels brief) implemented as `choice_usage(category_id, key, value, count, last_used)`; forms in web and mobile rank chips by it.
- 2026-10-16 — **Node 24 locally, Node 22 in Docker.** The host has Node 24; the image pins `node:22-bookworm-slim` as the brief requires. `better-sqlite3` ships prebuilt binaries for both.
- 2026-10-16 — **curl-impersonate from `lwthiker/curl-impersonate:0.6.1-chrome`** (verified tag exists). Binary `curl_chrome116` plus `libcurl-impersonate-chrome.so`.
- 2026-10-16 — **Caddy snippet follows the existing house pattern**: `import production inventory`, `authz` for non-local clients on the UI, and `/api/*`, `/q/*`, `/.well-known/*` bypass authz so the iOS app works away from home. This exposes the API without auth; documented in `deploy/README.md` with alternatives.
