/**
 * The number on the cart icon.
 *
 * ── Why this is not optimistic any more ───────────────────────────────────
 *
 * It was. `CartProvider` held a delta of units in flight, `AddToCartForm` bumped
 * it on submit, and the badge showed `server + delta` so the number moved under
 * the thumb instead of after a round trip. It read beautifully on a fast
 * connection.
 *
 * `bad-day.spec.ts` — once it could run at all — proved it was lying, twice:
 *
 *   - **Offline.** With the connection dropped, a tap still moved the badge to
 *     1. Nothing had been added, nothing could be, and the shop said otherwise.
 *     "An unreachable server must not add to the cart."
 *   - **Worse: it lost real items.** On Slow 4G the badge reached 1 while the
 *     POST was still in flight. A customer who believes the badge and navigates
 *     immediately cancels that request, and the item is simply gone — having
 *     been confirmed to them. The spec reloads the page at exactly that moment
 *     and the cart came back empty.
 *
 * The second one is the reason this is not a tunable timeout or a cleverer
 * reconciliation. A predicted count tells someone an item is theirs before it
 * is, and acting on that belief is what destroys it. So the badge shows what the
 * server actually has, and nothing else.
 *
 * Instant feedback did not go away, it moved to where it can be honest: the
 * button becomes "Adding…" on the same frame as the tap (measured at 13 ms), and
 * the toast fires on a confirmed success. The plan permits predicting counts; it
 * does not require it, and here the evidence says not to.
 *
 * ── Why it still feels alive ──────────────────────────────────────────────
 *
 * `key={count}` remounts the span whenever the number changes, which restarts
 * the CSS pop below. No hooks, no client state, no JavaScript of its own — and
 * because there is none, this works identically before hydration, which is the
 * whole point on the connection this shop is built for.
 */

import styles from './CartBadge.module.css';

export function CartBadge({
  serverCount,
  className,
}: {
  serverCount: number;
  className?: string;
}) {
  // A resting empty cart wears no badge; the server re-render that follows a
  // successful add is what brings it into being.
  if (serverCount <= 0) return null;

  return (
    <span
      key={serverCount}
      className={className ? `${className} ${styles.badge}` : styles.badge}
      data-testid="cart-count"
      aria-hidden="true"
    >
      {serverCount > 99 ? '99+' : serverCount}
    </span>
  );
}
