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
