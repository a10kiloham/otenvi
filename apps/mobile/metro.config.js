// Metro config for the pnpm monorepo: watch the repo root so `@inventory/shared`
// (consumed from source, `main: src/index.ts`) hot-reloads, and resolve modules from
// both the app and the hoisted root node_modules.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.unstable_enablePackageExports = true;
// `@inventory/shared` is TypeScript source; make sure .ts/.tsx are resolvable.
config.resolver.sourceExts = Array.from(new Set([...config.resolver.sourceExts, 'ts', 'tsx', 'mjs', 'cjs']));

// The shared packages are Node-ESM TypeScript and import siblings as `./types.js` while the file
// on disk is `types.ts`. Metro does not rewrite extensions, so retry without `.js` when a relative
// `.js` specifier does not exist.
const RELATIVE_JS = /^\.{1,2}\/.*\.js$/;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (RELATIVE_JS.test(moduleName)) {
    try {
      return context.resolveRequest(context, moduleName, platform);
    } catch (e) {
      return context.resolveRequest(context, moduleName.replace(/\.js$/, ''), platform);
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
