/**
 * Receipt PDF download.
 *
 * `GET /orders/{orderNumber}/receipt` → the PDF built by
 * `renderReceiptPdf()`, for the customer who placed the order or for staff.
 *
 * ── Authorisation ─────────────────────────────────────────────────────────
 *
 * `findOrder()` performs no access control of its own — it answers "does this
 * order number exist", nothing more. Pairing it with `orderViewer()` and
 * `canViewOrder()` is what makes this route safe, and omitting that pair would
 * turn a sequential, guessable URL into a bulk export of every customer's
 * name, address, phone number and purchase history. The same check guards the
 * order page; this route repeats it rather than inheriting it, because a route
 * handler is a separate entry point that shares no code path with the page.
 *
 * Unknown order and not-your-order both return a bare 404, for the reason
 * recorded on the order page: order numbers are sequential, so a
 * distinguishable "not yours" would confirm which numbers exist.
 */

import { normaliseOrderNumber } from '@/lib/order-number';
import { isDatabaseConfigured } from '@/server/health';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import { receiptDocumentTitle, renderReceiptPdf } from '@/server/receipt';

/** Payment state changes; a cached receipt could show a stale status. */
export const dynamic = 'force-dynamic';

/** pdfkit needs Node's stream and font machinery. It cannot run on Edge. */
export const runtime = 'nodejs';

function notFound(): Response {
  // No detail. A caller who guessed wrong learns only that they guessed wrong.
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
): Promise<Response> {
  const { orderNumber: raw } = await params;

  // Normalise before anything else, and use the normalised value from here on.
  // It is drawn from `^(UK|KQ)-\d{8}-[1-9]\d*$`, so it cannot carry a quote, a
  // newline or a path separator into the Content-Disposition header below.
  // Interpolating the raw parameter there would be a header-injection hole.
  const orderNumber = normaliseOrderNumber(raw);
  if (orderNumber === null) return notFound();

  if (!isDatabaseConfigured()) return notFound();

  const order = await findOrder(orderNumber);
  if (order === null) return notFound();

  const viewer = await orderViewer();
  if (!canViewOrder(viewer, order)) return notFound();

  const pdf = await renderReceiptPdf(order);
  const filename = `${receiptDocumentTitle(order).replace(/\s+/g, '-')}-${orderNumber}.pdf`;

  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(pdf.byteLength),
      'content-disposition': `attachment; filename="${filename}"`,
      // A personal financial document. Keep it out of shared caches entirely,
      // and out of the browser's disk cache on a shared machine.
      'cache-control': 'private, no-store, max-age=0',
      // The filename is the only thing a client could try to influence here,
      // and it is already constrained, but a download served from the same
      // origin as the app should never be sniffed into something executable.
      'x-content-type-options': 'nosniff',
    },
  });
}
