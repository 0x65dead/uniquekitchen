import type { Metadata } from 'next';
import Link from 'next/link';

import { AppearancePicker } from './AppearancePicker';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Appearance',
  robots: { index: false, follow: false },
};

/**
 * Appearance — the same screen the Android app shows from Profile.
 *
 * The account layout has already proved there is a session; the picker
 * itself is the only client piece, because the theme lives in the browser
 * (localStorage + the `data-theme` attribute tokens.css reads), not on the
 * server.
 */
export default function AppearancePage() {
  return (
    <div className={`uk-container ${styles.page}`}>
      <p className={styles.back}>
        <Link href="/account">← Account</Link>
      </p>
      <h1 className={styles.title}>Choose your app theme</h1>
      <p className={styles.subtitle}>
        Customise how Unique Kitchen looks on this device. Choose System settings to match your
        device settings.
      </p>
      <AppearancePicker />
    </div>
  );
}
