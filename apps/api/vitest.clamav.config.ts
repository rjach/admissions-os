import { defineConfig } from 'vitest/config';

const SCAN_TIMEOUT_MS = 60_000;

/**
 * Tests against a real clamd (`docker compose --profile scan up -d clamav`).
 * They prove what the fake server in clamav.test.ts cannot: that clamd reads
 * our INSTREAM framing and flags a known test signature.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/platform/storage/clamav.int.test.ts'],
    globalSetup: ['src/test/clamav-setup.ts'],
    testTimeout: SCAN_TIMEOUT_MS,
    restoreMocks: true,
  },
});
