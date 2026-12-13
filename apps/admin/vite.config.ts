import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { appearanceBoot } from '@aos/ui/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';

const API_DEV_ORIGIN = 'http://localhost:4000';

export default defineConfig({
  plugins: [
    // Must come before the React plugin. `autoCodeSplitting` gives every route its own
    // chunk, so opening one screen never downloads the code for the others.
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      // Loaders get their own lazy chunks too: they import the admin queries and every
      // admin schema, which the sign-in screens never need.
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
    // Applies the saved theme before first paint, so dark mode never flashes white.
    appearanceBoot(),
    // Files in src/icons and src/illustrations become components at build time.
    svgr(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5174,
    // The admin portal has its own origin (the admin. subdomain in production) and
    // reaches the API through its own proxy, so requests stay same-origin and the
    // admin cookie stays SameSite=Strict.
    proxy: { '/api': API_DEV_ORIGIN },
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
});
