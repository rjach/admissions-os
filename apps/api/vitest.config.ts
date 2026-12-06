import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Integration tests need a running MongoDB. They run with `pnpm test:integration`.
    exclude: ['src/**/*.int.test.ts'],
    restoreMocks: true,
  },
});
