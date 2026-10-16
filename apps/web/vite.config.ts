import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const req = createRequire(import.meta.url);
const pkgDir = (name: string, from?: string) => path.dirname(req.resolve(`${name}/package.json`, from ? { paths: [from] } : undefined));
// In tests react-dom stays external (Node resolution), so point every `react` import at the copy react-dom itself uses.
const reactDomDir = pkgDir('react-dom');
const reactForTests = pkgDir('react', reactDomDir);

const target = process.env.API_URL ?? 'http://localhost:4949';
const proxy = {
  '/api': { target, changeOrigin: true },
  '/q': { target, changeOrigin: true },
  '/.well-known': { target, changeOrigin: true },
};

export default defineConfig({
  plugins: [react()],
  // The monorepo hoists a different React for the Expo app; make every import resolve to this app's copy.
  resolve: { dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
  server: { port: 5173, proxy },
  // `vite preview` serves the production bundle with the same proxy (handy when the Fastify server has not restarted).
  preview: { port: 4173, proxy },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router', '@tanstack/react-query'],
          table: ['@tanstack/react-table'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // vitest externalises node_modules, so the nested React copies (RTL, react-dom) would bypass `resolve.dedupe`;
    // inline them and pin every `react` import to this app's copy.
    alias: { react: reactForTests, 'react-dom': reactDomDir },
    server: { deps: { inline: ['@tanstack/react-query', '@tanstack/react-table', 'react-router'] } },
  },
} as any);
