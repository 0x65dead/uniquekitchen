'use client';

import Link from 'next/link';

import styles from './status.module.css';

/**
 * Route-level error boundary.
 *
 * Shows the digest and nothing else. `error.message` on a server error can
 * carry a connection string, a query, or a row of somebody's data, and this
 * component renders in the customer's browser — so the detail stays in the
 * server log where it belongs, and the digest is what ties a support call to
 * that log line.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className={`uk-container uk-container--narrow ${styles.status}`}>
      <p className="uk-eyebrow">Something went wrong</p>
      <h1>We could not load this page</h1>
      <p className="uk-lede">
        The problem is on our side, not yours. Nothing you were doing has been lost.
      </p>
      {error.digest ? (
        <p className={styles.digest}>
          Reference <code>{error.digest}</code> — quote this if you contact us.
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className="uk-button" onClick={reset}>
          Try again
        </button>
        <Link className="uk-button uk-button--ghost" href="/">
          Go to the shop
        </Link>
      </div>
    </div>
  );
}
