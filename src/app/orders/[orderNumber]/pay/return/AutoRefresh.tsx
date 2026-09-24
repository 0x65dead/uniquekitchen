'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

interface AutoRefreshProps {
  intervalMs: number;
  /** Stop after this many checks so an abandoned tab is not polling forever. */
  maxChecks: number;
}

/**
 * Re-runs the server component above on a timer.
 *
 * `router.refresh()` re-fetches this route on the server, which re-runs the
 * authoritative provider call — the client never learns the payment status by
 * itself, and there is no client-side state that could disagree with the
 * database.
 *
 * It gives up after `maxChecks` and offers a manual button instead. A payment
 * that has not settled in two minutes is not going to settle in the next
 * second, and a tab left open overnight should not keep polling a payment
 * provider.
 */
export function AutoRefresh({ intervalMs, maxChecks }: AutoRefreshProps) {
  const router = useRouter();
  const [checks, setChecks] = useState(0);

  useEffect(() => {
    if (checks >= maxChecks) return;
    const timer = setTimeout(() => {
      setChecks((current) => current + 1);
      router.refresh();
    }, intervalMs);
    return () => clearTimeout(timer);
  }, [checks, intervalMs, maxChecks, router]);

  if (checks < maxChecks) {
    return (
      <p aria-live="polite" className="uk-visually-hidden">
        Checking for an update.
      </p>
    );
  }

  return (
    <p style={{ textAlign: 'center' }}>
      <button type="button" className="uk-button uk-button--ghost" onClick={() => setChecks(0)}>
        Check again
      </button>
    </p>
  );
}
