'use server';

import { redirect } from 'next/navigation';

import { actionFailed, type ActionState } from '@/lib/action-state';
import { isProduction } from '@/lib/config';
import { endSession } from '@/server/session';
import { signIn } from '@/server/signin';

/**
 * Where to send somebody after they sign in.
 *
 * An open redirect is the classic bug in this exact field: `?next=https://
 * evil.example` produces a link that goes through the real sign-in form and
 * lands on somebody else's page, which is the most convincing phishing flow
 * there is. Only a path on this site is accepted.
 *
 * `//host` is rejected as well as `https://host` — a protocol-relative URL
 * starts with a slash and is a fully qualified address to a browser. `\` too,
 * which some browsers normalise to `/`.
 */
function safeNext(value: FormDataEntryValue | null): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

export async function signInAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = formData.get('email');
  const password = formData.get('password');

  if (typeof email !== 'string' || typeof password !== 'string') {
    return actionFailed('That email and password do not match an account.');
  }

  const result = await signIn({ email, password, secure: isProduction() });
  if (!result.ok) return actionFailed(result.message);

  // Outside the try/return above on purpose: `redirect` works by throwing, so
  // catching around it would swallow the navigation.
  redirect(safeNext(formData.get('next')));
}

export async function signOutAction(): Promise<void> {
  await endSession();
  redirect('/');
}
