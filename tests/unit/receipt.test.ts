import { inflateSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  publicVerification,
  receiptDocumentTitle,
  receiptQrSvg,
  receiptVerificationUrl,
  renderReceiptPdf,
} from '@/server/receipt';
import type { OrderView } from '@/server/order-view';

/**
 * Receipt tests.
 *
 * Two things here are load-bearing rather than decorative:
 *
 *   1. `publicVerification()` is the allow-list protecting every customer's
 *      address and phone number from a QR code that anybody can photograph.
 *      The test asserts the exact key set, so *adding* a field to the
 *      projection fails the suite and has to be a deliberate act.
 *
 *   2. No U+20A6 may reach a PDF. `src/server/receipt.ts` documents why at
 *      length: pdfkit's standard fonts are WinAnsi-encoded, have no naira
 *      sign, and substitute U+00A6 BROKEN BAR *without throwing*. Every money
 *      figure on every printed receipt would be wrong, with a clean typecheck
 *      and no runtime error anywhere. That module's header claims this test
 *      exists; this is it.
 */

/* ------------------------------------------------------------ fixtures -- */

function orderFixture(overrides: Partial<OrderView> = {}): OrderView {
  return {
    id: '11111111-2222-3333-4444-555555555555',
    orderNumber: 'UK-14092026-1',
    userId: null,
    paymentState: 'PAID',
    fulfilmentState: 'PROCESSING',
    currency: 'NGN',
    subtotalKobo: 16_800_000,
    discountKobo: 1_800_000,
    deliveryKobo: 0,
    taxKobo: 0,
    totalKobo: 15_000_000,
    refundedKobo: 0,
    refundedAt: null,
    promotionCode: 'EARLYKITCHEN',
    contactName: 'Adaeze Okonkwo',
    contactEmail: 'adaeze@example.ng',
    contactPhone: '+2348031234567',
    deliveryAddress: {
      fullName: 'Adaeze Okonkwo',
      phone: '+2348031234567',
      street: '14B Glover Road',
      area: 'Ikoyi',
      city: 'Lagos',
      state: 'Lagos',
      country: 'Nigeria',
    },
    deliveryZoneName: 'Lagos Island',
    estimatedFrom: null,
    estimatedTo: null,
    trackingNumber: null,
    notes: null,
    placedAt: new Date('2026-09-14T09:15:00.000Z'),
    paidAt: new Date('2026-09-14T09:21:00.000Z'),
    cancelledAt: null,
    paymentExpiresAt: null,
    verificationToken: 'C1cAKQBHuRZ0RrfeqgSQWmVJSMhy3nvv',
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productSlug: 'oak-shaker-kitchen',
        productName: 'Oak Shaker Fitted Kitchen',
        variantName: 'Matte Forest',
        sku: 'UK-KIT-OAK-001',
        imageCid: null,
        unitPriceKobo: 14_000_000,
        quantity: 1,
        lineTotalKobo: 14_000_000,
      },
      {
        id: 'item-2',
        productId: 'prod-2',
        productSlug: 'brass-pull-handle',
        productName: 'Solid Brass Pull Handle',
        variantName: null,
        sku: 'UK-HDW-BRS-014',
        imageCid: null,
        unitPriceKobo: 350_000,
        quantity: 8,
        lineTotalKobo: 2_800_000,
      },
    ],
    ...overrides,
  };
}

/* ------------------------------------------------------- PDF inspection -- */

/**
 * The bytes pdfkit actually drew, decoded out of the page content stream.
 *
 * This reads the PDF rather than trusting it, which matters: the naira failure
 * is invisible from the outside. pdfkit emits glyphs as hex string operands —
 * `[<4e414952412020a6...> 0] TJ` — so a plain substring search over the file
 * would never find the broken bar and would pass while the receipt was wrong.
 *
 * Only streams carrying a text block (`BT`) and a font selection (`Tf`) are
 * considered, which excludes the embedded QR PNG; within those, a `<...>`
 * literal is always a text operand.
 */
function pdfDrawnBytes(pdf: Buffer): Buffer {
  const haystack = pdf.toString('latin1');
  const parts: Buffer[] = [];

  const streamStart = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamStart.exec(haystack)) !== null) {
    const from = match.index + match[0].length;
    const to = haystack.indexOf('endstream', from);
    if (to < 0) continue;

    let content: string;
    try {
      content = inflateSync(Buffer.from(haystack.slice(from, to), 'latin1')).toString('latin1');
    } catch {
      continue; // Not a Flate stream — an image, or the font programme.
    }
    if (!content.includes('BT') || !content.includes('Tf')) continue;

    for (const hex of content.matchAll(/<([0-9a-fA-F]+)>/g)) {
      parts.push(Buffer.from(hex[1] ?? '', 'hex'));
    }
  }
  return Buffer.concat(parts);
}

function pdfText(pdf: Buffer): string {
  return pdfDrawnBytes(pdf).toString('latin1');
}

/* ------------------------------------------------------------------------ */

const ORIGINAL_APP_URL = process.env.APP_URL;

beforeEach(() => {
  process.env.APP_URL = 'https://uniquekitchen.ng';
});

afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL_APP_URL;
});

describe('publicVerification', () => {
  it('exposes exactly the allow-listed fields and nothing else', () => {
    const result = publicVerification(orderFixture());

    expect(Object.keys(result).sort()).toEqual([
      'currency',
      'fulfilmentStatus',
      'itemCount',
      'orderNumber',
      'paidOn',
      'paymentStatus',
      'placedOn',
      'totalKobo',
    ]);
  });

  it('leaks no customer detail, no line item and no bearer token', () => {
    const order = orderFixture();
    const serialised = JSON.stringify(publicVerification(order));

    // Personally identifying, and visible to anyone holding the receipt.
    expect(serialised).not.toContain(order.contactName);
    expect(serialised).not.toContain(order.contactEmail ?? 'adaeze@example.ng');
    expect(serialised).not.toContain(order.contactPhone);
    expect(serialised).not.toContain(order.deliveryAddress.street);
    expect(serialised).not.toContain(order.deliveryAddress.city);
    expect(serialised).not.toContain(order.deliveryZoneName ?? 'Lagos Island');
    // Commercial detail.
    expect(serialised).not.toContain('Oak Shaker Fitted Kitchen');
    expect(serialised).not.toContain('UK-HDW-BRS-014');
    expect(serialised).not.toContain(order.promotionCode ?? 'EARLYKITCHEN');
    // Internal identifier, and the credential that authorises the page.
    expect(serialised).not.toContain(order.id);
    expect(serialised).not.toContain(order.verificationToken);
  });

  it('summarises quantity rather than listing the items', () => {
    // 1 kitchen + 8 handles. A verifier learns the receipt covers nine things,
    // not what the nine things were.
    expect(publicVerification(orderFixture()).itemCount).toBe(9);
  });

  it('reports no payment date for an order that has not been paid', () => {
    const result = publicVerification(
      orderFixture({ paymentState: 'AWAITING_TRANSFER', paidAt: null }),
    );
    expect(result.paidOn).toBeNull();
    expect(result.paymentStatus).toBe('Awaiting bank transfer');
  });
});

describe('receiptDocumentTitle', () => {
  it('calls the document a receipt only once money has been received', () => {
    expect(receiptDocumentTitle(orderFixture())).toBe('Receipt');
  });

  it('calls it an order summary before payment', () => {
    for (const state of ['PENDING', 'AWAITING_TRANSFER', 'FAILED', 'EXPIRED'] as const) {
      expect(receiptDocumentTitle(orderFixture({ paymentState: state, paidAt: null }))).toBe(
        'Order summary',
      );
    }
  });

  it('still calls it a receipt after a refund, because payment did happen', () => {
    expect(receiptDocumentTitle(orderFixture({ paymentState: 'REFUNDED' }))).toBe('Receipt');
  });
});

describe('receiptVerificationUrl', () => {
  it('builds an absolute URL carrying the token', () => {
    const url = receiptVerificationUrl(orderFixture());
    expect(url).toBe(
      'https://uniquekitchen.ng/verify/UK-14092026-1?t=C1cAKQBHuRZ0RrfeqgSQWmVJSMhy3nvv',
    );
  });

  it('returns null rather than throwing when the origin is unknown', () => {
    delete process.env.APP_URL;
    expect(receiptVerificationUrl(orderFixture())).toBeNull();
  });
});

describe('receiptQrSvg', () => {
  it('renders an inline SVG', async () => {
    const svg = await receiptQrSvg(orderFixture());
    expect(svg).toMatch(/^<svg/);
  });

  it('returns null when there is no URL to encode', async () => {
    delete process.env.APP_URL;
    expect(await receiptQrSvg(orderFixture())).toBeNull();
  });
});

describe('renderReceiptPdf', () => {
  it('produces a valid PDF', async () => {
    const pdf = await renderReceiptPdf(orderFixture());
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(1000);
  });

  /**
   * The one that matters. See the note at the top of this file and the longer
   * one in `src/server/receipt.ts`.
   */
  it('never draws U+20A6, which the standard fonts silently corrupt', async () => {
    const drawn = pdfDrawnBytes(await renderReceiptPdf(orderFixture()));

    // 0xA6 is BROKEN BAR — what Helvetica substitutes for the naira sign.
    // Its presence means a money figure was mangled without any error.
    expect(drawn.includes(0xa6)).toBe(false);

    // And prove the check is not vacuous: the money really was drawn, in the
    // ISO 4217 form the module chose instead.
    const text = drawn.toString('latin1');
    expect(text).toContain('NGN');
    expect(text).toContain('150,000');
  });

  it('states the amounts, the order number and the delivery address', async () => {
    const order = orderFixture();
    const text = pdfText(await renderReceiptPdf(order));

    expect(text).toContain('UK-14092026-1');
    expect(text).toContain('Oak Shaker Fitted Kitchen');
    expect(text).toContain('UK-HDW-BRS-014');
    expect(text).toContain('168,000'); // subtotal
    expect(text).toContain('18,000'); // discount
    expect(text).toContain('150,000'); // total
    expect(text).toContain('EARLYKITCHEN');
    expect(text).toContain('Glover Road');
  });

  it('titles an unpaid order a summary, not a receipt', async () => {
    const text = pdfText(
      await renderReceiptPdf(orderFixture({ paymentState: 'AWAITING_TRANSFER', paidAt: null })),
    );
    expect(text).toContain('Order summary');
    expect(text).toContain('Awaiting bank transfer');
  });

  it('omits a zero tax line rather than claiming no tax was charged', async () => {
    const text = pdfText(await renderReceiptPdf(orderFixture({ taxKobo: 0 })));
    expect(text).not.toContain('Tax');

    const taxed = pdfText(await renderReceiptPdf(orderFixture({ taxKobo: 1_125_000 })));
    expect(taxed).toContain('Tax');
    expect(taxed).toContain('11,250');
  });

  it('renders without a QR code when the origin is unknown', async () => {
    delete process.env.APP_URL;
    const pdf = await renderReceiptPdf(orderFixture());
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdfText(pdf)).toContain('UK-14092026-1');
  });
});
