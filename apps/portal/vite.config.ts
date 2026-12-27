import { fileURLToPath } from 'node:url';
import { appearanceBoot, installableApp } from '@aos/ui/vite';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';

const API_DEV_ORIGIN = 'http://localhost:4000';

/** The portal reaches only the portal's own API routes, as in nginx.conf.template. */
const PORTAL_API_PREFIX = '/api/portal/';

export default defineConfig(({ mode }) => ({
  plugins: [
    // Must come before the React plugin. `autoCodeSplitting` gives every route its own
    // chunk, so opening one page never downloads the code for the others.
    // Not under Vitest: a split route loads through a dynamic import that Vite transforms
    // on first use, which can outlast a test's wait on a busy machine.
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: mode !== 'test',
      routeFileIgnorePattern: '\\.test\\.tsx?$',
      // Loaders get their own lazy chunks too: they import each page's queries and
      // schemas, which the first page a student opens never needs.
      codeSplittingOptions: {
        defaultBehavior: [
          ['loader'],
          ['component'],
          // Not `pendingComponent`: it is what shows while a split chunk or a slow loader is on the way, so it
          // must already be loaded. Split, it mounts through TanStack's `Lazy`, which calls React's use() only
          // until its chunk arrives, and React logs that as an error (QA B-014). TanStack's own default does not
          // split it either.
          ['errorComponent'],
          ['notFoundComponent'],
        ],
      },
    }),
    react(),
    tailwindcss(),
    // Applies the saved theme (or the phone's light or dark setting) before first paint.
    appearanceBoot(),
    // A student can add the portal to their phone's home screen (founder, 13 December 2026).
    installableApp({
      name: 'Student portal',
      shortName: 'Student portal',
      description: 'Your documents, agreement, payments and messages with your consultancy.',
    }),
    // Files in src/icons and src/illustrations become components at build time.
    svgr(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5175,
    // The portal has its own origin (the my. subdomain in production) and reaches the
    // API through its own proxy, so requests stay same-origin and the portal cookie
    // stays SameSite=Strict. Only /api/portal/ is forwarded; false answers 404.
    proxy: {
      '/api': {
        target: API_DEV_ORIGIN,
        bypass: (request) => (request.url?.startsWith(PORTAL_API_PREFIX) ? undefined : false),
      },
    },
  },
  build: {
    target: 'es2023',
    sourcemap: false,
    // Fail the build output check, not the student's connection: see scripts/check-bundle-size.mjs.
    chunkSizeWarningLimit: 150,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
}));
