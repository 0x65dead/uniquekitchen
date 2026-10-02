'use client';

/**
 * The cart count, predicted.
 *
 * Today the number on the cart icon is rendered on the server and is therefore
 * correct and late: tapping "Add to cart" posts, waits, revalidates, and only
 * then does the badge move. On a Nigerian mobile connection that is a second or
 * more of a screen that looks like it ignored you, which is the single clearest
 * difference between this shop and an application.
 *
 * ── Why a delta rather than `useOptimistic` ───────────────────────────────
 *
 * `useOptimistic` is the right tool when the optimistic value and the action
 * live in the same component, and it is used that way inside the add-to-cart
 * form for the form's own state. It cannot serve this, because the count is
 * rendered in two places — the header and the tap bar — by server components,
 * while the action that changes it lives on a product page somewhere else in
 * the tree. So the shared piece is a *delta*: how many units are in flight that
 * the server has not told us about yet.
 *
 * ── Why the server number always wins ─────────────────────────────────────
 *
 * `report` is how a freshly rendered server count gets in. When it differs from
 * the baseline the delta was measured against, the delta is dropped on the
 * floor — not reconciled, not merged. A prediction that disagreed with the
 * server was wrong, and the only safe thing to do with a wrong number about
 * someone's basket is to stop showing it.
 *
 * ── What is deliberately not predicted ────────────────────────────────────
 *
 * Money. Nothing here touches a price, a subtotal or a delivery fee. Those are
 * resolved server-side on every read, and a cart badge that is briefly one too
 * high is a cosmetic lie, while a total that is briefly wrong is a commercial
 * one.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface CartContextValue {
  /** Units added or removed since the last server number arrived. */
  delta: number;
  /** Predict a change. Positive to add, negative to remove. */
  bump: (units: number) => void;
  /** Hand in an authoritative server count. Clears the delta when it moves. */
  report: (serverCount: number) => void;
}

const CartContext = createContext<CartContextValue>({
  delta: 0,
  bump: () => {},
  report: () => {},
});

export function useCartCount(): CartContextValue {
  return useContext(CartContext);
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [delta, setDelta] = useState(0);
  /*
   * The server value the current delta is measured against. A ref, not state:
   * reading it must not make `report` a new function on every render, or the
   * effect that calls it re-runs forever.
   */
  const baseline = useRef<number | null>(null);

  const bump = useCallback((units: number) => {
    setDelta((current) => current + units);
  }, []);

  const report = useCallback((serverCount: number) => {
    if (baseline.current === serverCount) return;
    baseline.current = serverCount;
    setDelta(0);
  }, []);

  const value = useMemo(() => ({ delta, bump, report }), [delta, bump, report]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
