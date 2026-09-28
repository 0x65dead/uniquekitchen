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
 */

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import SignInForm from '@/components/SignInForm';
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
  const next = safeNext((await searchParams).next);

  if (isDatabaseConfigured()) {
    const user = await currentUser();
    if (user !== null) redirect(next);
  }

  return (
    <main className={`uk-container uk-container--narrow ${styles.page}`}>
      <div className={`uk-card ${styles.card}`}>
        <p className="uk-eyebrow">{brand.name}</p>
        <h1 className={styles.title}>Sign in</h1>
        <p className="uk-lede">
          For order history and, if your account has it, the order desk.
        </p>

        {isDatabaseConfigured() ? (
          <>
            <a className="uk-button uk-button--secondary uk-button--block" href={`/api/auth/google/start?next=${encodeURIComponent(next)}`}>Continue with Google</a>
            <p className="uk-hint" style={{textAlign:'center',margin:'1rem 0'}}>or use email and password</p>
            <SignInForm next={next} />
            <p className="uk-hint"><a href="/forgot-password">Forgot your password?</a> · <a href="/signup">Create an account</a></p>
          </>

        ) : (
          <p className="uk-error">
            Sign-in is unavailable because this deployment has no database configured.
          </p>
        )}

        <p className="uk-hint">
          Checking out does not need an account. If you have an order number, you can open it from
          the link in your confirmation email.
        </p>
      </div>
    </main>
  );
}
