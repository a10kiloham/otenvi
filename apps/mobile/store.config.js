/**
 * App Store listing for `eas metadata:push` (eas.json → submit.production.ios.metadataPath).
 * The text is in store.config.json. What names the publisher is added here from the environment or
 * from identity.env (not tracked):
 *
 *   OTENVI_SITE_URL            → marketing, support and privacy policy addresses
 *   OTENVI_COPYRIGHT           → e.g. "2026 Jane Doe"
 *   OTENVI_REVIEW_FIRST_NAME, OTENVI_REVIEW_LAST_NAME, OTENVI_REVIEW_EMAIL, OTENVI_REVIEW_PHONE
 *                              → who Apple's reviewer can contact
 *   OTENVI_REVIEW_SERVER, OTENVI_REVIEW_KEY
 *                              → the demonstration server for the reviewer, added to the review notes
 */
const fs = require('node:fs');
const path = require('node:path');

const file = {};
try {
  for (const line of fs.readFileSync(path.join(__dirname, 'identity.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trimStart().startsWith('#')) file[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {
  /* the environment only */
}
const get = (name) => (process.env[name] ?? file[name] ?? '').trim();

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'store.config.json'), 'utf8'));
const app = JSON.parse(fs.readFileSync(path.join(__dirname, 'app.json'), 'utf8')).expo;
const site = get('OTENVI_SITE_URL').replace(/\/+$/, '');

config.apple.version = app.version;
if (get('OTENVI_COPYRIGHT')) config.apple.copyright = get('OTENVI_COPYRIGHT');
if (site) {
  for (const info of Object.values(config.apple.info)) {
    info.marketingUrl = `${site}/about`;
    info.supportUrl = `${site}/support`;
    info.privacyPolicyUrl = `${site}/privacy`;
  }
}
const review = config.apple.review;
for (const [key, name] of [['firstName', 'OTENVI_REVIEW_FIRST_NAME'], ['lastName', 'OTENVI_REVIEW_LAST_NAME'], ['email', 'OTENVI_REVIEW_EMAIL'], ['phone', 'OTENVI_REVIEW_PHONE']]) {
  if (get(name)) review[key] = get(name);
}
if (get('OTENVI_REVIEW_SERVER')) {
  review.notes += `\n\nDemonstration server\nServer address: ${get('OTENVI_REVIEW_SERVER')}\nAccess key: ${get('OTENVI_REVIEW_KEY') || '(none: leave the field empty)'}`;
}

// App Store Connect wants all four contact fields or none: without them the review block is left
// out, and the notes have to be pasted into App Store Connect by hand (`--print-review-notes` shows them).
if (!(review.firstName && review.lastName && review.email && review.phone)) {
  if (process.argv.includes('--print-review-notes')) console.log(review.notes);
  else console.warn('[store.config.js] no review contact in identity.env (OTENVI_REVIEW_FIRST_NAME, …): the review notes are not sent');
  delete config.apple.review;
} else if (process.argv.includes('--print-review-notes')) console.log(review.notes);

module.exports = config;
