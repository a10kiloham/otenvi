# Decisions

Format: date — decision — rationale. Newest at the bottom.

- 2026-10-16 — **The repository carries its own `docker-compose.yml` with relative paths** (`./data` mounted at `/data`), so it works standalone wherever it is checked out.
- 2026-10-16 — **No `^GF` bitmaps at all, including icons.** The labels brief forbids rasters; the app brief merely tolerated tiny icons. Category/kind icons and part pictograms are composed from `^GB`/`^GC`/`^GD`/`^GE` ("primitives" mode). A printer-resident icon font (`~DY` TTF) is deferred; primitives mode is the mandated fallback anyway.
- 2026-10-16 — **`Ω`, `µ`, `×` are emitted under `^CI28` by default** (Labelary renders all three in font 0). Each printer has an `ascii_safe` flag that substitutes `R`, `u`, `x` if the physical printer lacks a glyph; the test sheet prints the glyph line so this can be verified. En dash, `▸`, `›` do **not** render in font 0, so labels use `-`, `>` and `·` only.
- 2026-10-16 — **Categories have unlimited depth** (brief said three max). Nothing in search/labels depends on depth, and flexibility was the user's top priority. The seed is three levels.
- 2026-10-16 — **`param_schema` is advisory, not a validator.** Items accept any `params` keys. A `field_registry` table learns keys/types/units/values from usage; categories can adopt fields with one click. This is the "flexible, capture everything, never hassle" requirement.
- 2026-10-16 — **Both a 1×1 and a 2×1 item label.** The labels brief's pictorial `item_2x1` is implemented alongside the app brief's `item_1x1`; default item size is still 1×1 (configurable in Settings). Also `1×0.5` compartment and `4×1` shelf strip.
- 2026-10-16 — **Local SVG preview first, Labelary second.** The primitive list renders to SVG in the browser instantly and offline; Labelary PNG is available as the "honest" check and cached under `/data/previews`.
- 2026-10-16 — **Choice usage ranking** (from the labels brief) implemented as `choice_usage(category_id, key, value, count, last_used)`; forms in web and mobile rank chips by it.
- 2026-10-16 — **Node 24 locally, Node 22 in Docker.** The host has Node 24; the image pins `node:22-bookworm-slim` as the brief requires. `better-sqlite3` ships prebuilt binaries for both.
- 2026-10-16 — **curl-impersonate from `lwthiker/curl-impersonate:0.6.1-chrome-slim-bullseye`** (not the default Alpine tag: its musl binary does not start on Debian). Verified in a throwaway image on `node:22-bookworm-slim`: `curl_chrome116` (wrapper rewritten from `ash` to `sh`) reaches lcsc.com with HTTP 200; uk.rs-online.com returned 403 from this host even when impersonating, so RS scrape mode must soft-fail gracefully.
- 2026-10-16 — **The server has no sign-in of its own; protecting it is the reverse proxy's job.** The first deployment put the web page behind the proxy's sign-in for clients outside the home network. See `docs/reverse-proxy.md` for the arrangements that work with the iOS app.

## Labels (merged from `docs/decisions-labels.md`)

# Decisions — labels & printing (milestone 3)

Format: date — decision — rationale. To be merged into `DECISIONS.md`.

- 2026-10-16 — **Production designs never emit `^FB`; centre/right alignment is computed from the calibrated advance-width table.** A `^FB` block whose text is wider than the block wraps and overprints itself (max lines 1 "overwrites the last line" — seen on Labelary during the test-sheet work), which is far worse than the ~2 % placement error of a measured layout. `^FB` stays in the emitter (the golden reference labels use it) and is available to any primitive that sets `width`.
- 2026-10-16 — **The emitter resets `^BY2,3,1` before every `^BQ`/`^BX`.** The printer (and Labelary) draws QR/Data Matrix symbols `^BY`-height dots below `^FO` (default 10; a preceding `^BY4,3,90` moved the QR down 90 dots). Resetting the height makes the symbol sit at `^FO` (+1 dot). Layouts reserve `QR_Y_SLACK = 2`. The `reference` prologue keeps the raw form so the golden tests stay byte-identical. **Verify on the ZD621** with the test sheet: the "QR n" captions must sit just under the symbols.
- 2026-10-16 — **Item labels use QR ECC M; container labels ECC Q; the 4x6 uses ECC H at magnification 10.** A 34-byte `/q/` URL is 29 modules at M (116 dots at mag 4 — fits a 1x1 with the band and text) but 33 at Q. `^BQ` magnification tops out at 10, so the largest symbol for our URL is 33×10 = 330 (Q) or 37×10 = 370 dots (H): the brief's "≥ 400 dots" on the 4x6 is not reachable with native ZPL; 370 dots (31 mm) is used.
- 2026-10-16 — **Width table measured on Labelary, not from a font file.** CG Triumvirate Bold Condensed is not available as a file; advances were measured as (ink width of 12 repeats − ink width of 6 repeats)/6 at h = 50 and verified linear in h and in the `^A0` width parameter. The wide `- + = < > @ % ×` glyphs are real font-0 behaviour. Previews stretch each text run to the measured width (`textLength`), so line lengths are honest even without Arial Narrow installed.
- 2026-10-16 — **The 1x1 item label puts the secondary line(s) beside the QR instead of full width under the primary value.** With a 56-dot band, a 116-dot QR and 12-dot margins there is no room for a full-width secondary line; the right column (two wrapped lines, then qty and short code) keeps the primary value large.
- 2026-10-16 — **The pictorial 2x1 splits a fastener primary `M3×10` into `M3` (huge) and `10 mm` (secondary)** when `thread` and `length` params exist, as the labels brief asks; other items show `primary_value` then `line2`.
- 2026-10-16 — **Screw profiles use real proportions in units of the nominal diameter** (socket cap head 1.0 d high × 1.5 d wide, pan 0.6 × 2.0, hex 0.7 × 1.8, …) and the drawn length is `length/d` clamped to 2–10 d. The drawing is a cue, not a ruler; numbers are always printed as text.
- 2026-10-16 — **Container contents on labels: `content_hint` lines first, then direct child containers (marked `> `), then category groups with counts.** The app brief says "hint if set, else derived"; demo hints are one line ("SMD passives 0402-1206") and the children list is the useful part, so both are shown and the design truncates.
- 2026-10-16 — **Zone cells on the 4x6 band show the zone codes up the container chain** (`WORKSPACE W | SHELF S1 | CRATE C5`, last three), mirroring the reference's BAY/SHELF/BIN cells. `LabelFields.zone_cells` was added (append-only) for this.
- 2026-10-16 — **Containers on item-sized media (bags on 1x1, envelopes on 2x1, compartments on 1x0.5) get a dedicated `container-mini` design** rather than a squeezed 4x2; a container label at ≤ 2.5 in² always uses it.
- 2026-10-16 — **Data Matrix is supported by the emitter (`^BX`) but no design uses it and the SVG preview draws a placeholder** (finder pattern + hashed fill, not scannable). All our codes are QR per `DECISIONS.md`; a real Data Matrix encoder is not worth a dependency.
- 2026-10-16 — **Test sheet uses a QR at magnification 3 on purpose** (below the production minimum) so the user can see where scanning stops working; the server lints the sheet with `minQrMag: 3`, production labels with 4.
- 2026-10-16 — **Printer send = connect (5 s) → write → `end()` → wait ≤ 4 s for the printer's close, 20 s overall.** A ZD621 normally closes after our FIN; if it does not, the job is still reported as sent (bytes were acknowledged) with `closed: false`. Batches are 50 labels per connection; the remaining batches are skipped after the first failure so a dead printer is not hammered.
- 2026-10-16 — **Print-queue grouping for items uses the item default size setting** (items have no per-item size); containers resolve explicit → kind default.

## Mobile (merged from `docs/decisions-mobile.md`)

# Decisions — mobile (apps/mobile)

- 2026-10-16 — **Expo SDK 58 / RN 0.88 / React 19.3.0, expo-router JS tabs (`expo-router/js-tabs`).** Latest stable at the
  time; JS tabs (not `NativeTabs`) because the brief wants a prominent centre "Add" button, which needs a custom
  `tabBarButton`. New Architecture is always on in SDK 58 (`newArchEnabled` is no longer a valid key).
- 2026-10-16 — **Workspace package consumed from source via Metro.** `metro.config.js` watches the repo root, adds the
  hoisted root `node_modules`, enables package exports and adds a `resolveRequest` shim that retries `./x.js` as `./x`
  because `packages/shared` uses Node-ESM `.js` specifiers for `.ts` files. No build step for shared.
- 2026-10-16 — **Lookup streaming via `react-native-sse`, fallback to `POST /api/lookup`.** RN's `fetch` does not expose a
  readable body, so SSE goes through an XHR-based EventSource. If the stream errors/closes before the first card (e.g.
  404 while the route is not implemented) the sheet silently falls back to the non-streaming endpoint. The SSE line
  parser (`src/api/sse.ts`) is pure and unit-tested.
- 2026-10-16 — **No zustand/redux: a 40-line `createStore` + `useSyncExternalStore`.** Three small stores (settings,
  current place, draft) are enough; fewer deps to keep in step with Expo.
- 2026-10-16 — **Settings persistence split.** Server URL + optional `X-Inventory-Key` in SecureStore; everything else
  (printer mapping, toggles) in AsyncStorage under one key. TanStack Query cache is persisted with the AsyncStorage
  persister (7 days, success-only).
- 2026-10-16 — **"Current place" and last-used values persisted per container × category.** Enables the two-taps-per-variant
  guided flow (previous values pre-selected) without a server round-trip; capped at 12 categories per container.
- 2026-10-16 — **Review returns to the camera immediately; save/image/print run in the background with toasts.** Meets the
  "back within ~300 ms" target. Media-mismatch (409) becomes a non-blocking toast with a "Print anyway" action.
- 2026-10-16 — **Move-mode undo = move back** (remember the previous container/parent) rather than `POST /api/events/:id/undo`,
  because the move responses carry no event id.
- 2026-10-16 — **Label preview PNG → SVG fallback → share sheet.** `expo-image` loads `preview.png`; on error the SVG is
  fetched and rendered with `react-native-svg`. "Share PNG/ZPL" downloads into the cache dir with `expo-file-system`
  (new `File`/`Directory` API) and opens `expo-sharing`, so AirPrint can be used when the server cannot reach the Zebra.
- 2026-10-16 — **Supplier image on save is uploaded as base64** (fetched by the phone from `/api/img/<hash>?w=800`),
  because `POST /api/items` has no `image_url` field. Switch to a server-side field if one is added.
- 2026-10-16 — **Picker modals return values through a module-level callback** (`src/store/picker.ts`) instead of route
  params, keeping the container/category pickers reusable from any screen.
- 2026-10-16 — **Known expo-doctor warning (not fixable from apps/mobile):** duplicate `react` (19.3.0 required by Expo
  vs 19.3.1 pulled in by `apps/web`'s `react-dom`). Fix is for the web app to pin `react`/`react-dom` to `19.3.0`, or a
  root pnpm override.

## Suppliers (merged from `docs/decisions-suppliers.md`)

# Decisions — supplier lookup & AI identify

Format: date — decision — rationale. Merged into `DECISIONS.md` by the coordinator.

- 2026-10-16 — **LCSC keyword/MPN search goes through JLCPCB's parts endpoint (`jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList`), with the tscircuit mirror (`jlcsearch.tscircuit.com`) as fallback; only the LCSC detail endpoint (`wmsc.lcsc.com/ftps/wm/product/detail`) is used on lcsc.com itself.** Verified from the dev host: the detail endpoint answers plain HTTP clients with the full parametric record, while every LCSC search endpoint is Akamai-blocked (403) or dead (v2 404, v3 500). JLCPCB's endpoint carries the LCSC code, MPN, brand, price ladder and attributes, so a search hit can be enriched by one cached detail call.
- 2026-10-16 — **Search hits are enriched with the detail record for only the top 3 (MPN) / top 2 (keyword) results.** Each uncached supplier call costs ≥1.5 s of queue spacing (brief §5); enriching more would blow the 8 s adapter budget. Detail records are cached 30 days so repeated searches get richer over time.
- 2026-10-16 — **Octopart scrape mode is `disabled`, not best-effort.** octopart.com is a Cloudflare-fronted SPA whose data comes from the same authenticated Nexar GraphQL API; there is no server-rendered product markup, and scraping it breaches Nexar's terms. The adapter is API-only and the status panel says so.
- 2026-10-16 — **Bot-protection pages (403/429, Cloudflare "Just a moment", Akamai "Access Denied"/captcha) put a supplier on a 10-minute cooldown and are reported as `error` events; they never fail the lookup.** Digi-Key (Cloudflare) and Mouser/RS (Akamai) block both curl and Node `fetch` from this host; `curl_chrome*` in the Docker image is the intended path. The lookup still returns LCSC results plus a Google link.
- 2026-10-16 — **Digi-Key keyword search in scrape mode only runs for MPN-shaped strings.** A free-text keyword can only hit the JS-rendered results page, which trips Cloudflare and would cool Digi-Key down on every search.
- 2026-10-16 — **Second-phase MPN fan-out.** When a supplier-specific number (LCSC `C…`, RS `123-4567`, Digi-Key `…-ND`) resolves to an MPN, the orchestrator immediately asks the other enabled suppliers about that MPN (within the 10 s budget). A bag barcode therefore yields a merged multi-supplier card, which the brief's merge/dedupe rule assumed but could not get from a single PN.
- 2026-10-16 — **Image proxy registry: `image_urls(hash, url, supplier)` table (migration `0002_suppliers.sql`) plus an in-memory map.** `imageUrl` is rewritten to `/api/img/<sha1(url)>` at lookup time; the bytes are fetched lazily on first GET with the impersonated fetcher via `cacheRemoteImage`. Lookups stay fast and the app never hits supplier CDNs.
- 2026-10-16 — **Cards are merged by normalised MPN + first word of the manufacturer** ("YAGEO" ≡ "Yageo Group"); a manufacturer-less part with a matching MPN joins the existing card. Without an MPN, the card key is `supplier:partNumber`.
- 2026-10-16 — **Anthropic calls use the official `@anthropic-ai/sdk`; Google uses plain `fetch`.** The claude-api skill requires the SDK; Google's REST API is a single POST and the SDK would add weight for no benefit. Both providers share one prompt (`ai/prompt.ts`) and one robust JSON parser.
- 2026-10-16 — **Default Anthropic model stays `claude-sonnet-5-5` (setting `ai_anthropic_model`), effort `medium` for identify and `low` for classify/test; thinking is left at the model default (adaptive).** The settings default was fixed by the coordinator; Sonnet 5.5 is the right cost point for photo identification. `output_config.effort` is only sent to models that accept it (`supportsEffort()`), so older model ids still work.
- 2026-10-16 — **Pricing lives in `ai/pricing.ts` (USD per million tokens) and is overridable via the `ai_pricing` setting (JSON).** Unknown models cost 0 and log a warning rather than failing; `recordSpend` is called for every identify/classify/test call so the Settings spend summary is complete.
- 2026-10-16 — **LLM classification is cached 30 days in `supplier_cache` under supplier `llm`, keyed by sha1(description + category hints)**, and only runs for the top 3 cards with rules confidence < 0.6 when `ai_classify_fallback` is on and a key exists, with a 6 s cap. Lookups remain fast and spend stays bounded.
- 2026-10-16 — **Confidence parsing: values in (1, 2] clamp to 1, values in (2, 100] are treated as percentages.** Models occasionally emit 1.2 or 85; the earlier rule turned 1.2 into 0.012.
- 2026-10-16 — **RS parser is written against a synthetic fixture.** uk.rs-online.com returned Akamai 403 to every request from this host (plain curl, Node fetch, mobile/Googlebot UAs, HTTP/2). The parser reads JSON-LD `Product`, embedded state and the specification table generically; the fixture must be replaced with a real capture once curl-impersonate is available (see `docs/suppliers.md`).

## Web (merged from `docs/decisions-web.md`)

# Decisions — web front end

- 2026-10-16 — **Single typed API module (`src/api.ts`) with `ApiError` and `notAvailable()`** — other milestones are being
  built concurrently; pages code against `docs/API.md` and degrade to "not available yet" on 404/501 instead of failing.
- 2026-10-16 — **`resolve.dedupe` for React in Vite** — pnpm hoists the Expo app's React (`19.3.0`) to the root while
  `apps/web` gets `19.3.1`; without dedupe TanStack Query loaded a second React copy ("Invalid hook call").
- 2026-10-16 — **No UI kit; CSS variables + CSS modules** — small surface, dark mode via `prefers-color-scheme` with a
  `data-theme` override stored in `localStorage` and applied in `index.html` before first paint to avoid flashing.
- 2026-10-16 — **Param input convention mirrors `normaliseParam`** — mm-default keys keep millimetre numbers, other numbers
  are SI base; engineering text (`4k7`) is converted client-side so the preview (`4.7 kΩ`) matches what the server stores.
  Imperial/fractional text is left as text for the server to parse.
- 2026-10-16 — **Guided add keeps state client-side; label preview only after save** — labels need the short code, so the
  confirm step shows the composed name and chosen values; "Save & print" opens the print dialog and then the item page.
  Pre-fill order: smart field / lookup prefill → previous item in the same container + category → last values for the
  category from `localStorage`.
- 2026-10-16 — **CSV import re-serialises client-side** — the server mapping has no "skip" and no sample preview, so the
  page parses the CSV, lets the user map/skip/param each column and sends a rewritten CSV; dry-run must pass before Import.
- 2026-10-16 — **Undo via move response `event_id`** (falls back to scanning `/api/events` if absent) — keeps toasts instant
  without a second round trip in the common case.
- 2026-10-16 — **TanStack Table only where sorting/selection matters** (container contents); search results are ranked by the
  server and rendered with a plain table to keep arrow-key highlighting simple.
- 2026-10-16 — **SSE handling without a HEAD probe** — `EventSource` closes immediately on 404, so `subscribe()` reports a
  fatal error when it closes before any event, and callers fall back (`POST /api/lookup`, `POST /api/print`).
- 2026-10-16 — **vitest aliases `react` to the copy `react-dom` resolves** — in tests `react-dom` stays external (Node
  resolution), so Vite's `dedupe` does not apply; aliasing `react` to `node_modules/react-dom/node_modules/react` keeps
  hooks working. RTL's own nested React makes `render` flush asynchronously, so component tests `await act(...)` after
  render/clicks (see `ParamsForm.test.tsx`). Root cause is the hoisted Expo React; a root `pnpm.overrides` for `react`
  would remove the need for both workarounds.
- 2026-10-16 — **ArrowDown in the search box hands focus to the result list** so single-letter commands (`x`, `P`, `M`)
  do not type into the query; `Esc` returns to the box. Guided-add shows required + label/name fields first since
  schemas rarely set `required`.

## Public release (2026-12-26)

- 2026-12-26 — **Nothing that identifies a person or a publisher is tracked, and a check keeps it that way.** The
  repository is to be public alongside the App Store release. The first deployment's domain, addresses, host names and
  account ids had been the defaults in code, tests, docs and label samples; they were replaced by reserved example
  values in every commit, and the files that only described that deployment were removed. The publisher's identity for
  the iOS app (bundle id, link host, Expo project, Apple ids, site address, contact) comes from the environment or an
  untracked `apps/mobile/identity.env` (`app.config.ts`, `store.config.js`, `scripts/eas.cjs`, `site/build.mjs`).
  `scripts/check-personal.sh` runs at commit and push and in CI. Details: `docs/publishing-the-app.md`.
- 2026-12-26 — **The server starts with no configuration.** `docker compose up -d --build` in a fresh clone is the whole
  installation: no public address, printers or team id are built in, `.env` is optional, and when `INVENTORY_SECRET` is
  not set the server makes one and keeps it in the data directory (setting it keeps it out of copies of that
  directory). The compose file names no outside network. `docs/self-hosting.md` is the guide.
- 2026-12-26 — **The publisher's pages are templates.** A privacy policy, terms, a support page and an about page are in
  `site/`; the build fills in who publishes the app and how to reach them, so another publisher can host their own.
  The privacy policy states what the code does: the catalogue stays on the user's server and phone, and the one outside
  service the app contacts is Expo's update service. The same is declared in the privacy manifest.
- 2026-12-26 — **The app may connect to plain-HTTP servers at any name** (`NSAllowsArbitraryLoads`): people reach their
  own server on their home network at addresses like `http://nas.lan:4949`, which the default (IP addresses and
  `.local` names only) refuses. Needs a build; version 1.2.0 builds keep the default.
- 2026-12-26 — **A reviewer's server is a second, closed-off instance** (`docker-compose.demo.yml`): sample data, no
  route to the LAN or the internet, reached only through a proxy rule that asks for a key.
