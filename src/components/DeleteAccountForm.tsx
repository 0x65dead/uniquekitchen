'use client';

import { useActionState, useState } from 'react';

import { deleteAccountAction } from '@/app/_actions/account';
import { IDLE_ACTION_STATE } from '@/lib/action-state';

import styles from './DeleteAccountForm.module.css';

/**
 * The delete form — deliberately two steps.
 *
 * The first button only reveals the confirmation; nothing is submitted until
 * the customer has typed a password (or, for an account without one, ticked
 * the confirmation) and pressed the danger button. That mirrors the Android
 * screen, and it exists because this action cannot be undone: one accidental
 * tap must never be enough.
 *
 * The password field is always shown. Whether the account actually has a
 * password is a server fact this page does not display — the server enforces
 * it (password required where one exists, the confirmation where it does
 * not) and its error wording comes back verbatim.
 */
export function DeleteAccountForm() {
  const [state, formAction, pending] = useActionState(deleteAccountAction, IDLE_ACTION_STATE);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  if (!confirming) {
    return (
      <button type="button" className={styles.revealButton} onClick={() => setConfirming(true)}>
        Delete my account and data
      </button>
    );
  }

  return (
    <form action={formAction} className={styles.form}>
      <label className={styles.field}>
        <span>Your password (if your account has one)</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          placeholder="Password"
        />
      </label>

      <label className={styles.confirm}>
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        <span>I understand my account and data will be deleted and this cannot be undone.</span>
      </label>

      {state.at !== null && !state.ok ? (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      ) : null}

      <button type="submit" className={styles.deleteButton} disabled={!confirmed || pending}>
        {pending ? 'Deleting…' : 'Delete my account and data'}
      </button>
      <button type="button" className={styles.cancelButton} onClick={() => setConfirming(false)}>
        Keep my account
      </button>
    </form>
  );
}
