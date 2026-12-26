# iOS app (apps/mobile) — running, building, shipping

Expo SDK 58 · expo-router · TypeScript. Package `@inventory/mobile`, URL scheme `inventory://`. The bundle id, the
host for universal links and the Expo/EAS project are the publisher's and are not written in the repository:
`app.config.ts` takes them from the environment or from the untracked `identity.env` (see `docs/publishing-the-app.md`).

## Layout

```
apps/mobile/
  app/                 expo-router routes
    (tabs)/            find · scan · add (centre button) · places · settings
    photos/            the photos kept from "Items from photo": index = gallery (all, by container, or ?container=; Select → delete / read again), [id] = one photo above the list of what was added from it; hooks/usePhotoActions.ts, lib/contents-photo.ts
    (photos)           container page: Items from photo (camera/library, repeatable; ItemsFromPhotoSheet lists what was created, remove/open) and one optional container photo; item page: ItemPhotos (several photos, viewer, make main/delete, AI name suggestion after upload); src/lib/pick-photo.ts
    review.tsx         Review before save (modal): header Save, bottom Save and New… / Save and Finish (back to the container)
    manual.tsx         "Add manually": the typed line is the item name (+ a category tapped in the recently-used row, newest first from the server's last_used); Continue → review, Save and New… (next sequence number pre-filled), Save and Finish (back to the container); container "Add item here" opens it
    guided/            category grid → subcategory → chip form (ranked by usage)
    picker/            container tree picker · category picker (modals)
    item/[id]/         detail · edit
    container/[id]/    detail · edit;  container/new.tsx
    lookup.tsx         supplier lookup opened from the Scan tab
    q/[code].tsx       deep-link / universal-link target
  src/api/             fetch client, typed endpoints, TanStack hooks, SSE parser, lookup stream
  src/store/           settings (SecureStore/AsyncStorage), current place, draft, picker callbacks
  src/components/      Scanner, LookupSheet, IdentifySheet, ParamForm, PrintSheet, LabelPreview, …
  src/hooks/           usePrint (POST /api/print + share fallback), scan routing, pickers
  metro.config.js      monorepo resolution (watch root, hoisted node_modules, .js→.ts shim)
  app.json · eas.json
```

Scripts (run inside `apps/mobile`): `pnpm start`, `pnpm typecheck`, `pnpm test` (vitest), `pnpm doctor`
(`expo-doctor`), `pnpm export:ios` (Metro bundle smoke test).

## Run on a device during development

The app needs the server. Point it at your LAN server (dev server runs on port 4949):

1. `cd apps/mobile && pnpm start` (Metro). Scan the QR with the camera.
2. **Expo Go** works for everything except the camera torch on some devices; prefer a **development build**:
   `eas build --platform ios --profile development` once, install it from the EAS link, then `pnpm start` and open the
   app — it connects to Metro.
3. A fresh install opens on "Connect to your server" (`components/Setup.tsx`): enter `http://192.168.x.y:4949` and
   *Connect* (hits `GET /api/health`); the app proper appears once a server has answered. No address is built in.
   The address is kept in the iOS keychain and can be changed in Settings → Server. Leave "Access key" empty unless
   the proxy in front of the server asks for an `X-Inventory-Key` header (`docs/reverse-proxy.md`).
4. Dark mode follows the system.

## Go-live with EAS

```bash
npm i -g eas-cli
eas login
cd apps/mobile
cp identity.env.example identity.env   # then fill it in: bundle id, Expo owner, EAS project id, Apple ids
                                       # (the same OTENVI_* values must exist as EAS environment variables)

node scripts/eas.cjs build --platform ios --profile production   # autoIncrement build number, App Store distribution
node scripts/eas.cjs submit --platform ios --latest              # uploads to App Store Connect → TestFlight
# or, in one step from the repo root (skips the build when the app code has not changed since the last one):
#   scripts/testflight.sh            (--push-only | --build-only | --force-build | --dry-run)
```

Then in App Store Connect → TestFlight → Internal Testing: add testers; the build is available within minutes of
processing. `preview` profile (`eas build -p ios --profile preview`) gives an ad-hoc internal build installable from
the EAS link without TestFlight (device UDIDs must be registered: `eas device:create`).

**OTA JS updates** (no store review) for changes that do not touch native modules/app.json:

```bash
eas update --channel production --environment production --message "fix: …"
```

Each build profile maps to a channel of the same name (`development`, `preview`, `production`) in `eas.json`.
`runtimeVersion` uses the `appVersion` policy, so bump `expo.version` in `app.json` whenever native dependencies or `app.json` itself change
and make a new build; updates only reach builds with the same runtime version. The Settings screen shows version,
channel and update id and has a "Check for update" button.

Credentials: EAS manages the distribution certificate and provisioning profile (choose "yes" when prompted the first
time). App Store Connect API key for `eas submit` is created interactively on first run and stored by EAS.

## Universal links (`https://<your host>/q/<code>`)

- `OTENVI_LINK_HOST` in `identity.env` becomes `ios.associatedDomains: ["applinks:<host>"]` and the Android intent
  filter for `/q` (`app.config.ts`). A build can only claim a host its publisher controls, so the links on labels
  printed by somebody else's server open that server's web page in the browser; scanned inside the app they open
  the app's page whatever the host is.
- The server at that host must serve `GET /.well-known/apple-app-site-association`: set `APPLE_TEAM_ID` and
  `IOS_BUNDLE_ID` in its `.env` (without both the route answers 404). The file declares
  `appID: "<TEAM_ID>.<bundle id>"` and the `/q/*` path. Apple's CDN fetches it when the app is installed;
  without the Team ID the iPhone camera opens the web page instead of the app.
- Route: both `inventory://q/<code>` and the https link land on `app/q/[code].tsx`, which calls
  `GET /api/resolve/:code` and replaces itself with the item or container screen. `…/q/<code>?place=1` sets the
  code's container as the current Add place instead.
- Test on device: `npx uri-scheme open "inventory://q/1GD4Z" --ios`, and from Notes tap a real
  `https://<your host>/q/…` link.

## Printing from the phone

Print buttons call `POST /api/print` with `printer_id` chosen from Settings (per-label-size mapping → default printer
→ server default). A 409 `media_mismatch` shows a non-blocking "Print anyway" (sends `confirm_mismatch: true`). The
Print sheet also has **Share PNG / Share ZPL**: the label file is downloaded and handed to the iOS share sheet, where
*Print* (AirPrint) is available as a fallback when the server cannot reach the Zebra.

## What the pages show

- **Container page** (`app/container/[id]/index.tsx`): search box, name (with the container's own photo as a small
  picture beside it), one row of two buttons, then the contents. The buttons are "Add item" and "Items from photo"
  in a box; "Add container" and "Add item" in a place (room, building) and in anything that so far only holds
  containers. The other actions (the third way of adding, print label, the photo, edit, move, delete) are the list
  "This box" at the bottom; tapping the label preview prints too. A part with nothing to show is left out.
- **Rows.** An item's row has a tile in front only in a list where at least one item has a picture
  (`anyItemPhoto` in `src/lib/format.ts`). A container's row ends with the number of items in it and in everything
  inside it, in place of the chevron (`subtree_item_count`: in the tree, and for each child in
  `GET /api/containers/:id`; search results look it up in the tree, `src/hooks/useSubtreeCounts.ts`).
- **Item page**: "Where is it" is one row, the container the item is in with the path above it underneath; "Photos"
  is only a heading with "Add" until there is a photo.
- **Header**: the back arrow is labelled with the parent's name (`src/lib/up.ts`); the title is the kind of thing.
- **Settings**, in this order: Printing, AI & camera, Photos, Offline, Server, API keys, App. Server is one row
  (the address in use and whether the app is connected); tapping it shows the form. It starts open when the app
  is not connected or has no address. API keys lists only the keys that are set.

## Updates and the two server addresses

- A JS-only change ships with `eas update --channel production --environment production` from `apps/mobile`. The app
  fetches it when it is started and each time it comes back to the front, then offers "Update ready: Restart"
  (`src/hooks/useAppUpdate.ts`). Settings → App → Version ends in the first 8 characters of the running update's id.
- Settings → Server (tap the row to open the form) has a home address and a Tailscale address. The app uses whichever answers
  (`src/lib/server-address.ts`, `src/api/client.ts`); how to publish the server on a tailnet is in `docs/self-hosting.md`.

## Not connected: the phone's own copy

- The phone keeps a copy of the whole catalogue (`GET /api/offline`, `src/store/offline.ts`): every item and
  container, so Find, Places, a container's page, an item's page and a scanned label work when the server cannot
  be reached. The copy is fetched at start, each time the app comes to the front, two seconds after the app
  changed something, and every ten minutes while it is open; the server only sends it again when something
  changed. It is stored on the phone (AsyncStorage `inventory.offline.copy.v1`) and read back at start.
- The answers come from `packages/shared/src/offline.ts`, in the shape of the server's, and search there follows
  the server's search step by step (`apps/server/src/__tests__/offline.test.ts` compares the two). Not in the
  copy: suppliers, a category's fields, photos and label previews. Those show as last loaded, or not at all.
- The app is "not connected" from the first request that gets no answer (a transport failure, the proxy's 401, or
  the proxy's 502/503 while the server restarts). From then on the reads above are answered from the copy at once,
  and `src/store/reconnect.ts` asks for the server again after 5, 10, 20, 40, 80, 160 s and then every 5 minutes
  (`src/lib/reconnect.ts`). Not on Wi-Fi, the checks stop about five minutes after the connection was lost. They
  start over when the app comes back to the front, when the phone changes network and on "Try again" (the line
  under the search box, pulling a list down, Settings → Offline). Once the server answers, everything is loaded
  from it again and the app says "Connected again".
- Changes are not kept for later: a save, move, delete or print while not connected fails and says so.
- Telling Wi-Fi from a mobile connection needs `expo-network`, which is in `package.json` but only in builds made
  after 2026-11-22. An older build cannot tell and treats every connection as a mobile one. The module is looked
  up by name (`src/lib/network-type.ts`); importing `expo-network` would stop an older build at start-up.

## Photos kept with a container

Every container's page has a section "Photos" below its items, also when there are none yet: the six newest as thumbnails (a tap opens the photo), and "See all" for the full gallery. The photos are, newest first: every photo used for "Items from photo", every photo added there with "Add photo" only to be kept (not read by the AI, no cost), and the container's own photo (the one at the top of its page, marked "main photo"). A new main photo replaces the earlier one at the top only; the earlier one stays among the photos. "Remove from the top" does the same. A photo is deleted only in the gallery or on its own page. A photo that was only kept can be read later ("Read with AI").


Every photo sent to "Items from photo" is stored on the server with its container before the AI reads it (2400 px on the longest side, in `<data>/photos`), and each item made from it remembers which photo it came from. A photo whose reading failed is kept too.

- **Taking them.** "Items from photo" → "Take photos" opens a camera that stays open (`components/PhotoBurst.tsx`): each picture is sent the moment it is taken and read while the next is taken, up to four at the same time (`hooks/useItemsFromPhoto.ts`); the line above the shutter counts photos taken, being read, and items added. "Done" shows the list, which fills in as the rest come back. "Choose from library (several)" reads the chosen ones side by side the same way. The server never creates the same name twice in a container, and treats names that differ only in case, spacing or punctuation as the same.
- **Close up.** That camera uses the phone's combined back camera where there is one (`lib/close-up-lens.ts`), so iOS goes to the macro lens by itself when the phone is held a few centimetres from a label. A phone without such a camera uses the plain one as before. The build changes one place in `expo-camera` for this (`scripts/eas-post-install.cjs`) and compiles that library from source; when `expo-camera` is upgraded and the hook stops the build, the lines it looks for have to be found again. The Add tab's camera is the plain one.
- **Where they are.** The section "Photos" on a container's page shows them; "See all" opens the gallery for that container. Settings → "Photos of containers" opens the gallery of all of them, grouped by container. An item made from a photo has a row "Photo it was added from".
- **The gallery** (`app/photos/index.tsx`): three photos to a row, under each the day and what came of it ("22 Nov · 12 items", "not read"). "Select" or a long press puts tick marks on the photos; the bar at the bottom then deletes everything ticked or has it read again.
- **One photo** (`app/photos/[id].tsx`): the photo on top (pinch to zoom), then "Delete photo" and "Read again", then the list of what was added from it. A tap on a row opens the item; back returns to the same photo. The two arrows go to the photo before and after.
- **Deleting a photo never deletes items.** The question before it says how many items stay.
- **Read again** asks how. "Add what is missing": everything recorded stays and only things not yet listed are added. "Read afresh" (offered only when the photo still has items in its container): the list is made to match what the AI sees now, so an item from this photo whose name does not come back is deleted; one whose name comes back is left exactly as it is; items added by hand or moved elsewhere are never touched. The server changes nothing until the AI has answered.
- Reading uses the provider chosen in Settings → AI & camera, costs the same as a new photo, and takes up to a minute per photo. Several ticked photos are read one after the other; "Stop" ends the run after the photo being read.
- The backup holds the photos as well: `<backup dir>/files/photos` is kept equal to `<data>/photos` (new and changed files copied, deleted ones removed) with every backup and every 10 minutes in between. See `apps/server/src/services/backup.ts`.

## Troubleshooting

- `expo-doctor` reports duplicate `react`: comes from `apps/web` resolving `react-dom@19.3.1` while Expo needs
  `react@19.3.0`; harmless for the mobile bundle (Metro resolves the root copy) but pin web's react to `19.3.0` to
  silence it.
- "Unable to resolve module ./types.js": the Metro shim in `metro.config.js` must be present — the shared package
  imports `.ts` files with `.js` specifiers.
- Camera blank in Expo Go on iOS 17+: grant the permission in iOS Settings → Expo Go; or use a dev build.
