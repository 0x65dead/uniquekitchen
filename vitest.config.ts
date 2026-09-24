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
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
