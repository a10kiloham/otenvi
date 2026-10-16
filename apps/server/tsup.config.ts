import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { main: 'src/main.ts', 'scripts/seed-demo': 'src/scripts/seed-demo.ts', 'scripts/print-test-sheet': 'src/scripts/print-test-sheet.ts', 'scripts/db-reset': 'src/scripts/db-reset.ts' },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  splitting: false,
  noExternal: ['@inventory/shared', '@inventory/zpl', 'qrcode-generator'],
  external: ['better-sqlite3', 'sharp'],
  loader: { '.sql': 'text' },
});
