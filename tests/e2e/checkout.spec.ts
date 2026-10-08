import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * The purchase journey, end to end, against a real database.
 *
 * This is the test the brief calls "realistic": browse, add to cart, check out,
 * and land on an order that actually exists. Nothing below the browser is
 * stubbed — the server actions run, `allocate_order_number` allocates, and the
 * order row is really written.
 *
 * The assertions that matter most are about identity and money:
 *
 *   - the customer-facing number matches UK-DDMMYYYY-N exactly;
 *   - the total on the order page is the total that was shown at checkout;
 *   - the order page refuses anyone who cannot prove they placed it.
 *
 * A passing checkout that quietly renamed the order or moved the total would be
 * worse than a failing one, because nobody would look.
 */

/** UK-DDMMYYYY-N. The daily counter has no leading zeros and no upper bound. */
const ORDER_NUMBER = /^UK-\d{8}-\d+$/;

const BUYER = {
  name: 'Adaeze Nwosu',
  email: 'adaeze.nwosu@example.ng',
  phone: '08031234567',
  street: '27 Ogunlana Drive',
  area: 'Surulere',
  city: 'Lagos',
  // A seeded delivery zone, so choosing it prices delivery for real rather
  // than landing on the "no published rate" path that skips the lookup.
  state: 'Lagos',
  postcode: '101283',
};

/** Naira as rendered by `formatNaira` → integer kobo, so totals can be compared. */
function koboFrom(text: string): number {
  const match = /₦\s*([\d,]+(?:\.\d{2})?)/.exec(text);
  if (!match?.[1]) throw new Error(`no naira amount in ${JSON.stringify(text)}`);
  return Math.round(Number(match[1].replace(/,/g, '')) * 100);
}

/**
 * The money on the row labelled exactly "Total".
 *
 * Both the checkout summary and the order page render their totals as
 * `<dl><div><dt>label</dt><dd>amount</dd></div></dl>`, so one locator reads
 * both and the two figures are genuinely comparable. Scoping to `dl > div`
 * matters on the order page, where the totals card is *also* headed "Total" —
 * `has:` only looks at descendants, so the heading is out of reach.
 *
 * Read by its own label rather than by position: a row added above it (tax,
 * a discount) must not silently change which number this asserts on.
 */
function totalOf(page: Page): Locator {
  return page
    .locator('dl > div')
    .filter({ has: page.getByText('Total', { exact: true }) })
    .locator('dd')
    .first();
}

/**
 * Put the first purchasable product into the cart.
 *
 * Goes through the shop rather than navigating straight to a known slug: if the
 * grid stops linking to products, that is a broken storefront, and this test
 * should notice it here rather than pass against a hardcoded URL.
 */
async function addFirstProductToCart(page: Page): Promise<string> {
  await page.goto('/shop');

  // `data-testid` rather than a visual guess. Product images are optional — a
  // card with no media CID renders a generated placeholder, not an `<img>` —
  // so anything keyed off the image would only find the products that happen
  // to have one uploaded.
  const card = page
    .getByTestId('product-card')
    .filter({ has: page.getByRole('button', { name: 'Add to cart' }) })
    .first();
  await expect(card).toBeVisible();
  await card.getByRole('link').first().click();

  await expect(page).toHaveURL(/\/p\//);
  const name = ((await page.getByRole('heading', { level: 1 }).textContent()) ?? '').trim();

  // Variants are optional; pick one when the product has them.
  //
  // Picked by *enabled* option rather than by index. The selector disables a
  // sold-out variant and appends "(sold out)" to its label, and the seed
  // catalogue deliberately contains one — the first variant of the first
  // product on the shop page is out of stock. Selecting by index reaches past
  // that guard in a way a customer's mouse cannot, posts an unbuyable variant,
  // and the server correctly answers "That item is not available"; the test
  // then fails while both the UI and the server were right. The placeholder
  // option is disabled too, so `:not([disabled])` skips it for free.
  const option = page.getByLabel('Option');
  if (await option.count()) {
    const soldOut = option.locator('option[disabled]', { hasText: '(sold out)' });
    if (await soldOut.count()) {
      // The guard this helper depends on. Asserted rather than assumed: if the
      // disabling ever regressed, the line below would start passing by luck
      // and this suite would go back to failing for the wrong reason.
      await expect(soldOut.first()).toHaveAttribute('disabled', '');
    }
    const buyable = await option.locator('option:not([disabled])').first().getAttribute('value');
    expect(buyable, 'the first shop product has no purchasable variant').toBeTruthy();
    await option.selectOption(buyable);
  }

  await page.getByRole('button', { name: 'Add to cart' }).click();

  // The server action's own success message, not the presence of a cart link —
  // the header links to /cart whether or not anything was added, so asserting
  // on it would pass against a completely broken add.
  await expect(page.getByRole('status')).toHaveText('Added to your cart');

  return name;
}

test.describe('purchase journey', () => {
  test('a guest can buy, and lands on a real order with a UK number', async ({ page }) => {
    const productName = await addFirstProductToCart(page);

    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: /cart/i })).toBeVisible();

    await page.getByRole('link', { name: /checkout/i }).first().click();
    await expect(page).toHaveURL(/\/checkout/);

    await page.getByLabel('Full name', { exact: true }).fill(BUYER.name);
    await page.getByLabel('Email', { exact: true }).fill(BUYER.email);
    await page.getByLabel('Phone', { exact: true }).fill(BUYER.phone);

    await page.getByLabel('Recipient name').fill(BUYER.name);
    await page.getByLabel('Recipient phone').fill(BUYER.phone);
    await page.getByLabel('Street address').fill(BUYER.street);
    await page.getByLabel('Area or landmark').fill(BUYER.area);
    await page.getByLabel('City or town').fill(BUYER.city);
    await page.getByLabel('Postcode').fill(BUYER.postcode);

    // Since 9dc9a1f ("confirm delivery fee separately after checkout") choosing
    // a state no longer prices delivery, so there is no round trip to wait for
    // and no priced zone to appear. This used to wait for `Delivery — Lagos` as
    // the settle signal; that label no longer exists, and waiting for it failed
    // on a checkout that was behaving exactly as intended.
    //
    // What replaces it is an assertion about the contract that actually holds:
    // delivery is not charged online, so the summary says so. That is worth
    // asserting rather than dropping — if a future change silently starts
    // pricing delivery at checkout again, this line is what notices.
    await page.getByLabel('State', { exact: true }).selectOption(BUYER.state);
    await expect(page.getByText('To be confirmed', { exact: true })).toBeVisible();

    const summaryTotal = totalOf(page);
    await expect(summaryTotal).toBeVisible();
    await expect(summaryTotal).not.toHaveText(/₦\s*0(\.00)?$/);
    const checkoutTotal = koboFrom((await summaryTotal.textContent()) ?? '');

    await page.getByRole('button', { name: 'Place order' }).click();

    // --- the order page --------------------------------------------------
    await expect(page).toHaveURL(/\/orders\/UK-\d{8}-\d+$/, { timeout: 30_000 });

    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    const orderNumber = ((await heading.textContent()) ?? '').replace(/^Order\s*/, '').trim();
    expect(orderNumber).toMatch(ORDER_NUMBER);

    // The number in the URL and the number on the page are the same number.
    expect(page.url()).toContain(orderNumber);

    // Money did not move between the two screens.
    const orderTotal = totalOf(page);
    await expect(orderTotal).toBeVisible();
    expect(koboFrom((await orderTotal.textContent()) ?? '')).toBe(checkoutTotal);

    // The thing that was bought is the thing on the order. `order_items` is a
    // snapshot taken at checkout, so a mismatch here means the snapshot was
    // written from something other than the cart.
    await expect(page.getByText(productName).first()).toBeVisible();

    // Nothing has been paid, so the page must say so rather than congratulate.
    await expect(page.getByRole('heading', { name: 'Payment' })).toBeVisible();
    await expect(page.getByText(/Awaiting payment|Payment processing/).first()).toBeVisible();

    // The cart is empty afterwards: the order consumed it.
    await page.goto('/cart');
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
  });

  test('a second order the same day gets the next number, never a duplicate', async ({
    browser,
  }) => {
    const numbers: string[] = [];

    for (let i = 0; i < 2; i += 1) {
      // A fresh context each time: separate cookies, so these are two different
      // shoppers rather than one shopper checking out twice.
      const context = await browser.newContext();
      const page = await context.newPage();

      await addFirstProductToCart(page);
      await page.goto('/checkout');

      await page.getByLabel('Full name', { exact: true }).fill(BUYER.name);
      await page.getByLabel('Email', { exact: true }).fill(`buyer${i}@example.ng`);
      await page.getByLabel('Phone', { exact: true }).fill(BUYER.phone);
      await page.getByLabel('Recipient name').fill(BUYER.name);
      await page.getByLabel('Recipient phone').fill(BUYER.phone);
      await page.getByLabel('Street address').fill(BUYER.street);
      await page.getByLabel('City or town').fill(BUYER.city);
      await page.getByLabel('State', { exact: true }).selectOption(BUYER.state);

      await page.getByRole('button', { name: 'Place order' }).click();
      await expect(page).toHaveURL(/\/orders\/UK-\d{8}-\d+$/, { timeout: 30_000 });

      const number = page.url().split('/').pop() ?? '';
      expect(number).toMatch(ORDER_NUMBER);
      numbers.push(number);

      await context.close();
    }

    expect(new Set(numbers).size).toBe(numbers.length);

    // Same calendar day, so the day part matches and the counter advanced.
    const [first, second] = numbers as [string, string];
    expect(first.slice(0, 11)).toBe(second.slice(0, 11));
    expect(Number(second.split('-')[2])).toBeGreaterThan(Number(first.split('-')[2]));
  });
});

test.describe('order access', () => {
  test('an order is not readable by a browser that did not place it', async ({ page, browser }) => {
    await addFirstProductToCart(page);
    await page.goto('/checkout');

    await page.getByLabel('Full name', { exact: true }).fill(BUYER.name);
    await page.getByLabel('Email', { exact: true }).fill(BUYER.email);
    await page.getByLabel('Phone', { exact: true }).fill(BUYER.phone);
    await page.getByLabel('Recipient name').fill(BUYER.name);
    await page.getByLabel('Recipient phone').fill(BUYER.phone);
    await page.getByLabel('Street address').fill(BUYER.street);
    await page.getByLabel('City or town').fill(BUYER.city);
    await page.getByLabel('State', { exact: true }).selectOption(BUYER.state);
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page).toHaveURL(/\/orders\/UK-\d{8}-\d+$/, { timeout: 30_000 });

    const url = page.url();

    // A different browser knows the URL and nothing else. Order numbers are
    // sequential, so this is the attack: guess the next one and read a
    // stranger's name, phone number and address.
    const stranger = await browser.newContext();
    const strangerPage = await stranger.newPage();
    const response = await strangerPage.goto(url);
    expect(response?.status()).toBe(404);
    await expect(strangerPage.getByText(BUYER.street)).toHaveCount(0);
    await stranger.close();
  });

  test('an order number that does not exist is a 404, not an error page', async ({ page }) => {
    const response = await page.goto('/orders/UK-01012020-999999');
    expect(response?.status()).toBe(404);
  });
});
