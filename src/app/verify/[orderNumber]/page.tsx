/**
 * Public receipt verification.
 *
 * Somebody is holding a Unique Kitchen receipt — printed, forwarded, or on a
 * phone screen — and wants to know whether it is real. They scan the QR code,
 * which brings them here. They are usually not the customer: a delivery
 * driver, a bank clerk, a building manager, someone who was handed the paper.
 *
 * ── Why this page shows so little ──────────────────────────────────────────
 *
 * Order numbers are sequential by design, so `UK-14092026-3` follows from
 * `UK-14092026-2`. Knowing one is therefore not evidence of anything, which is
 * why the URL also carries an HMAC token that a client cannot compute. But the
 * token travels in a QR code printed on a document that gets left on kitchen
 * counters and photographed by strangers, so possessing it is weak evidence
 * too — enough to confirm a receipt, nowhere near enough to read an order.
 *
 * So this page answers exactly one question — "is this receipt genuine, and
 * what does it say it is worth?" — and `publicVerification()` in
 * `src/server/receipt.ts` is the allow-list that keeps it to that. No address,
 * no phone number, no email, no line items, no promotion code.
 *
 * ── Why a wrong token looks exactly like a wrong order number ──────────────
 *
 * Both render the identical "could not verify" card. If a missing order 404'd
 * while a bad token said "invalid token", the difference would confirm which
 * order numbers exist, turning the sequence into an index of real customers —
 * the same reasoning that makes the private order page 404 for unknown and
 * unauthorised alike. The two branches below deliberately converge on one
 * component with one wording.
 */

import type { Metadata } from 'next';
import Link from 'next/link';

import { brandConfig } from '@/lib/config';
import { formatAmount } from '@/lib/money';
import { normaliseOrderNumber } from '@/lib/order-number';
import { verifyToken } from '@/lib/verification';
import { isDatabaseConfigured } from '@/server/health';
import { findOrder } from '@/server/order-view';
import { publicVerification, type PublicVerification } from '@/server/receipt';

import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const metadata: Metadata = {
  title: 'Verify a receipt',
  // The URL carries a bearer token. It must never reach a search index.
  robots: { index: false, follow: false },
};

/** Payment state changes while somebody is looking at this. Never cached. */
export const dynamic = 'force-dynamic';

function firstValue(value: string | string[] | undefined): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? null;
  return null;
}

export default async function VerifyPage({ params, searchParams }: PageProps) {
  const [{ orderNumber: raw }, query] = await Promise.all([params, searchParams]);

  const orderNumber = normaliseOrderNumber(decodeURIComponent(raw));
  const supplied = firstValue(query.t);

  const verified = await resolve(orderNumber, supplied);

  return (
    <main className={`uk-container ${styles.page}`}>
      {verified === null ? <Unverified /> : <Verified result={verified} />}
    </main>
  );
}

/**
 * The whole decision, in one place so there is only one way to reach a
 * positive result: a well-formed number, a real order, and a token that
 * matches it in constant time. Anything else is null, and null has exactly
 * one rendering.
 */
async function resolve(
  orderNumber: string | null,
  supplied: string | null,
): Promise<PublicVerification | null> {
  if (orderNumber === null || supplied === null) return null;
  if (!isDatabaseConfigured()) return null;

  const order = await findOrder(orderNumber);
  if (order === null) return null;
  if (!verifyToken(supplied, order.verificationToken)) return null;

  return publicVerification(order);
}

function Verified({ result }: { result: PublicVerification }) {
  const brand = brandConfig();
  return (
    <article className={styles.card}>
      <p className={styles.eyebrow}>{brand.name}</p>

      <div className={styles.verdict}>
        <span className={`${styles.mark} ${styles.markOk}`} aria-hidden="true">
          ✓
        </span>
        <h1 className={styles.title}>Receipt verified</h1>
      </div>
      <p className={styles.lede}>
        This receipt matches an order in our records.
      </p>

      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>Order number</dt>
          <dd className={styles.mono}>{result.orderNumber}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Order date</dt>
          <dd>{result.placedOn}</dd>
        </div>
        {result.paidOn === null ? null : (
          <div className={styles.fact}>
            <dt>Paid on</dt>
            <dd>{result.paidOn}</dd>
          </div>
        )}
        <div className={styles.fact}>
          <dt>Payment</dt>
          <dd>{result.paymentStatus}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Fulfilment</dt>
          <dd>{result.fulfilmentStatus}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Items</dt>
          <dd>
            {result.itemCount} {result.itemCount === 1 ? 'item' : 'items'}
          </dd>
        </div>
        <div className={`${styles.fact} ${styles.factTotal}`}>
          <dt>Total</dt>
          <dd className={styles.mono}>
            {result.currency} {formatAmount(result.totalKobo)}
          </dd>
        </div>
      </dl>

      <p className={styles.note}>
        For privacy, this page shows only what is needed to confirm a receipt. It never shows
        the delivery address, contact details or individual items — a receipt can be seen by
        anyone who is handed it.
      </p>

      <Link className="uk-button uk-button--ghost" href="/">
        Go to {brand.name}
      </Link>
    </article>
  );
}

/**
 * The single negative rendering. Shared by "no token", "malformed number",
 * "no such order", "token does not match" and "no database configured" — the
 * visitor cannot tell which, and that is the point.
 */
function Unverified() {
  const brand = brandConfig();
  return (
    <article className={styles.card}>
      <p className={styles.eyebrow}>{brand.name}</p>

      <div className={styles.verdict}>
        <span className={`${styles.mark} ${styles.markWarn}`} aria-hidden="true">
          !
        </span>
        <h1 className={styles.title}>We could not verify this receipt</h1>
      </div>
      <p className={styles.lede}>
        The link may be incomplete, the code may not have scanned cleanly, or this receipt may
        not be one of ours.
      </p>

      <ul className={styles.tips}>
        <li>Scan the code again, holding the camera steady and square to the page.</li>
        <li>
          If you typed the address, check that the whole link was copied — it ends in a long
          verification code.
        </li>
        <li>If it still does not verify, contact us before paying anyone.</li>
      </ul>

      {brand.supportEmail === null && brand.supportPhone === null ? null : (
        <p className={styles.note}>
          Questions about a receipt?
          {brand.supportEmail === null ? null : (
            <>
              {' '}
              Email <span className={styles.mono}>{brand.supportEmail}</span>
            </>
          )}
          {brand.supportPhone === null ? null : (
            <>
              {brand.supportEmail === null ? ' Call ' : ' or call '}
              <span className={styles.mono}>{brand.supportPhone}</span>
            </>
          )}
          .
        </p>
      )}

      <Link className="uk-button uk-button--ghost" href="/">
        Go to {brand.name}
      </Link>
    </article>
  );
}
