/**
 * Sign in.
 *
 * Staff reach the order desk through this page, and customers reach their own
 * order history through it. There is no separate admin login: a second door
 * into the same building is a second lock to get wrong, and `requireStaff`
 * already decides what a session is allowed to see once it exists.
 *
 * Somebody already signed in is sent on rather than shown the form again —
 * usually they followed a stale link, and re-authenticating an authenticated
 * person is a small cruelty.
 *
 * The page itself is a shell: the experience is `AuthFlow`, the same
 * Welcome → phone/code → email → password step flow as the Android app, so
 * web and app are one experience rather than two that merely rhyme. `/signup`
 * redirects here with `?flow=signup`, which starts the same flow at the email
 * step in create-account mode.
 */

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import AuthFlow from '@/components/AuthFlow';
import { brandConfig } from '@/lib/config';
import { isDatabaseConfigured } from '@/server/health';
import { currentUser } from '@/server/session';

import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

/** Reads a session cookie. Never cached. */
export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Only ever a path on this site. Mirrors `safeNext` in the action. */
function safeNext(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw;
}

export default async function SignInPage({ searchParams }: PageProps) {
  const brand = brandConfig();
  const params = await searchParams;
  const next = safeNext(params.next);
  const startAtSignup = params.flow === 'signup';

  if (isDatabaseConfigured()) {
    const user = await currentUser();
    if (user !== null) redirect(next);
  }

  return (
    <main className={`uk-container uk-container--narrow ${styles.page}`}>
      {isDatabaseConfigured() ? (
        <AuthFlow next={next} brandName={brand.name} startAtSignup={startAtSignup} />
      ) : (
        <div className={`uk-card ${styles.card}`}>
          <p className="uk-eyebrow">{brand.name}</p>
          <h1 className={styles.title}>Sign in</h1>
          <p className="uk-error">
            Sign-in is unavailable because this deployment has no database configured.
          </p>
        </div>
      )}

      <p className={`uk-hint ${styles.guestHint}`}>
        Checking out does not need an account. If you have an order number, you can open it from
        the link in your confirmation email.
      </p>
    </main>
  );
}
