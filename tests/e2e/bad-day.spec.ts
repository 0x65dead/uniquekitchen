import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { createVariantFixture, removeFixtures } from '../support/fixtures';

/**
 * The customer on a bad day — brief §2.8.
 *
 * Every other spec drives the application on a fast, idle machine. This one
 * drives it the way the market it is built for actually arrives: a mid-range
 * Android phone on unreliable 4G, with a CPU four times slower than this box,
 * a connection that drops mid-purchase, and a person who taps twice because
 * nothing appeared to happen the first time.
 *
 * Throttling is applied over CDP rather than by intercepting routes, so the
 * delay lands on every byte — documents, RSC payloads, chunks and server-action
 * round-trips alike — instead of only on the requests a handler remembered to
 * slow down.
 *
 * The values are Lighthouse's own "Slow 4G" mobile preset, so these runs and
 * the numbers in `docs/ui-overhaul/audit/baseline-lighthouse-axe.md` describe
 * the same simulated customer.
 */

/** Lighthouse's Slow 4G: 1.6 Mbit/s down, 750 Kbit/s up, 150 ms RTT. */
const SLOW_4G = {
  offline: false,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
  latency: 150,
};

const CPU_SLOWDOWN = 4;

/**
 * Slow the network and the CPU for the rest of the test.
 *
 * Returns the CDP session so a test can lift or change the conditions later —
 * going offline is the same call with `offline: true`, which is the only honest
 * way to simulate a dropped connection: `context.setOffline` leaves the CPU
 * fast and the throttling state inconsistent with what the page already has in
 * flight.
 */
async function beBadDay(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
  return cdp;
}

/**
 * The header cart count.
 *
 * The badge is a server component that renders nothing at all when the cart is
 * empty, so "no digits" means zero rather than "not loaded yet". Reading the
 * whole link's text and pulling the number out of it survives the CSS-module
 * hash on the badge's own class.
 */
async function cartCount(page: Page): Promise<number> {
  const text = await page.getByTestId('header-cart').first().innerText();
  const digits = text.match(/\d+/);
  return digits ? Number(digits[0]) : 0;
}

/** Wait for the count to settle on a value: the badge arrives on an RSC round-trip. */
async function expectCartCount(page: Page, expected: number) {
  await expect
    .poll(() => cartCount(page), {
      message: `header cart count should reach ${expected}`,
      timeout: 90_000,
      intervals: [500, 1_000, 2_000],
    })
    .toBe(expected);
}

/**
 * A published product that has variants, and one that does not.
 *
 * Discovered from the running catalogue rather than hard-coded, because a seeded
 * slug is not a contract and a spec that pins one fails for a reason that has
 * nothing to do with the behaviour under test. Discovery runs unthrottled: it is
 * setup, not the thing being measured.
 *
 * ── The variant product is ours ───────────────────────────────────────────
 *
 * Discovery alone is not enough any more. This catalogue has 54 products, 52
 * archived, and the two published ones have no variants between them — so this
 * file's precondition could not be met, four tests failed and twelve never ran.
 * The progressive-enhancement gate was dark.
 *
 * So the suite brings its own: `createVariantFixture` adds one published,
 * in-stock product with three active variants before discovery, and `afterAll`
 * removes it. The owner's products are never published, unarchived or edited to
 * make this pass. Discovery still runs exactly as it did, and finds the fixture
 * the same way it would find anything else — nothing below this block changed,
 * including every assertion.
 *
 * One fixture **per worker**, not per project: `beforeAll` runs in every worker
 * that receives any of this file's tests, so a project-wide SKU made two workers
 * race on the same insert. Per worker also means no two workers draw down the
 * same stock.
 */
let withVariants = '';
let withoutVariants = '';
let fixtureProject = '';
let fixtureWorker = 0;

test.beforeAll(async ({ browser }, testInfo) => {
  /*
   * This hook does more than it used to: a round trip to Postgres to build the
   * fixture, then a page load per candidate product to discover one with
   * variants and one without. Under the full suite, with every project's workers
   * driving the same server, that overran the default 60 s and took the whole
   * file down with it — on `desktop` only, while `mobile` passed, which is the
   * signature of load rather than a bug. The work is setup, not the thing being
   * measured, so it gets room rather than a stopwatch.
   */
  testInfo.setTimeout(180_000);
  fixtureProject = testInfo.project.name;
  fixtureWorker = testInfo.parallelIndex;
  await createVariantFixture(fixtureProject, fixtureWorker);

  const page = await browser.newPage();
  await page.goto('/shop', { waitUntil: 'load' });
  const hrefs = await page
    .locator('[data-testid="product-card"] a[href^="/p/"]')
    .evaluateAll((links) => [
      ...new Set(links.map((link) => link.getAttribute('href') ?? '').filter(Boolean)),
    ]);

  for (const href of hrefs) {
    if (withVariants && withoutVariants) break;
    await page.goto(href, { waitUntil: 'load' });
    const hasSelect = (await page.locator('select[name="variantId"]').count()) > 0;
    // Only products that can actually be bought are useful here: a sold-out one
    // has a disabled button, and the test would be asserting the wrong refusal.
    const buyable = await page
      .getByRole('button', { name: /add to cart/i })
      .isEnabled()
      .catch(() => false);
    if (!buyable) continue;
    if (hasSelect && !withVariants) withVariants = href;
    if (!hasSelect && !withoutVariants) withoutVariants = href;
  }

  await page.close();
  expect(withVariants, 'the catalogue should publish a buyable product with variants').toBeTruthy();
  expect(withoutVariants, 'the catalogue should publish a buyable product without variants').toBeTruthy();
});

/**
 * Take this worker's fixture away again.
 *
 * `products` cascades to variants, inventory, cart items and media, while
 * `order_items.product_id` is `ON DELETE SET NULL` — so the orders this file
 * really placed keep their history and their own snapshot of what was bought.
 * Nothing here deletes an order or an order item.
 *
 * That every fixture row is gone is asserted in `global-teardown.ts`, which is
 * the only place that runs after all workers have finished.
 */
test.afterAll(async () => {
  await removeFixtures(fixtureProject, fixtureWorker);
});

/**
 * Choose the first option that is neither the placeholder nor sold out, and do
 * not return until React has registered the choice.
 *
 * The wait is on `defaultSelected` moving to the chosen option, which nothing
 * but the component's own effect does. That makes it a precise hydration signal
 * instead of a sleep, and it asserts the mechanism that protects the choice from
 * React 19's post-action form reset — so a test using this helper cannot pass
 * while that protection is missing.
 */
async function chooseVariant(page: Page): Promise<string> {
  const select = page.locator('select[name="variantId"]');
  const value = await select
    .locator('option:not([disabled])')
    .first()
    .evaluate((option) => (option as HTMLOptionElement).value);
  expect(value, 'a variant product should have at least one sellable option').toBeTruthy();
  await select.selectOption(value);
  await expect
    .poll(
      () =>
        select.evaluate(
          (node) =>
            [...(node as HTMLSelectElement).options].find((option) => option.defaultSelected)
              ?.value ?? null,
        ),
      { message: 'the component should pin the chosen option as the attribute default', timeout: 60_000 },
    )
    .toBe(value);
  return value;
}

test.describe('a customer on a bad day', () => {
  test('product card media navigates to the product page', async ({ page }) => {
    await page.goto('/shop', { waitUntil: 'load' });
    const card = page.getByTestId('product-card').first();
    await expect(card.getByTestId('product-media-link')).toHaveCount(1);
    const href = await card.getByTestId('product-media-link').getAttribute('href');
    expect(href).toMatch(/^\/p\//);
    await card.getByTestId('product-media-link').click();
    await expect(page).toHaveURL(/\/p\/[^/?#]+$/);
  });

  test('renders exactly one canonical header cart control', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.getByTestId('header-cart')).toHaveCount(1);
    await expect(page.getByTestId('header-cart').first()).toHaveAttribute('aria-haspopup', 'dialog');
  });


  // Slow 4G plus a 4x CPU makes every journey several seconds of real waiting.
  test.slow();

  test('a variant product can be bought on Slow 4G with a 4x slower CPU', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    // The button must work once hydrated *or* before it — the form posts
    // natively either way — so this waits for the control, not for hydration.
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();

    await chooseVariant(page);
    await page.getByRole('button', { name: /add to cart/i }).click();

    await expect(page.getByRole('status')).toContainText(/added/i, { timeout: 90_000 });
    await expectCartCount(page, 1);
  });

  /**
   * The regression guard for the React 19 form-reset trap.
   *
   * React resets an uncontrolled field to its attribute default once a form
   * action resolves. When the variant select was uncontrolled it snapped back to
   * "Choose an option" the moment the first add succeeded, and because it is
   * `required` the second tap was refused by native validation — which renders
   * nothing into the page. The form's own status line still read "Added to your
   * cart" from the first add, so the customer was told twice that it worked and
   * got one item.
   *
   * This is the test that catches it: the assertion is on the cart count, not on
   * the message, because the message was never the thing that lied — it was
   * telling the truth about a different add.
   */
  test('tapping add to cart twice adds two, and the choice is not silently lost', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    const chosen = await chooseVariant(page);
    const add = page.getByRole('button', { name: /add to cart/i });

    await add.click();
    await expectCartCount(page, 1);

    // The mechanism, asserted directly: the selection must survive the action.
    await expect(page.locator('select[name="variantId"]')).toHaveValue(chosen);

    // The second tap, with no re-choosing — exactly what a customer does.
    await add.click();
    await expectCartCount(page, 2);
  });

  test('a double tap on a product without variants is not swallowed', async ({ context, page }) => {
    await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    const add = page.getByRole('button', { name: /add to cart/i });

    await add.click();
    await expectCartCount(page, 1);
    await add.click();
    await expectCartCount(page, 2);
  });

  /**
   * The customer who is faster than the JavaScript.
   *
   * No waiting for hydration: choose and tap as soon as the markup exists, which
   * on a slow phone is what an impatient person does and what the server-action
   * `<form>` is designed to survive. It must add the item whichever side of
   * hydration the taps land on — and the component must not "correct" a choice
   * React did not see the customer make.
   */
  test('choosing and tapping before the JavaScript lands still adds the item', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'commit' });
    const select = page.locator('select[name="variantId"]');
    await select.waitFor({ state: 'attached', timeout: 90_000 });
    const value = await select
      .locator('option:not([disabled])')
      .first()
      .evaluate((option) => (option as HTMLOptionElement).value);
    await select.selectOption(value);
    await page.getByRole('button', { name: /add to cart/i }).click();

    await expectCartCount(page, 1);
  });

  test('the back button comes back to a page that still works, with the cart intact', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.goto('/cart', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/cart/i);

    await page.goBack({ waitUntil: 'load' });

    // Every route in this build is dynamic, so `cache-control: no-store` denies
    // the page bfcache and the back button is a full round trip. It must still
    // arrive as a working page rather than a shell: the control has to be
    // usable again, and the cart must not have been lost on the way.
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled({
      timeout: 90_000,
    });
    await expectCartCount(page, 1);
  });

  test('a refresh in the middle of shopping keeps the cart', async ({ context, page }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    await chooseVariant(page);
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.reload({ waitUntil: 'load' });

    // The cart is server-side and keyed on a cookie, so a refresh must not lose
    // it. The selection is client state and is expected to be gone — that is the
    // difference between the two, and it is why the cart count is what is checked.
    await expectCartCount(page, 1);
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();
  });

  /**
   * The same trap, on the page where it costs the most.
   *
   * `CheckoutForm` protects its delivery-state select from React 19's form reset
   * by re-asserting the attribute default — but it derived that default purely
   * from the server's echo, which is still empty for a state chosen *before*
   * hydration. It therefore wrote the empty value back over the customer's
   * choice, and since the control is `required`, "Place order" was then refused
   * by native validation with nothing rendered into the page: a dead button, on
   * the last screen before payment.
   *
   * Choosing a delivery state before the JavaScript lands is not an exotic case
   * on the connection this shop is built for — "Update totals" is a real,
   * visible button precisely so the no-JavaScript path works.
   *
   * The assertion is not only that the value survives, but that it is still
   * usable: the totals must actually re-price to the chosen state.
   */
  test('a delivery state chosen before the JavaScript lands is not erased', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    // `/checkout` redirects away from an empty cart, so buy something first.
    await page.goto(withoutVariants, { waitUntil: 'load' });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.goto('/checkout', { waitUntil: 'commit' });
    const state = page.locator('select[name="deliveryAddress.state"]');
    await state.waitFor({ state: 'attached', timeout: 90_000 });
    const chosen = await state
      .locator('option:not([disabled])')
      .nth(1)
      .evaluate((option) => (option as HTMLOptionElement).value);
    expect(chosen, 'the checkout should offer a delivery state').toBeTruthy();
    await state.selectOption(chosen);

    // Long enough for hydration to have run and done its damage if it is going to.
    await page.waitForTimeout(8_000);
    await expect(state, 'hydration must not erase a choice made before it').toHaveValue(chosen);

    /*
     * And the choice must still be usable, not merely present. Until a state is
     * priced the summary's delivery cell reads "Choose your state"; once the
     * server has quoted it, it reads a fee or "Free". Asserting the cell rather
     * than a zone name keeps this independent of which zone covers the state
     * the harness happened to pick.
     */
    const deliveryAmount = page
      .locator('dt', { hasText: /^Delivery/ })
      .first()
      .locator('xpath=following-sibling::dd[1]');
    await page.getByRole('button', { name: /update totals/i }).click();
    await expect(deliveryAmount, 'the chosen state should price delivery').toHaveText(
      /₦|free/i,
      { timeout: 90_000 },
    );

    // The reset that follows that round-trip must not erase it either.
    await expect(state).toHaveValue(chosen);
  });

  /**
   * A dropped connection, which on the target market's networks is routine.
   *
   * The invariant is narrow on purpose, because only one thing here is
   * non-negotiable: the shop must never say an item was added when it was not.
   * Everything else about a failed round-trip is a quality-of-recovery question.
   *
   * What actually happens today is recorded in `BACKLOG.md` as RESIL-1: the
   * failed server action escalates to the root `app/error.tsx` boundary, so the
   * page body is replaced by "Something went wrong" and a "Try again" button.
   * The header and departments survive; the product and its buy button do not.
   * That is honest but heavy-handed — an inline "we could not reach the shop"
   * beside the button would keep the customer where they were.
   *
   * So the second assertion is deliberately written against the requirement
   * rather than the implementation: the customer must not be stranded. A
   * "Try again" boundary satisfies it, and so would an inline retry, which means
   * this test keeps passing when RESIL-1 is fixed instead of having to be
   * rewritten to permit the improvement.
   */
  test('losing the connection mid-purchase never claims a sale that did not happen', async ({
    context,
    page,
  }) => {
    const cdp = await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();
    await expectCartCount(page, 0);

    // The connection drops once the page is loaded and hydrated, which is when a
    // real one usually does: the customer is looking at a working page.
    await cdp.send('Network.emulateNetworkConditions', { ...SLOW_4G, offline: true });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await page.waitForTimeout(8_000);

    // Nothing anywhere may claim the item was added. Matched across the whole
    // page rather than on the status element, because an empty status paragraph
    // is not in the accessibility tree at all and cannot be read.
    await expect(page.getByText(/added to your cart/i)).toHaveCount(0);
    expect(await cartCount(page), 'an unreachable server must not add to the cart').toBe(0);

    // And the customer must not be stranded: either the form is still usable, or
    // there is an explicit way back.
    const recovery = page
      .getByRole('button', { name: /add to cart/i })
      .or(page.getByRole('button', { name: /try again/i }))
      .or(page.getByRole('link', { name: /^cart$/i }));
    await expect(recovery.first()).toBeVisible();

    // Once the connection returns, the shop must work again.
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
    await page.goto(withoutVariants, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled({
      timeout: 90_000,
    });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);
  });
});
));
  });

  test('renders exactly one canonical header cart control', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.getByTestId('header-cart')).toHaveCount(1);
    await expect(page.getByTestId('header-cart').first()).toHaveAttribute('aria-haspopup', 'dialog');
  });


  // Slow 4G plus a 4x CPU makes every journey several seconds of real waiting.
  test.slow();

  test('a variant product can be bought on Slow 4G with a 4x slower CPU', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    // The button must work once hydrated *or* before it — the form posts
    // natively either way — so this waits for the control, not for hydration.
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();

    await chooseVariant(page);
    await page.getByRole('button', { name: /add to cart/i }).click();

    await expect(page.getByRole('status')).toContainText(/added/i, { timeout: 90_000 });
    await expectCartCount(page, 1);
  });

  /**
   * The regression guard for the React 19 form-reset trap.
   *
   * React resets an uncontrolled field to its attribute default once a form
   * action resolves. When the variant select was uncontrolled it snapped back to
   * "Choose an option" the moment the first add succeeded, and because it is
   * `required` the second tap was refused by native validation — which renders
   * nothing into the page. The form's own status line still read "Added to your
   * cart" from the first add, so the customer was told twice that it worked and
   * got one item.
   *
   * This is the test that catches it: the assertion is on the cart count, not on
   * the message, because the message was never the thing that lied — it was
   * telling the truth about a different add.
   */
  test('tapping add to cart twice adds two, and the choice is not silently lost', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    const chosen = await chooseVariant(page);
    const add = page.getByRole('button', { name: /add to cart/i });

    await add.click();
    await expectCartCount(page, 1);

    // The mechanism, asserted directly: the selection must survive the action.
    await expect(page.locator('select[name="variantId"]')).toHaveValue(chosen);

    // The second tap, with no re-choosing — exactly what a customer does.
    await add.click();
    await expectCartCount(page, 2);
  });

  test('a double tap on a product without variants is not swallowed', async ({ context, page }) => {
    await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    const add = page.getByRole('button', { name: /add to cart/i });

    await add.click();
    await expectCartCount(page, 1);
    await add.click();
    await expectCartCount(page, 2);
  });

  /**
   * The customer who is faster than the JavaScript.
   *
   * No waiting for hydration: choose and tap as soon as the markup exists, which
   * on a slow phone is what an impatient person does and what the server-action
   * `<form>` is designed to survive. It must add the item whichever side of
   * hydration the taps land on — and the component must not "correct" a choice
   * React did not see the customer make.
   */
  test('choosing and tapping before the JavaScript lands still adds the item', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'commit' });
    const select = page.locator('select[name="variantId"]');
    await select.waitFor({ state: 'attached', timeout: 90_000 });
    const value = await select
      .locator('option:not([disabled])')
      .first()
      .evaluate((option) => (option as HTMLOptionElement).value);
    await select.selectOption(value);
    await page.getByRole('button', { name: /add to cart/i }).click();

    await expectCartCount(page, 1);
  });

  test('the back button comes back to a page that still works, with the cart intact', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.goto('/cart', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/cart/i);

    await page.goBack({ waitUntil: 'load' });

    // Every route in this build is dynamic, so `cache-control: no-store` denies
    // the page bfcache and the back button is a full round trip. It must still
    // arrive as a working page rather than a shell: the control has to be
    // usable again, and the cart must not have been lost on the way.
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled({
      timeout: 90_000,
    });
    await expectCartCount(page, 1);
  });

  test('a refresh in the middle of shopping keeps the cart', async ({ context, page }) => {
    await beBadDay(context, page);

    await page.goto(withVariants, { waitUntil: 'load' });
    await chooseVariant(page);
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.reload({ waitUntil: 'load' });

    // The cart is server-side and keyed on a cookie, so a refresh must not lose
    // it. The selection is client state and is expected to be gone — that is the
    // difference between the two, and it is why the cart count is what is checked.
    await expectCartCount(page, 1);
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();
  });

  /**
   * The same trap, on the page where it costs the most.
   *
   * `CheckoutForm` protects its delivery-state select from React 19's form reset
   * by re-asserting the attribute default — but it derived that default purely
   * from the server's echo, which is still empty for a state chosen *before*
   * hydration. It therefore wrote the empty value back over the customer's
   * choice, and since the control is `required`, "Place order" was then refused
   * by native validation with nothing rendered into the page: a dead button, on
   * the last screen before payment.
   *
   * Choosing a delivery state before the JavaScript lands is not an exotic case
   * on the connection this shop is built for — "Update totals" is a real,
   * visible button precisely so the no-JavaScript path works.
   *
   * The assertion is not only that the value survives, but that it is still
   * usable: the totals must actually re-price to the chosen state.
   */
  test('a delivery state chosen before the JavaScript lands is not erased', async ({
    context,
    page,
  }) => {
    await beBadDay(context, page);

    // `/checkout` redirects away from an empty cart, so buy something first.
    await page.goto(withoutVariants, { waitUntil: 'load' });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);

    await page.goto('/checkout', { waitUntil: 'commit' });
    const state = page.locator('select[name="deliveryAddress.state"]');
    await state.waitFor({ state: 'attached', timeout: 90_000 });
    const chosen = await state
      .locator('option:not([disabled])')
      .nth(1)
      .evaluate((option) => (option as HTMLOptionElement).value);
    expect(chosen, 'the checkout should offer a delivery state').toBeTruthy();
    await state.selectOption(chosen);

    // Long enough for hydration to have run and done its damage if it is going to.
    await page.waitForTimeout(8_000);
    await expect(state, 'hydration must not erase a choice made before it').toHaveValue(chosen);

    /*
     * And the choice must still be usable, not merely present. Until a state is
     * priced the summary's delivery cell reads "Choose your state"; once the
     * server has quoted it, it reads a fee or "Free". Asserting the cell rather
     * than a zone name keeps this independent of which zone covers the state
     * the harness happened to pick.
     */
    const deliveryAmount = page
      .locator('dt', { hasText: /^Delivery/ })
      .first()
      .locator('xpath=following-sibling::dd[1]');
    await page.getByRole('button', { name: /update totals/i }).click();
    await expect(deliveryAmount, 'the chosen state should price delivery').toHaveText(
      /₦|free/i,
      { timeout: 90_000 },
    );

    // The reset that follows that round-trip must not erase it either.
    await expect(state).toHaveValue(chosen);
  });

  /**
   * A dropped connection, which on the target market's networks is routine.
   *
   * The invariant is narrow on purpose, because only one thing here is
   * non-negotiable: the shop must never say an item was added when it was not.
   * Everything else about a failed round-trip is a quality-of-recovery question.
   *
   * What actually happens today is recorded in `BACKLOG.md` as RESIL-1: the
   * failed server action escalates to the root `app/error.tsx` boundary, so the
   * page body is replaced by "Something went wrong" and a "Try again" button.
   * The header and departments survive; the product and its buy button do not.
   * That is honest but heavy-handed — an inline "we could not reach the shop"
   * beside the button would keep the customer where they were.
   *
   * So the second assertion is deliberately written against the requirement
   * rather than the implementation: the customer must not be stranded. A
   * "Try again" boundary satisfies it, and so would an inline retry, which means
   * this test keeps passing when RESIL-1 is fixed instead of having to be
   * rewritten to permit the improvement.
   */
  test('losing the connection mid-purchase never claims a sale that did not happen', async ({
    context,
    page,
  }) => {
    const cdp = await beBadDay(context, page);

    await page.goto(withoutVariants, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled();
    await expectCartCount(page, 0);

    // The connection drops once the page is loaded and hydrated, which is when a
    // real one usually does: the customer is looking at a working page.
    await cdp.send('Network.emulateNetworkConditions', { ...SLOW_4G, offline: true });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await page.waitForTimeout(8_000);

    // Nothing anywhere may claim the item was added. Matched across the whole
    // page rather than on the status element, because an empty status paragraph
    // is not in the accessibility tree at all and cannot be read.
    await expect(page.getByText(/added to your cart/i)).toHaveCount(0);
    expect(await cartCount(page), 'an unreachable server must not add to the cart').toBe(0);

    // And the customer must not be stranded: either the form is still usable, or
    // there is an explicit way back.
    const recovery = page
      .getByRole('button', { name: /add to cart/i })
      .or(page.getByRole('button', { name: /try again/i }))
      .or(page.getByRole('link', { name: /^cart$/i }));
    await expect(recovery.first()).toBeVisible();

    // Once the connection returns, the shop must work again.
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
    await page.goto(withoutVariants, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /add to cart/i })).toBeEnabled({
      timeout: 90_000,
    });
    await page.getByRole('button', { name: /add to cart/i }).click();
    await expectCartCount(page, 1);
  });
});
