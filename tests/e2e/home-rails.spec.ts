import { expect, test } from '@playwright/test';

import { createRailFixture, removeRailFixture } from '../support/fixtures';

/**
 * The home page's rails, and the rule that they are never padded.
 *
 * A rail is only rendered at `MIN_RAIL_ITEMS` (3) or more. That rule exists
 * because two products under "New arrivals" does not mean the shop has new
 * arrivals — it means the shop has two products — and a heading over a
 * half-empty strip is a merchandising claim the catalogue cannot support.
 *
 * It is untestable against the real catalogue: this shop publishes two products
 * and neither is flagged, so every rail is permanently empty and "it renders
 * when there is data" would be an assertion nobody had ever run. So the suite
 * brings its own products, asserts the boundary from both sides, and takes them
 * away again. They are never shipped and never touch a real product.
 *
 * The screenshot is the point of the exercise as much as the assertions: it is
 * the only way to see the rails as a customer with a full catalogue would.
 *
 * **One project only, deliberately.** This asserts a property of the whole
 * catalogue — how many published products carry `is_featured` — so it needs sole
 * ownership of it while it runs. Playwright runs `desktop` and `mobile` in
 * parallel, and the first version of this test failed for exactly that reason:
 * two projects each added two products, the rail saw four, and "two must not be
 * a rail" was asserted against a catalogue that had four. The same reasoning
 * `admin-catalogue.spec.ts` gives for being desktop-only applies here, and this
 * runs at phone width because that is the viewport the rails were designed for.
 */

const TOKEN_FOR = (project: string) => project.replace(/[^a-zA-Z0-9]+/g, '').toUpperCase();

test.describe('home rails', () => {
  test.describe.configure({ mode: 'serial' });

  test('a rail needs three products, and renders when it has them', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile',
      'Asserts a whole-catalogue property, so it must be the only test changing it.',
    );
    const token = TOKEN_FOR(testInfo.project.name);
    const featured = page.getByRole('heading', { name: 'Featured this month' });

    try {
      // --- two is not a rail ---------------------------------------------
      await createRailFixture(token, 2);
      await page.goto('/', { waitUntil: 'load' });
      await expect(
        featured,
        'two products must not be dressed up as a rail',
      ).toHaveCount(0);

      // --- three is ------------------------------------------------------
      const { departmentSlug } = await createRailFixture(token, 3);
      await page.goto('/', { waitUntil: 'load' });
      await expect(featured).toBeVisible();

      // The rail shows what it has, and the cards are real links to real pages.
      const railCards = page
        .locator('section', { has: featured })
        .locator('[data-testid="product-card"]');
      expect(await railCards.count()).toBeGreaterThanOrEqual(3);
      await expect(railCards.first().locator('a[href^="/p/"]').first()).toBeVisible();

      // The per-department rail fills from the same products.
      await expect(
        page.getByRole('heading', { name: /^New in / }),
        'a department with enough products gets its own row',
      ).toBeVisible();
      await expect(page.locator(`a[href="/c/${departmentSlug}"]`).first()).toBeVisible();

      await page.screenshot({
        path: 'docs/ui-overhaul/screenshots/phase-2-rails/home-with-rails.png',
        fullPage: true,
      });
    } finally {
      // Whatever happened above, the catalogue goes back to what the owner has.
      await removeRailFixture(token);
    }

    // And the proof that it did: the rail is gone again.
    await page.goto('/', { waitUntil: 'load' });
    await expect(featured).toHaveCount(0);
  });
});
