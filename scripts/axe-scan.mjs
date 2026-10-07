/**
 * Accessibility scan: axe-core injected into a real Chromium page.
 *
 * axe-core is already present as a transitive dependency, and Playwright's
 * chromium is already installed, so this adds no weight to the project. Run
 * against a production build, not the dev server, because dev-only overlays
 * inject markup a customer never sees.
 *
 *   NEXT_DIST_DIR=.next-kitchen npx next start -p 3311 &
 *   node scripts/axe-scan.mjs [baseUrl]
 */
import { globSync } from 'node:fs';
import { writeFileSync } from 'node:fs';

import { chromium } from '@playwright/test';

/**
 * axe-core is a transitive dependency, so pnpm's strict layout does not hoist
 * it to node_modules/axe-core and `require.resolve` cannot see it. Resolve it
 * out of the store by glob instead, version-agnostically, so a lockfile bump
 * does not silently break the scan.
 */
const [AXE] = globSync('node_modules/.pnpm/axe-core@*/node_modules/axe-core/axe.min.js');
if (!AXE) throw new Error('axe-core not found in the pnpm store; run pnpm install');
const BASE = process.argv[2] ?? 'http://127.0.0.1:3311';

const ROUTES = [
  ['home', '/'],
  ['shop', '/shop'],
  ['category', '/c/cookware'],
  ['product-first', null],
  ['cart', '/cart'],
  ['kitchen-design', '/kitchen-design'],
  ['signin', '/signin'],
  ['not-found', '/this-route-does-not-exist'],
];

const VIEWPORTS = [
  ['360x800', 360, 800],
  ['390x844', 390, 844],
  ['768x1024', 768, 1024],
  ['1280x800', 1280, 800],
  ['1440x900', 1440, 900],
];

const browser = await chromium.launch();
const results = [];

// Resolve a real product URL rather than hard-coding a slug that may change.
{
  const page = await browser.newPage();
  await page.goto(`${BASE}/shop`, { waitUntil: 'load', timeout: 30_000 });
  const href = await page.locator('a[href^="/p/"]').first().getAttribute('href');
  const entry = ROUTES.find((r) => r[0] === 'product-first');
  entry[1] = href ?? '/shop';
  await page.close();
}

for (const [vpName, width, height] of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width, height } });
  for (const [name, path] of ROUTES) {
    const page = await context.newPage();
    try {
      // 'load', not 'networkidle': the App Router keeps a request in flight for
      // route prefetching, so networkidle never fires and every route times out.
      await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 30_000 });
      await page.waitForTimeout(400); // let client components hydrate
      await page.addScriptTag({ path: AXE });
      // `window` and `document` here are the browser's, not Node's: this callback
      // is serialised and evaluated inside the page.
      const run = await page.evaluate(async () =>
        await window.axe.run(document, {
          resultTypes: ['violations'],
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        }),
      );
      for (const v of run.violations) {
        results.push({
          viewport: vpName,
          route: name,
          path,
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.length,
          sample: v.nodes[0]?.target?.join(' ') ?? '',
        });
      }
    } catch (error) {
      results.push({ viewport: vpName, route: name, path, id: 'SCAN-ERROR', impact: 'error', help: String(error).slice(0, 140), nodes: 0, sample: '' });
    }
    await page.close();
  }
  await context.close();
}
await browser.close();

writeFileSync('docs/ui-overhaul/audit/axe-results.json', JSON.stringify(results, null, 2));

const byId = new Map();
for (const r of results) {
  const k = `${r.id}|${r.impact}|${r.help}`;
  byId.set(k, (byId.get(k) ?? 0) + r.nodes);
}
console.log(`\nviolation instances: ${results.reduce((a, r) => a + r.nodes, 0)} across ${VIEWPORTS.length} viewports x ${ROUTES.length} routes`);
console.log(`distinct rules broken: ${byId.size}\n`);
for (const [k, n] of [...byId.entries()].sort((a, b) => b[1] - a[1])) {
  const [id, impact, help] = k.split('|');
  console.log(`${String(n).padStart(4)}  ${impact.padEnd(9)} ${id.padEnd(34)} ${help}`);
  // Where, exactly. A count tells you something broke; this tells you what to
  // open. Without it the first move after every scan is to reproduce by hand.
  for (const r of results.filter((r) => r.id === id)) {
    console.log(`        ${r.viewport.padEnd(10)} ${r.route.padEnd(18)} ${r.sample}`);
  }
}
