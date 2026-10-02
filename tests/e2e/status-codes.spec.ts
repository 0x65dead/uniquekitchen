import { expect, test } from '@playwright/test';
import { Client } from 'pg';

import { loadTestEnv } from '../support/env';

/**
 * HTTP status codes for things that are not there.
 *
 * This file exists because of a real regression, and its whole job is to stop
 * that regression recurring in a form nobody would notice.
 *
 * Adding `loading.tsx` to a route wraps its page in a Suspense boundary. That
 * is the point of it — the shell and the skeleton go out immediately and the
 * body streams in behind. The cost is that the HTTP status is committed with
 * those first bytes, so a `notFound()` raised later in the page renders the 404
 * *screen* inside a **200 OK**. Archived products were served to crawlers,
 * caches and link previews as pages that exist, and every browser test still
 * passed, because the words on the screen were right.
 *
 * Nothing else in the suite looks at a status code for these routes. So:
 *
 *   - an archived product must be 404, not "soft 404";
 *   - a product slug that never existed must be 404;
 *   - a department slug that never existed must be 404;
 *   - and the live equivalents must still be 200, so a fix that simply refuses
 *     everything cannot pass.
 *
 * The fix being guarded is `notFound()` inside `generateMetadata`, which is
 * awaited before the head is flushed. A segment `layout.tsx` was tried and is
 * not sufficient — the root layout streams through SiteHeader's own Suspense
 * boundaries before a layout's database await resolves.
 *
 * `request` rather than `page`: this is about the response, and a navigation
 * would involve the renderer in a question that is purely about HTTP.
 */

/** Read one real slug of each kind, so the test is about this shop's data. */
async function slugs(): Promise<{ archived: string | null; published: string | null }> {
  loadTestEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set; see docs/ENVIRONMENT.md.');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const archived = await client.query<{ slug: string }>(
      `SELECT slug FROM products WHERE status = 'ARCHIVED' ORDER BY slug LIMIT 1`,
    );
    const published = await client.query<{ slug: string }>(
      `SELECT slug FROM products WHERE status = 'PUBLISHED' ORDER BY slug LIMIT 1`,
    );
    return {
      archived: archived.rows[0]?.slug ?? null,
      published: published.rows[0]?.slug ?? null,
    };
  } finally {
    await client.end();
  }
}

test.describe('status codes for things that are not there', () => {
  test('an archived product is a real 404, not a 200 with 404 wording', async ({ request }) => {
    const { archived } = await slugs();
    test.skip(archived === null, 'no archived product in this database to check');
    const response = await request.get(`/p/${archived}`);
    expect(response.status()).toBe(404);
  });

  test('a product slug that never existed is a 404', async ({ request }) => {
    const response = await request.get('/p/zz-no-such-product-ever-9713');
    expect(response.status()).toBe(404);
  });

  test('a department slug that never existed is a 404', async ({ request }) => {
    const response = await request.get('/c/zz-no-such-department-ever-9713');
    expect(response.status()).toBe(404);
  });

  test('the live equivalents are still 200', async ({ request }) => {
    // Without this, "return 404 for everything" would pass the three above.
    const { published } = await slugs();
    test.skip(published === null, 'no published product in this database to check');

    expect((await request.get(`/p/${published}`)).status()).toBe(200);
    expect((await request.get('/shop')).status()).toBe(200);
    expect((await request.get('/cart')).status()).toBe(200);
  });
});
