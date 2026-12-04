import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end configuration.
 *
 * These tests drive the real application against a real PostgreSQL database.
 * Nothing is stubbed below the browser: the server actions run, the SQL runs,
 * `allocate_order_number` allocates, and stock is really reserved. A suite that
 * mocked those would pass while the thing customers use was broken.
 *
 * The provider boundary is the one place a mock will be allowed, once the
 * payment specs exist: Paystack's HTTP API is somebody else's uptime, and a
 * suite that depended on it would fail for reasons that are not this
 * application's. Nothing below that line gets stubbed.
 */

const PORT = Number(process.env.E2E_PORT ?? 3210);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

/**
 * Set by `npm run e2e`, which builds into a directory of its own.
 *
 * A build and a running server share `.next`. Anything else that compiles in
 * this checkout — a second `next build`, a `next dev` someone left running —
 * deletes the chunks the server under test already has in memory, so every
 * script 400s and the page arrives unstyled and unhydrated. Forms then ignore
 * every interaction, which reads as an application bug and is not one. Serving
 * an isolated build removes that whole class of false failure.
 */
const distDir = process.env.NEXT_DIST_DIR;

export default defineConfig({
  testDir: './tests/e2e',
  // A checkout does several server round-trips; the default 30s is tight on a
  // cold Next.js dev compile but generous once warm.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Order numbers are a shared daily sequence. Running specs in parallel is
  // fine — the sequence is concurrency-safe by design, and a test that assumed
  // it owned "-1" would be asserting something the product never promises.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],

  // Each spec places a real, unpaid order, and an unpaid order really holds
  // stock. The teardown hands it back by running the production expiry sweep,
  // so the suite can be run twice in a row without the shop selling out.
  globalTeardown: './tests/e2e/global-teardown.ts',

  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /responsive\.spec\.ts/ },
    // Nigeria is a mobile-first market and the brief says so. A layout that
    // only works at 1280px wide is not shippable, so the same journeys run at
    // phone width rather than being trusted to a manual check.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /responsive\.spec\.ts/ },
    /*
     * The responsive suite sets its own viewport, colour scheme and mobile
     * emulation for every width it checks, so it must not inherit a device
     * from a project — and it would otherwise run twice, once per project
     * above, measuring the same thing with a device override fighting it.
     */
    { name: 'responsive', testMatch: /responsive\.spec\.ts/ },
  ],

  // Reuses a server you already have running locally; starts one in CI.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // `npm run e2e` has already built into distDir, so serve that build:
        // it is what customers get, and dev-mode compilation differences are
        // not something an end-to-end test should be proving anything about.
        command: distDir ? `npx next start -p ${PORT}` : `npx next dev -p ${PORT}`,
        url: baseURL,
        // Never reuse when serving an isolated build: an already-running
        // server is by definition serving a different one.
        reuseExistingServer: !process.env.CI && !distDir,
        timeout: 180_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
});
