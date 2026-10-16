/**
 * EAS Build hook (runs on the builder before `pnpm install` at the workspace root).
 *
 * The iOS app lives in a pnpm workspace with the server, whose native modules (sharp,
 * better-sqlite3) have no business being compiled on the Mac builder — sharp fails there.
 * Skipping lifecycle scripts for the whole install is safe for the app: Expo packages do not
 * rely on install scripts, and the workspace packages have none.
 */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..', '..', '..');
const npmrc = path.join(root, '.npmrc');
const cur = fs.existsSync(npmrc) ? fs.readFileSync(npmrc, 'utf8') : '';
if (!/^ignore-scripts=true/m.test(cur)) fs.writeFileSync(npmrc, cur.replace(/\s*$/, '\n') + 'ignore-scripts=true\n');
console.log(`[eas-pre-install] wrote ignore-scripts=true to ${npmrc} (skips sharp/better-sqlite3 native builds on the builder)`);
