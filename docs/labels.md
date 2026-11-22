# Labels: designs, sizes, pictograms, printing

Everything printable is described once as a list of **primitives in integer printer dots** (12 dots/mm) and emitted twice from the same list: as native ZPL II (`^A0` text, `^GB/^GC/^GE/^GD` shapes, `^BQ/^BC/^BX` barcodes — never `^GF` bitmaps) and as an SVG preview. Labelary PNG previews render the real ZPL for an honest check. The engine lives in `packages/zpl`; the server glue in `apps/server/src/services/labels.ts` and `print.ts`.

## Labels go on containers (milestone 3b)

The hierarchy is Building (optional) → Room → Container → Item(s) and **only containers get labels**. Three sizes are offered: **4x6 portrait**, **4x6 landscape** (the same 4" roll; the label is laid out 1800×1200 and rotated 90° onto the 1200×1800 media) and **3x3**. All three share one layout (`containerLayout()` in `designs/common.ts`, parameterised per size), designed to be read across a room and to use the whole label:

1. **Box identifier** white on a black plate that is only as wide as the identifier needs (less plain black): the container's `zone_code` (e.g. `C5`, `B12`), else its code (`US-B001`; legacy random codes without the `C-` prefix). Glyphs ≥ 300 dots on 4x6 (both orientations) and ≥ 200 on 3x3; a long code condenses (down to 0.75 width) before it shrinks (`fitId()`). The kind (`CRATE`, `ROOM`) sits small and black beside the plate when there is room.
2. **Name** in large type **beside the plate** (right of it, under the kind caption), wrapping over the plate's height; when it still does not fit, one more full-width line under the plate (`nameBesidePlate()`: largest height that fits entirely beside, else with one overflow line). When the plate leaves less than 40 % of the width free (long codes), the name goes under the plate as before.
3. **Contents as one comma-separated list** flowing over as many rows as fit: `content_hint` entries first, then child containers (by item count), then category groups (by count), de-duplicated; what does not fit ends in `+N`. Rows run the full width down to the QR, then continue beside it down to the short code. The row height grows (up to `maxLineH`) when every term already fits, so a short list is not tiny.
4. **One QR code** (`qr_url`) bottom-right: magnification 10 on 4x6 (330 dots, ECC Q), 8 on 3x3 (264 dots, ECC M), with the container code (`US-B001`, or `C-XXXXX` for containers from before the structured scheme) and the parent path bottom-left (plus header text · initials only when the `label_show_header` setting is on). **No printed date**, no Code 128, no header band.

A fourth size, **Quarter 3x3**, is for a container too small for a whole label: it is the 3x3 roll with only the **top-left quarter** printed (450×450 dots, 1.5 × 1.5 in), and the user cuts that quarter out by hand. See *Quarter 3x3* below.

Edge margin is 2 % of the short side (24 dots on 4x6, 18 on 3x3; `edgeMargin()`), so text reaches close to the label edge. Samples of six fixtures (crate with children + groups, box with a hint, room with child containers, long name, grouped crate, empty box) × four sizes are in `docs/label-samples/containers/` — regenerate with `pnpm --filter @inventory/zpl exec tsx scripts/render-samples.ts`.

### Landscape = rotated primitives

`buildLabel()` lays a landscape size out on the swapped size and passes the result through `rotatePrimitives()` (90° clockwise): boxes/lines/ellipses swap axes, diagonals flip `R`↔`L`, text and 1D barcodes get `rot: 'R'` (emitted as `^A0R` / `^BCR`, whose `^FO` is the top-left of the rotated field — verified on Labelary), QR/Data Matrix are square and just move. A point `(x, y, w, h)` maps to `(layoutH − y − h, x, h, w)`. The emitted `^PW/^LL` are always the physical media, `validatePrimitives` runs on the rotated list, and the SVG draws rotated text with `translate(x + h, y) rotate(90)`. `BuiltLabel` exposes `layout`, `orientation` and the physical `size`.

### Quarter 3x3

`ls_3x3q` has the same inches and dots as `ls_3x3` and the variant `container-quarter`, which selects the design `container-quarter` (`designs/container-quarter.ts`). The design lays the shared container layout out on the top-left quarter of whatever media it is given (`quarterOf()`), less 12 dots on the two inner sides, and adds two 3-dot **cut lines**: one down the middle of the label and one across, each just outside the quarter. The print therefore ends 2 mm short of the cut lines (a cut by hand is easily a millimetre out) and 1 mm short of the label's own edges. On the quarter: identifier plate 114 dots high (an identifier such as `US-B001` fills the width at 94 dots), name 32 to 48 dots, contents rows of 26 to 32 dots (with a one-line name: two full-width rows, then three beside the QR), QR at magnification 5 (145 dots, ECC M), short code and parent path beside it. `^PW/^LL` stay those of the 3x3 media, so the label feeds and registers as a normal 3x3; three quarters of it are blank.

Because the dots match, `sameMedia()` treats it as the 3x3 roll: the server picks the printer loaded with 3x3, there is no media mismatch, and on the phone it follows the printer chosen for 3x3 (`rollSizeId()` in `@inventory/shared`, used by `printerForSize()`). The label text uses the `short` summary; what does not fit ends in `+N` as on the other sizes.

### Sizes, media and kind defaults

`label_sizes` gained `orientation` (`portrait` | `landscape`) and `hidden` (migration `0003_labels.sql`; row data via `applyLabelsV3Data()`, recorded in `schema_migrations` as `0003_labels_data` so it never re-runs over user edits). Built-ins: `ls_4x6`, `ls_4x6l` (landscape), `ls_3x3`, `ls_3x3q` (Quarter 3x3) offered; `ls_1x1`, `ls_2x1`, `ls_1x05`, `ls_4x2`, `ls_4x1` hidden. `seedLabelSizes()` runs at every start and inserts any built-in the database does not have yet (by id), so a size added in a later version appears by itself; such a size carries an explicit `sort_order` in `BUILTIN_LABEL_SIZES` (25 for Quarter 3x3, between 3x3 at 20 and the hidden sizes from 30) so the existing rows keep theirs. `GET /api/label-sizes?offered=1` is what every picker uses; Settings → Label sizes lists everything with an *offered* checkbox and lets you add custom sizes (with orientation). Hidden sizes still resolve when a container has one set.

Two sizes are the **same media when their dots match** (`sameMedia()` in `@inventory/shared`): printer selection and the mismatch check compare the printer's loaded size by dots, so a printer loaded with 4x6 takes both 4x6 and 4x6 landscape, and one loaded with 3x3 takes both 3x3 and Quarter 3x3. Container kinds: `building`, `room`, `container` (new, listed first), `shelf/rack/cabinet/workspace/vehicle` → 4x6; `container/box/crate/bin/tray/drawer/organiser/toolbox/bag/reel/envelope/compartment` → 3x3. Size resolution for containers: explicit `?size=` → container `label_size_id` → kind default → `3x3`.

## Package layout (`packages/zpl/src`)

| File | Purpose |
|---|---|
| `primitives.ts` | Primitive types (`text`, `box`, `line`, `circle`, `ellipse`, `diagonal`, `qr`, `code128`, `datamatrix`), constructors, `bounds()`, `validatePrimitives()` (integer dots, inside the label, margin ≥ 12, rule ≥ 3, QR mag ≥ 4, 1D module ≥ 3, text ≥ 18 for `role: 'code'` / ≥ 22 body) |
| `emit-zpl.ts` | Primitive list → ZPL. Prologue `^XA ^CI28 ^PW ^LL ^LH0,0 ^PON ^MNY ^MTT ^MMT ^PR<speed> ~SD<darkness> … ^PQ<copies> ^XZ`. Text goes through `labelSafe()` (and `asciiSafe()` when the printer is flagged `ascii_safe`); `^ ~ _ \` are hex-escaped with `^FH`. The command reference used is in the file header. |
| `render-svg.ts` | Same list → SVG, 1 unit = 1 dot. Real QR matrix (qrcode-generator) and real Code 128 modules; Data Matrix is a placeholder. Text runs are stretched to the calibrated width with `textLength`. |
| `font-metrics.ts`, `fit-text.ts` | Calibrated advance widths of font 0 and `measureText`, `fitText(text, boxWidth, maxH, minH)` (largest even height that fits → condense to 80 % → ellipsis `...`), `truncate`, `wrapText`. |
| `code128.ts`, `qr.ts` | Code 128 B/C encoder with checksum; QR matrix/module counts, `qrMagFor()`, Data Matrix size table. |
| `designs/` | One function per design `(fields, size) => Primitive[]`, all computed from W×H; `chooseDesign(size, kind)`. |
| `pictograms/` | `compose(name, params, box, opts)` — parametric drawings from `^GB/^GC/^GD/^GE` only; `pictogramCatalog` with sample params. |
| `test-sheet.ts` | Calibration sheet per size. |
| `lint.ts` | `lintZpl(zpl, {size})` — forbids `^GF/~DG/~DY/^A@`, requires `^CI28`, checks `^PW/^LL`, `^FD…^FS` pairing, integer parameters, barcode/font minimums. Run by the server before anything is sent. |
| `reference/` | Byte-for-byte ports of `docs/reference/storage_4x6.zpl` and `box_3x3.zpl` (golden tests). |

Public API (`index.ts`): `buildLabel(fields, size, opts) → { design, size, primitives, zpl, problems }`, `renderSvg`, `fitText`, `lintZpl`, `testSheet`, `designs`, `chooseDesign`, `compose`, `pictogramCatalog`, `emitZpl`, `measureText`. The package runs in Node and React Native (no `fs`, `Buffer`, DOM).

## Sizes and designs

Sizes are rows in `label_sizes` (user-editable, custom sizes allowed). A design is chosen by the size's `variant`, else by area/aspect, and lays itself out from the real W×H:

| Design | Nominal | Picked when |
|---|---|---|
| `item-1x1` | 300×300 | item, variant `item` and aspect < 1.6 (default item label) |
| `item-2x1` | 600×300 | item, aspect ≥ 1.6 — the pictorial label (pictogram column, primary dimension huge, secondary, detail lines, QR + code + qty) |
| `item-1x0.5` | 300×150 | item, variant `compartment` or height ≤ 180 dots — QR only when a 4-dot module fits |
| `container-mini` | 300×300 | container on item-sized media (≤ 2.5 in², or variant `item`/`compartment`) |
| `container-4x2` | 1200×600 | container, aspect ≥ 1.6 |
| `container-3x3` | 900×900 | container, variant `container-small` (shared container layout: tight plate, name, comma list, QR mag 8) |
| `container-quarter` | 900×900 media, 450×450 printed | container, variant `container-quarter` only (shared container layout on the top-left quarter, QR mag 5, two cut lines) |
| `container-4x6` | 1200×1800 | container, variant `container-large` or area ≥ 15 in² (shared container layout, QR mag 10) |
| `container-4x6l` | 1800×1200 layout | container, variant `container-large` with a landscape layout (`orientation: 'landscape'` size → `buildLabel` swaps W×H and rotates) |
| `shelf-4x1` | 1200×300 | variant `shelf` or aspect ≥ 3 |

Every label carries the QR (`qr_url`, short-code URL), the human short code (`I-XXXXX` / `C-XXXXX`) and a category code or kind. Item labels never mention a location; container labels show the parent path and the printed date. Category `label_style` changes the band/plate: `solid` (black, white text), `double-rule`, `outline`, `black-corner`.

Size resolution on the server (`resolveSize`): containers — explicit `?size=` (id or name) → container `label_size_id` → kind default → `3x3`; items — explicit → setting `default_item_label_size_id` → `1x1`.

Design helpers for the container labels live in `designs/common.ts`: `boxId()`, `contentTerms()` / `packTerms()` / `contentLines()`, `nameBlock()`, `idPlate()`, `footerBlock()`.

### Calibration (why the widths are what they are)

Font 0 advances were measured on Labelary (12dpmm) on 2026-10-16: each character set 6× and 12× at h = 50, advance = (ink₁₂ − ink₆)/6, so side bearings cancel. Linearity in `h` (50/100/200) and in the `^A0` width parameter (w = 0.6 h → 0.602× advance) was verified. Vertical metrics: caps 0–0.75 h, baseline 0.75 h, descender 0.93 h. Findings worth knowing: `- + = < > @ % ×` are very wide (0.9–1.0 h) in this font; `·` is 0.09 h; `µ` renders italic. `Ω µ ×` do print under `^CI28`; `… – › ▸` do not (`labelSafe()` substitutes `... - >`).

Two printer behaviours found during the quality loop and handled in the emitter/designs:

1. `^FB` blocks whose text is wider than the block **wrap and overprint** (max lines 1). Production designs therefore never use `^FB`; alignment is computed from the width table.
2. `^BQ`/`^BX` symbols are drawn **`^BY`-height dots below `^FO`** (default 10). The emitter writes `^BY2,3,1` before every QR, so the symbol lands at `^FO` + 1 dot.

## Pictograms

`compose(pictogram, params, box, { rev, code })` draws into `box` (dots) from a 100×100 unit space through `pictograms/pen.ts`, which rounds to integer dots, clamps inside the box and enforces 3-dot minimum strokes. Unknown names fall back to a rounded frame with the category code (when ≥ 60 dots wide). Missing params simply omit their element.

Families: screws (`screw`, `screw-pan/-button/-cap/-csk/-hex/-grub/-thumb/-wood`; head from `head`/`screw_type`/the name; shank length from `length` and `thread`/`diameter`, clamped 2–10 d; thread hatching; pointed tip for wood/self-tapping; drive icon from `drive` — hex socket, Torx (disc + 6 lobes), Phillips, Pozi, slotted, square, external hex), `nut` (`nut_type`: hex, nyloc, flange, wing, square, T-nut, cap), `washer` (plain, spring, fender, O-ring, wave, star), `insert`, `standoff`, `rivet`, `pin`, `bearing`, `magnet` (`shape`), `gear` (`teeth`), `spring`, `shaft`, `rail`, `drill`, `bit`, `pipe` (`fitting_type`), `resistor` (axial / SMD by `package`), `capacitor` (ceramic, electrolytic, SMD, film), `inductor`, `diode`, `led`, `transistor` (TO-92 / SOT-23 / TO-220), `ic` (DIP/SOIC with pin stubs, QFN), `connector` (`pins`), `wire`, `spool`, `switch`, `module`, `battery`, `tube`, `potentiometer`, `fuse`, `crystal`, `fan`, `antenna`, `speaker`.

Review loop: `GET /api/labels/gallery.svg?pictogram=screw-cap&params=thread%3DM3%2Clength%3D0.01%2Cdrive%3Dhex%20socket&size=400` renders one pictogram large on a 12-dot grid (`&rev=1` for white-on-black). `GET /api/labels/designs` lists `pictogramCatalog` (names + sample param combos) for a gallery page. Corrections go into the drawing function; the 50-combo geometry test keeps everything inside its box.

### Adding a pictogram

1. Add `drawFoo(pen, params)` in `pictograms/fasteners.ts` or `electronics.ts` using `pen.rect/frame/hline/vline/ring/disc/ellipse/diag/seg/poly/fillPoly` in 0–100 units. Keep features ≥ 6 units so they survive at 2.5 mm; never rely on white erasing (`^FR` inverts whatever is under it).
2. Register it in `DRAWERS` in `pictograms/index.ts` and add a `pictogramCatalog` entry with the param combos that matter.
3. Set `pictogram: 'foo'` on the category (seed or taxonomy editor). Child categories inherit it.
4. `pnpm --filter @inventory/zpl test` — the geometry and lint tests cover it. Look at it on Labelary via the gallery or `GET /api/labels/item/:id/preview.png`.

### Adding a design

1. `designs/my-design.ts`: `export function myDesign(f: LabelFields, size: Size): Primitive[]` — compute everything from `size.w/size.h`, use the helpers in `designs/common.ts` (`marginFor`, `band`, `fitted`, `line`, `lines`, `qrFit`/`qrBudget`, `capCentre`) and keep text on even heights.
2. Register it in `designs/index.ts` (`designs` map + `chooseDesign` rule).
3. Add a snapshot case in `__tests__/snapshots.test.ts`; the design × size × fixture test picks it up automatically. Render the fixtures through Labelary and look at them (see `docs/label-samples/`).

## Server

Routes (`apps/server/src/routes/labels.ts`): `GET /api/labels/:kind/:id.zpl?size=&printer_id=&copies=`, `.svg?size=&grid=1`, `/preview.png?size=` (Labelary, cached in `<dataDir>/previews/<kind>-<id>-<size>-<zplhash>.png`; 503 `{error, code:'preview_unavailable', zpl}` when disabled/unreachable), `/fields?size=`; `GET /api/labels/designs`, `GET /api/labels/gallery.svg`, `GET /api/labels/test-sheet.zpl?size=`, `GET /api/labels/export.zpl?ids=item:ID,container:ID&size=`, `GET /api/labels/export.csv?ids=`; `POST /api/print`, `POST /api/print/raw`, `GET /api/print/queue`, `GET /api/print/jobs`, `GET /api/print/stream` (SSE events `start`, `batch`, `error`, `done`, `result`/`mismatch`); `POST /api/printers/:id/test?size=`, `GET /api/printers/:id/status`, `GET /api/printers/:id/jobs`.

Printing: printer = explicit → one whose loaded media matches by dots (`mediaMatches`, so 4x6 landscape prints on the 4x6 printer) → the size's `default_printer_id` → default (then `media_mismatch: true`; 409 unless `confirm_mismatch`). `GET /api/print/queue` lists unprinted containers grouped by resolved size, items only with `item_labels_enabled` or `?items=1`. ZPL is re-emitted with the printer's darkness/speed/`ascii_safe`, linted, sent in batches of 50 per TCP connection, logged per target in `print_jobs`, `label_printed_at` set, `label.printed` event written, printer `last_ok_at`/`last_error` recorded. `printerStatus` opens TCP 9100, sends `~HS` and parses paper-out / paused / head-up / ribbon-out / labels-remaining when the printer answers within 2 s.

CSV export columns (one row per label, for ZebraDesigner templates): `kind, short_code, qr_url, name, primary_value, line2, line3, category_code, category_name, package, qty, mpn, manufacturer, parent_path, zone_code, contents, printed_date, label_style, pictogram, params, container_kind, header_text, owner_initials, zone_cells, size_name`.

## Test sheet / first print on a new printer

`pnpm --filter @inventory/server print:test-sheet` writes `data/tmp/test-sheet-<size>.zpl` (+ `.png` via Labelary) for every size without printing. `-- --printer <id|host> --size 1x1` prints one. The sheet has: the alignment frame exactly on the 12-dot margin, corner ticks and centre marks (check die-cut registration), the `Ω µ ×` line (check glyphs; flag the printer `ascii_safe` if any is missing), a reversed band (darkness: white text must stay open), the font ladder 18…130, rule weights 3–12 dots, QR at magnification 3–6 (find the smallest that scans), pictograms, Code 128 at modules 3 and 4, and a mm ruler. Adjust `darkness` (default 20) and `print_speed_ips` (default 3) on the printer row.

## Samples

`docs/label-samples/` holds Labelary renders of every design with realistic fixtures (`<design>-<fixture>.png`, with the `.zpl` and the local `.svg` next to each), plus the test sheets. `docs/label-samples/containers/` has the current container labels: `hintbox`, `groupcrate`, `room`, `longbox`, `crate`, `emptybox` × `container-4x6`, `container-4x6l`, `container-3x3`, `container-quarter` (`packages/zpl/scripts/render-samples.ts`).
