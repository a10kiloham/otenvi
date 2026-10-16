import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Bypass tsconfig parsing: `extends: "expo/tsconfig.base"` is an extension-less reference vite cannot resolve.
  esbuild: { tsconfigRaw: '{"compilerOptions":{"jsx":"react-jsx","target":"es2022"}}' },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
