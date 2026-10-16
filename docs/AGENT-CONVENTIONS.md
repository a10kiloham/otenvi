# Conventions for parallel work on this repo

- Monorepo: pnpm 10 workspace, Node 24 locally (Node 22 in Docker), TypeScript ESM everywhere. Shared packages are consumed
  from source (`main: src/index.ts`); the server is bundled with tsup, web with Vite.
- **Installing packages**: always wrap pnpm installs in a lock because several agents work concurrently:
  `flock /tmp/inventory-pnpm.lock pnpm --filter <pkg> add <dep>` (or `flock /tmp/inventory-pnpm.lock pnpm install`).
- **Do not run `git commit`**; the coordinator commits. Do not edit files outside your ownership list except:
  - append-only additions at the END of `packages/shared/src/types.ts` under a `/* ---------- <your area> ---------- */` header;
  - your own new files.
- Record decisions in `docs/decisions-<area>.md` (date — decision — rationale). They are merged into `DECISIONS.md` later.
- Server: Fastify 5 plugins (`apps/server/src/routes/*.ts`, see `_util.ts` for the `Plugin` type and `p()/q()` helpers),
  `Ctx` in `context.ts` (`db`, `config`, `secrets`, `log`), DB helpers `one/all/run` in `db/index.ts`, errors via
  `lib/errors.ts` (`HttpError`, `notFound`, `badRequest`, `conflict`), settings via `services/settings.ts` (`getSetting`,
  `getBool`, `setSetting`), zod 4 (`z.object({...}).loose()`), JSON columns parsed with `lib/json.ts`.
- A dev server with demo data is usually running at `http://localhost:4949` under `tsx watch` (it restarts when server
  files change; if it is down, start it with
  `cd apps/server && NODE_ENV=development setsid nohup pnpm exec tsx watch --clear-screen=false src/main.ts > /tmp/inventory-server.log 2>&1 < /dev/null &`).
  Demo data: `pnpm seed:demo`. Reset: `pnpm db:reset` (then restart the server).
- Tests: vitest (`pnpm --filter <pkg> test`). Typecheck: `pnpm --filter <pkg> typecheck`. Keep both green for your package.
- Label glyphs: ZPL font 0 under `^CI28` renders `Ω µ ×` fine (verified on Labelary) but NOT en dash, `▸`, `›`, `…` —
  use `-`, `>`, `·`, `...` (see `labelSafe()` / `asciiSafe()` in `packages/shared/src/units.ts`).
- Printers on the LAN: 192.168.1.51 (small labels, reachable, port 9100 open) and 192.168.1.50 (4x6, currently
  unreachable from this host). Never send test prints without being asked; the user will run the test sheet themselves.
