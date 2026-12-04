/**
 * Transactional email rendering.
 *
 * The two tests that matter most here are the escaping ones. Every other
 * assertion guards wording or layout; those two guard the fact that a product
 * name, a customer's own name and a promotion code all reach these templates
 * from the database and all end up inside markup that gets delivered to an
 * inbox.
 */

import { describe, expect, it } from 'vitest';

import {
  EMAIL_TEMPLATE,
  EMAIL_TEMPLATES,
  escapeHtml,
  emailSubject,
  renderOrderEmail,
  type EmailBrand,
  type OrderEmailPayload,
} from '@/lib/email';

const brand: EmailBrand = {
  name: 'Unique Kitchen',
  tagline: 'Home • Living • Fashion • More',
  supportEmail: 'support@uniquekitchen.ng',
  supportPhone: '+234 800 000 0000',
};

function payload(overrides: Partial<OrderEmailPayload> = {}): OrderEmailPayload {
  return {
    orderNumber: 'UK-14092026-1',
    contactName: 'Adaeze Okonkwo',
    placedOn: '14 September 2026',
    currency: 'NGN',
    subtotalKobo: 16_800_000,
    discountKobo: 1_800_000,
    deliveryKobo: 0,
    taxKobo: 0,
    totalKobo: 15_000_000,
    promotionCode: 'EARLYKITCHEN',
    items: [
      {
        name: 'Oak Shaker Fitted Kitchen',
        variantName: 'Matte Forest',
        sku: 'UK-KIT-OAK-01',
        quantity: 1,
        unitPriceKobo: 16_000_000,
        lineTotalKobo: 16_000_000,
      },
      {
        name: 'Solid Brass Pull Handle',
        variantName: null,
        sku: 'UK-HDW-BRS-08',
        quantity: 8,
        unitPriceKobo: 100_000,
        lineTotalKobo: 800_000,
      },
    ],
    paymentStatus: 'Paid',
    fulfilmentStatus: 'Confirmed',
    deliveryCity: 'Ikoyi',
    deliveryState: 'Lagos',
    estimatedFrom: '18 September 2026',
    estimatedTo: '21 September 2026',
    trackingNumber: null,
    orderUrl: 'https://uniquekitchen.ng/orders/UK-14092026-1',
    transferDeadline: null,
    refundKobo: null,
    reason: null,
    ...overrides,
  };
}

describe('every template', () => {
  it('covers all ten transactional messages', () => {
    expect(EMAIL_TEMPLATES).toHaveLength(10);
    expect(new Set(EMAIL_TEMPLATES).size).toBe(10);
  });

  it.each(EMAIL_TEMPLATES)('renders %s with a subject, html and text part', (template) => {
    const mail = renderOrderEmail(template, payload(), brand);
    expect(mail.subject.length).toBeGreaterThan(10);
    expect(mail.html).toContain('<!doctype html>');
    expect(mail.text.length).toBeGreaterThan(80);
  });

  /**
   * A single missed field produces "Hello undefined" in somebody's inbox, and
   * nothing in the type system catches a template literal interpolating an
   * absent key. Cheap sweep, catches a whole class.
   */
  it.each(EMAIL_TEMPLATES)('leaks no undefined/NaN/[object Object] in %s', (template) => {
    const mail = renderOrderEmail(template, payload(), brand);
    for (const part of [mail.subject, mail.html, mail.text]) {
      expect(part).not.toContain('undefined');
      expect(part).not.toContain('NaN');
      expect(part).not.toContain('[object Object]');
      expect(part).not.toContain('{name}');
    }
  });

  it.each(EMAIL_TEMPLATES)('names the order number in the subject of %s', (template) => {
    expect(emailSubject(template, payload(), brand)).toContain('UK-14092026-1');
  });
});

describe('escaping', () => {
  const hostile = '<script>alert(1)</script>';

  it('escapes a product name that contains markup', () => {
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.PAYMENT_SUCCEEDED,
      payload({
        items: [
          {
            name: hostile,
            variantName: null,
            sku: 'UK-X-1',
            quantity: 1,
            unitPriceKobo: 1000,
            lineTotalKobo: 1000,
          },
        ],
      }),
      brand,
    );
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
  });

  it('escapes the customer name, the promotion code and the reason', () => {
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_CANCELLED,
      payload({
        contactName: hostile,
        promotionCode: hostile,
        reason: hostile,
      }),
      brand,
    );
    expect(mail.html).not.toContain('<script>');
  });

  it('escapes a quote so it cannot break out of an attribute', () => {
    // The order URL is interpolated into href="...". An unescaped quote there
    // is an attribute-injection hole, not merely a broken link.
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_CREATED,
      payload({ orderUrl: 'https://x.test/" onclick="alert(1)' }),
      brand,
    );
    expect(mail.html).not.toContain('onclick="alert(1)"');
    expect(mail.html).toContain('&quot;');
  });

  it('escapes the five characters that matter and nothing else', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
    // Ampersand first, or every other escape gets double-escaped.
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
    expect(escapeHtml('₦168,000 — Ikoyi')).toBe('₦168,000 — Ikoyi');
  });
});

describe('subject lines', () => {
  it('uses the agreed format', () => {
    expect(emailSubject(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand)).toBe(
      'Order UK-14092026-1 confirmed — Unique Kitchen',
    );
  });

  it('carries no newline, so a header cannot be injected through it', () => {
    const subject = emailSubject(
      EMAIL_TEMPLATE.ORDER_CREATED,
      payload({ orderNumber: 'UK-1\r\nBcc: victim@example.com' }),
      brand,
    );
    expect(subject).not.toContain('\n');
    expect(subject).not.toContain('\r');
  });
});

describe('money', () => {
  it('keeps the naira sign — unlike the PDF, which cannot', () => {
    const mail = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand);
    expect(mail.html).toContain('₦150,000');
    expect(mail.text).toContain('₦150,000');
  });

  it('orders the lines subtotal → promotion → delivery → total', () => {
    const { text } = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand);
    const at = (needle: string): number => {
      const index = text.indexOf(needle);
      expect(index, `expected to find ${needle}`).toBeGreaterThan(-1);
      return index;
    };
    expect(at('Subtotal')).toBeLessThan(at('Promotion (EARLYKITCHEN)'));
    expect(at('Promotion (EARLYKITCHEN)')).toBeLessThan(at('Delivery'));
    expect(at('Delivery')).toBeLessThan(at('Total'));
  });

  it('omits tax at zero rather than claiming none was charged', () => {
    const { text } = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand);
    expect(text).not.toMatch(/\bTax\b/);
  });

  it('shows tax when there is some', () => {
    const { text } = renderOrderEmail(
      EMAIL_TEMPLATE.PAYMENT_SUCCEEDED,
      payload({ taxKobo: 1_125_000 }),
      brand,
    );
    expect(text).toMatch(/\bTax\b/);
    expect(text).toContain('₦11,250');
  });

  it('shows free delivery as "Free", not as ₦0', () => {
    const { text } = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand);
    expect(text).toContain('Free');
    expect(text).not.toContain('₦0');
  });

  it('shows a refund line only on a refund', () => {
    const without = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, payload(), brand);
    expect(without.text).not.toContain('Refunded');

    const withRefund = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_REFUNDED,
      payload({ refundKobo: 15_000_000 }),
      brand,
    );
    expect(withRefund.text).toContain('Refunded');
    expect(withRefund.text).toContain('−₦150,000');
  });
});

describe('degraded inputs', () => {
  it('omits the call to action when there is no origin configured', () => {
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_CREATED,
      payload({ orderUrl: null }),
      brand,
    );
    expect(mail.html).not.toContain('href="null"');
    expect(mail.html).not.toContain('<a href');
    expect(mail.text).not.toContain('null');
  });

  it('greets a nameless customer without a dangling comma', () => {
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_CREATED,
      payload({ contactName: '   ' }),
      brand,
    );
    expect(mail.text).toContain('there');
    expect(mail.text).not.toContain('Thank you, .');
  });

  it('uses the first name only', () => {
    const mail = renderOrderEmail(EMAIL_TEMPLATE.ORDER_CREATED, payload(), brand);
    expect(mail.text).toContain('Thank you, Adaeze.');
  });

  it('renders with no items at all', () => {
    const mail = renderOrderEmail(EMAIL_TEMPLATE.ORDER_CREATED, payload({ items: [] }), brand);
    expect(mail.html).toContain('Total');
    expect(mail.text).toContain('₦150,000');
  });

  it('omits the support phone when the shop has not set one', () => {
    const mail = renderOrderEmail(EMAIL_TEMPLATE.ORDER_CREATED, payload(), {
      ...brand,
      supportPhone: null,
    });
    expect(mail.text).toContain('support@uniquekitchen.ng');
    expect(mail.text).not.toContain('·');
  });
});

describe('template-specific content', () => {
  it('never puts bank details in the awaiting-transfer email', () => {
    // A payment provider may issue per-payment account details whose shape is not fixed by us.
    // They are shown on the order page, which is authenticated; email is not.
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.AWAITING_TRANSFER,
      payload({ transferDeadline: '17 September 2026', paymentStatus: 'Awaiting bank transfer' }),
      brand,
    );
    expect(mail.text).toContain('17 September 2026');
    expect(mail.text.toLowerCase()).not.toMatch(/account number|sort code|iban/);
  });

  it('does not itemise an order the customer has not paid for yet', () => {
    // A failed payment does not need the full basket restated; it needs the
    // shortest possible path back to trying again.
    const mail = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_FAILED, payload(), brand);
    expect(mail.text).not.toContain('UK-KIT-OAK-01');
    expect(mail.text).toContain('Total');
  });

  it('states plainly that no money was taken on a failure', () => {
    const mail = renderOrderEmail(EMAIL_TEMPLATE.PAYMENT_FAILED, payload(), brand);
    expect(mail.text).toContain('No money has been');
  });

  it('shows the tracking number once there is one', () => {
    const mail = renderOrderEmail(
      EMAIL_TEMPLATE.ORDER_SHIPPED,
      payload({ trackingNumber: 'GIG-884120' }),
      brand,
    );
    expect(mail.html).toContain('GIG-884120');
    expect(mail.text).toContain('GIG-884120');
  });
});
