/**
 * Load .env files for test runners.
 *
 * Next.js does this for the application; vitest and Playwright do not, so both
 * harnesses need it before anything reads `DATABASE_URL`. It lives here rather
 * than in either harness because two copies of an env parser drift, and the
 * copy that drifts is always the one the next person doesn't run.
 *
 * Deliberately not `dotenv`: this needs to behave identically to the loader
 * Next.js applies to the running app, and a dependency whose precedence rules
 * differ from Next's would make a test's environment quietly unlike production.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvFile(file: string): void {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return;
  for (const rawLine of readFileSync(path, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // Real environment wins, so CI can override without editing the file.
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/**
 * Populate `process.env` from the project's env files, most specific first.
 * Returns nothing and throws nothing: a missing file is normal, and deciding
 * what to do about a missing variable belongs to the caller that needs it.
 */
export function loadTestEnv(): void {
  loadEnvFile('.env.test.local');
  loadEnvFile('.env.local');
  loadEnvFile('.env');
}
