import { defineConfig } from 'tsup';

export default defineConfig({
  // The two setup scripts are built too, so they can run inside the production
  // image, which has no TypeScript runner: dist/scripts/admin-create-owner.js
  // and dist/scripts/load-plans.js.
  entry: {
    server: 'src/server.ts',
    'scripts/admin-create-owner': 'scripts/admin-create-owner.ts',
    'scripts/load-plans': 'scripts/load-plans.ts',
  },
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // The shared package ships TypeScript source, so it must be compiled into the bundle.
  // Everything else stays external and is loaded from node_modules at run time.
  noExternal: ['@aos/shared'],
});
