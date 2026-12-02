import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    // Unit tests only. Integration tests need a database and live in
    // vitest.integration.config.ts so `npm test` stays runnable anywhere.
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    globals: false,
    restoreMocks: true,
    // vmThreads gives every file its own VM module registry, which is the
    // isolation the suite actually depends on: several files register
    // incompatible vi.mock factories for the same modules ('@/lib/db',
    // 'next/headers', '@/server/rate-limit'), and under the forks pool with
    // isolate:false those factories leak across files and fail
    // non-deterministically. VM contexts keep the registries separate while
    // still reusing worker threads, so isolate:false is safe here — and
    // ~40% faster than per-file process isolation. Verified: 3 consecutive
    // full runs with identical counts (782 passed / 2 known failures).
    pool: 'vmThreads',
    isolate: false,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
