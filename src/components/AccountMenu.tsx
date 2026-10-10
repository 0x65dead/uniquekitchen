'use client';

/**
 * The account menu, opened from the profile header on the account page.
 *
 * ── Why a sheet and not a dropdown ────────────────────────────────────────
 *
 * `Sheet` is the house modal and already solves the parts that are easy to
 * get wrong: `<dialog showModal()>` brings the focus trap, Escape, the inert
 * background, the top-layer placement and — the one most hand-rolled menus
 * miss — returning focus to the trigger when it closes. Its `adaptive`
 * variant is a bottom sheet on a phone and a centred panel above 48rem, so
 * one component covers both ends of the brief without a width listener here.
 *
 * It also sits in the top layer, which is what keeps it clear of the fixed
 * mobile tap bar. A positioned dropdown would have had to out-stack
 * `--uk-z-sticky` and still would have been clipped by the card it hung from.
 *
 * ── Why the menu is not only here ─────────────────────────────────────────
 *
 * The same rows render in a card further down the account page, from the same
 * `ACCOUNT_NAV` array. This trigger is a shortcut to them, not the only route:
 * if this chunk never loads the page is still fully navigable, and sign out
 * still works, because both copies are ordinary links and an ordinary POST
 * form. See `AccountNav.tsx`.
 */

import { useCallback, useState } from 'react';

import { AccountNavRows, SignOutForm } from './AccountNav';
import { MenuIcon } from './icons';
import { Sheet } from './Sheet';
import styles from './AccountMenu.module.css';

export function AccountMenu({
  name,
  email,
}: {
  /** Shown in the sheet so it is obvious whose account is being managed. */
  name: string;
  /** Already masked by the caller. This component never sees the full address. */
  email: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        className={styles.trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="account-menu-trigger"
      >
        <MenuIcon size={18} />
        <span>Account menu</span>
      </button>

      <Sheet open={open} onClose={close} title="Account menu" variant="adaptive">
        <div className={styles.identity}>
          <p className={styles.identityName}>{name}</p>
          <p className={styles.identityEmail}>{email}</p>
        </div>

        {/*
          * `nav` rather than a bare list: a screen reader user landing in the
          * sheet gets told this is navigation, and the label distinguishes it
          * from the identical list in the page behind.
          */}
        <nav aria-label="Account menu">
          <AccountNavRows />
        </nav>

        <SignOutForm />
      </Sheet>
    </>
  );
}
