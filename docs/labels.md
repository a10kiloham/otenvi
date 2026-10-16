# Labels: designs, sizes, pictograms, printing

Everything printable is described once as a list of **primitives in integer printer dots** (12 dots/mm) and emitted twice from the same list: as native ZPL II (`^A0` text, `^GB/^GC/^GE/^GD` shapes, `^BQ/^BC/^BX` barcodes — never `^GF` bitmaps) and as an SVG preview. Labelary PNG previews render the real ZPL for an honest check. The engine lives in `packages/zpl`; the server glue in `apps/server/src/services/labels.ts` and `print.ts`.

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
| `container-3x3` | 900×900 | container, variant `container-small` (box style of `box_3x3.zpl`) |
| `container-4x6` | 1200×1800 | container, variant `container-large` or area ≥ 15 in² (storage style of `storage_4x6.zpl`, zone cells, 1–2 content columns, QR mag 10 ECC H, Code 128) |
| `shelf-4x1` | 1200×300 | variant `shelf` or aspect ≥ 3 |

Every label carries the QR (`qr_url`, short-code URL), the human short code (`I-XXXXX` / `C-XXXXX`) and a category code or kind. Item labels never mention a location; container labels show the parent path and the printed date. Category `label_style` changes the band: `solid` (black band, white text), `double-rule` (black band with a white double rule), `outline`, `black-corner` (outlined band with a solid corner triangle).

Size resolution on the server (`resolveSize`): explicit `?size=` (id or name) → container `label_size_id` → container kind default → setting `default_item_label_size_id` → `1x1`.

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

Printing: printer = explicit → one whose `loaded_label_size_id` matches → default (then `media_mismatch: true`; 409 unless `confirm_mismatch`). ZPL is re-emitted with the printer's darkness/speed/`ascii_safe`, linted, sent in batches of 50 per TCP connection, logged per target in `print_jobs`, `label_printed_at` set, `label.printed` event written, printer `last_ok_at`/`last_error` recorded. `printerStatus` opens TCP 9100, sends `~HS` and parses paper-out / paused / head-up / ribbon-out / labels-remaining when the printer answers within 2 s.

CSV export columns (one row per label, for ZebraDesigner templates): `kind, short_code, qr_url, name, primary_value, line2, line3, category_code, category_name, package, qty, mpn, manufacturer, parent_path, zone_code, contents, printed_date, label_style, pictogram, params, container_kind, header_text, owner_initials, zone_cells, size_name`.

## Test sheet / first print on a new printer

`pnpm --filter @inventory/server print:test-sheet` writes `data/tmp/test-sheet-<size>.zpl` (+ `.png` via Labelary) for every size without printing. `-- --printer <id|host> --size 1x1` prints one. The sheet has: the alignment frame exactly on the 12-dot margin, corner ticks and centre marks (check die-cut registration), the `Ω µ ×` line (check glyphs; flag the printer `ascii_safe` if any is missing), a reversed band (darkness: white text must stay open), the font ladder 18…130, rule weights 3–12 dots, QR at magnification 3–6 (find the smallest that scans), pictograms, Code 128 at modules 3 and 4, and a mm ruler. Adjust `darkness` (default 20) and `print_speed_ips` (default 3) on the printer row.

## Samples

`docs/label-samples/` holds Labelary renders of every design with realistic fixtures (`<design>-<fixture>.png`, with the `.zpl` and the local `.svg` next to each), plus the test sheets.
