import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { kitchenReferenceSchema } from '@/lib/validation';
import { kitchenRequestSummary } from '@/server/kitchen';
import { canViewKitchenRequest, kitchenViewer } from '@/server/kitchen-access';
import { KitchenMediaUpload } from '@/components/KitchenMediaUpload';

import styles from './page.module.css';

/**
 * "We have your request."
 *
 * The enquiry action redirects here rather than rendering a success state in
 * place, so refreshing the confirmation cannot post the form a second time.
 *
 * The page verifies the claim it makes. A reference alone is not enough to see
 * this page — `KQ-24092026-3` follows from `KQ-24092026-2`, and the reasoning
 * in `server/kitchen-access.ts` applies in full — so a well-formed reference
 * nobody here has proof of gets a 404 rather than a confirmation for something
 * that was never sent.
 */

export const metadata: Metadata = {
  title: 'Request received',
  // A confirmation is one customer's private state, and the reference is in
  // the URL. Nothing about this page belongs in a search index.
  robots: { index: false, follow: false },
};

/** The grant is a cookie; a cached render would show it to the next visitor. */
export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function KitchenEnquirySentPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const raw = params.ref;
  const parsed = kitchenReferenceSchema.safeParse(typeof raw === 'string' ? raw : '');
  if (!parsed.success) notFound();

  const [summary, viewer] = await Promise.all([
    kitchenRequestSummary(parsed.data),
    kitchenViewer(),
  ]);
  if (!summary || !canViewKitchenRequest(viewer, summary)) notFound();

  const chosen = [summary.layoutLabel, summary.styleLabel, summary.materialLabel].filter(
    (label): label is string => label !== null,
  );

  return (
    <div className={`uk-container uk-container--narrow ${styles.page}`}>
      <p className="uk-eyebrow">Made to measure</p>
      <h1 className={styles.title}>We have your request</h1>

      <div className={styles.referenceCard}>
        <p className={styles.referenceLabel}>Your reference</p>
        <p className={`uk-reference ${styles.reference}`}>{summary.reference}</p>
        <p className="uk-hint">
          Quote this when you talk to us. Write it down — this page is tied to the browser you sent
          the request from.
        </p>
      </div>

      {chosen.length > 0 ? (
        <p className={styles.recap}>
          You asked about a <strong>{chosen.join(', ')}</strong> kitchen.
        </p>
      ) : null}

      <KitchenMediaUpload requestId={summary.id} />

      <h2 className={styles.next}>What happens next</h2>
      <p>
        A designer goes through your answers and calls you on the number you gave, to ask anything
        the form did not cover and to arrange a time to measure the room. If you have photos of the
        space, keep them to hand — they are useful on that call.
      </p>
      <p className="uk-hint">
        We have not promised you a date here, because it depends on the job and on when we can get
        to you. The designer who calls will give you real ones.
      </p>

      <div className={styles.actions}>
        <Link className="uk-button uk-button--secondary" href="/shop">
          Browse the shop
        </Link>
        <Link className="uk-button uk-button--ghost" href="/">
          Back to the homepage
        </Link>
      </div>
    </div>
  );
}
