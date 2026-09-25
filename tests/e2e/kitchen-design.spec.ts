import { expect, test, type Page } from '@playwright/test';

/**
 * The custom-kitchen enquiry, end to end, against a real database.
 *
 * Nothing below the browser is stubbed: the server action runs,
 * `allocate_order_number` allocates a KQ reference, and the row is really
 * written to `kitchen_requests`.
 *
 * The assertions that matter are about identity and restraint:
 *
 *   - the reference matches KQ-DDMMYYYY-N exactly;
 *   - the confirmation page refuses anyone who cannot prove they sent it,
 *     because references are sequential and a URL is shared and logged;
 *   - a second tap, a refresh and a back button produce one enquiry, not four.
 *
 * Every test sends its own enquiry from its own phone number. Submissions are
 * de-duplicated per (phone, layout) for fifteen minutes, so tests that shared
 * a number would silently collide and assert against each other's rows.
 */

/** KQ-DDMMYYYY-N. The daily counter has no leading zeros and no upper bound. */
const KITCHEN_REFERENCE = /^KQ-\d{8}-\d+$/;

/** A distinct Nigerian mobile number per test, so the dedupe window cannot cross them. */
function phoneFor(seed: number): string {
  return `0803${String(1_000_000 + seed).slice(-7)}`;
}

interface Enquiry {
  phone: string;
  layout?: string;
  name?: string;
}

/**
 * Choose a radio card.
 *
 * The input itself is a visually hidden 1px control, so clicking it by
 * coordinate tests something no customer does — and fails, because the card
 * label sits on top of it. This taps the card, then asserts the input really
 * became checked, so a card that looks tappable but is not still fails.
 */
async function choose(page: Page, name: string): Promise<void> {
  const input = page.getByRole('radio', { name, exact: true });
  await page.locator('label').filter({ has: input }).click();
  await expect(input).toBeChecked();
}

// Optional fields carry a visible " (optional)" marker inside their <label>,
// so it is part of the accessible name. Matching by role takes a substring,
// which keeps these selectors readable and still fails if a field is renamed.
async function fillEnquiry(page: Page, enquiry: Enquiry): Promise<void> {
  await page.goto('/kitchen-design');

  await choose(page, enquiry.layout ?? 'L-shaped');
  await page.getByRole('textbox', { name: 'Length' }).fill('3200');
  await page.getByRole('textbox', { name: 'Width' }).fill('2400');
  await choose(page, 'Modern');
  await page.getByRole('textbox', { name: 'From' }).fill('1,500,000');
  await page.getByRole('textbox', { name: 'Up to' }).fill('3,000,000');

  await page.getByRole('textbox', { name: 'Your name' }).fill(enquiry.name ?? 'Chiamaka Obi');
  await page.getByRole('textbox', { name: 'Phone number' }).fill(enquiry.phone);
  await page.getByRole('combobox', { name: 'State' }).selectOption('Lagos');
  await page.getByRole('textbox', { name: 'Town or area' }).fill('Yaba');
}

async function send(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Send my request' }).click();
  await page.waitForURL(/\/kitchen-design\/sent/);
  const reference = ((await page.getByText(KITCHEN_REFERENCE).first().textContent()) ?? '').trim();
  expect(reference).toMatch(KITCHEN_REFERENCE);
  return reference;
}

test('sends an enquiry and issues a KQ reference', async ({ page }) => {
  await fillEnquiry(page, { phone: phoneFor(101) });
  const reference = await send(page);

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The reference is the only thing the customer has to quote, so it has to be
  // on the page they land on, not only in an email that may never arrive.
  await expect(page.getByText(reference, { exact: false }).first()).toBeVisible();
});

test('refuses a reference the visitor cannot prove they sent', async ({ page, browser }) => {
  await fillEnquiry(page, { phone: phoneFor(102) });
  const reference = await send(page);

  // References are sequential by design, so KQ-…-3 is trivially derived from
  // KQ-…-2. Without the grant cookie the page must not confirm one exists.
  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  const response = await strangerPage.goto(
    `/kitchen-design/sent?ref=${encodeURIComponent(reference)}`,
  );
  expect(response?.status()).toBe(404);
  await stranger.close();
});

test('a refresh on the confirmation page does not send a second enquiry', async ({ page }) => {
  await fillEnquiry(page, { phone: phoneFor(103) });
  const reference = await send(page);

  // The action redirects after the POST, so a reload re-runs a GET and nothing
  // is resubmitted. This is the test that would catch that regressing.
  await page.reload();
  await expect(page.getByText(reference, { exact: false }).first()).toBeVisible();
  expect(page.url()).toContain(encodeURIComponent(reference));
});

test('a second send within the window returns the first reference, not a new enquiry', async ({
  page,
}) => {
  const phone = phoneFor(104);
  await fillEnquiry(page, { phone });
  const first = await send(page);

  // Someone who taps back and sends again — or double-taps through a slow
  // network — must not become two jobs for the showroom to chase.
  await fillEnquiry(page, { phone });
  const second = await send(page);

  expect(second).toBe(first);
});

test('the back button returns to the form without resubmitting', async ({ page }) => {
  await fillEnquiry(page, { phone: phoneFor(105) });
  const reference = await send(page);

  await page.goBack();
  await expect(page.getByRole('button', { name: 'Send my request' })).toBeVisible();

  await page.goForward();
  await expect(page.getByText(reference, { exact: false }).first()).toBeVisible();
});

/**
 * The regression guard for the bug that cost this form its submit button.
 *
 * Every required control must be one the customer can actually see. A browser
 * that refuses to submit anchors its "Please fill out this field" bubble to
 * the first invalid control and focuses it — and if that control is one of the
 * visually hidden 1px radio inputs, there is nowhere to draw the bubble. The
 * measured result was the worst kind of failure: tapping Send did nothing at
 * all, silently, with no error anywhere on the page.
 *
 * So this asserts the invariant rather than the symptom. Whatever ends up
 * blocking the submit, it has to be big enough to explain itself.
 */
test('a missing answer is blocked on a field the customer can see', async ({ page }) => {
  await page.goto('/kitchen-design');

  await page.getByRole('textbox', { name: 'Your name' }).fill('Ifeoma Bello');
  await page.getByRole('button', { name: 'Send my request' }).click();

  const blocker = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const box = el?.getBoundingClientRect();
    return {
      name: el?.getAttribute('name') ?? null,
      width: box?.width ?? 0,
      height: box?.height ?? 0,
      message: (el as HTMLInputElement | null)?.validationMessage ?? '',
    };
  });

  // Still on the form: the browser cancelled the submit rather than the
  // server rejecting it, which is the cheap answer on a metered connection.
  await expect(page).toHaveURL(/\/kitchen-design$/);
  expect(blocker.message).not.toBe('');
  expect(blocker.width).toBeGreaterThan(44);
  expect(blocker.height).toBeGreaterThan(24);
});

test('shows errors without losing what was typed', async ({ page }) => {
  await page.goto('/kitchen-design');

  // Phone and name are filled so the browser lets the submit through; the
  // layout is left unchosen because no browser can enforce it here. That is
  // the schema's job, and its answer has to survive the round trip along with
  // every other answer — retyping on a phone is where people give up.
  await page.getByRole('textbox', { name: 'Your name' }).fill('Ifeoma Bello');
  await page.getByRole('textbox', { name: 'Phone number' }).fill(phoneFor(90));
  await page.getByRole('textbox', { name: 'Town or area' }).fill('Ikeja');
  await page.getByRole('button', { name: 'Send my request' }).click();

  await expect(page).toHaveURL(/\/kitchen-design$/);
  await expect(page.locator('#layout-error')).toHaveText('Choose a layout');
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue('Ifeoma Bello');
  await expect(page.getByRole('textbox', { name: 'Town or area' })).toHaveValue('Ikeja');
  await expect(page.getByRole('textbox', { name: 'Phone number' })).toHaveValue(phoneFor(90));
});
