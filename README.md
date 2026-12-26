# Otenvi

**Know what you have, and which box it is in.** Otenvi is a catalogue for a workshop, a garage or a whole
house: parts, tools and consumables, and the shelves, boxes and bags they live in. It runs on a server of your
own. An iPhone app and a web app find things in seconds, add them from a photo, and print labels for every box.

<p align="center">
  <img src="docs/screenshots/app-02-places.png" width="23%" alt="Places: the rooms and containers of a house, with counts">
  <img src="docs/screenshots/app-06-find.png" width="23%" alt="Find: search results with the box each part is in">
  <img src="docs/screenshots/app-04-box.png" width="23%" alt="A box and the parts in it">
  <img src="docs/screenshots/app-05-item.png" width="23%" alt="An item: quantity, place, photo and parameters">
</p>

- **Your server, your data.** One Docker container and one folder. No account, no cloud, no subscription.
- **Search that understands parts.** `10k 0603`, `M3x10 socket cap`, `schottky 40V 1A`, a barcode, a label code.
- **Building → room → shelf → box → bag.** Every container has a short code and shows what is inside.
- **Add by photo.** Photograph a part, or a tray of them, and an AI model of your choice names and files them.
  Or scan a barcode, or just type a name.
- **Labels.** Dense, readable ZPL labels for Zebra printers, with a QR code that opens the container.
- **Works offline.** The phone keeps its own copy of the catalogue for when the server is out of reach.
- **Flexible.** Categories only suggest fields; any item can carry any detail, and nothing is required but a name.

## On the phone

<table>
<tr><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-02-places.png" alt="Places"><br><sub><b>Places.</b> Your storage as a tree, with a count on every row.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-03-room.png" alt="A room"><br><sub><b>A room.</b> Its shelves and cabinets, and what they hold.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-04-box.png" alt="A box"><br><sub><b>A box.</b> The parts in it, with photos where there are any.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-05-item.png" alt="An item"><br><sub><b>An item.</b> Quantity, where it is, photos, parameters.</sub></td></tr>
<tr><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-06-find.png" alt="Find"><br><sub><b>Find.</b> Items first, then containers, each with its place.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-07-add-category.png" alt="Categories"><br><sub><b>Add.</b> Pick a category, or skip it and just type a name.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-08-add-form.png" alt="Parameters"><br><sub><b>Suggested details.</b> Tap the usual values; none are required.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-09-add-typed.png" alt="Typed name"><br><sub><b>Or type.</b> One line is a complete item.</sub></td></tr>
<tr><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-10-from-photos.png" alt="Items from a photo"><br><sub><b>From photos.</b> A tray of parts, named and filed by the AI model you chose.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-11-photos.png" alt="Photo gallery"><br><sub><b>Photos.</b> Every photo a container was filled from is kept.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-12-print.png" alt="Print sheet"><br><sub><b>Print.</b> Choose a size and the number of copies.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-13-label.png" alt="Label on a shelf page"><br><sub><b>Labels.</b> Each container shows the label it would print.</sub></td></tr>
<tr><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-14-select.png" alt="Selecting several"><br><sub><b>Select.</b> Tick several things, then move or delete them together.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-15-new-container.png" alt="New container"><br><sub><b>New container.</b> Building, room, shelf, box, bag and more.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-16-item-low-stock.png" alt="Low stock"><br><sub><b>Stock.</b> A minimum quantity marks what is running low.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-17-settings.png" alt="Settings"><br><sub><b>Settings.</b> Printers, AI provider, offline copy, server.</sub></td></tr>
<tr><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-18-places-dark.png" alt="Places, dark"><br><sub><b>Dark.</b> Follows the phone.</sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-19-box-dark.png" alt="A box, dark"><br><sub></sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-20-item-dark.png" alt="An item, dark"><br><sub></sub></td><td align="center" valign="top" width="25%"><img src="docs/screenshots/app-01-connect.png" alt="Connect to your server"><br><sub><b>First start.</b> Type your server's address. No account.</sub></td></tr>
</table>

The screens show the sample catalogue that comes with the server (see below).

## In the browser

The same catalogue from any browser on your network, with more room: tables, bulk label printing, import, the category editor and all settings.

<p><img src="docs/screenshots/web-02-search-10k-0603.png" alt="Search results"><br><sub><b>Search.</b> "10k 0603" is read as a resistance and a package; chips refine; every row shows the place.</sub></p>

<p><img src="docs/screenshots/web-01-start.png" alt="Start page"><br><sub><b>Start.</b> What was added last, and where the items are.</sub></p>

<p><img src="docs/screenshots/web-04-container.png" alt="A shelf"><br><sub><b>A container.</b> What is inside, as a table with a bar for each share, and the label it prints.</sub></p>

<p><img src="docs/screenshots/web-05-item.png" alt="An item"><br><sub><b>An item.</b> Reads as a record first; every field can be changed in place.</sub></p>

<p><img src="docs/screenshots/web-07-labels.png" alt="Labels page"><br><sub><b>Labels.</b> Tick containers and print them together, each at its own size or all at one.</sub></p>

<p><img src="docs/screenshots/web-11-start-dark.png" alt="Start page, dark"><br><sub><b>Dark.</b></sub></p>

<table>
<tr><td align="center" valign="top" width="33%"><img src="docs/screenshots/web-13-phone-start.png" alt="Web app on a phone: start"><br><sub>The web app at phone width.</sub></td><td align="center" valign="top" width="33%"><img src="docs/screenshots/web-14-phone-search.png" alt="Web app on a phone: search"><br><sub>Search results on a phone.</sub></td><td align="center" valign="top" width="33%"><img src="docs/screenshots/web-15-phone-container-menu.png" alt="Web app on a phone: container"><br><sub>A container, with the menu open.</sub></td></tr>
</table>

## Labels

Labels go on containers. They are drawn as native ZPL for 300 dpi printers, sized to the roll that is loaded, and say what is inside in as few words as fit.

<table>
<tr><td align="center" valign="top" width="34%"><img src="docs/label-samples/containers/container-4x6-groupcrate.png" alt="4x6 label for a crate"><br><sub>4 × 6 in, a crate with grouped contents</sub></td><td align="center" valign="top" width="33%"><img src="docs/label-samples/containers/container-3x3-hintbox.png" alt="3x3 label for a box"><br><sub>3 × 3 in, a box</sub></td><td align="center" valign="top" width="33%"><img src="docs/label-samples/containers/container-4x6-room.png" alt="4x6 label for a room"><br><sub>4 × 6 in, a room and the containers in it</sub></td></tr>
</table>

More samples, with their ZPL, are in [docs/label-samples/containers](docs/label-samples/containers).

## Run the server

You need a machine that stays on (a NAS, a mini PC, a Raspberry Pi 4 or 5) with Docker and Compose 2.24 or newer.

```bash
git clone <this repository's address> otenvi
cd otenvi
docker compose up -d --build        # the first build takes a few minutes
```

Open `http://<the machine's address>:4949`. That is all: no configuration is needed to start.

Then, in the web app:

1. **Settings → General → Public URL**: the address your phone uses to reach the server, e.g.
   `http://192.168.1.20:4949`. It is printed into each label's QR code.
2. **Settings → Printers**: add your label printers (optional).
3. **Settings → API keys**: an Anthropic, Google or OpenRouter key for adding by photo; Digi-Key, Mouser or
   Nexar keys for part lookup (all optional; keys are stored encrypted and never leave the server).
4. Create a building, rooms and containers, and start adding.

To look around first, fill an empty server with a sample workshop:

```bash
docker compose exec otenvi node dist/scripts/seed-demo.js
```

Everything the server keeps is in `./data`; it backs itself up daily into `./data/backups`.
Update with `git pull && docker compose up -d --build`.

**The server has no sign-in of its own.** Keep it on your home network, or reach it through a VPN or a
reverse proxy that asks for a key: see [docs/self-hosting.md](docs/self-hosting.md) and
[docs/reverse-proxy.md](docs/reverse-proxy.md). Do not forward its port to the internet as it is.

## Connect the iPhone app

Install Otenvi from the App Store, type the server's address on the first page and press Connect.

The app talks only to your server. The one exception is the app's own update check with Expo's update service,
which carries no catalogue data.

## Documentation

| | |
| --- | --- |
| [docs/self-hosting.md](docs/self-hosting.md) | running the server: settings, backups, access from outside, printers |
| [docs/reverse-proxy.md](docs/reverse-proxy.md) | protecting a server that can be reached from the internet |
| [docs/labels.md](docs/labels.md) | the label designs and how to add one |
| [docs/adding-a-category.md](docs/adding-a-category.md) | categories and their suggested fields |
| [docs/suppliers.md](docs/suppliers.md) | part lookup at Digi-Key, Mouser, LCSC, RS and Octopart |
| [docs/API.md](docs/API.md) | the HTTP API |
| [docs/web.md](docs/web.md), [docs/mobile.md](docs/mobile.md) | how the web app and the iOS app are built |
| [docs/publishing-the-app.md](docs/publishing-the-app.md) | publishing your own build of the iOS app |
| [PLAN.md](PLAN.md), [DECISIONS.md](DECISIONS.md) | the original design and the decisions made since |

## Development

```bash
pnpm install
pnpm dev            # server on :4949 with reload, web app on :5173
pnpm seed:demo      # the sample workshop
pnpm test           # shared packages and server
pnpm typecheck
```

- `apps/server`: Node 22, Fastify 5, SQLite (better-sqlite3)
- `apps/web`: Vite, React
- `apps/mobile`: Expo (React Native), expo-router
- `packages/shared`: types, units, the query parser, the category list, barcode parsing
- `packages/zpl`: the label engine

Before your first commit run `git config core.hooksPath .githooks`: the hooks keep personal details (domains,
addresses, account ids) out of the repository.

## Licence

Otenvi is free software under the [GNU Affero General Public License, version 3](LICENSE): you may run, study,
change and share it, and if you share a changed version, or let others use one over a network, you must offer them
its source under the same licence. It comes with no warranty.

The photos in the sample catalogue are public-domain and CC0 pictures from Wikimedia Commons
([credits](apps/server/demo/CREDITS.md)). Icons are [Ionicons](https://ionic.io/ionicons) (MIT).
