import type { Metadata } from 'next';
import Link from 'next/link';

import { DeleteAccountForm } from '@/components/DeleteAccountForm';

import styles from '../appearance/page.module.css';
import deleteStyles from './page.module.css';

export const metadata: Metadata = {
  title: 'Delete my account and data',
  robots: { index: false, follow: false },
};

/**
 * Delete my account and data — the same screen, copy and rules as Android.
 *
 * The account layout has already proved there is a session. What happens on
 * submit lives in one server function (`deleteAccount` in
 * src/server/account-deletion.ts) shared with the mobile API: deactivate,
 * anonymise, revoke every session, keep orders as scrubbed financial
 * records. This page's job is only to say that plainly before it happens.
 */
export default function DeleteAccountPage() {
  return (
    <div className={`uk-container ${styles.page}`}>
      <p className={styles.back}>
        <Link href="/account">← Account</Link>
      </p>
      <h1 className={styles.title}>Delete my account and data</h1>
      <div className={deleteStyles.copy}>
        <p>
          This deletes your Unique Kitchen account. Your name, email address and phone number are
          removed, your saved delivery addresses and wishlist are deleted, and you are signed out
          on every device. It cannot be undone.
        </p>
        <p>
          Your past orders are kept as financial records, without your personal details — order
          numbers, amounts and payment states stay, names and phone numbers do not.
        </p>
      </div>
      <DeleteAccountForm />
    </div>
  );
}
