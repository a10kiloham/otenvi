#!/usr/bin/env node
/**
 * Builds the public pages about the app (about, support, privacy, terms) into a folder of static
 * files that any web server can serve.
 *
 *   node site/build.mjs [--out <dir>] [--base <path prefix>]
 *
 * The pages name the publisher of an iOS build, so the publisher's details are not written here.
 * They come from the environment (site/serve.sh passes site/site.env) or from apps/mobile/identity.env;
 * neither file is tracked:
 *
 *   OTENVI_PUBLISHER       who publishes the app, as it should read in "published by …"
 *   OTENVI_CONTACT_EMAIL   address for support and privacy questions (required)
 *   OTENVI_APP_STORE_URL   the app's App Store page (optional: the button appears when set)
 *   OTENVI_REPO_URL        where the server's code and guide are published (optional)
 *   OTENVI_GOVERNING_LAW   e.g. "England and Wales" (optional: adds a governing-law clause to the terms)
 *   OTENVI_TERMS_DATE, OTENVI_PRIVACY_DATE   effective dates, e.g. "1 January 2027" (default: today)
 *
 * Output: <out>/about.html, support.html, privacy.html, terms.html and <out>/site/* (stylesheet,
 * icon, screenshots). Serve `/about` as about.html and so on (Caddy: `try_files {path}.html`).
 */
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const out = path.resolve(arg('--out', path.join(here, 'dist')));
const base = arg('--base', '').replace(/\/+$/, '');

const file = {};
try {
  for (const line of fs.readFileSync(path.join(root, 'apps/mobile/identity.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trimStart().startsWith('#')) file[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* the environment only */ }
const get = (name) => (process.env[name] ?? file[name] ?? '').trim();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const contact = get('OTENVI_CONTACT_EMAIL');
if (!contact) { console.error('OTENVI_CONTACT_EMAIL is not set: the pages need an address for support and privacy questions.'); process.exit(1); }
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const repo = get('OTENVI_REPO_URL');
const store = get('OTENVI_APP_STORE_URL');
const law = get('OTENVI_GOVERNING_LAW');

/** Screenshots shown on the about page: site name → file under docs/screenshots, and its caption. */
const SHOTS = JSON.parse(fs.readFileSync(path.join(here, 'shots.json'), 'utf8'));

const tokens = {
  BASE: base,
  PUBLISHER: esc(get('OTENVI_PUBLISHER') || 'the Otenvi developer'),
  CONTACT_EMAIL: esc(contact),
  APP_STORE_BUTTON: store ? `<a class="btn" href="${esc(store)}">Get it on the App Store</a>` : '',
  REPO_BUTTON: repo ? `<a class="btn ghost" href="${esc(repo)}">Set up the server</a>` : `<a class="btn ghost" href="${base}/support">How it works</a>`,
  REPO_SENTENCE: repo ? ` The code and a step-by-step guide are at <a href="${esc(repo)}">${esc(repo.replace(/^https?:\/\//, ''))}</a>.` : '',
  REPO_PARAGRAPH: repo ? `The server is open for anyone to run. Its code and set-up guide are at <a href="${esc(repo)}">${esc(repo.replace(/^https?:\/\//, ''))}</a>.` : '',
  GOVERNING_LAW_BLOCK: law ? `<h2>10. Governing law</h2>\n<p>These terms are governed by the law of ${esc(law)}. If you are a consumer, you also keep the protection of the mandatory law of the country you live in.</p>` : '',
};
SHOTS.app.forEach((s, i) => { tokens[`SHOT_CAPTION_${i + 1}`] = esc(s.caption); });

const layout = fs.readFileSync(path.join(here, 'layout.html'), 'utf8');
fs.mkdirSync(path.join(out, 'site', 'shots'), { recursive: true });
for (const name of fs.readdirSync(path.join(here, 'pages')).filter((f) => f.endsWith('.html'))) {
  const page = name.replace(/\.html$/, '');
  let src = fs.readFileSync(path.join(here, 'pages', name), 'utf8');
  const meta = {};
  src = src.replace(/^<!-- (\w+): (.*?) -->\n/gm, (_, k, v) => { meta[k] = v; return ''; });
  const t = { ...tokens, TITLE: esc(meta.title ?? page), DESCRIPTION: esc(meta.description ?? ''), MAIN_CLASS: meta.main === 'wide' ? 'wide' : 'text', EFFECTIVE_DATE: esc(get(page === 'terms' ? 'OTENVI_TERMS_DATE' : 'OTENVI_PRIVACY_DATE') || today) };
  for (const p of ['about', 'support', 'privacy', 'terms']) t[`CUR_${p}`] = p === page ? ' class="cur"' : '';
  const fill = (s) => s.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (m, k) => (k in t ? t[k] : m));
  const html = fill(fill(layout.replace('{{CONTENT}}', src)));
  const left = html.match(/\{\{[A-Za-z0-9_]+\}\}/g);
  if (left) { console.error(`${name}: unfilled ${[...new Set(left)].join(', ')}`); process.exit(1); }
  fs.writeFileSync(path.join(out, `${page}.html`), html);
}
for (const f of fs.readdirSync(path.join(here, 'assets'))) fs.copyFileSync(path.join(here, 'assets', f), path.join(out, 'site', f));
const shots = path.join(root, 'docs', 'screenshots');
const copy = (from, to) => { const src = path.join(shots, from); if (!fs.existsSync(src)) { console.error(`missing screenshot: docs/screenshots/${from}`); process.exit(1); } fs.copyFileSync(src, path.join(out, 'site', 'shots', to)); };
copy(SHOTS.hero, 'hero.png');
SHOTS.app.forEach((s, i) => copy(s.file, `app-${i + 1}.png`));
copy(SHOTS.web, 'web-1.png');
console.log(`site written to ${out}`);
