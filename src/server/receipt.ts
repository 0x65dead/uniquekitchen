/**
 * Receipts: the document a customer keeps after paying.
 *
 * Three representations exist, and they are deliberately not the same thing:
 *
 *   - the web receipt, rendered by the order page from `OrderView`;
 *   - the PDF built here, which is what a customer downloads, prints, files
 *     for their accountant, or hands to somebody as proof of purchase;
 *   - the public verification page at `/verify/{orderNumber}`, which a third
 *     party reaches by scanning the QR code printed on the other two.
 *
 * The first two show everything about the order. The third shows almost
 * nothing, and `publicVerification()` below is the only thing that decides
 * what "almost nothing" means.
 *
 * ── On the naira sign in PDFs ──────────────────────────────────────────────
 *
 * `formatNaira` renders "₦168,000", and every HTML surface uses it. This module
 * does not, and the reason is worth recording because the failure is silent.
 *
 * PDF's fourteen standard fonts — Helvetica among them — are encoded in
 * WinAnsi, which has no U+20A6. pdfkit does not throw on a missing glyph; it
 * substitutes. Asking Helvetica for "₦168,000" produces "¦168,000": U+00A6,
 * BROKEN BAR. It renders, the file opens, nothing anywhere reports an error,
 * and every money figure on every printed receipt is wrong. Verified by
 * writing one and reading it back with `pdftotext`, which returned the bytes
 * C2 A6 rather than E2 82 A6.
 *
 * The fix is to state the currency in ISO 4217 — "NGN 168,000" — which is what
 * invoices and bank statements do, and for the same reason: a three-letter code
 * survives any font. The alternative, vendoring a TTF with the glyph, would add
 * ~750KB to the repository and make correct output depend on a font file being
 * present, which is a worse property for a financial document than a slightly
 * plainer currency mark. `formatAmount` already exists for exactly this shape —
 * it is `formatNaira` without the sign — so the receipt reuses it rather than
 * inventing a second money formatter.
 *
 * `tests/unit/receipt.test.ts` asserts no U+20A6 ever reaches a PDF, so this
 * decision cannot be quietly undone.
 */

import PDFDocument from 'pdfkit';
import { toBuffer as qrToBuffer, toString as qrToString } from 'qrcode';

import { brandConfig } from '@/lib/config';
import { formatDate } from '@/lib/dates';
import { contactLine } from '@/lib/email';
import { formatAmount } from '@/lib/money';
import { PAYMENT_STATE_LABELS, FULFILMENT_STATE_LABELS } from '@/lib/order-state';
import { verificationUrl } from '@/lib/verification';
import type { OrderView } from '@/server/order-view';

/** ISO 4217 rather than the glyph. See the note at the top of this file. */
function pdfMoney(kobo: number): string {
  return `NGN ${formatAmount(kobo)}`;
}

/* ----------------------------------------------------------- QR codes -- */

/**
 * The absolute URL the receipt QR code points at, or null when the deployment
 * has not been told its own origin.
 *
 * `brandConfig().url` rather than `appConfig().url` because the latter throws
 * without `APP_URL`. A receipt with no QR code is still a valid receipt; a
 * receipt route that 500s because a footer-adjacent env var is unset is not.
 */
export function receiptVerificationUrl(order: OrderView): string | null {
  const { url } = brandConfig();
  if (url === null) return null;
  return verificationUrl(url, order.orderNumber, order.verificationToken);
}

/**
 * The QR code as an inline SVG string, for HTML surfaces.
 *
 * SVG rather than a data-URI PNG so it stays sharp when printed and adds no
 * base64 weight to the page. Returns null when there is no URL to encode,
 * which the caller renders as "no QR" rather than as a broken image.
 */
export async function receiptQrSvg(order: OrderView): Promise<string | null> {
  const target = receiptVerificationUrl(order);
  if (target === null) return null;
  return qrToString(target, {
    type: 'svg',
    margin: 0,
    // Q tolerates ~25% damage. A receipt gets folded, creased and photographed
    // off a phone screen, so the extra redundancy is worth the denser code.
    errorCorrectionLevel: 'Q',
    color: { dark: '#1a1a1a', light: '#ffffff' },
  });
}

/** The QR code as a PNG buffer, which is the only form pdfkit can embed. */
async function receiptQrPng(order: OrderView): Promise<Buffer | null> {
  const target = receiptVerificationUrl(order);
  if (target === null) return null;
  return qrToBuffer(target, {
    type: 'png',
    margin: 0,
    errorCorrectionLevel: 'Q',
    // 6px per module keeps a ~40mm printed code well above scanner threshold.
    scale: 6,
    color: { dark: '#1a1a1a', light: '#ffffff' },
  });
}

/* ------------------------------------------- public verification model -- */

/**
 * Everything the public verification page is allowed to show.
 *
 * The allow-list is the point of this type. `src/lib/verification.ts` states
 * the policy — "order number, date, payment state, item count, total. No
 * address, no phone, no email, no card data — a QR code can be photographed by
 * anyone standing near the receipt" — and this is where it is enforced.
 *
 * It is a hand-built projection rather than a `Pick<OrderView, ...>` on
 * purpose. A `Pick` would silently widen the day somebody adds a field to the
 * underlying union, whereas this has to be edited deliberately. Note what is
 * absent and must stay absent: the delivery address, the contact name, phone
 * and email, every line item, the promotion code, the internal id, the
 * delivery zone (which leaks a region), and the verification token itself —
 * echoing the bearer credential back into the HTML would defeat the HMAC.
 *
 * `itemCount` is a count and not the items. Somebody verifying a receipt needs
 * to know it covers six things, not what the six things were.
 */
export interface PublicVerification {
  orderNumber: string;
  placedOn: string;
  paidOn: string | null;
  paymentStatus: string;
  fulfilmentStatus: string;
  itemCount: number;
  totalKobo: number;
  currency: string;
}

export function publicVerification(order: OrderView): PublicVerification {
  return {
    orderNumber: order.orderNumber,
    placedOn: formatDate(order.placedAt),
    paidOn: order.paidAt === null ? null : formatDate(order.paidAt),
    paymentStatus: PAYMENT_STATE_LABELS[order.paymentState],
    fulfilmentStatus: FULFILMENT_STATE_LABELS[order.fulfilmentState],
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    totalKobo: order.totalKobo,
    currency: order.currency,
  };
}

/**
 * What this document is allowed to call itself.
 *
 * "Receipt" asserts that money was received. Issuing one for a `PENDING` or
 * `AWAITING_TRANSFER` order would be a false claim on a document a customer
 * may well take to a bank — and the bank-transfer flow is exactly when a
 * customer most needs a printable page with the amount and order number on it.
 * So the document still renders before payment; it just tells the truth about
 * what it is.
 *
 * `paidAt` rather than the payment state, because it is the timestamp of money
 * actually confirmed. It survives into `REFUNDED` and `PARTIALLY_REFUNDED`,
 * where a receipt remains accurate — payment really was taken — and the status
 * line printed above carries the rest of the story.
 */
export function receiptDocumentTitle(order: OrderView): 'Receipt' | 'Order summary' {
  return order.paidAt === null ? 'Order summary' : 'Receipt';
}

/* --------------------------------------------------------------- PDF --- */

const PAGE_MARGIN = 48;
const INK = '#1a1a1a';
const MUTED = '#6b6b6b';
const RULE = '#d8d4cd';

/** A4 in PostScript points, minus both margins. */
const CONTENT_WIDTH = 595.28 - PAGE_MARGIN * 2;

interface Column {
  readonly x: number;
  readonly width: number;
  readonly align: 'left' | 'right';
}

/**
 * The items table. Widths are absolute points rather than fractions so a long
 * product name wraps inside its own column instead of pushing the money
 * columns off the right edge.
 */
const COLUMNS: Record<'item' | 'qty' | 'unit' | 'total', Column> = {
  item: { x: PAGE_MARGIN, width: 250, align: 'left' },
  qty: { x: PAGE_MARGIN + 258, width: 40, align: 'right' },
  unit: { x: PAGE_MARGIN + 306, width: 90, align: 'right' },
  total: { x: PAGE_MARGIN + 404, width: CONTENT_WIDTH - 404, align: 'right' },
};

function rule(doc: PDFKit.PDFDocument, y: number): void {
  doc
    .moveTo(PAGE_MARGIN, y)
    .lineTo(PAGE_MARGIN + CONTENT_WIDTH, y)
    .strokeColor(RULE)
    .lineWidth(0.5)
    .stroke();
}

/**
 * Render the receipt PDF and resolve with the complete file.
 *
 * pdfkit's document is a readable stream, so the bytes are collected as they
 * are produced. `end` is subscribed before `doc.end()` is called — the other
 * order races, because a small document can finish writing synchronously.
 */
export async function renderReceiptPdf(order: OrderView): Promise<Buffer> {
  const brand = brandConfig();
  const title = receiptDocumentTitle(order);
  const noun = title.toLowerCase();
  const qr = await receiptQrPng(order);
  const target = receiptVerificationUrl(order);

  const doc = new PDFDocument({
    size: 'A4',
    margin: PAGE_MARGIN,
    info: {
      Title: `${title} ${order.orderNumber}`,
      Author: brand.name,
      Subject: `Order ${order.orderNumber}`,
      Creator: brand.name,
    },
  });

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  /* header ------------------------------------------------------------- */
  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(brand.name, PAGE_MARGIN, PAGE_MARGIN);
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(brand.tagline);

  doc
    .font('Helvetica-Bold')
    .fontSize(22)
    .fillColor(INK)
    .text(title, PAGE_MARGIN, PAGE_MARGIN, { width: CONTENT_WIDTH, align: 'right' });
  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(order.orderNumber, { width: CONTENT_WIDTH, align: 'right' });

  doc.y = Math.max(doc.y, PAGE_MARGIN + 54);
  doc.moveDown(0.8);
  rule(doc, doc.y);
  doc.moveDown(0.8);

  /* order facts --------------------------------------------------------- */
  const facts: [string, string][] = [
    ['Order number', order.orderNumber],
    ['Order date', formatDate(order.placedAt)],
    ['Payment', PAYMENT_STATE_LABELS[order.paymentState]],
    ['Fulfilment', FULFILMENT_STATE_LABELS[order.fulfilmentState]],
  ];
  if (order.paidAt !== null) facts.splice(2, 0, ['Paid on', formatDate(order.paidAt)]);

  const factTop = doc.y;
  facts.forEach(([label, value], index) => {
    const y = factTop + index * 15;
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(label, PAGE_MARGIN, y, { width: 110 });
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(INK)
      .text(value, PAGE_MARGIN + 110, y, { width: 180 });
  });

  /* delivery address ---------------------------------------------------- */
  const address = order.deliveryAddress;
  const addressLines = [
    address.fullName,
    address.street,
    address.area ?? '',
    `${address.city}, ${address.state}`,
    address.postalCode ?? '',
    address.country,
    address.phone,
  ].filter((line) => line.trim() !== '');

  const addressX = PAGE_MARGIN + 320;
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(MUTED)
    .text('Delivered to', addressX, factTop, { width: CONTENT_WIDTH - 320 });
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(INK)
    .text(addressLines.join('\n'), addressX, factTop + 13, {
      width: CONTENT_WIDTH - 320,
      lineGap: 1.5,
    });

  doc.y = Math.max(factTop + facts.length * 15, doc.y) + 16;

  /* items --------------------------------------------------------------- */
  rule(doc, doc.y);
  doc.moveDown(0.5);

  const headerY = doc.y;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED);
  doc.text('ITEM', COLUMNS.item.x, headerY, { width: COLUMNS.item.width });
  doc.text('QTY', COLUMNS.qty.x, headerY, { width: COLUMNS.qty.width, align: 'right' });
  doc.text('UNIT (NGN)', COLUMNS.unit.x, headerY, { width: COLUMNS.unit.width, align: 'right' });
  doc.text('TOTAL (NGN)', COLUMNS.total.x, headerY, { width: COLUMNS.total.width, align: 'right' });

  doc.y = headerY + 14;
  rule(doc, doc.y);
  doc.moveDown(0.4);

  for (const item of order.items) {
    // A page break mid-table would otherwise write over the footer.
    if (doc.y > 700) {
      doc.addPage();
      doc.y = PAGE_MARGIN;
    }
    const rowY = doc.y;
    const name = item.variantName === null ? item.productName : `${item.productName} — ${item.variantName}`;

    doc.font('Helvetica').fontSize(9.5).fillColor(INK);
    doc.text(name, COLUMNS.item.x, rowY, { width: COLUMNS.item.width });
    const nameBottom = doc.y;

    doc.text(String(item.quantity), COLUMNS.qty.x, rowY, {
      width: COLUMNS.qty.width,
      align: 'right',
    });
    doc.text(formatAmount(item.unitPriceKobo), COLUMNS.unit.x, rowY, {
      width: COLUMNS.unit.width,
      align: 'right',
    });
    doc.text(formatAmount(item.lineTotalKobo), COLUMNS.total.x, rowY, {
      width: COLUMNS.total.width,
      align: 'right',
    });

    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    doc.text(item.sku, COLUMNS.item.x, nameBottom, { width: COLUMNS.item.width });
    doc.y = Math.max(doc.y, nameBottom) + 6;
  }

  /* totals -------------------------------------------------------------- */
  doc.moveDown(0.3);
  rule(doc, doc.y);
  doc.moveDown(0.6);

  const totals: [string, string, boolean][] = [['Subtotal', pdfMoney(order.subtotalKobo), false]];
  if (order.discountKobo > 0) {
    const label = order.promotionCode === null ? 'Discount' : `Discount (${order.promotionCode})`;
    totals.push([label, `−${pdfMoney(order.discountKobo)}`, false]);
  }
  totals.push([
    'Delivery',
    order.deliveryKobo > 0
      ? pdfMoney(order.deliveryKobo)
      : order.estimatedFrom !== null || order.estimatedTo !== null
        ? 'Free'
        : 'To be confirmed separately',
    false,
  ]);
  // Zero under the default inclusive-tax configuration, in which case the real
  // VAT component was never persisted and cannot be recovered. Showing "Tax
  // NGN 0" would read as "no tax was charged", which is a different claim.
  if (order.taxKobo > 0) totals.push(['Tax', pdfMoney(order.taxKobo), false]);
  totals.push(['Total', pdfMoney(order.totalKobo), true]);

  for (const [label, value, strong] of totals) {
    const y = doc.y;
    doc
      .font(strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(strong ? 12 : 9.5)
      .fillColor(strong ? INK : MUTED)
      .text(label, COLUMNS.unit.x - 120, y, { width: 210, align: 'right' });
    doc
      .font(strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(strong ? 12 : 9.5)
      .fillColor(INK)
      .text(value, COLUMNS.total.x - 60, y, { width: COLUMNS.total.width + 60, align: 'right' });
    doc.y = y + (strong ? 20 : 14);
  }

  /* verification -------------------------------------------------------- */
  if (qr !== null && target !== null) {
    doc.moveDown(1);
    const qrY = doc.y;
    doc.image(qr, PAGE_MARGIN, qrY, { fit: [86, 86] });
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(INK)
      .text(`Verify this ${noun}`, PAGE_MARGIN + 98, qrY + 4, { width: CONTENT_WIDTH - 98 });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text(
        `Scan the code, or open the link below, to confirm this ${noun} against our records. ` +
          'The page shows only the order number, date, status and total.',
        PAGE_MARGIN + 98,
        qrY + 18,
        { width: CONTENT_WIDTH - 98 },
      );
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(MUTED)
      .text(target, PAGE_MARGIN + 98, qrY + 48, { width: CONTENT_WIDTH - 98 });
    doc.y = qrY + 96;
  }

  /* footer -------------------------------------------------------------- */
  doc.moveDown(0.5);
  rule(doc, doc.y);
  doc.moveDown(0.5);
  // Omitted entirely when the business has published no contact channel. A
  // receipt is the document a customer keeps and comes back to months later;
  // printing an address that was never a real inbox is the one thing on it
  // that cannot be corrected after the fact.
  const contact = contactLine(brand);
  if (contact !== null) {
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(MUTED)
      .text(`Questions about this order? ${contact}`, PAGE_MARGIN, doc.y, {
        width: CONTENT_WIDTH,
      });
  }

  doc.end();
  return done;
}
