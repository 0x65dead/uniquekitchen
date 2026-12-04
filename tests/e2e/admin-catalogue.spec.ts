import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';

import { loadTestEnv } from '../support/env';

/**
 * The catalogue workflow an administrator actually performs, in a real browser,
 * against the real application and the real database.
 *
 * The brief for this feature asked for exactly this journey: sign in, add a
 * product without typing an identifier, watch the SKU and the web address be
 * worked out, price it, stock it, give it two delivery rules — one of them
 * measured in hours — attach a photograph, save it as a draft, find it in the
 * catalogue, edit it, publish it, disable it, and then try to delete it.
 *
 * NOTHING HERE TRUSTS THE SCREEN. Every step that changes something is checked
 * against the database afterwards, on a separate connection. A React form can
 * show "Saved" without a row existing, and that is the failure this file is for
 * — so the delivery window is read back as the integers 120 and 180, the stock
 * figure is read out of `inventory`, and the deletion is confirmed by the
 * absence of a row rather than by the dialog closing.
 *
 * MEDIA IS REAL WHEN CONFIGURED. `tests/e2e/fixtures/dining-table.png` is a
 * genuine 247-byte PNG. When PINATA_JWT and PINATA_GATEWAY are available, the
 * browser test performs the complete direct-upload round trip and verifies the
 * resulting database row. CI does not receive production media credentials, so
 * without them the CRUD journey runs without an image; the API's security and
 * provider-validation paths are covered by the unit tests. No fake provider
 * credentials are used and the JWT is never exposed to the browser.
 *
 * WHAT IT COSTS. One Furniture SKU per run, because the brief names Furniture
 * and `UK-FUR-XXXX` is one of the things being verified. SKU counters do not go
 * backwards by design, so the shop's next real furniture product takes a number
 * a little further along. The products themselves are removed afterwards.
 *
 * Desktop only, and deliberately: the workflow asserts the exact generated
 * slug, which requires it to be the only product claiming that name while it
 * runs. The phone-width layout of the catalogue table — which matters, and is
 * a requirement of its own — is covered by the second test in this file, which
 * creates nothing and so is safe to run everywhere.
 */

/**
 * One account per project, not one shared between them.
 *
 * The two projects run in parallel, each with its own `beforeAll`. A single
 * shared account means two workers racing to create it (a duplicate-key error
 * on whichever loses) and, worse, whichever finishes first deleting the account
 * the other is still signed in with. Naming it after the project makes the
 * fixture private to the worker that owns it.
 */
const adminEmail = (project: string) => `zz-e2e-catalogue-${project}@uniquekitchen.invalid`;
const ADMIN_NAME = 'ZZ E2E Catalogue Admin';
/** Long enough for `checkPasswordStrength`; only ever used by this suite. */
const ADMIN_PASSWORD = 'ZZ-e2e-catalogue-9713';

const PRODUCT_NAME = 'Modern 6-Seater Dining Table';
const PRODUCT_SLUG = 'modern-6-seater-dining-table';
/** The throwaway the deletable branch of the delete dialog is proven on. */
const SCRATCH_NAME = 'ZZ E2E Scratch Bench';

const SKU_SHAPE = /^UK-FUR-\d{4,}$/;
const PHOTO = 'tests/e2e/fixtures/dining-table.png';

const run = promisify(execFile);

/** Load local test env files before deciding whether a real Pinata round trip is possible. */
function hasPinataCredentials(): boolean {
  loadTestEnv();
  return Boolean(process.env.PINATA_JWT && process.env.PINATA_GATEWAY);
}


/* --------------------------------------------------------------- database -- */

async function withDb<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  loadTestEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set; see docs/ENVIRONMENT.md.');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  slug: string;
  status: string;
  price_kobo: string;
  quantity: number | null;
  reserved: number | null;
};

async function readProduct(slugOrName: string): Promise<ProductRow | null> {
  return withDb(async (client) => {
    const { rows } = await client.query<ProductRow>(
      `SELECT p.id, p.sku, p.name, p.slug, p.status, p.price_kobo::text AS price_kobo,
              i.quantity, i.reserved
         FROM products p
         LEFT JOIN inventory i ON i.product_id = p.id AND i.variant_id IS NULL
        WHERE p.slug = $1 OR p.name = $1`,
      [slugOrName],
    );
    return rows[0] ?? null;
  });
}

/**
 * Remove what this suite created.
 *
 * Runs before the suite as well as after, because a crashed run would otherwise
 * leave the product holding the slug this test asserts exactly, and the next run
 * would be handed `modern-6-seater-dining-table-2` and fail on a name it never
 * chose. Refuses to touch anything with an order against it: that is not this
 * suite's product, whatever it is called.
 */
async function wipe(email: string): Promise<void> {
  await withDb(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `SELECT p.id
         FROM products p
        WHERE (p.slug = $1 OR p.name = $1 OR p.name LIKE 'ZZ E2E %')
          AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id)`,
      [PRODUCT_SLUG],
    );
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await client.query(
        `DELETE FROM carts WHERE id IN (SELECT cart_id FROM cart_items WHERE product_id = ANY($1::uuid[]))`,
        [ids],
      );
      await client.query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, [ids]);
      await client.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [ids]);
    }
    // After the products: product_media.media_id is ON DELETE RESTRICT, which
    // is what keeps a real image when its listing goes.
    await client.query(`DELETE FROM media_assets WHERE filename = 'dining-table.png'`);

    // The account goes too. It is an ADMIN with a password written down in this
    // file, and leaving it in place would mean any database this suite has ever
    // touched carries a privileged account whose credentials are in the
    // repository. Sessions, carts and audit actor references all follow it by
    // foreign key; the audit rows keep `actor_email`, so the record of what it
    // did survives the account.
    await client.query(`DELETE FROM rate_limits WHERE identifier = $1`, [email]);
    await client.query(`DELETE FROM users WHERE email = $1`, [email]);
  });
}

/**
 * Forget this one account's failed-login window.
 *
 * `signIn` allows five attempts per email per fifteen minutes, which is the
 * right production number and makes the suite unrepeatable: two sign-ins a run
 * means a third run inside the window is refused, and the symptom is an
 * unexplained "heading not found" rather than "you are locked out".
 *
 * Only this suite's own email bucket is cleared — the same scope as the order
 * suite deleting its own sequence rows. The per-IP bucket is left exactly as it
 * is, so the limiter is still doing its job during the run.
 */
async function clearLoginThrottle(email: string): Promise<void> {
  await withDb(async (client) => {
    await client.query(`DELETE FROM rate_limits WHERE bucket = 'login' AND identifier = $1`, [
      email,
    ]);
  });
}

/* ------------------------------------------------------------- the browser -- */

/**
 * Sign in as an administrator.
 *
 * The account is made by `npm run create-admin`, the same entry point an
 * operator uses, rather than by an INSERT of a hash this file computed. On a
 * second run the script finds the account and reports "Nothing to do", so the
 * password set by the first run keeps working.
 */
async function signInAsAdmin(page: Page, email: string): Promise<void> {
  await clearLoginThrottle(email);
  await page.goto('/signin?next=%2Fadmin%2Fcatalogue');
  // The sign-in page opens on the phone-code welcome step; email is one of
  // its offered routes. Walk the same steps a staff member would.
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  // Named separately from the catalogue heading below, so a refusal reads as
  // itself instead of as a missing page.
  await expect(
    page.getByRole('status').filter({ hasText: /too many|try again/i }),
  ).toHaveCount(0);

  // Landing on the catalogue is itself the proof the guard accepted the role:
  // `requireStaff()` runs before any admin page renders.
  await expect(page.getByRole('heading', { name: 'Catalogue', exact: true })).toBeVisible();
}

/** The row for a SKU in the admin table. */
function rowFor(page: Page, sku: string) {
  return page.locator(`tr[data-sku="${sku}"]`);
}

/**
 * Both projects need the admin account; only the project that creates products
 * may delete them.
 *
 * `fullyParallel` means the phone-width test can be running while the workflow
 * is mid-flight, and a wipe from that worker would delete the product the other
 * one is still asserting on. So the destructive half is scoped to the project
 * that owns those rows.
 */
test.beforeAll(async ({}, testInfo) => {
  const email = adminEmail(testInfo.project.name);
  if (testInfo.project.name === 'desktop') await wipe(email);
  else await withDb(async (client) => {
    await client.query(`DELETE FROM rate_limits WHERE identifier = $1`, [email]);
    await client.query(`DELETE FROM users WHERE email = $1`, [email]);
  });
  loadTestEnv();
  const { stdout } = await run('npm', ['run', '--silent', 'create-admin', '--', email, ADMIN_NAME], {
    cwd: process.cwd(),
    env: { ...process.env, ADMIN_PASSWORD },
  });
  // Said out loud: on a fresh database this creates the account, and on a
  // second run it says so and changes nothing.
  console.log(`[e2e] admin fixture: ${stdout.trim().split('\n').pop()}`);
});

test.afterAll(async ({}, testInfo) => {
  const email = adminEmail(testInfo.project.name);
  if (testInfo.project.name === 'desktop') await wipe(email);
  else await withDb(async (client) => {
    await client.query(`DELETE FROM rate_limits WHERE identifier = $1`, [email]);
    await client.query(`DELETE FROM users WHERE email = $1`, [email]);
  });
});

test.describe('Admin → Catalogue', () => {
  test.describe.configure({ mode: 'serial' });

  test('creates, edits, publishes, disables and deletes a product', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'Asserts the exact generated slug, so it must be the only claimant of that name.',
    );
    test.setTimeout(180_000);

    let sku = '';

    await test.step('1. sign in as an administrator', async () => {
      await signInAsAdmin(page, adminEmail(testInfo.project.name));
    });

    await test.step('2. open Add product', async () => {
      await page.getByRole('link', { name: 'Add product' }).click();
      await expect(page).toHaveURL(/\/admin\/catalogue\/new$/);
      await expect(page.getByRole('heading', { name: '1. Product information' })).toBeVisible();
      // There is no box to type either identifier into. Asserted rather than
      // assumed: this is the requirement, not a detail of the layout.
      await expect(page.locator('input[name="sku"]')).toHaveCount(0);
      await expect(page.locator('input[name="slug"]')).toHaveCount(0);
    });

    await test.step('3. type the product name', async () => {
      await page.getByLabel('Product name').fill(PRODUCT_NAME);
    });

    await test.step('4. choose a Furniture category', async () => {
      // The current PremiumSelect exposes category grouping through option
      // metadata, not native <optgroup> elements. Select the department by its
      // actual option label instead of depending on obsolete markup.
      const category = page.locator('select[name="categoryId"] option').filter({
        hasText: /^Furniture$/,
      });
      await expect(category).toHaveCount(1);
      await page.selectOption('select[name="categoryId"]', { label: 'Furniture' });
      await expect(page.locator('select[name="categoryId"]')).not.toHaveValue('');
    });

    await test.step('5. the SKU is generated, shown read-only, and carries the department', async () => {
      const preview = page.getByTestId('sku-preview');
      await expect(preview).toBeVisible();
      await expect(preview).toHaveAttribute('readonly', '');
      await expect(preview).toHaveValue(SKU_SHAPE);
    });

    await test.step('6. the web address is generated from the name', async () => {
      const preview = page.getByTestId('slug-preview');
      await expect(preview).toHaveAttribute('readonly', '');
      await expect(preview).toHaveValue(`/p/${PRODUCT_SLUG}`);
    });

    await test.step('7. enter the price', async () => {
      await page.getByLabel('Price (₦)').fill('450000');
    });

    await test.step('8. enter the opening stock', async () => {
      await page.getByLabel('Opening stock').fill('10');
    });

    await test.step('9. add Kano delivery, two to three hours', async () => {
      await page.getByRole('button', { name: '+ Add state delivery' }).click();
      await page.getByLabel('Delivery state, row 1').selectOption('Kano');
      await page.getByLabel('Delivery fee, row 1').fill('2500');
      await page.getByLabel('Duration unit, row 1').selectOption('hours');
      await page.getByLabel('Fastest time, row 1').fill('2');
      await page.getByLabel('Slowest time, row 1').fill('3');
    });

    await test.step('10. add a second state, measured in days', async () => {
      await page.getByRole('button', { name: '+ Add state delivery' }).click();
      await page.getByLabel('Delivery state, row 2').selectOption('Lagos');
      await page.getByLabel('Delivery fee, row 2').fill('12000');
      await page.getByLabel('Duration unit, row 2').selectOption('days');
      await page.getByLabel('Fastest time, row 2').fill('2');
      await page.getByLabel('Slowest time, row 2').fill('4');
      // The same state twice is refused in the picker itself, so the admin
      // cannot build a body the server would have to reject.
      await expect(
        page.getByLabel('Delivery state, row 2').locator('option[value="Kano"]'),
      ).toBeDisabled();
    });

    await test.step('11. upload a photograph when the media provider is configured', async () => {
      if (!hasPinataCredentials()) {
        console.info('[e2e] Pinata credentials are absent; skipping only the external media round trip.');
        return;
      }

      await page.getByTestId('media-input').setInputFiles(PHOTO);
      // The upload is a real round trip to the media service; the row only
      // reports done when the server has answered with an id and a CID.
      await expect(page.locator('[data-status="done"]')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('dining-table.png')).toBeVisible();
    });

    await test.step('12. save it as a draft', async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      // Creating lands on the new product's own page, which is where the
      // admin's next job — images, delivery, publishing — actually is.
      await expect(page).toHaveURL(/\/admin\/catalogue\/[0-9a-f-]{36}\?created=1$/, {
        timeout: 30_000,
      });
      await expect(page.getByRole('heading', { name: PRODUCT_NAME })).toBeVisible();
    });

    await test.step('13. it is in the catalogue, and in the database as a draft', async () => {
      const product = await readProduct(PRODUCT_SLUG);
      expect(product, 'the product should exist in the database').not.toBeNull();
      if (!product) return;
      sku = product.sku;

      expect(product.sku).toMatch(SKU_SHAPE);
      expect(product.slug).toBe(PRODUCT_SLUG);
      expect(product.name).toBe(PRODUCT_NAME);
      expect(product.status).toBe('DRAFT');
      // ₦450,000 in integer kobo, exactly.
      expect(product.price_kobo).toBe('45000000');
      expect(product.quantity).toBe(10);

      // The hours survived as minutes. This is the assertion the whole delivery
      // feature exists for: '2-3 hours' as a string could not be stored, and
      // whole days could not express it at all.
      const rules = await withDb(async (client) => {
        const { rows } = await client.query<{
          state: string;
          fee_kobo: string;
          min_duration_minutes: number;
          max_duration_minutes: number;
        }>(
          `SELECT state, fee_kobo::text AS fee_kobo, min_duration_minutes, max_duration_minutes
             FROM product_delivery_options WHERE product_id = $1 ORDER BY state`,
          [product.id],
        );
        return rows;
      });
      expect(rules).toEqual([
        { state: 'Kano', fee_kobo: '250000', min_duration_minutes: 120, max_duration_minutes: 180 },
        { state: 'Lagos', fee_kobo: '1200000', min_duration_minutes: 2880, max_duration_minutes: 5760 },
      ]);

      // The image is attached, and it is the one that was pinned.
      const media = await withDb(async (client) => {
        const { rows } = await client.query<{ cid: string; filename: string; status: string }>(
          `SELECT m.cid, m.filename, m.status
             FROM product_media pm JOIN media_assets m ON m.id = pm.media_id
            WHERE pm.product_id = $1`,
          [product.id],
        );
        return rows;
      });
      if (hasPinataCredentials()) {
        expect(media).toHaveLength(1);
        expect(media[0]?.filename).toBe('dining-table.png');
        expect(media[0]?.status).toBe('READY');
        expect(media[0]?.cid).toMatch(/^[a-z0-9]{40,}$/);
      } else {
        expect(media).toHaveLength(0);
      }

      // And it reads correctly on the row the admin sees.
      await page.goto('/admin/catalogue');
      const row = rowFor(page, sku);
      await expect(row).toBeVisible();
      await expect(row.locator('td[data-label="Status"]')).toHaveText('Draft');
      await expect(row.locator('td[data-label="Price"]')).toHaveText('\u20a6450,000');
      // The stock column is the "Update stock" control itself, so the figure to
      // read is the one in the box — and it is `quantity`, not availability.
      // Those were once different numbers in the same row, which is how an
      // admin writes off units that are promised to an open order.
      await expect(row.getByTestId('stock-input')).toHaveValue('10');
      await expect(row.locator('td[data-label="Reserved"]')).toHaveText('0');
      await expect(row.locator('td[data-label="Available"]')).toHaveText('10');
      await expect(row.locator('td[data-label="Delivery"]')).toContainText('2');
      await expect(row.locator('td[data-label="Media"]')).toContainText(hasPinataCredentials() ? '1' : '0');
    });

    await test.step('14. open it for editing', async () => {
      await rowFor(page, sku).getByRole('link', { name: PRODUCT_NAME }).click();
      await expect(page.getByRole('heading', { name: PRODUCT_NAME })).toBeVisible();
      // The SKU is shown, and there is no way to change it.
      await expect(page.getByText(sku, { exact: true }).first()).toBeVisible();
      await expect(page.locator('input[name="sku"]')).toHaveCount(0);
    });

    await test.step('15. change the stock figure', async () => {
      await page.getByTestId('stock-input').fill('4');
      await page.getByTestId('stock-save').click();
      await expect(page.getByRole('status').filter({ hasText: 'Stock' })).toBeVisible({
        timeout: 30_000,
      });

      const product = await readProduct(PRODUCT_SLUG);
      expect(product?.quantity).toBe(4);

      // An adjustment leaves a trace, with a reason and an author.
      const movements = await withDb(async (client) => {
        const { rows } = await client.query<{ delta: number; reason: string }>(
          `SELECT m.delta, m.reason
             FROM inventory_movements m JOIN inventory i ON i.id = m.inventory_id
            WHERE i.product_id = $1`,
          [product?.id],
        );
        return rows;
      });
      expect(movements).toEqual([{ delta: -6, reason: 'ADJUSTMENT' }]);
    });

    await test.step('16. publish it, and check the storefront will sell it', async () => {
      await page.selectOption('select[name="status"]', 'PUBLISHED');
      await page.getByTestId('save-product').click();
      // Scoped to the edit form, and to its own word. The stock control above
      // is a separate form and its "Stock updated." message from step 15 is
      // still on the page, so an unscoped `role="status"` would already be
      // satisfied and the database would be read before the save landed.
      await expect(
        page
          .locator('form')
          .filter({ has: page.getByTestId('save-product') })
          .getByRole('status'),
      ).toHaveText('Saved.', { timeout: 30_000 });
      expect((await readProduct(PRODUCT_SLUG))?.status).toBe('PUBLISHED');

      const response = await page.goto(`/p/${PRODUCT_SLUG}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { name: PRODUCT_NAME })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();
      await expect(page.getByText('₦450,000')).toBeVisible();
    });

    await test.step('17. disable it', async () => {
      await page.goto('/admin/catalogue');
      await rowFor(page, sku).getByTestId('status-ARCHIVED').click();
      await expect(rowFor(page, sku).locator('td[data-label="Status"]')).toHaveText('Disabled', {
        timeout: 30_000,
      });
      expect((await readProduct(PRODUCT_SLUG))?.status).toBe('ARCHIVED');
    });

    await test.step('18. the storefront will no longer sell it', async () => {
      const response = await page.goto(`/p/${PRODUCT_SLUG}`);
      expect(response?.status()).toBe(404);
      // Not reachable from the shop either, so there is no route to a basket.
      await page.goto('/shop');
      await expect(page.getByRole('link', { name: PRODUCT_NAME })).toHaveCount(0);
    });

    await test.step('19. permanent deletion is refused, and disabling is offered instead', async () => {
      // It has a stock history now — step 15 wrote an adjustment — and that is
      // a record of something that happened. Deleting the product would take
      // the meaning of that record with it, so the dialog says so.
      await page.goto('/admin/catalogue');
      await rowFor(page, sku).getByTestId('open-delete').click();

      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Permanent deletion unavailable')).toBeVisible();
      await expect(dialog.getByText(sku, { exact: true })).toBeVisible();
      await expect(dialog.getByTestId('confirm-delete')).toHaveCount(0);
      await expect(dialog.getByTestId('disable-instead')).toBeVisible();

      await page.keyboard.press('Escape');
      // Still there, which is the whole point of the refusal.
      expect(await readProduct(PRODUCT_SLUG)).not.toBeNull();
    });

    await test.step('20. a product nothing points at can be deleted, and really is', async () => {
      // The other branch of the same dialog, on a product with no history: no
      // stock, no images, no adjustments, nothing sold.
      await page.goto('/admin/catalogue/new');
      await page.getByLabel('Product name').fill(SCRATCH_NAME);
      // PremiumSelect keeps a native select for form submission and
      // accessibility; its categories are flat options with metadata rather
      // than legacy HTML optgroups.
      await expect(
        page.locator('select[name="categoryId"] option').filter({ hasText: /^Furniture$/ }),
      ).toHaveCount(1);
      await page.selectOption('select[name="categoryId"]', { label: 'Furniture' });
      await page.getByLabel('Price (₦)').fill('1000');
      await page.getByLabel('Opening stock').fill('0');
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page).toHaveURL(/\/admin\/catalogue\/[0-9a-f-]{36}\?created=1$/, {
        timeout: 30_000,
      });
      await page.goto('/admin/catalogue');

      const scratch = await readProduct(SCRATCH_NAME);
      expect(scratch).not.toBeNull();
      if (!scratch) return;

      await rowFor(page, scratch.sku).getByTestId('open-delete').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Permanently delete this product?')).toBeVisible();
      // The code appears twice on purpose: once naming the product, and once in
      // the sentence promising it will not be reissued to another one.
      await expect(dialog.getByText(scratch.sku, { exact: true })).toHaveCount(2);
      await expect(dialog.getByText('will not be reissued')).toBeVisible();
      await dialog.getByTestId('confirm-delete').click();

      await expect(page).toHaveURL(/\/admin\/catalogue\?deleted=1$/, { timeout: 30_000 });
      await expect(rowFor(page, scratch.sku)).toHaveCount(0);
      // The row is gone from the database, not merely from the table.
      expect(await readProduct(SCRATCH_NAME)).toBeNull();

      // And the record of the deletion outlived the thing deleted.
      const audited = await withDb(async (client) => {
        const { rows } = await client.query<{ action: string }>(
          `SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`,
          [scratch.id],
        );
        return rows.map((row) => row.action);
      });
      expect(audited).toContain('product.deleted');
    });
  });

  test('the catalogue table stays readable at phone width', async ({ page }, testInfo) => {
    // Creates nothing, so this is safe on every project — and at 412px the
    // table becomes cards, which is the only way eleven columns of stock
    // figures are legible on a phone. A horizontal scrollbar hiding the stock
    // column is how an admin oversells.
    await signInAsAdmin(page, adminEmail(testInfo.project.name));

    const firstRow = page.locator('tr[data-sku]').first();
    await expect(firstRow).toBeVisible();

    const width = page.viewportSize()?.width ?? 0;
    if (width <= 860) {
      // Each cell carries its own label, because the header row is hidden.
      await expect(firstRow.locator('td[data-label="Stock"]')).toBeVisible();
      await expect(firstRow.locator('td[data-label="Available"]')).toBeVisible();
      await expect(page.locator('thead')).toBeHidden();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'the page must not scroll sideways on a phone').toBeLessThanOrEqual(1);
    } else {
      await expect(page.locator('thead')).toBeVisible();
    }
  });
});
