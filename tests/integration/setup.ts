/**
 * Integration test setup.
 *
 * Loads the project's env files (Next.js does this for the app; vitest does
 * not), then fails fast with an actionable message when there is no database. A
 * test that silently skips is worse than one that fails: it reports green while
 * proving nothing.
 */

import { afterAll } from 'vitest';

import { loadTestEnv } from '../support/env';

import { closePool } from '@/lib/db';

loadTestEnv();

if (!process.env.DATABASE_URL) {
  throw new Error(
    'Integration tests need DATABASE_URL. Copy .env.example to .env.local, point ' +
      'DATABASE_URL at a database you are happy to write to, and run `npm run db:migrate`.',
  );
}

// Vitest normally sets this itself. The fallback stays for a direct `tsx` run,
// and goes through defineProperty because NODE_ENV is typed readonly once
// Next's ambient types are in scope — a cast would silence real mistakes too.
if (!process.env.NODE_ENV) {
  Object.defineProperty(process.env, 'NODE_ENV', {
    value: 'test',
    configurable: true,
    enumerable: true,
    writable: true,
  });
}

afterAll(async () => {
  await closePool();
});
