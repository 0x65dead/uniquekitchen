/**
 * Create an account — no longer a separate form.
 *
 * Sign-up is the create-account mode of the same step flow as sign-in (the
 * Android app works this way: one flow, the email step decides which mode
 * the password step opens in). This route stays alive for the links and
 * bookmarks that point at it and hands over to `/signin?flow=signup`,
 * carrying `next` through under the same only-a-path-on-this-site rule the
 * sign-in page applies.
 */

import { redirect } from 'next/navigation';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function safeNext(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  return raw;
}

export default async function SignUpPage({ searchParams }: PageProps) {
  const next = safeNext((await searchParams).next);
  const target = next
    ? `/signin?flow=signup&next=${encodeURIComponent(next)}`
    : '/signin?flow=signup';
  redirect(target);
}
