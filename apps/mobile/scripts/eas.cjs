#!/usr/bin/env node
/**
 * Runs `eas` with the publisher's store identity filled into eas.json for the length of the command.
 *
 *   node scripts/eas.cjs build --platform ios --profile production --auto-submit --non-interactive --no-wait
 *   node scripts/eas.cjs submit --platform ios --latest --non-interactive
 *
 * eas.json cannot read the App Store Connect app id and the Apple team id from the environment, and
 * they are not written in the repository. This script takes them from `identity.env` (or the
 * environment), writes them into eas.json, runs the command and puts eas.json back as it was.
 * `eas update` needs neither value and can be run directly.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = path.resolve(__dirname, '..');
const easJson = path.join(dir, 'eas.json');

function identity() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(dir, 'identity.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trimStart().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch {
    /* no file: the environment only */
  }
  return (name) => (process.env[name] ?? out[name] ?? '').trim();
}

const get = identity();
const teamId = get('OTENVI_APPLE_TEAM_ID');
const ascAppId = get('OTENVI_ASC_APP_ID');
const original = fs.readFileSync(easJson, 'utf8');
let status = 1;
try {
  if (teamId || ascAppId) {
    const json = JSON.parse(original);
    json.submit ??= {};
    json.submit.production ??= {};
    json.submit.production.ios = { ...(json.submit.production.ios ?? {}), ...(teamId ? { appleTeamId: teamId } : {}), ...(ascAppId ? { ascAppId } : {}) };
    fs.writeFileSync(easJson, JSON.stringify(json, null, 2) + '\n');
  } else {
    console.error('[eas.cjs] no OTENVI_APPLE_TEAM_ID / OTENVI_ASC_APP_ID found: running eas with eas.json as it is');
  }
  // EAS_BIN lets one command use another eas-cli, e.g. EAS_BIN="npx --yes eas-cli@latest"
  const [bin, ...pre] = (process.env.EAS_BIN || 'eas').split(/\s+/);
  const r = spawnSync(bin, [...pre, ...process.argv.slice(2)], { cwd: dir, stdio: 'inherit' });
  status = r.status ?? 1;
} finally {
  fs.writeFileSync(easJson, original);
}
process.exit(status);
