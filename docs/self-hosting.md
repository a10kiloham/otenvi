# Running your own Otenvi server

The server is one Docker container. It holds the catalogue (a SQLite database), the photos, the web app and
the label engine, and it talks to your label printers over the network. The iOS app and any browser connect
to it. Nothing is stored anywhere else and there is no account to create.

## What you need

- A machine that stays on: a NAS, a mini PC, a Raspberry Pi 4 or 5, a home server. x86-64 and arm64 both work.
- Docker with Compose 2.24 or newer (`docker compose version`).
- About 1 GB of disk for the image, plus your photos.
- Optional: one or more Zebra (ZPL) label printers on the network. The labels were designed on a ZD621t at 300 dpi.

## Start it

```bash
git clone <this repository's address> otenvi
cd otenvi
docker compose up -d --build        # the first build takes a few minutes
docker compose logs -f otenvi       # ready when it prints "Otenvi ready"
```

Open `http://<the machine's address>:4949` in a browser. That is the web app, and the same address is what
you type into the iOS app.

No configuration is required to start. Settings you may want are in `.env.example`: copy it to `.env`,
uncomment a line, and run `docker compose up -d` again.

If the log says the data directory is not writable, the account that owns `./data` on your machine is not
user 1000. Either `sudo chown -R 1000:1000 data`, or set `OTENVI_UID` and `OTENVI_GID` in `.env`.

## First things to set

1. **The public address.** Settings → General → Public URL (or `PUBLIC_URL` in `.env`). This is the address
   printed into each label's QR code, so set it to what your phone uses to reach the server, for example
   `http://192.168.1.20:4949`, before you print labels. If it changes later, old labels still work when they
   are scanned inside the app, because the app only reads the code at the end of the link.
2. **Printers.** Settings → Printers → add each printer by its address (port 9100) and say which label size
   is loaded in it. "Test" sends one test label. Without a printer everything else still works, and labels
   can be exported as ZPL or seen as previews.
3. **Your places.** Create a building, then rooms, then shelves, boxes and bags inside them. Each container
   gets a short code (`WS-B003`) and can have a label; items go into containers.
4. **Optional keys.** Settings → API keys: an Anthropic, Google or OpenRouter key turns on "identify from a
   photo" and "items from photos"; Digi-Key, Mouser and Nexar keys turn on part lookup. Keys are stored
   encrypted on the server and are never sent to the app or the browser; you pay the provider directly for
   what you use.

## Try it with sample data

To look around before entering anything of your own, fill an **empty** server with a sample workshop
(a house with a few rooms, shelves and boxes, and a few hundred parts):

```bash
docker compose exec otenvi node dist/scripts/seed-demo.js
```

It refuses to run when the catalogue already has items. To go back to empty: `docker compose down`, delete
the `data` folder's contents, `docker compose up -d`.

## Connect the iOS app

Install Otenvi from the App Store. On first start it asks for the server address: type the same address you
use in the browser (`192.168.1.20:4949`, or a name such as `nas.local:4949`) and press Connect. Leave
"Access key" empty unless a reverse proxy in front of your server asks for one (see below).

The phone keeps its own copy of the catalogue, so searching and "where is it" work when the server cannot be
reached. Adding, moving and printing need the server.

## Using it away from home

The server has **no sign-in of its own**: whoever can reach its port can read and change everything. Keep it
on your home network, or choose one of these. `docs/reverse-proxy.md` has the details and a Caddy example.

- **A VPN** such as Tailscale or WireGuard. The server stays closed to the internet. With Tailscale:

  ```bash
  # in .env: OTENVI_BIND=127.0.0.1, then on the server machine:
  sudo tailscale serve --bg --https=4949 http://127.0.0.1:4949
  tailscale serve status        # shows https://<machine>.<tailnet>.ts.net:4949
  ```

  In the app, Settings → Server has a second field for that address. The app uses whichever of the two
  addresses answers and changes over by itself.
- **A reverse proxy that asks for a key.** The app can send a fixed header (`X-Inventory-Key`) with every
  request; the proxy lets requests with the right key through and asks everybody else to sign in. HTTPS only.

Do not forward the server's port from your router to the internet as it is.

## Updating

```bash
cd otenvi
git pull
docker compose up -d --build
```

The database is migrated on start.

## Your data and backups

Everything is in `./data`:

| Path | What |
| --- | --- |
| `inventory.db` (+ `-wal`, `-shm`) | the catalogue |
| `photos/`, `images/` | photos of items and containers, images fetched for parts |
| `thumbs/`, `imgcache/`, `previews/`, `tmp/`, `identify/` | derived files, safe to lose |
| `backups/` | the server's own backups |
| `.secret` | the key that protects saved API keys, when `INVENTORY_SECRET` is not set in `.env` |

The server backs itself up once a day (Settings → General): a consistent snapshot of the database, gzipped,
into `backups/`, and a mirror of the photo folders into `backups/files/`. It keeps every backup of the last
7 days, then one a week for 5 weeks, then one a month for a year. To put the backups on another disk, mount
that disk into the container and set `BACKUP_DIR`:

```yaml
# docker-compose.yml, under services.otenvi.volumes
      - /mnt/other-disk/otenvi-backups:/backups
# .env
BACKUP_DIR=/backups
```

A backup inside `./data` does not protect against losing the disk. Copy `./data` (or the backup folder)
somewhere else with whatever you already use for backups.

To restore: `docker compose down`, put a snapshot back with
`gunzip -c data/backups/inventory-<date>.db.gz > data/inventory.db`, delete `data/inventory.db-wal` and
`data/inventory.db-shm` if they exist, copy `backups/files/photos` and `backups/files/images` back over
`data/photos` and `data/images` if those were lost, then `docker compose up -d`. If you set
`INVENTORY_SECRET` yourself, keep a copy of it: without it the saved API keys cannot be read and have to be
entered again (nothing else is affected).

## Printers and labels

The container opens a TCP connection to each printer on port 9100 and sends ZPL. Any printer that speaks ZPL
at 203 or 300 dpi should work; label sizes are set in Settings → Labels. Labels go on containers (rooms,
shelves, boxes, bags). Item labels exist and are off unless you turn them on.

If "Test" fails with "no route to host", the container cannot reach the printer's network: check that the
machine itself can (`nc -vz <printer address> 9100`).

## Settings in `.env`

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | `http://localhost:4949` | address in label QR codes (Settings → General overrides it) |
| `OTENVI_PORT` | `4949` | port on the host |
| `OTENVI_BIND` | `0.0.0.0` | interface on the host; `127.0.0.1` when only a proxy on the same machine should reach it |
| `OTENVI_UID`, `OTENVI_GID` | `1000` | user the server runs as; must own `./data` |
| `INVENTORY_SECRET` | made on first start | protects saved API keys; `scripts/gen-env.sh` writes one into `.env` |
| `BACKUP_DIR` | `/data/backups` | where backups go (a path inside the container) |
| `LOG_LEVEL` | `info` | `debug` for more |
| `ANTHROPIC_API_KEY`, `GOOGLE_AI_API_KEY`, `OPENROUTER_API_KEY`, `DIGIKEY_CLIENT_ID`, `DIGIKEY_CLIENT_SECRET`, `MOUSER_API_KEY`, `NEXAR_CLIENT_ID`, `NEXAR_CLIENT_SECRET` | none | keys given by environment (a value saved in Settings wins) |
| `APPLE_TEAM_ID`, `IOS_BUNDLE_ID` | none | only for the publisher of an iOS build: lets label links open that app |

## Without Docker

Node 22 or newer and pnpm 10:

```bash
pnpm install
pnpm build
DATA_DIR=./data NODE_ENV=production node apps/server/dist/main.js
```

`pnpm dev` runs the server with reload on port 4949 and the web app on 5173.

## What leaves your server

Only what you turn on, with one exception that is on from the start:

- **Label previews.** "Exact previews from labelary.com" (Settings → Labels) is on by default: to show a
  picture of a label, its ZPL, which contains the label's text, is sent to the Labelary web service. Switch
  it off and previews are drawn on your server instead (slightly less exact). Printing never uses it.
- **Identify from a photo.** The photo goes to the AI provider whose key you saved, when you ask for it.
- **Part lookup.** The part number or barcode goes to the suppliers you enabled, when you look a part up.

Nothing is sent to the authors of Otenvi. The server has no telemetry.
