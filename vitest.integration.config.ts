import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * Integration tests. These talk to a real PostgreSQL database and are kept out
 * of `npm test` so the unit suite stays runnable with no infrastructure.
 *
 * Requires DATABASE_URL. Each test is responsible for cleaning up after itself;
 * they run single-file at a time (fileParallelism: false) because several of them
 * assert on shared sequence state and would otherwise interfere.
 *
 * The concurrency test deliberately opens many real connections at once, so the
 * timeout is generous — a slow machine under load must not report a false
 * failure on a test whose whole purpose is to prove there is no race.
 */
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    environment: 'node',
    globals: false,
    restoreMocks: true,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    setupFiles: ['tests/integration/setup.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
