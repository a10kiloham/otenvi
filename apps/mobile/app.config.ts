/**
 * The app's configuration. `app.json` holds everything that is the same for whoever builds the app;
 * this file adds the publisher's identity, which is never written in the repository:
 *
 *   OTENVI_BUNDLE_ID       iOS bundle identifier and Android package (default: com.example.otenvi)
 *   OTENVI_LINK_HOST       host whose `https://<host>/q/<code>` label links open the app (default: none)
 *   OTENVI_EXPO_OWNER      Expo account that owns the EAS project
 *   OTENVI_EXPO_SLUG       slug of the EAS project (default: otenvi)
 *   OTENVI_EAS_PROJECT_ID  EAS project id (needed for builds and over-the-air updates)
 *   OTENVI_SITE_URL        where the publisher's pages about the app are: `<url>/privacy`, `/terms`, `/support`,
 *                          `/about` (see `site/`). The app links to them from its first page and from Settings.
 *   OTENVI_SETUP_GUIDE_URL page shown as "How to set up a server" on the app's first page (default: `<site>/about`)
 *
 * Values come from the environment (on EAS: the build environment's variables) or, on the machine
 * that starts builds and updates, from `identity.env` beside this file. That file is not tracked;
 * `identity.env.example` shows its form.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

function readIdentityFile(): Record<string, string> {
  const out: Record<string, string> = {};
  let text = '';
  try {
    text = fs.readFileSync(path.join(__dirname, 'identity.env'), 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[1] && !line.trimStart().startsWith('#')) out[m[1]] = (m[2] ?? '').replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const file = readIdentityFile();
  const get = (name: string): string => (process.env[name] ?? file[name] ?? '').trim();

  const bundleId = get('OTENVI_BUNDLE_ID') || 'com.example.otenvi';
  const linkHost = get('OTENVI_LINK_HOST');
  const owner = get('OTENVI_EXPO_OWNER');
  const projectId = get('OTENVI_EAS_PROJECT_ID');
  const site = get('OTENVI_SITE_URL').replace(/\/+$/, '');
  const guide = get('OTENVI_SETUP_GUIDE_URL') || (site ? `${site}/about` : '');

  return {
    ...config,
    name: config.name ?? 'Otenvi',
    slug: get('OTENVI_EXPO_SLUG') || config.slug || 'otenvi',
    ...(owner ? { owner } : {}),
    ios: {
      ...config.ios,
      bundleIdentifier: bundleId,
      ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
    },
    android: {
      ...config.android,
      package: bundleId,
      ...(linkHost
        ? {
            intentFilters: [
              {
                action: 'VIEW',
                autoVerify: true,
                data: [{ scheme: 'https', host: linkHost, pathPrefix: '/q' }],
                category: ['BROWSABLE', 'DEFAULT'],
              },
            ],
          }
        : {}),
    },
    extra: {
      ...config.extra,
      ...(site ? { siteUrl: site } : {}),
      ...(guide ? { setupGuideUrl: guide } : {}),
      ...(projectId ? { eas: { projectId } } : {}),
    },
    ...(projectId ? { updates: { ...config.updates, url: `https://u.expo.dev/${projectId}` } } : {}),
  };
};
