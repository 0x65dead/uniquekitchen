'use client';

/**
 * The number on the cart icon, shown optimistically.
 *
 * Rendered by the server components that know the real count, which hand it in
 * as a prop; the prediction from `CartProvider` is added on top. Two of these
 * exist on a phone — the header and the tap bar — and both show the same figure
 * because both read the same delta.
 *
 * Visibility is decided here rather than by the caller. The previous header
 * code returned `null` at zero, which is right for a resting cart and wrong the
 * instant something is added to an empty one: there would be nothing mounted for
 * the badge to appear in.
 */

import { useEffect } from 'react';

import { useCartCount } from './CartProvider';

export function CartBadge({
  serverCount,
  className,
}: {
  serverCount: number;
  className?: string;
}) {
  const { delta, report } = useCartCount();

  // Each new server render hands in the authoritative number; `report` drops the
  // prediction once it has been overtaken.
  useEffect(() => {
    report(serverCount);
  }, [serverCount, report]);

  const count = Math.max(0, serverCount + delta);
  if (count === 0) return null;

  return (
    <span className={className} data-testid="cart-count" aria-hidden="true">
      {count > 99 ? '99+' : count}
    </span>
  );
}
