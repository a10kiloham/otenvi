# Web front end (`apps/web`)

Vite 7 + React 19 + TypeScript, `react-router` v7 (library mode), TanStack Query v5, TanStack Table v8, CSS modules.
No UI kit. Built output (`apps/web/dist`) is served by the Fastify server at `/` with SPA fallback.

## Commands

| Command | What |
|---|---|
| `pnpm --filter @inventory/web dev` | Vite on http://localhost:5173, proxies `/api`, `/q`, `/.well-known` to `http://localhost:4949` (override with `API_URL=`) |
| `pnpm --filter @inventory/web build` | production bundle in `apps/web/dist` (route-level code splitting) |
| `pnpm --filter @inventory/web typecheck` | `tsc -p tsconfig.json` |
| `pnpm --filter @inventory/web test` | vitest + Testing Library (jsdom); `fetch` is stubbed in `src/__tests__/setup.ts`, component tests `await act()` after render (see decisions) |

## Structure

```
apps/web/
  index.html              theme bootstrap (reads localStorage before paint), #root
  vite.config.ts          proxy, manual vendor chunks, React dedupe, vitest config
  src/
    main.tsx              QueryClient, ToastProvider, BrowserRouter
    App.tsx               Layout + lazy routes
    api.ts                every server route as a typed helper; ApiError; SSE subscribe()
    types.ts              response shapes composed from @inventory/shared types
    styles/global.css     CSS variables (light/dark), base elements, utility classes
    lib/
      queries.ts          shared TanStack Query hooks + query keys (taxonomy, tree, printers, sizes, settings…)
      params.ts           param value normalisation/preview rules (mirrors shared normaliseParam)
      hotkeys.ts          useHotkey('p', …) — ignores inputs unless asked
      toast.tsx           toast context (ok/info/warn/error, optional action e.g. Undo)
      theme.ts            system/light/dark with localStorage override
      format.ts           dates, money, CSV, downloads
      useDebounce.ts
    components/
      Layout.tsx          top nav with key hints, theme toggle, activity drawer (events + undo), toasts
      Basics.tsx          Spinner, ErrorBox (knows "not available yet"), Modal, Confirm, Crumbs, Thumb, Field
      ParamsForm.tsx      schema + /form driven editor: ranked chips, free input, "Other fields", "Add field", adopt-field
      ContainerTree.tsx   recursive tree, expand/collapse, counts, HTML5 drag-and-drop
      ContainerPicker.tsx modal tree picker + inline <select>
      CategoryPicker.tsx  combobox over the flat category list
      LabelPreview.tsx    SVG/PNG preview, size switcher, raw ZPL, Print
      PrintDialog.tsx     printer/size/copies, 409 media_mismatch confirm/override
      ItemsGrid.tsx       TanStack Table grid (sortable, selectable) used for container contents
      QtyControl.tsx      ± / set quantity (POST /quantity)
    pages/                one file (+ optional .module.css) per route, default export, lazy-loaded
    __tests__/            vitest setup + tests
```

## Routes

| Path | Page |
|---|---|
| `/` | Search. Before anything is typed: one line of counts (only the ones that are not zero), the searches made on this computer lately (`localStorage`), the items added last, and the top two levels of places with their share of the items as bars. With a query: parsed chips, facets, then the items (only columns that have something in them: no picture, value or package column when it would be empty; quantity is a plain number that becomes the − / box / + control when clicked; "Where" is the last two levels, code on the last), then the matching containers as rows. Multi-select bulk move/delete/export (and print when single items get labels), keyboard nav. At phone width the category, package, where and action columns go and the place moves under the name |
| `/items/new` | Add item: the "Add manually" line **is the item name** (the chosen category is appended: `10k 1% 0603 · Resistors`); sticky bottom bar with **Continue →** (parse via `/api/parse` → category grid → chip form → confirm) and buttons named for where they leave you: **Save and open it** (the item's page), **Save, back to <container>** (only with a container chosen) and **Save and add another** (default/Enter: saves what is typed, keeps container + chosen category, pre-fills the next number when the name ends in one: `Drill bit 3` → `Drill bit 4`, via `nextInSequence()` in `@inventory/shared`). Step 1 shows a **Recently used** row of the exact categories saved to last (any depth, newest first, from `last_used` in the taxonomy) above the top-level tiles, which are themselves ordered by most recent use in their subtree; the row changes with what you add |
| `/items/:id` | Item: name (a box that grows), category, qty, location; **parameters are read first** (`ParamsRead`: label and value pairs in columns; "Change" or a click swaps in the chip editor `ParamsForm`); the details form is folded while empty; suppliers; label preview + print only when single items get labels (otherwise one column, no sidebar) |
| `/containers`, `/containers/:id` | Tree (DnD move with undo) + the container: one line saying what it is and how many items; the containers inside as table rows (code, name, what is in them, a bar and the number of items in each and under it); the sortable items grid (subtree toggle); create/edit/move, delete at the foot of the page; label preview beside it for containers that take a label (a place has none, so no sidebar). At phone width the tree folds to an "All containers" line while a container is open |
| `/lookup` | Supplier lookup over SSE (`/api/lookup/stream`), health strip, "Add to inventory"; photo identify (`/api/identify`) |
| `/labels` | Print labels: every container that takes a label, to tick and print together (each at its own size, or all at one size; one run per size, SSE progress), .zpl/.csv export, jobs log, gallery of what each offered size prints |
| `/taxonomy` | Category tree editor (re-parent by drag, merge-delete, schema editor) and Fields registry with "adopt into category" |
| `/import` | CSV → column mapping (auto-map, params, skip) → dry run → import; export CSV/JSON |
| `/settings/:tab` | Printers, Labels (label sizes, what is printed, previews), API keys, Suppliers, AI (spend), General (public URL, backups). `/settings/sizes` opens Labels. |
| `/q/:code` | client-side resolver fallback for QR links |

## Conventions

- **Look**: the accent is the phone app's amber (`--accent`, a shade darker on a light page so links and white-on-accent buttons stay readable; warnings are yellow so they do not read as the accent). Icons are Ionicons outlines, the app's set, through `components/Icon.tsx` (`icons.gen.ts` holds the paths, generated from `ionicons/dist/svg`; `KindIcon` maps a container kind to the same icon the app uses). No emoji.
- **Navigation at phone width** (≤760px): Search, Add and Containers stay in the bar, the other pages open from "More", which carries the page's name when it is one of them. `kbd` hints and anything with `.kbd-only` are hidden on touch screens.
- **Tables**: a column that would be empty for every row is left out; `.wide-only` / `.narrow-only` (and the module classes `.wide` / `.narrow`) swap a column for a line under the name at phone width.

- **All server access goes through `src/api.ts`.** Add a helper there (typed with shared types) rather than calling `fetch` in a page.
  Non-2xx responses throw `ApiError { status, code, message, details }`. Use `notAvailable(err)` / `<ErrorBox>` so
  features whose routes are not merged yet show "not available yet" instead of breaking the page.
- **Reference data hooks live in `lib/queries.ts`** (`useTaxonomy`, `useContainerTree`, `usePrinters`, `useLabelSizes`, `useSettings`, `useFields`,
  `useCategoryForm`). Invalidate with the `keys` helpers or by prefix (`['item', id]`, `['containers']`, `['search']`).
- **Mutations** use `useMutation` and toast on success/error; moves and quantity changes offer an Undo action that calls `POST /api/events/:id/undo`
  (the `event_id` from the move response, falling back to the latest matching event).
- **Param values**: numbers for mm-default keys (`length`, `diameter`, …) are stored in millimetres as typed; other numbers in SI base units
  (`4k7` → `4700`); text with its own unit (`3/4"`) is stored as text. `lib/params.ts` is the single place that encodes this.
- **Keyboard**: `useHotkey(key, handler)` ignores typing in inputs unless `{ inInputs: true }`. Global: `/` search, `A` add, `C` containers,
  `L` lookup, `?` activity. Pages: arrows/Enter in search, `P` print, `M` move, `E` edit name, `⌘S` save.
- **Styling**: CSS variables from `global.css` (`--bg`, `--fg`, `--accent`, `--border`, …) + per-page CSS modules. Utility classes
  (`row`, `col`, `card`, `badge`, `grid` tables, `form-grid`, `chip`) cover most layouts. Dark mode follows `prefers-color-scheme`
  and `html[data-theme]`; never hardcode colours (label previews are intentionally white).
- **Code splitting**: pages are `React.lazy` imports in `App.tsx`; vendor and table chunks are split in `vite.config.ts`.

## Adding a page

1. Create `src/pages/FooPage.tsx` with a default export (and `FooPage.module.css` if needed).
2. Add `const FooPage = lazy(() => import('./pages/FooPage'))` and a `<Route>` in `App.tsx`.
3. Add it to `NAV` in `components/Layout.tsx` if it needs a nav entry (with an optional single-key hint).
4. Put any new server calls in `api.ts` and new response types in `types.ts`.

## Graceful degradation

Label previews, printing, the print queue/stream, design gallery, supplier lookup, identify and printer status/test are all
rendered against `docs/API.md`; every one of them checks for 404/501 and shows a short "not available yet" notice, so the
UI stays usable while those milestones land.
