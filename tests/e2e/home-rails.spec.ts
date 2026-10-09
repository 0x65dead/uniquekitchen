import { expect, test } from '@playwright/test';

import { createRailFixture, removeRailFixture } from '../support/fixtures';

/**
 * The home page's current curated collections are data-driven:
 * - "Customer picks" requires paid order history;
 * - "Free-delivery picks" requires products tagged free-delivery;
 * - "Top picks" requires approved ratings.
 *
 * The seed intentionally creates no orders or reviews and therefore must not
 * show invented popularity. This test uses a temporary free-delivery product
 * to exercise the collection path that can be safely verified without fabricating
 * payment or review history. It runs in the mobile project only because it
 * mutates a whole-catalogue collection while other browser journeys are active.
 */

const TOKEN_FOR = (project: string) => project.replace(/[^a-zA-Z0-9]+/g, '').toUpperCase();

test.describe('home collections', () => {
  test.describe.configure({ mode: 'serial' });

  test('renders the free-delivery collection only when matching products exist', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile',
      'Mutates shared catalogue fixtures; run once in the mobile project.',
    );

    const token = TOKEN_FOR(testInfo.project.name);
    const heading = page.getByRole('heading', { name: 'Free-delivery picks', exact: true });

    try {
      // Clear a possible remnant from a worker terminated before its finally.
      await removeRailFixture(token);
      await page.goto('/', { waitUntil: 'load' });
      await expect(heading).toHaveCount(0);

      const fixture = await createRailFixture(token, 1);
      await page.goto('/', { waitUntil: 'load' });
      await expect(heading).toBeVisible();

      const collection = page.locator('section').filter({ has: heading }).first();
      const cards = collection.getByTestId('product-card');
      await expect(cards).toHaveCount(1);
      await expect(cards.first().locator('a[href^="/p/"]').first()).toBeVisible();
      await expect(cards.first().getByText(/E2E rail fixture/i)).toBeVisible();

      const productLink = cards.first().locator('a[href^="/p/"]').first();
      await expect(productLink).toHaveAttribute('href', `/p/${fixture.slugs[0]}`);

      await page.screenshot({
        path: 'docs/ui-overhaul/screenshots/phase-2-rails/home-with-rails.png',
        fullPage: true,
      });
    } finally {
      await removeRailFixture(token);
    }

    await page.goto('/', { waitUntil: 'load' });
    await expect(heading).toHaveCount(0);
  });
});
