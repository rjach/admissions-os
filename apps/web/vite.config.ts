import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';

const API_DEV_ORIGIN = 'http://localhost:4000';

export default defineConfig(({ mode }) => ({
  plugins: [
    // Must come before the React plugin. `autoCodeSplitting` gives every route its own
    // chunk, so opening one screen never downloads the code for the others.
    // Tests sit beside the screens they test; they are not routes.
    // Not under Vitest: a split route loads through a dynamic import that Vite transforms
    // on first use, and on a busy machine that alone outlasted a test's one-second wait.
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: mode !== 'test',
      routeFileIgnorePattern: '\\.test\\.tsx?$',
    }),
    react(),
    tailwindcss(),
    // Files in src/icons and src/illustrations become components at build time.
    svgr(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // The API is served from the same origin as the page, here and in production
    // (nginx does the same). Same-origin requests need no CORS preflight, which
    // saves a round trip on every write.
    proxy: { '/api': API_DEV_ORIGIN },
  },
  build: {
    target: 'es2023',
    sourcemap: false,
    // Fail the build output check, not the user's connection: see scripts/check-bundle-size.mjs.
    chunkSizeWarningLimit: 250,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
}));
