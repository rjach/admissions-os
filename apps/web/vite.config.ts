import { fileURLToPath } from 'node:url';
import { appearanceBoot, installableApp } from '@aos/ui/vite';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';

const API_DEV_ORIGIN = 'http://localhost:4000';

const ADMIN_API_PREFIX = '/api/admin';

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
    // Applies the saved theme before first paint, so dark mode never flashes white.
    appearanceBoot(),
    // Staff can add the app to their phone's home screen (founder, 13 December 2026).
    installableApp({
      name: 'Admissions OS',
      shortName: 'Admissions OS',
      description: 'Student files, documents and team for study-abroad consultancies.',
    }),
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
    proxy: {
      '/api': {
        target: API_DEV_ORIGIN,
        // The admin API is served only on the admin origin, as in apps/web/nginx.conf.template. false answers 404.
        bypass: (request) => (request.url?.startsWith(ADMIN_API_PREFIX) ? false : undefined),
      },
    },
  },
  build: {
    // Fonts stay files: the Content Security Policy allows fonts from this origin, not data: URIs.
    assetsInlineLimit: (filePath: string) => (filePath.endsWith('.woff2') ? false : undefined),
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
