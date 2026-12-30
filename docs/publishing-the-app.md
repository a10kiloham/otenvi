# Publishing a build of the iOS app

Most people only run the server and install the published app. This page is for whoever publishes a build:
what identifies the publisher, where it is kept, and what the App Store asks for.

## Identity is not in the repository

Nothing that names a publisher is tracked: no bundle id, domain, Expo account, Apple team or contact address.
`scripts/check-personal.sh` refuses such things at commit and push (enable the hooks once with
`git config core.hooksPath .githooks`; your own list of words to refuse goes in the untracked
`private/personal-patterns.txt`).

The values live in two places that must agree:

1. `apps/mobile/identity.env` on the machine that starts builds and updates (untracked; copy
   `identity.env.example`).
2. The EAS project's environment variables (`eas env:create --environment production --name OTENVI_BUNDLE_ID
   --value … --visibility plaintext`, and the same for `preview` and `development`), because EAS builds from a
   copy of the repository that does not contain `identity.env`.

| Variable | Used by | For |
| --- | --- | --- |
| `OTENVI_BUNDLE_ID` | `app.config.ts` | iOS bundle id and Android package |
| `OTENVI_LINK_HOST` | `app.config.ts` | host whose `https://<host>/q/<code>` links open the app |
| `OTENVI_EXPO_OWNER`, `OTENVI_EXPO_SLUG`, `OTENVI_EAS_PROJECT_ID` | `app.config.ts` | the EAS project (builds, over-the-air updates) |
| `OTENVI_SITE_URL` | `app.config.ts`, `store.config.js` | the publisher's pages: `/about`, `/support`, `/privacy`, `/terms` |
| `OTENVI_APPLE_TEAM_ID`, `OTENVI_ASC_APP_ID` | `scripts/eas.cjs` | App Store Connect submission (only needed locally) |
| `OTENVI_PUBLISHER`, `OTENVI_CONTACT_EMAIL`, `OTENVI_REPO_URL`, `OTENVI_APP_STORE_URL`, `OTENVI_GOVERNING_LAW` | `site/build.mjs` | the public pages |
| `OTENVI_COPYRIGHT`, `OTENVI_REVIEW_*` | `store.config.js` | the store listing and the reviewer's contact and demonstration server |

Check what a build would get with `npx expo config --type public` in `apps/mobile`.

## Build, submit, update

```bash
cd apps/mobile
node scripts/eas.cjs build --platform ios --profile production --auto-submit --non-interactive --no-wait
eas update --channel production --environment production --message "…"     # JavaScript-only changes
```

`scripts/eas.cjs` writes the Apple team id and the App Store Connect app id into `eas.json` while the command
runs and removes them again. `runtimeVersion` follows the app version: raise `expo.version` in `app.json` for
every build that changes native code or `app.json`, and updates then reach only builds of that version.

## The public pages

Apple requires a privacy policy at a public address, linked from the store listing and from inside the app,
and a support address. `site/` holds four pages (about, support, privacy, terms) as templates.

On a web server that runs Caddy, one command publishes them at a domain of their own:

```sh
git clone <this repository> otenvi && cd otenvi
./site/serve.sh
```

The first run asks for the domain, the contact address and the publisher's name and keeps the answers in
`site/site.env`, which git ignores (`site/site.env.example` lists every setting; copying a filled-in `site.env`
onto the machine skips the questions). It then builds the pages (with Node, or a Node container when Node is
not installed), writes them to `/srv/otenvi-site/public`, writes a Caddy site block beside them, adds one
`import` line to your Caddyfile after asking (a backup is kept, and the file is put back if Caddy rejects the
result), reloads Caddy and asks the live site for `/privacy`. Caddy on the machine and Caddy in a container
are both handled. Point the DNS records for the domain and `www` at the machine first, or the certificate
cannot be issued. Run the same command again whenever the pages change.

To serve the pages under an existing site instead, build them with `node site/build.mjs --out <folder>` and
serve `/about`, `/support`, `/privacy`, `/terms` and `/site/*` from that folder:

```caddyfile
@pages path /about /support /privacy /terms /site/*
handle @pages {
	root * /srv/otenvi-site
	try_files {path}.html {path}
	file_server
}
```

Either way, set `OTENVI_SITE_URL` in `identity.env` to the address the pages are at.

The pages must be reachable by anyone, from any country, without a sign-in. Read the privacy policy before
publishing it: it describes this app as built from this repository (the catalogue stays on the user's server
and phone; the only third party the app contacts is Expo's update service). If you change what the app sends,
change the policy.

## The store listing

- Text: `apps/mobile/store.config.json` (title, subtitle, description, keywords, categories, review notes).
  `node scripts/eas.cjs metadata:push --non-interactive` sends it to the App Store version that matches
  `expo.version`, with the page addresses and the review contact added by `store.config.js`. The review notes are
  sent only when all four contact fields are in `identity.env`; otherwise print them with
  `node store.config.js --print-review-notes` and paste them into App Store Connect.
- Screenshots: `apps/mobile/store/screenshots/en-US/` (1290 × 2796, the 6.9-inch iPhone size, which App Store
  Connect scales for the smaller sizes). They are made from the sample catalogue (`docs/screenshots/README.md`
  says how). Upload them in App Store Connect.
- App privacy answers in App Store Connect ("Data collection"), which follow from the app using Expo's update
  service and nothing else:
  - Data collected: **Identifiers → Device ID** (purposes: App Functionality, Analytics) and
    **Diagnostics → Crash Data** (purpose: App Functionality).
  - Linked to the user: no. Used for tracking: no.
  The same is declared in the app's privacy manifest (`app.json` → `ios.privacyManifests`).
- Age rating: answer the questionnaire in App Store Connect by hand (nothing applies: 4+). EAS Metadata cannot
  send it at present, because Apple's form has a question its schema does not know. Export compliance: the app uses only the operating system's standard
  encryption (`ITSAppUsesNonExemptEncryption` is false).

## A server for Apple's reviewer

The reviewer cannot set up a server, so the review notes must give one. `docker-compose.demo.yml` runs a
second server filled with the sample catalogue on a network with no way out: it cannot reach your LAN, your
printers or the internet, so nothing done through it can touch anything else. Put it behind your reverse proxy
with an access key, give the address and key in `identity.env` (`OTENVI_REVIEW_SERVER`, `OTENVI_REVIEW_KEY`),
and they are added to the review notes. `docs/reverse-proxy.md` shows the key rule. Reset it whenever you
like with `docker compose -f docker-compose.demo.yml down -v && docker compose -f docker-compose.demo.yml up -d`.

## Label links

Scanning a label with the iPhone camera opens the app only for labels whose link host is the build's
`OTENVI_LINK_HOST`, and only if the server at that host serves the association file: set `APPLE_TEAM_ID` and
`IOS_BUNDLE_ID` in that server's `.env`. Everybody else's labels open their server's web page in the browser,
and open the app when scanned from inside it.
