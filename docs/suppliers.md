# Supplier lookup & AI identification

Server code: `apps/server/src/suppliers/**` (lookup) and `apps/server/src/ai/**` (identify / classify).
Routes: `apps/server/src/routes/lookup.ts`, `apps/server/src/routes/identify.ts`.

## Routes

| Route | What it does |
|---|---|
| `POST /api/lookup {query, hint?, fresh?}` | Buffered lookup → `LookupResponse` (cards, errors, googleUrl, took_ms). `fresh: true` bypasses the 30-day cache. |
| `GET /api/lookup/stream?q=&hint=&fresh=1` | Same pipeline as SSE: `event: detected` first, `event: card` as each supplier settles (a card is re-sent with the same `key` when it gains parts/classification), `event: error` per supplier failure, `event: done` with the full `LookupResponse`. `: keep-alive` comments every 10 s. |
| `GET /api/suppliers/status` | `SupplierStatus[]` for all five adapters: `mode` (`api`/`scrape`/`disabled`) derived from keys + enabled flag, last success/error, `cooldown_until`. |
| `POST /api/suppliers/:id/reset` | Clears a cooldown. |
| `POST /api/items/:id/refresh-suppliers` | Re-queries the item's stored supplier part numbers (or its MPN) with `fresh` and upserts price/stock into `item_suppliers`; returns the rows. |
| `POST /api/barcode/parse {raw}` | Shared `parseBarcode` + the orchestrator's `detected` routing. |
| `POST /api/classify {part, llm?}` | Rules classifier, LLM fallback when confidence < 0.6 (`llm:false` disables). |
| `GET /api/img/:hash?w=` | Proxied supplier image (fetched lazily on first request, cached under `/data/imgcache`). 404 when the hash is unknown. |
| `POST /api/identify` | multipart `image` (+ `provider`, `hint`) or JSON `{image_base64, provider?, hint?}` → `IdentifyResponse`. 400 without an image; 409 `{code:'no_api_key', details:{provider, alternative}}` when the chosen provider has no key. |
| `GET /api/identify/providers` | `{configured: ['anthropic','google']}` subset — lets the UI pre-select a provider. |
| `POST /api/settings/test/:provider` | (existing route) calls `testSupplier` / `testProvider`. |

## How a lookup runs

1. `heuristics.detect()` classifies the query using the shared `parseBarcode` first: our own `/q/<code>` URLs, ECIA 2D bag codes (Digi-Key `30P`/Mouser `P` = supplier PN, `1P` = MPN), RS stock numbers (`123-4567`, `1234567`), LCSC `C12345`, Digi-Key `…-ND/-CT/-TR`, Mouser `NNN-XXXX` with a known manufacturer prefix, supplier URLs, EAN, then "looks like an MPN" vs free-text keyword. `hint` (`rs`, `barcode`, `keyword`) nudges ambiguous inputs.
2. `planTasks()` picks adapters: a supplier PN goes only to that supplier; an MPN goes to everyone enabled; keywords go to everyone enabled (Digi-Key/Mouser in scrape mode return nothing for free text rather than tripping bot protection). Disabled adapters are skipped silently; adapters in cooldown emit an `error` event and are skipped.
3. Tasks run concurrently through per-supplier queues (concurrency 1, ≥ 1.5 s between requests, 8 s timeout per adapter, 10 s overall). When a supplier-PN lookup reveals an MPN (e.g. `C14663 → CC0603KRX7R9BB104`) a second phase asks the other suppliers about that MPN.
4. Results are normalised to `NormalizedPart`, scored (exact supplier PN 1.0, exact MPN 0.9, prefix 0.7, keyword 0.2–0.5, +0.05 image, +0.05 parameters), image URLs rewritten to `/api/img/<hash>`, and merged into `LookupCard`s keyed by normalised MPN + manufacturer (`merge.ts`).
5. Each card gets `classified` from the shared rules classifier; cards with confidence < 0.6 (top 3) go to the LLM classifier when `ai_classify_fallback=1` and an AI key exists (cached 30 days, 6 s cap).
6. `googleUrl` is a prepared Google search for the query plus the detected supplier / best manufacturer + MPN.

Caching (`cache.ts`): every adapter response is stored in `supplier_cache` keyed by sha1(supplier|type|normalised query); positive results live 30 days, empty ones 24 h; `fresh` bypasses reads. Blocks (`http.ts → looksBlocked`): HTTP 403/429 or a Cloudflare/Akamai/captcha page → `supplier_status.cooldown_until = now + 10 min`, `last_error` set, soft `[]` result, and an `error` event in the lookup.

### HTTP layer

`fetchImpersonated(url, {method, headers, body, timeoutMs, userAgent, tlsProfile})` shells out to curl-impersonate with `--silent --show-error --location --max-redirs 5 --max-time --include --compressed -H … -X … --data-binary @- -w %{http_code}` and no shell interpolation. Two binaries are understood:

- **lexiforest `curl-impersonate` v2** (the Docker image, pinned by version + sha256 in the Dockerfile): driven with `--impersonate <profile>`. The profile (`scrape_tls_profile`, blank = newest `chrome*` wrapper shipped next to the binary, `chrome150` for v2.2.3) supplies Chrome's TLS/HTTP2 fingerprint and default headers; headers passed with `-H` **replace** the profile's defaults, so a caller's `accept: application/json` is sent once.
- **legacy lwthiker `curl-impersonate-chrome`** (old image): the raw binary is called with the Chrome 116 TLS flags and our own complete header set. The `curl_chrome116` wrapper script is deliberately not used: it hard-codes `Accept: text/html,…`, and curl sends a second `-H accept:` as an additional header line, which Nexar rejects with HTTP 400 ("Unable to parse the accept header value").

The user agent is the `scrape_user_agent` setting (default `DEFAULT_USER_AGENT`, current Chrome on Windows 11; blank = default) and the `sec-ch-ua*` client hints are derived from it so the two agree. Without any binary (dev host) the code falls back to Node `fetch` with the same header set. `GET /api/scrape/status` reports which binary/profile is active and the available profiles; the Settings → Suppliers tab shows it and edits both settings.

What the three bot-protected sites did on 2026-10-18 from the Docker host (residential UK IP):

| Site | curl-impersonate chrome116 | curl-impersonate chrome150 | FlareSolverr 3.5.2 | browserless/chrome 2.57 (stealth, headless or headful) |
|---|---|---|---|---|
| Digi-Key (`digikey.co.uk`, Cloudflare) | 403 "Just a moment…" | **200 product page** (JSON-LD) | 200 product page + `cf_clearance` | not needed |
| RS (`uk.rs-online.com`, Akamai) | 403 Access Denied | 403 Access Denied | Akamai challenge page, then 403 — also after warming up on the homepage in a session | 403 (headless); challenge page then 403 (headful) |
| Mouser (`mouser.co.uk`, PerimeterX) | 403 | 403 | block page (homepage too) | block page (homepage too) |

The RS homepage (`/web/`) returns 200 to every client; only `/web/p/…` and `/web/c/…` are denied. Neither FlareSolverr nor the headless browser are wired into the server: they do not get RS or Mouser through, and Digi-Key no longer needs them.

## Adapters

Interface (`types.ts`): `id`, `mode()`, `looksLikeTheirPartNumber(s)`, `searchByPartNumber(pn)`, `searchByKeyword(q)`, `fetchByUrl?(url)`, `test()`. Each adapter is created with an `AdapterEnv` (`ctx`, queued `fetch`, `setting()`, `country`, `currency`, `fresh`), which is what tests replace.

### LCSC (`lcsc.ts`) — works today without keys

| Purpose | Endpoint | Status 2026-10-16 (dev host, plain HTTP) |
|---|---|---|
| Product by `C` code | `GET https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=C14663` | **200 JSON** — `productModel` (MPN), `brandNameEn`, `productIntroEn`, `parentCatalogList`+`catalogName` (→ `categoryHints`), `paramVOList[{paramNameEn, paramValueEn}]` (→ `parameters`), `encapStandard` (package), `productPriceList[{ladder, usdPrice}]`, `stockNumber`, `productImages[]`, `pdfUrl`, `productArrange`, `minBuyNumber` |
| MPN / keyword search | `POST https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList` `{keyword, currentPage, pageSize, searchSource:'search'}` | **200 JSON** — `componentCode` (LCSC code), `componentModelEn`, `componentBrandEn`, `describe`, `attributes[{attribute_name_en, attribute_value_name}]`, `componentPrices[]`, `stockCount`, `dataManualUrl`, `lcscGoodsUrl` |
| Search fallback | `GET https://jlcsearch.tscircuit.com/components/list.json?search=…&limit=20` | **200 JSON** — `lcsc` (number), `mfr`, `package`, `description`, `category`, `subcategory`, `stock`, `price` ladder string |
| LCSC's own search | `wmsc.lcsc.com/ftps/wm/search/global` / `v3/global` / `v2/global` | 403 Akamai / 500 / 404 — not used |
| Product HTML | `https://www.lcsc.com/product-detail/C14663.html` | 200 with a JSON-LD `Product` block (fixture kept; not needed while the detail endpoint works) |

Search hits are enriched with the detail record (top 3 for MPN, top 2 for keyword) so cards carry parameters and images. `api` mode is a stub: setting `lcsc_api_key`/`lcsc_api_secret` flips the mode flag but scraping is still used (TODO in the file describes the HMAC-signed official API).

Live result: `POST /api/lookup {"query":"C14663"}` → one card, YAGEO CC0603KRX7R9BB104, 4 params, image proxied, classified `CAP` 0.95, in ~0.7 s; `"10k 0603 resistor"` → 20 cards in ~6 s (cold; ~1 s warm).

### RS (`rs.ts`) — scrape only, blocked from this host and from the Docker image

URLs: search `https://uk.rs-online.com/web/c/?searchTerm=<q>` (exact stock numbers redirect to the product page), product `https://uk.rs-online.com/web/p/<slug>/<stock digits>/`. The parser (`product-page.ts`) reads the schema.org `Product` JSON-LD (`sku` = stock number, `mpn`, `brand`, `image`, `offers.price`, `additionalProperty`), any `__NEXT_DATA__`/`window.__*STATE__` object with a `stockNumber`, and the visible specification table; pack size from "Pack of N". Stock numbers are accepted with or without the hyphen and normalised to `NNN-NNNN`. Keyword search parses result links and fetches up to five product pages (respecting the 1.5 s spacing).

2026-10-16: every RS request (curl, Node fetch, HTTP/2, desktop/mobile/Googlebot UAs) got Akamai `Access Denied` (403). 2026-10-18: still 403 with curl-impersonate chrome150, FlareSolverr (direct and after a homepage warm-up in a session) and a stealth browserless Chrome (see the table under *HTTP layer*). The adapter therefore cools down for 10 minutes and the lookup reports `rs: blocked (403)`. RS stock, price and SKU still reach the app through Octopart/Nexar seller offers (`raw.sellers`) when Nexar keys are set. The fixture `__fixtures__/rs-product-synthetic-7079428.html` is **synthetic**; if a real page is ever captured, save a trimmed copy over it and adjust `parseRsProductPage` if the markup differs.

### Digi-Key (`digikey.ts`)

- `api` mode (set `digikey_client_id` + `digikey_client_secret` in Settings → Suppliers): OAuth2 client-credentials token at `POST https://api.digikey.com/v1/oauth2/token` (cached until expiry), `GET /products/v4/search/{pn}/productdetails`, `POST /products/v4/search/keyword {Keywords, Limit:10}`; headers `X-DIGIKEY-Client-Id`, `X-DIGIKEY-Locale-Site` (`UK` for GB), `-Language en`, `-Currency` from `supplier_currency`. One part per `ProductVariation` (cut tape / reel) with its own price ladder. `Product2DBarcode` is not wired (the shared parser already decodes the bag code).
- `scrape` mode: `https://www.digikey.co.uk/en/products/result?keywords=<pn>` redirects to the detail page for exact part numbers (MPNs; a `…-ND` number lands on a category listing on the UK site); parsed via JSON-LD + attribute table. Free-text keywords are skipped in scrape mode. 2026-10-16: Cloudflare "Just a moment…" (403) with the chrome116 profile. 2026-10-18: 200 with the chrome150 profile of curl-impersonate v2 (Docker image); the Settings test uses `RC0603FR-0710KL`.

### Mouser (`mouser.ts`)

- `api` mode (set `mouser_api_key`): `POST https://api.mouser.com/api/v1/search/partnumber?apiKey=…` `{SearchByPartRequest:{mouserPartNumber}}` and `/keyword?apiKey=…` `{SearchByKeywordRequest:{keyword, records:10}}`. Price strings like `£0.12` are parsed with currency detection.
- `scrape` mode: `https://www.mouser.co.uk/ProductDetail/<pn>` JSON-LD. 2026-10-16/18: PerimeterX "Access to this page has been denied" (403) for every client including the homepage → cooldown; keyword search returns nothing in scrape mode. The API key is the only working path (a key that returns `Invalid unique identifier` is wrong or not yet activated).

### Octopart / Nexar (`octopart.ts`) — API only

Set `nexar_client_id` + `nexar_client_secret`. 2026-10-18: a 400 "Unable to parse the accept header value `text/html,…`" came from the curl_chrome116 wrapper adding its own Accept header next to ours; fixed in the HTTP layer (see above). Token: `POST https://identity.nexar.com/connect/token` (`grant_type=client_credentials`, `scope=supply.domain`); query `POST https://api.nexar.com/graphql` with `supSearchMpn` (MPN) or `supSearch` (keyword) requesting mpn, manufacturer, shortDescription, category path, specs, bestImage, bestDatasheet, octopartUrl and authorised sellers' offers; the best in-currency offer becomes the card price and the seller list is kept in `raw.sellers`. Scrape mode is `disabled` by design (see decisions).

## Settings keys

`supplier_enabled_<rs|lcsc|digikey|mouser|octopart>` (`1`/`0`), `supplier_country` (`GB`), `supplier_currency` (`GBP`), `scrape_user_agent` (blank = current Chrome on Windows 11), `scrape_tls_profile` (curl-impersonate target, blank = newest Chrome), `digikey_client_id/secret`, `mouser_api_key`, `nexar_client_id/secret`, `lcsc_api_key/secret`; AI: `ai_default_provider` (`anthropic|google|openrouter`), `ai_anthropic_model` (default `claude-sonnet-5-5`), `ai_google_model` (default `gemini-2.5-flash`), `ai_openrouter_model` (default `anthropic/claude-sonnet-5.5`, any id from openrouter.ai/models), `anthropic_api_key`, `google_ai_api_key`, `openrouter_api_key` (env `OPENROUTER_API_KEY`), `ai_classify_fallback`, `ai_pricing` (JSON override, USD per million tokens, e.g. `{"claude-sonnet-5-5":{"input":2,"output":10}}`). Secrets are entered in Settings and stored encrypted; env vars (`DIGIKEY_CLIENT_ID`, …) work as fallbacks.

## AI identify (`ai/`)

- `identifyImage(ctx, buf, {provider?, hint?})`: downscales to ≤ 1600 px JPEG (`downscaleForAi`), stores it at `<dataDir>/identify/<token>.jpg` (24-char random token, files older than 24 h pruned on each call), calls the provider with the shared system prompt (`prompt.ts`: read markings, prefer concrete identifications, our full category code/path list, strict JSON schema, ≤ 5 candidates), parses with `json.ts` (fences/prose/trailing commas tolerated), snaps `category_path_guess` onto a real path, and returns `IdentifyResponse` with `usage.cost_usd`. `POST /api/items/:id/image {image_token}` adopts the stored photo.
- Providers: `providers/anthropic.ts` uses `@anthropic-ai/sdk` (`messages.create`, base64 image block, system block with `cache_control`, `output_config.effort` on models that support it, refusal stop reason surfaced as an error); `providers/google.ts` posts to `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent?key=…` with `inlineData` and `responseMimeType: application/json`.
- Provider choice: `provider` per call, else `ai_default_provider`; if the default has no key but the other does, the other is used. An explicit provider without a key → 409 `no_api_key` naming the alternative.
- Spend: every call → `recordSpend(db, {provider, model, purpose: identify|classify|test, tokens, cost_usd})`; `GET /api/settings` / `GET /api/ai/spend` show today/week/month.
- `testProvider(ctx, provider)`: "Reply with OK" text-only call → `{model, ok, cost_usd, reply|error}`.
- `classifyWithLlm(ctx, part)`: used by the orchestrator and `POST /api/classify`; returns `{categoryCode, params, package, confidence, via:'llm'}` constrained to known codes.

No AI keys exist on this host, so the providers were exercised only with fakes in `identify.test.ts`.

## Adding a supplier adapter

1. Create `apps/server/src/suppliers/<id>.ts` exporting `create<Id>Adapter(env: AdapterEnv): SupplierAdapter`. Use `env.fetch` for every request (it queues, spaces and detects blocks), `cached(env.ctx.db, id, type, query, producer, {fresh: env.fresh})` around network calls, `emptyPart(id, pn)` + `scorePart()` for normalisation.
2. Add the id to `SupplierId` in `packages/shared/src/types.ts` (append-only area) and to `ADAPTER_IDS` in `types.ts`; register it in `buildAdapters()` (`index.ts`); seed its `supplier_status` row (`services/seed.ts`) and add `supplier_enabled_<id>` + key settings to `SETTING_DEFS`.
3. Add a part-number heuristic to `heuristics.ts` if the supplier has recognisable numbers, and a trimmed fixture under `__fixtures__/` with a parser test in `__tests__/suppliers.test.ts`.

## Tests

`apps/server/src/__tests__/suppliers.test.ts` (heuristics, all parsers against fixtures, cache TTLs, cooldown on 403, queue spacing, orchestrator merge/second phase/timeouts with fake adapters, SSE event order, image hash rewriting, `/api/img` 404, status/reset, barcode, classify, refresh-suppliers) and `identify.test.ts` (JSON parsing of messy output, candidate normalisation, pricing, provider resolution, 400/409, fake-provider identify with spend + image token adoption, multipart, LLM classify caching, provider test). No real network or AI calls in tests.


## RS Components — status 2026-10-22

RS product and search pages sit behind **Akamai Bot Manager with a behavioural challenge**. Verified from this
host and from the production container: plain fetch, curl-impersonate (`chrome150` profile), FlareSolverr
(reports "challenge not detected" and returns the Akamai interstitial) and browserless stealth Chrome
(`/chrome/content`, "Access Denied") are all blocked; only the RS homepage answers. There is no public RS API.

What works instead:

- An RS stock number (`707-9428`, `7079428`) is detected as before and the RS adapter still tries (it soft-fails
  and cools down for 10 minutes), **and the same number is sent to Octopart/Nexar as a keyword search**. Nexar
  indexes RS offers by their stock number; each RS offer is surfaced as its own `rs` part on the card (RS number,
  price, stock, link), and the MPN found this way fans out to Digi-Key / Mouser / LCSC in the second phase.
  This requires the Nexar app to have a Supply-API part quota (the free developer tier has one; the error
  `You have exceeded your part limit of 0` means no plan is attached to the app in the Nexar portal).
- The response carries `supplierUrl` (RS search page for the number) so the web and app offer **Open on RS**.
- Digi-Key and Mouser run in `api` mode with the stored keys (verified live from the container); Octopart runs
  once the Nexar plan is active. Supplier status errors are cleared on the next successful call.
