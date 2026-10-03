/**
 * Does a server action still complete, N times in a row?
 *
 * This exists because of a bug that no single run would have found. Adding a
 * route-level `loading.tsx` to a route that also hosts a server-action form
 * made that action hang: the POST returned 200, the whole RSC payload arrived,
 * and React's action promise never settled. Add to cart sat disabled on
 * "Adding…" for ever, with no error in the console and the item already in the
 * cart. It happened roughly one time in six, so a passing test proved nothing
 * and a failing one looked like flake.
 *
 * Ten or twelve trials is the smallest number that tells the difference
 * reliably. Usage:
 *
 *   node scripts/action-trials.mjs <port> [trials]
 *
 * It drives a real browser at phone size against a production build. Keep it:
 * Phases 3-5 add more sheets and more actions to these same routes, and the
 * question "did we just reintroduce the hang" needs an answer, not an opinion.
 */
import { chromium, devices } from '@playwright/test';

const PORT = process.argv[2] ?? '3301';
const N = Number(process.argv[3] ?? 12);
const base = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch({ args: ['--no-sandbox'] });

async function productAdd() {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/shop`, { waitUntil: 'load' });
    await page.locator('a[href^="/p/"]').first().click();
    await page.waitForURL(/\/p\//);
    const add = page.getByRole('button', { name: 'Add to cart' });
    await add.waitFor();
    await add.click();
    for (let i = 0; i < 12; i += 1) {
      await page.waitForTimeout(500);
      const text = (await page.locator('p[role="status"]').first().textContent())?.trim();
      if (text) return true;
    }
    return false;
  } finally {
    await ctx.close();
  }
}

async function cartStep() {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/p/material-lace`, { waitUntil: 'load' });
    const add = page.getByRole('button', { name: 'Add to cart' });
    await add.waitFor();
    await add.click();
    await page
      .locator('p[role="status"]')
      .first()
      .filter({ hasText: 'Added' })
      .waitFor({ timeout: 15_000 })
      .catch(() => {});
    await page.goto(`${base}/cart`, { waitUntil: 'load' });
    const plus = page.getByRole('button', { name: /Increase quantity/i }).first();
    await plus.waitFor({ timeout: 15_000 });
    const before = (await page.locator('output').first().textContent())?.trim();
    await plus.click();
    for (let i = 0; i < 12; i += 1) {
      await page.waitForTimeout(500);
      const after = (await page.locator('output').first().textContent())?.trim();
      if (after !== before) return true;
    }
    return false;
  } finally {
    await ctx.close();
  }
}

for (const [label, run] of [
  ['product  add to cart', productAdd],
  ['cart     quantity +', cartStep],
]) {
  let ok = 0;
  const hung = [];
  for (let trial = 1; trial <= N; trial += 1) {
    if (await run()) ok += 1;
    else hung.push(trial);
  }
  process.stdout.write(
    `${label}: ${ok}/${N} completed${hung.length ? `  HUNG on ${hung.join(', ')}` : ''}\n`,
  );
}

await browser.close();
