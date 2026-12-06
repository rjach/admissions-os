import { defineConfig } from 'vitest/config';

const DATABASE_TIMEOUT_MS = 30_000;

/**
 * Tests that run against a real MongoDB (`pnpm db:up` first). They prove what
 * unit tests with a fake client cannot: that the tenant guard holds on the real
 * query engine, and that nothing personal reaches a log line.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.int.test.ts'],
    // Needs a running clamd, which CI does not start. Runs with `pnpm --filter @aos/api test:clamav`.
    exclude: ['src/platform/storage/clamav.int.test.ts'],
    globalSetup: ['src/test/integration-setup.ts'],
    // One database is shared, so test files run one at a time.
    fileParallelism: false,
    testTimeout: DATABASE_TIMEOUT_MS,
    hookTimeout: DATABASE_TIMEOUT_MS,
    restoreMocks: true,
  },
});
