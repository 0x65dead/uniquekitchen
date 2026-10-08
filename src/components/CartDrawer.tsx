'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import type { CartView } from '@/server/cart';
import { formatNaira } from '@/lib/money';
import { publicImageUrl } from '@/lib/media';
import { CartIcon } from './icons';

import styles from './CartDrawer.module.css';

interface CartPayload {
  cart: CartView;
  freeDeliveryThresholdKobo: number | null;
}

export function CartDrawerTrigger({ serverCount, className, testId, showLabel = false }: { serverCount: number; className?: string; testId?: string; showLabel?: boolean }) {
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState<CartPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (openAfter = false) => {
    setLoading(true);
    try {
      const response = await fetch('/api/cart', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const next = (await response.json()) as CartPayload;
      setPayload(next);
      if (openAfter) setOpen(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onCartUpdated = () => void refresh(true);
    window.addEventListener('uk:cart-updated', onCartUpdated);
    return () => window.removeEventListener('uk:cart-updated', onCartUpdated);
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const count = payload?.cart.itemCount ?? serverCount;

  return (
    <>
      <button
        type="button"
        className={[styles.trigger, className].filter(Boolean).join(' ')}
        data-testid={testId}
        onClick={() => {
          if (payload) setOpen(true);
          else void refresh(true);
        }}
        aria-label={count > 0 ? `Cart, ${count} items` : 'Cart'}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={styles.icon} aria-hidden="true"><CartIcon size={18} /></span>
        {count > 0 ? <span className={styles.badge}>{count > 99 ? '99+' : count}</span> : null}
        <span className={styles.label} data-visible={showLabel || undefined}>Cart</span>
      </button>

      {open ? (
        <CartDrawer
          payload={payload}
          loading={loading}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function CartDrawer({
  payload,
  loading,
  onClose,
}: {
  payload: CartPayload | null;
  loading: boolean;
  onClose: () => void;
}) {
  const cart = payload?.cart ?? null;
  const threshold = payload?.freeDeliveryThresholdKobo ?? null;
  const canCheckout =
    !!cart &&
    cart.unavailable.length === 0 &&
    cart.lines.every((line) => line.available && !line.requiresQuote);

  const progress = useMemo(() => {
    if (!cart || threshold === null || threshold <= 0) return null;
    const ratio = Math.min(1, cart.subtotalKobo / threshold);
    return {
      ratio,
      remaining: Math.max(0, threshold - cart.subtotalKobo),
    };
  }, [cart, threshold]);

  return (
    <div
      className={styles.layer}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
      >
        <header className={styles.header}>
          <div>
            <p className="uk-eyebrow">Your basket</p>
            <h2 id="cart-drawer-title">Cart</h2>
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close cart">
            ×
          </button>
        </header>

        {loading && !cart ? <div className={styles.loading}>Loading your cart…</div> : null}

        {cart && cart.lines.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyIcon} aria-hidden="true">Cart</span>
            <h3>Your cart is empty</h3>
            <p>Add something from the catalogue and it will appear here.</p>
            <Link href="/shop" className="uk-button" onClick={onClose}>
              Start shopping
            </Link>
          </div>
        ) : cart ? (
          <>
            <div className={styles.lines}>
              {cart.lines.map((line) => {
                const image = publicImageUrl(line.imageCid);
                return (
                  <Link
                    key={line.itemId}
                    href={'/p/' + line.productSlug}
                    className={styles.line}
                    onClick={onClose}
                  >
                    <span className={styles.thumb}>
                      {image ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element -- remote IPFS gateway already provides the optimized asset */}
                          <img src={image} alt="" loading="lazy" />
                        </>
                      ) : (
                        <span aria-hidden="true">{line.productName.charAt(0)}</span>
                      )}
                    </span>
                    <span className={styles.lineBody}>
                      <strong>{line.productName}</strong>
                      {line.variantName ? <small>{line.variantName}</small> : null}
                      <small>{line.quantity} × {formatNaira(line.unitPriceKobo)}</small>
                    </span>
                    <strong className={styles.lineTotal}>{formatNaira(line.lineTotalKobo)}</strong>
                  </Link>
                );
              })}
            </div>

            {progress ? (
              <div className={styles.delivery}>
                {progress.ratio >= 1 ? (
                  <strong>Free delivery threshold reached</strong>
                ) : (
                  <strong>
                    Add {formatNaira(progress.remaining)} more for free delivery on eligible zones
                  </strong>
                )}
                <div className={styles.progressTrack} aria-hidden="true">
                  <span style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
                </div>
                <small>Eligibility depends on the delivery zone selected at checkout.</small>
              </div>
            ) : null}

            <footer className={styles.footer}>
              <div className={styles.subtotal}>
                <span>Subtotal</span>
                <strong>{formatNaira(cart.subtotalKobo)}</strong>
              </div>
              <p>Delivery is calculated at checkout. Nothing is charged until you confirm.</p>
              <div className={styles.actions}>
                <Link href="/cart" className="uk-button uk-button--secondary" onClick={onClose}>
                  Go to cart
                </Link>
                {canCheckout ? (
                  <Link href="/checkout" className="uk-button" onClick={onClose}>
                    Checkout
                  </Link>
                ) : (
                  <span className="uk-button" aria-disabled="true">
                    Resolve cart first
                  </span>
                )}
              </div>
            </footer>
          </>
        ) : null}
      </aside>
    </div>
  );
}
