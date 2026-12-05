import { expect, test } from '@playwright/test';

import { createRailFixture, removeRailFixture } from '../support/fixtures';

/**
 * The landing page carries no product sections — the owner's ruling
 * (2026-12): the homepage tells the story (hero, features,
 * made-to-measure, reviews, map) and products live only on /shop, the
 * category pages and the product pages. The ruling was extended the same
 * month to the Collections shortcut cards and the Shop-by-room row: no
 * shop content of any kind sits under the landing page. The mobile API
 * home payload keeps its rails; this spec guards the WEB landing page only.
 *
 * The guard has to be data-proof: a rail that reappeared the moment a
 * qualifying product existed would pass every empty-database check. So the
 * test first proves a free-delivery product really exists (its product page
 * renders), then proves the landing page still shows no rail heading and
 * no product card. It runs in the mobile project only because it mutates a
 * whole-catalogue collection while other browser journeys are active.
 */

const TOKEN_FOR = (project: string) => project.replace(/[^a-zA-Z0-9]+/g, '').toUpperCase();

test.describe('home page product sections', () => {
  test.describe.configure({ mode: 'serial' });

  test('shows no product rails on the landing page, even when qualifying products exist', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile',
      'Mutates shared catalogue fixtures; run once in the mobile project.',
    );

    const token = TOKEN_FOR(testInfo.project.name);
    const railHeading = page.getByRole('heading', { name: 'Free-delivery picks', exact: true });
    const recommendedHeading = page.getByRole('heading', { name: 'Recommended for you', exact: true });
    const collectionsHeading = page.getByRole('heading', { name: 'Collections', exact: true });

    try {
      // Clear a possible remnant from a worker terminated before its finally.
      await removeRailFixture(token);
      await page.goto('/', { waitUntil: 'load' });
      await expect(railHeading).toHaveCount(0);
      await expect(recommendedHeading).toHaveCount(0);
      await expect(collectionsHeading).toHaveCount(0);
      await expect(page.getByTestId('product-card')).toHaveCount(0);

      const fixture = await createRailFixture(token, 1);

      // The fixture product is real and published: its product page renders.
      await page.goto(`/p/${fixture.slugs[0]}`, { waitUntil: 'load' });
      await expect(page.getByText(/E2E rail fixture/i).first()).toBeVisible();

      // …and the landing page still shows no rail and no product card.
      await page.goto('/', { waitUntil: 'load' });
      await expect(railHeading).toHaveCount(0);
      await expect(recommendedHeading).toHaveCount(0);
      await expect(collectionsHeading).toHaveCount(0);
      await expect(page.getByTestId('product-card')).toHaveCount(0);
      await expect(page.getByText(/E2E rail fixture/i)).toHaveCount(0);
    } finally {
      await removeRailFixture(token);
    }
  });
});
