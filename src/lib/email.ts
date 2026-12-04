/**
 * Transactional email templates.
 *
 * Pure and client-safe: this module renders strings and touches neither the
 * database nor SMTP. `src/server/notifications.ts` owns queueing and delivery.
 *
 * ── Why the payload is its own type ───────────────────────────────────────
 *
 * `OrderEmailPayload` is not `OrderView`. It is written to
 * `notifications.payload` as jsonb, so it has to be plain and serialisable —
 * no `Date`, no class instances — and it is deliberately narrower than the
 * order. An email that has been queued for three days should render the order
 * as it was when the event happened, not as it is now; storing the projection
 * rather than the order id is what makes that true.
 *
 * It also keeps this module out of `src/server/`, which the layering rule
 * requires: `src/lib/` may not reach the database.
 *
 * ── On the naira sign ─────────────────────────────────────────────────────
 *
 * Email keeps `₦`. The substitution hazard documented in `src/server/receipt.ts`
 * is specific to PDF's WinAnsi-encoded standard fonts; email is UTF-8 HTML and
 * renders the glyph correctly. Both parts declare `charset=utf-8`.
 *
 * ── On HTML email ─────────────────────────────────────────────────────────
 *
 * Tables and inline styles, not the design-token stylesheet. Email clients
 * strip `<style>` blocks, ignore CSS custom properties and, in Outlook's case,
 * render through Word. The hex values below are the light-theme token values
 * from `src/styles/tokens.css`, copied deliberately — a dark palette is not
 * attempted, because a half-supported dark mode reads as a broken email.
 *
 * Every message ships both `html` and `text`. The text part is not a fallback
 * afterthought: spam filters score messages that lack one, and some corporate
 * clients show it in preference.
 */

import { formatNaira } from './money';

/* --------------------------------------------------------------- types -- */

/**
 * The ten transactional messages the product sends.
 *
 * Values are stored in `notifications.template` and are part of the data model
 * — changing one orphans queued rows, so they are treated as stable.
 */
export const EMAIL_TEMPLATE = {
  /** Order exists, money has not been asked for yet. */
  ORDER_CREATED: 'order.created',
  /** Money confirmed by webhook. Never by a browser redirect. */
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
  /** The provider has issued transfer instructions and is waiting for the money. */
  AWAITING_TRANSFER: 'payment.awaiting_transfer',
  /** The shop has accepted the order for fulfilment. */
  ORDER_CONFIRMED: 'order.confirmed',
  ORDER_SHIPPED: 'order.shipped',
  ORDER_OUT_FOR_DELIVERY: 'order.out_for_delivery',
  ORDER_DELIVERED: 'order.delivered',
  ORDER_CANCELLED: 'order.cancelled',
  ORDER_REFUNDED: 'order.refunded',
} as const;

export type EmailTemplate = (typeof EMAIL_TEMPLATE)[keyof typeof EMAIL_TEMPLATE];

export const EMAIL_TEMPLATES: readonly EmailTemplate[] = Object.values(EMAIL_TEMPLATE);

export interface OrderEmailItem {
  name: string;
  variantName: string | null;
  sku: string;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
}

export interface OrderEmailPayload {
  orderNumber: string;
  contactName: string;
  /** Preformatted, because the queue row must not depend on a locale at send time. */
  placedOn: string;
  currency: string;
  subtotalKobo: number;
  discountKobo: number;
  deliveryKobo: number;
  taxKobo: number;
  totalKobo: number;
  promotionCode: string | null;
  items: OrderEmailItem[];
  paymentStatus: string;
  fulfilmentStatus: string;
  deliveryCity: string;
  deliveryState: string;
  estimatedFrom: string | null;
  estimatedTo: string | null;
  trackingNumber: string | null;
  /** Absolute link to the order page, or null when `APP_URL` is unset. */
  orderUrl: string | null;
  /** Deadline for a bank transfer, preformatted. Only the transfer email uses it. */
  transferDeadline: string | null;
  /** Amount actually refunded. Only the refund email uses it. */
  refundKobo: number | null;
  /** Free-text reason, shown on cancellation when the shop supplied one. */
  reason: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface EmailBrand {
  name: string;
  tagline: string;
  /** Null when unset. The footer then carries no contact line at all. */
  supportEmail: string | null;
  supportPhone: string | null;
}

/**
 * The contact channels the business has actually published, joined, or null
 * when it has published none.
 *
 * Returning null rather than an empty string is what lets each footer drop the
 * whole "Questions about this order?" sentence: asking a customer to get in
 * touch and then giving them nowhere to do it is worse than staying quiet.
 */
export function contactLine(
  brand: Pick<EmailBrand, 'supportEmail' | 'supportPhone'>,
  transform: (value: string) => string = (value) => value,
): string | null {
  const parts = [brand.supportEmail, brand.supportPhone]
    .filter((value): value is string => value !== null)
    .map(transform);
  return parts.length === 0 ? null : parts.join(' · ');
}

/* ------------------------------------------------------------- palette -- */

/** Light-theme token values from `src/styles/tokens.css`. See the header. */
const C = {
  ink: '#171310',
  inkStrong: '#0c0a08',
  muted: '#6b615a',
  line: '#e5ddd1',
  chalk: '#faf7f2',
  sunken: '#f2ede5',
  forest: '#16362c',
  onDark: '#faf7f2',
  success: '#1f6b43',
  warning: '#9a6a10',
  danger: '#a92f26',
} as const;

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/* ------------------------------------------------------------ escaping -- */

/**
 * Escape text for HTML interpolation.
 *
 * Every value below reaches the template from the database — a product name, a
 * customer's own name, a promotion code someone typed at checkout. Without
 * this, a product called `<script>` would ship markup into a customer's inbox
 * and into the shop's own admin view of the message.
 */
export function escapeHtml(value: string): string {
  // Declared `string`, and every in-process caller passes one. But these
  // templates also render payloads read back out of jsonb, where a field can
  // be absent entirely — `JSON.stringify` drops undefined keys, so a payload
  // written by an older deployment comes back missing them. Escaping is the
  // last thing that should throw: a crash here takes down the whole drain, not
  // just one message. Coerced rather than trusted.
  if (typeof value !== 'string') return value === undefined || value === null ? '' : String(value);
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strip anything that could inject a second header into a Subject line.
 *
 * CR and LF are the whole attack: a newline in a subject lets a crafted value
 * append `Bcc:` or a forged header. Order numbers and template copy are safe by
 * construction, but the subject is assembled from data and this costs nothing.
 */
function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/* -------------------------------------------------------------- copy ----- */

interface Copy {
  /** Goes after the order number: "Order UK-… confirmed — Unique Kitchen". */
  subjectVerb: string;
  heading: string;
  /** Opening paragraph. `{name}` is substituted with the customer's first name. */
  body: string;
  tone: 'neutral' | 'positive' | 'warning' | 'negative';
  /** Shown as the call to action, when there is an order URL. */
  action: string;
  /** Whether the itemised table and totals are included. */
  itemised: boolean;
}

const COPY: Record<EmailTemplate, Copy> = {
  [EMAIL_TEMPLATE.ORDER_CREATED]: {
    subjectVerb: 'received',
    heading: 'We have your order',
    body:
      'Thank you, {name}. Your order is saved and waiting for payment. ' +
      'Nothing is dispatched until payment is confirmed.',
    tone: 'neutral',
    action: 'Complete payment',
    itemised: true,
  },
  [EMAIL_TEMPLATE.PAYMENT_SUCCEEDED]: {
    subjectVerb: 'confirmed',
    heading: 'Payment received',
    body:
      'Thank you, {name}. Your payment has been confirmed and your order is now ' +
      'being prepared. Your receipt is attached to your order page.',
    tone: 'positive',
    action: 'View your order',
    itemised: true,
  },
  [EMAIL_TEMPLATE.PAYMENT_FAILED]: {
    subjectVerb: 'could not be paid',
    heading: 'Your payment did not go through',
    body:
      'Your payment for this order was not completed, {name}. No money has been ' +
      'taken. Your order is still held and you can try again.',
    tone: 'negative',
    action: 'Try payment again',
    itemised: false,
  },
  [EMAIL_TEMPLATE.AWAITING_TRANSFER]: {
    subjectVerb: 'is awaiting your bank transfer',
    heading: 'Complete your bank transfer',
    body:
      'Your order is held, {name}. Open your order page for the account details ' +
      'to transfer to — they are issued for this payment only and are shown there ' +
      'rather than in email.',
    tone: 'warning',
    action: 'See your transfer details',
    itemised: false,
  },
  [EMAIL_TEMPLATE.ORDER_CONFIRMED]: {
    subjectVerb: 'confirmed',
    heading: 'Your order is confirmed',
    body: 'Good news, {name} — your order has been accepted and is being prepared.',
    tone: 'positive',
    action: 'View your order',
    itemised: true,
  },
  [EMAIL_TEMPLATE.ORDER_SHIPPED]: {
    subjectVerb: 'has been dispatched',
    heading: 'Your order is on its way',
    body: 'Your order has left us, {name}, and is on its way to you.',
    tone: 'positive',
    action: 'Track your order',
    itemised: false,
  },
  [EMAIL_TEMPLATE.ORDER_OUT_FOR_DELIVERY]: {
    subjectVerb: 'is out for delivery',
    heading: 'Arriving today',
    body:
      'Your order is with the courier and out for delivery today, {name}. ' +
      'Please make sure someone is available to receive it.',
    tone: 'positive',
    action: 'Track your order',
    itemised: false,
  },
  [EMAIL_TEMPLATE.ORDER_DELIVERED]: {
    subjectVerb: 'has been delivered',
    heading: 'Delivered',
    body:
      'Your order has been delivered, {name}. We hope it is everything you ' +
      'wanted. If anything is not right, reply to this email and we will put it right.',
    tone: 'positive',
    action: 'View your order',
    itemised: true,
  },
  [EMAIL_TEMPLATE.ORDER_CANCELLED]: {
    subjectVerb: 'has been cancelled',
    heading: 'Your order has been cancelled',
    body:
      'Your order has been cancelled, {name}. If you were charged, the refund is ' +
      'on its way and you will get a separate email when it has been sent.',
    tone: 'negative',
    action: 'View your order',
    itemised: false,
  },
  [EMAIL_TEMPLATE.ORDER_REFUNDED]: {
    subjectVerb: 'has been refunded',
    heading: 'Your refund is on its way',
    body:
      'We have refunded your order, {name}. Depending on your bank, it can take ' +
      'a few working days to appear on your statement.',
    tone: 'neutral',
    action: 'View your order',
    itemised: true,
  },
};

const TONE_COLOUR: Record<Copy['tone'], string> = {
  neutral: C.forest,
  positive: C.success,
  warning: C.warning,
  negative: C.danger,
};

/* ------------------------------------------------------------- helpers -- */

/**
 * First name only, for the greeting.
 *
 * Falls back to the whole string when there is no space, and to "there" when
 * the name is empty — "Hello ," is worse than a generic greeting.
 */
function firstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (trimmed === '') return 'there';
  return trimmed.split(/\s+/)[0] ?? 'there';
}

export function emailSubject(
  template: EmailTemplate,
  payload: OrderEmailPayload,
  brand: EmailBrand,
): string {
  const copy = COPY[template];
  return headerSafe(`Order ${payload.orderNumber} ${copy.subjectVerb} — ${brand.name}`);
}

/** The delivery window as one phrase, or null when no window is known. */
function deliveryWindow(payload: OrderEmailPayload): string | null {
  const { estimatedFrom: from, estimatedTo: to } = payload;
  if (from === null && to === null) return null;
  if (from !== null && to !== null) return from === to ? from : `${from} – ${to}`;
  return from ?? to;
}

/**
 * The money lines, in the order the UX study fixed:
 * Subtotal → Item discounts → Promotion → Delivery → Tax (if configured) → Total.
 */
function totalLines(payload: OrderEmailPayload): { label: string; value: string; strong: boolean }[] {
  const lines: { label: string; value: string; strong: boolean }[] = [
    { label: 'Subtotal', value: formatNaira(payload.subtotalKobo), strong: false },
  ];

  if (payload.discountKobo > 0) {
    const label = payload.promotionCode === null ? 'Discount' : `Promotion (${payload.promotionCode})`;
    lines.push({ label, value: `−${formatNaira(payload.discountKobo)}`, strong: false });
  }

  lines.push({
    label: 'Delivery',
    value:
      payload.deliveryKobo > 0
        ? formatNaira(payload.deliveryKobo)
        : payload.estimatedFrom !== null || payload.estimatedTo !== null
          ? 'Free'
          : 'To be confirmed separately',
    strong: false,
  });

  // Omitted rather than shown as zero. Under the default inclusive-tax setting
  // the VAT component is never persisted, and "₦0" would assert no tax applied.
  if (payload.taxKobo > 0) {
    lines.push({ label: 'Tax', value: formatNaira(payload.taxKobo), strong: false });
  }

  if (payload.refundKobo !== null && payload.refundKobo > 0) {
    lines.push({ label: 'Refunded', value: `−${formatNaira(payload.refundKobo)}`, strong: false });
  }

  lines.push({ label: 'Total', value: formatNaira(payload.totalKobo), strong: true });
  return lines;
}

/* ---------------------------------------------------------------- text -- */

function renderText(
  template: EmailTemplate,
  payload: OrderEmailPayload,
  brand: EmailBrand,
): string {
  const copy = COPY[template];
  const out: string[] = [];

  out.push(copy.heading.toUpperCase());
  out.push('');
  out.push(copy.body.replace('{name}', firstName(payload.contactName)));

  // The shop's own explanation — a cancellation reason, a refund reason. The
  // HTML renders it in a tinted panel right after the body; plain text gets it
  // in the same position. Without this a text-only recipient received a refund
  // notice with no explanation of what was refunded or why.
  if (payload.reason !== null) {
    out.push('');
    out.push(payload.reason);
  }

  out.push('');
  out.push(`Order number: ${payload.orderNumber}`);
  out.push(`Order date:   ${payload.placedOn}`);
  out.push(`Payment:      ${payload.paymentStatus}`);
  out.push(`Status:       ${payload.fulfilmentStatus}`);

  if (payload.trackingNumber !== null) out.push(`Tracking:     ${payload.trackingNumber}`);
  if (payload.transferDeadline !== null) out.push(`Transfer by:  ${payload.transferDeadline}`);

  const window = deliveryWindow(payload);
  if (window !== null) out.push(`Expected:     ${window}`);

  if (copy.itemised && payload.items.length > 0) {
    out.push('');
    out.push('ITEMS');
    for (const item of payload.items) {
      const name = item.variantName === null ? item.name : `${item.name} — ${item.variantName}`;
      out.push(`  ${item.quantity} × ${name}`);
      out.push(`      ${item.sku}   ${formatNaira(item.lineTotalKobo)}`);
    }
    out.push('');
    for (const line of totalLines(payload)) {
      out.push(`  ${line.label.padEnd(24)}${line.value}`);
    }
  } else {
    // No itemised block: either this template does not carry one, or the order
    // has no lines left to show. `totalLines` is skipped with it — and the
    // refunded amount lives in there, which would drop the one figure a refund
    // email exists to communicate. Rendered here so it cannot go missing.
    if (payload.refundKobo !== null && payload.refundKobo > 0) {
      out.push(`Refunded:     −${formatNaira(payload.refundKobo)}`);
    }
    out.push(`Total:        ${formatNaira(payload.totalKobo)}`);
  }

  if (payload.orderUrl !== null) {
    out.push('');
    out.push(`${copy.action}: ${payload.orderUrl}`);
  }

  out.push('');
  out.push('—');
  const contact = contactLine(brand);
  out.push(`${brand.name} — ${brand.tagline}`);
  if (contact !== null) out.push(`Questions about this order? ${contact}`);

  return out.join('\n');
}

/* ---------------------------------------------------------------- html -- */

function cell(content: string, style: string): string {
  return `<td style="${style}">${content}</td>`;
}

function renderHtml(
  template: EmailTemplate,
  payload: OrderEmailPayload,
  brand: EmailBrand,
): string {
  const copy = COPY[template];
  const accent = TONE_COLOUR[copy.tone];
  const base = `font-family:${FONT};color:${C.ink};font-size:15px;line-height:1.55;`;
  const label = `font-family:${FONT};color:${C.muted};font-size:13px;`;
  const value = `font-family:${FONT};color:${C.inkStrong};font-size:13px;font-weight:600;text-align:right;`;

  const facts: [string, string | null][] = [
    ['Order number', payload.orderNumber],
    ['Order date', payload.placedOn],
    ['Payment', payload.paymentStatus],
    ['Status', payload.fulfilmentStatus],
    ['Delivering to', `${payload.deliveryCity}, ${payload.deliveryState}`],
    ['Expected', deliveryWindow(payload)],
    ['Transfer by', payload.transferDeadline],
    ['Tracking', payload.trackingNumber],
  ];

  const factRows = facts
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .map(
      ([key, val]) =>
        `<tr>${cell(escapeHtml(key), `${label}padding:4px 0;`)}${cell(
          escapeHtml(val),
          `${value}padding:4px 0;`,
        )}</tr>`,
    )
    .join('');

  let itemsBlock = '';
  if (copy.itemised && payload.items.length > 0) {
    const rows = payload.items
      .map((item) => {
        const name =
          item.variantName === null
            ? escapeHtml(item.name)
            : `${escapeHtml(item.name)} <span style="color:${C.muted};">— ${escapeHtml(item.variantName)}</span>`;
        return `<tr>
  <td style="${base}font-size:14px;padding:10px 0;border-bottom:1px solid ${C.line};">
    ${name}<br><span style="color:${C.muted};font-size:12px;">${escapeHtml(item.sku)} · ${item.quantity} × ${formatNaira(item.unitPriceKobo)}</span>
  </td>
  <td style="${base}font-size:14px;font-weight:600;text-align:right;padding:10px 0;border-bottom:1px solid ${C.line};white-space:nowrap;">
    ${formatNaira(item.lineTotalKobo)}
  </td>
</tr>`;
      })
      .join('');

    const totals = totalLines(payload)
      .map((line) => {
        const weight = line.strong ? 'font-weight:700;font-size:16px;' : `color:${C.muted};`;
        const pad = line.strong ? 'padding:12px 0 0;' : 'padding:4px 0;';
        return `<tr>
  <td style="${base}${weight}${pad}">${escapeHtml(line.label)}</td>
  <td style="${base}${weight}${pad}text-align:right;white-space:nowrap;">${line.value}</td>
</tr>`;
      })
      .join('');

    itemsBlock = `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:24px 0 0;">
  ${rows}
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:12px 0 0;">
  ${totals}
</table>`;
  } else {
    // Same reasoning as the plain-text fallback: the refunded amount must not
    // be collateral damage of an order having no itemised block.
    const refundRow =
      payload.refundKobo === null || payload.refundKobo <= 0
        ? ''
        : `<tr>
    <td style="${base}color:${C.muted};padding:4px 0;">Refunded</td>
    <td style="${base}color:${C.muted};padding:4px 0;text-align:right;white-space:nowrap;">−${formatNaira(payload.refundKobo)}</td>
  </tr>`;

    itemsBlock = `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:20px 0 0;">
  ${refundRow}
  <tr>
    <td style="${base}font-weight:700;font-size:16px;padding-top:12px;border-top:1px solid ${C.line};">Total</td>
    <td style="${base}font-weight:700;font-size:16px;text-align:right;padding-top:12px;border-top:1px solid ${C.line};">${formatNaira(payload.totalKobo)}</td>
  </tr>
</table>`;
  }

  const button =
    payload.orderUrl === null
      ? ''
      : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
  <tr><td style="background:${C.forest};border-radius:6px;">
    <a href="${escapeHtml(payload.orderUrl)}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;color:${C.onDark};text-decoration:none;">${escapeHtml(copy.action)}</a>
  </td></tr>
</table>`;

  const reason =
    payload.reason === null
      ? ''
      : `<p style="${base}margin:16px 0 0;padding:12px 14px;background:${C.sunken};border-radius:6px;font-size:14px;">${escapeHtml(payload.reason)}</p>`;

  const contact = contactLine(brand, escapeHtml);

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(emailSubject(template, payload, brand))}</title>
</head>
<body style="margin:0;padding:0;background:${C.chalk};">
<!-- Preheader: the preview line in an inbox list. Hidden in the body itself. -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(
    `${copy.heading} · ${payload.orderNumber} · ${formatNaira(payload.totalKobo)}`,
  )}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${C.chalk};">
<tr><td align="center" style="padding:24px 12px;">

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width:600px;width:100%;background:#ffffff;border:1px solid ${C.line};border-radius:10px;">
  <tr><td style="padding:28px 28px 0;">
    <div style="font-family:${FONT};font-size:17px;font-weight:700;color:${C.forest};letter-spacing:-0.01em;">${escapeHtml(brand.name)}</div>
    <div style="font-family:${FONT};font-size:12px;color:${C.muted};margin-top:2px;">${escapeHtml(brand.tagline)}</div>
  </td></tr>

  <tr><td style="padding:24px 28px 0;">
    <div style="height:3px;width:44px;background:${accent};border-radius:2px;"></div>
    <h1 style="${base}font-size:22px;font-weight:700;color:${C.inkStrong};margin:14px 0 0;line-height:1.3;">${escapeHtml(copy.heading)}</h1>
    <p style="${base}margin:10px 0 0;color:${C.muted};">${escapeHtml(
      copy.body.replace('{name}', firstName(payload.contactName)),
    )}</p>
    ${reason}
    ${button}
  </td></tr>

  <tr><td style="padding:24px 28px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-top:1px solid ${C.line};padding-top:8px;">
      ${factRows}
    </table>
    ${itemsBlock}
  </td></tr>

  <tr><td style="padding:24px 28px 28px;">
    <div style="border-top:1px solid ${C.line};padding-top:16px;font-family:${FONT};font-size:12px;color:${C.muted};line-height:1.6;">
      ${contact === null ? '' : `Questions about this order? ${contact}<br>`}
      This message was sent to you because an order was placed with ${escapeHtml(brand.name)}.
    </div>
  </td></tr>
</table>

</td></tr>
</table>
</body></html>`;
}

/* -------------------------------------------------------------- render -- */

export function renderOrderEmail(
  template: EmailTemplate,
  payload: OrderEmailPayload,
  brand: EmailBrand,
): RenderedEmail {
  return {
    subject: emailSubject(template, payload, brand),
    html: renderHtml(template, payload, brand),
    text: renderText(template, payload, brand),
  };
}
