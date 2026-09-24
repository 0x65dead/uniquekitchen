/**
 * Baseline / after screenshot capture.
 *
 *   node scripts/shots.mjs <out-dir> [base-url]
 *
 * Captures every route in ROUTES at every viewport in VIEWPORTS, so the
 * before/after pairs in FINAL-REPORT.md are produced the same way each time.
 * Viewport list is fixed by the brief (§2.7).
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const OUT = process.argv[2] ?? 'docs/ui-overhaul/baseline/screenshots';
const BASE = process.argv[3] ?? 'http://localhost:3200';

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, mobile: true },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '768x1024', width: 768, height: 1024, mobile: true },
  { name: '1280x800', width: 1280, height: 800, mobile: false },
  { name: '1440x900', width: 1440, height: 900, mobile: false },
];

const ROUTES = [
  { slug: 'home', path: '/' },
  { slug: 'shop', path: '/shop' },
  { slug: 'category', path: '/c/kitchen-utensils' },
  { slug: 'product', path: '/p/5-burner-gas-cooker-electric-oven' },
  { slug: 'cart-empty', path: '/cart' },
  { slug: 'search-no-results', path: '/shop?q=zzzzqqq' },
  { slug: '404-kitchen-design', path: '/kitchen-design' },
];

// ONLY=1280x800,1440x900 re-runs just those viewports. Useful on a loaded box,
// where a full five-viewport pass can be OOM-killed partway through.
const only = process.env.ONLY?.split(',').map((v) => v.trim()).filter(Boolean);
const targets = only?.length ? VIEWPORTS.filter((v) => only.includes(v.name)) : VIEWPORTS;

const results = [];

for (const vp of targets) {
  // One browser per viewport. Reusing a single instance across all five grew
  // its heap until Chromium was OOM-killed mid-capture on a 8GB box.
  const browser = await chromium.launch({
    args: ['--disable-dev-shm-usage', '--no-sandbox'],
  });
  const ctx = await browser.newContext({
    // 2x on phones where it matters and the canvas is small; 1x on desktop
    // where a full-page 2x shot is four times the pixels for little gain.
    deviceScaleFactor: vp.mobile ? 2 : 1,
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    userAgent: vp.mobile
      ? 'Mozilla/5.0 (Linux; Android 12; moto g power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36'
      : undefined,
  });
  const page = await ctx.newPage();
  const dir = path.join(OUT, vp.name);
  await mkdir(dir, { recursive: true });

  for (const route of ROUTES) {
    const file = path.join(dir, `${route.slug}.png`);
    try {
      const res = await page.goto(BASE + route.path, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      });
      // Settle fonts and any late layout before capturing.
      await page.waitForTimeout(400);
      await page.screenshot({ path: file, fullPage: true });
      results.push({ vp: vp.name, route: route.slug, status: res?.status() ?? 0, file });
      process.stdout.write(`  ${vp.name.padEnd(9)} ${route.slug.padEnd(20)} ${res?.status()}\n`);
    } catch (err) {
      results.push({ vp: vp.name, route: route.slug, status: 'ERROR', error: err.message });
      process.stdout.write(`  ${vp.name.padEnd(9)} ${route.slug.padEnd(20)} ERROR ${err.message.split('\n')[0]}\n`);
    }
  }
  await ctx.close();
  await browser.close();
}

const failed = results.filter((r) => r.status !== 200);
console.log(`\n${results.length} captured, ${failed.length} non-200`);
for (const f of failed) console.log(`  ${f.vp} ${f.route} -> ${f.status}`);
