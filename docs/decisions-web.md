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
- 2026-12-19 — **Labels page lists every container; one tab for label settings; photos are in the backup; tab rows do not move up and down.** The user: "why are only some containers choosable there? It should have a list of all containers for multiple selection then a drop down to choose the same size to bulk print them or print at the default size otherwise", "the previews are all broken in the print queue and the label gallery", "the photos should be backed up in some efficient way so the backup is still fast so with each sync it just checks the server and adds or removes any changes", "In the settings area for labels this is very difficult to understand", "the row of tabs beginning with printers has a rubber band effect up and down". (1) The queue listed only containers never printed, grouped by size with a print button per group; it is now one list of all containers that take a label (`GET /api/print/queue?all=1`), with tick boxes, a "Size" choice (each container's own, or all at one size) and one Print button that runs one job per size. (2) Both preview faults were in the addresses: the web client let a container's kind (`shelf`) replace `container` in `/api/labels/<kind>/<id>.svg` (which also broke the links and the print targets there), and the gallery asked for `/api/labels/designs/<id>.svg`, a route the server never had; it now exists and draws a design with made-up contents, and the gallery shows one picture per offered size. (3) `mirrorFiles()` keeps `<backup dir>/files/{photos,images}` equal to the data folders by name, size and time; it runs with every backup and on every scheduler tick (10 minutes). A photo deleted on the server is removed from the copy at the next check, as asked, so the copy does not protect against deleting a photo by mistake; older database snapshots may name photos that are no longer in it. (4) Settings → Label sizes and → Labels are one tab, with each switch explained under it in a sentence. (5) `.tabs` and the navigation links scroll sideways only (`overflow-y: hidden`, `overscroll-behavior: none`, `touch-action: pan-x`); the underline is drawn inside the button so nothing is taller than the row. The same was done to the app's chooser rows (`bounces={false}`). My reading, not confirmed: "the backup box" is the Backups box on Settings → General, not a request to keep photos on the phone while not connected.
