# Screenshots

Every image here shows the sample catalogue (`pnpm seed:demo`, or
`docker compose exec otenvi node dist/scripts/seed-demo.js` on an empty server): a made-up house with a
workshop, a garage and a loft. Nothing in them comes from anybody's real catalogue, and none may: take new
captures from the sample data only.

- `web-*`: the web app in a desktop browser at 1440 × 900 (2× pixels), and at phone width.
- `app-*`: the iOS app's screens at iPhone size. They were rendered from the app's own code in a browser
  (the React Native web build) against a server with the sample data, with Inter standing in for the system
  font and the status bar drawn on, so small details of type and spacing differ from a real iPhone. The camera
  screens are not shown for that reason. `app-10-from-photos` shows the review list with an example answer in
  place of a real AI reply.
- The App Store set made from the same captures is in `apps/mobile/store/screenshots/`.

The photos in the sample catalogue are public-domain or CC0 pictures from Wikimedia Commons; their sources
are listed in `apps/server/demo/CREDITS.md`.
