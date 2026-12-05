import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // The shared package ships TypeScript source, so it must be compiled into the bundle.
  // Everything else stays external and is loaded from node_modules at run time.
  noExternal: ['@aos/shared'],
});
