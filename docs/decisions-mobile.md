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
- 2026-11-15 — **Photos live in one `photos` table (several per item, one per container); an item's main photo is the row whose path equals `items.image_path`.** List thumbnails and `/api/items/:id/image` keep working unchanged and older single images are adopted lazily. **Items from a container photo are created straight away, not staged for review**: the user asked for items "from everything detected", unsure things are still created under a best-guess or category name (confidence kept in `extra.detected`), and the result sheet offers remove/open per item. Names already in the container go into the prompt and are skipped server-side, so several photos of one box do not duplicate. The group photo is not attached to the created items, because a whole-box picture would mislead the per-item name suggestion. **Name suggestions never rename by themselves**: `suggest-name` returns a proposal from up to 6 stored photos and the app shows Use this name / Keep current.
- 2026-11-15 — **Form screens use `KeyboardAvoid` (measures the view's real bottom edge against the keyboard and pads by the overlap) instead of `KeyboardAvoidingView`.** The stock component needs the height of everything above it and was wrong inside modal sheets with a header, which hid the bottom button bars behind the keyboard. Bottom bars are normal flex children, never `position: absolute`. The Add manually screen has a Choose category row that opens the full searchable picker (the recent chips alone could not reach other categories). App renamed **Otenvi**, version 1.1.0 (new runtime 1.1.0: over-the-air updates published from here on reach 1.1 builds only).
- 2026-11-15 — **Photo uploads send `bytes()` parts, not `{ uri, name, type }`.** Since Expo SDK 54 the global `fetch` is Expo's, and it rejects React Native's uri file parts ("Unsupported FormDataPart implementation"), so every photo upload (identify, item photos, container photo, items from photo) failed on the device before it was sent and showed as "Cannot reach the server". `imageFormData` now appends an object with `name`, `type` and `bytes()` read through `expo-file-system`'s `File`. A request that could not be built is no longer reported as a network failure.
- 2026-11-16 — **Layout rules live in the shared components, not in each screen.** `Txt` shrinks by default (it wraps or truncates inside a row instead of running past the edge), `Button` labels are one line and scale down before they truncate, `Chip` and `Badge` are capped to their row. Lists use `Cell` (a one-line name and at most one muted line; the right-hand element keeps its own width) inside `Group`, or flat on the screen background. No coloured text in list rows. A screen never puts more than two buttons side by side; three or more actions become a stacked `BottomBar`, a row of `ActionTile`s, or `Cell` rows.
- 2026-11-16 — **Container rows show a name and one line of contents.** The server adds `contents` (a few item names; child container names when it only holds containers) to tree nodes and to `summary.children`; `contentsLine` falls back to the content note, then "Empty".
- 2026-11-16 — **Swipe left to delete uses `SwipeRow` (PanResponder + Animated), not the gesture-handler/reanimated swipeable.** The reanimated path has never run in a shipped build and updates go out over the air untested on a device; the core-API version cannot fail to load. The list's scrolling is switched off while a row is being swiped (`useSwipeScrollLock`). Delete always asks first: items are removed for good, and deleting a container moves its contents up one level.
- 2026-11-16 — **On container and item pages the header's back arrow goes up, not back.** The title is the kind of thing, capitalised ("Box", "Item"; kinds are stored lowercase, `kindLabel`), and the arrow is labelled with what the parent is ("‹ Box" on an item, "‹ Room" on a box, "‹ Places" on a top-level place). `UpHeader` draws the arrow itself (`headerLeft`) because the native back button can only pop to the previous screen. `upAction` (`src/lib/up.ts`, unit-tested) decides: pop when the parent page is already underneath, otherwise replace this page with the parent (route param `up=1` selects the pop animation), and a top-level place pops to the tabs and selects Places. The stack never grows by going up. The edge-swipe gesture is left as the system's: it returns to the previous screen (for example search results).
