'use client';

import { useState } from 'react';
import Link from 'next/link';

import { addWishlistAction, removeWishlistAction } from '@/app/_actions/wishlist';

import styles from './WishlistToggle.module.css';

export function WishlistToggle({
  productId,
  productName,
  productHref,
  signedIn,
  initiallySaved,
}: {
  productId: string;
  productName: string;
  productHref: string;
  signedIn: boolean;
  initiallySaved: boolean;
}) {
  const [saved, setSaved] = useState(initiallySaved);
  const [pending, setPending] = useState(false);
  const signInHref = '/signin?next=' + encodeURIComponent(productHref);

  if (!signedIn) {
    return (
      <Link
        className={styles.control}
        href={signInHref}
        aria-label={`Sign in to save ${productName} to your wishlist`}
        title="Sign in to save"
      >
        <Heart filled={false} />
      </Link>
    );
  }

  async function toggleWishlist() {
    if (pending) return;
    const nextSaved = !saved;
    setSaved(nextSaved);
    setPending(true);

    const formData = new FormData();
    formData.set('productId', productId);

    try {
      if (nextSaved) {
        await addWishlistAction(formData);
      } else {
        await removeWishlistAction(formData);
      }
    } catch {
      // Optimistic paint is only provisional; a failed server action restores the last confirmed state.
      setSaved(!nextSaved);
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      className={styles.control}
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      title={saved ? 'Remove from wishlist' : 'Save to wishlist'}
      disabled={pending}
      onClick={toggleWishlist}
    >
      <Heart filled={saved} />
    </button>
  );
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 20.3 4.9 13a4.4 4.4 0 0 1 6.2-6.2l.9.9.9-.9A4.4 4.4 0 0 1 19.1 13z" />
    </svg>
  );
}
