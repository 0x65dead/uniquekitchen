'use server';

import { actionFailed, actionOk, type ActionState } from '@/lib/action-state';
import { appConfig, brandConfig } from '@/lib/config';
import { emailSchema, registerSchema, resetPasswordSchema } from '@/lib/validation';
import { redirect } from 'next/navigation';

import { deleteAccount } from '@/server/account-deletion';
import { clientContext, currentUser, endSession } from '@/server/session';
import { registerCustomer, createPasswordReset, consumePasswordReset, verifyEmailToken } from '@/server/account';
import { hitRateLimit } from '@/server/rate-limit';
import { query } from '@/lib/db';

function str(formData: FormData, key: string) { return typeof formData.get(key) === 'string' ? String(formData.get(key)) : ''; }

async function queueAuthEmail(userId: string | null, recipient: string, kind: 'verification' | 'reset', token: string) {
  const base = appConfig().url;
  const url = `${base}/${kind === 'verification' ? 'verify-email' : 'reset-password'}?token=${encodeURIComponent(token)}`;
  const brand = brandConfig();
  const subject = kind === 'verification' ? `Verify your ${brand.name} email` : `Reset your ${brand.name} password`;
  await query(
    `INSERT INTO notifications (user_id, channel, template, recipient, subject, payload, status)
     VALUES ($1, 'EMAIL', $2, $3, $4, $5::jsonb, 'PENDING')`,
    [userId, `auth.${kind}`, recipient, subject, JSON.stringify({ url, name: brand.name })],
  );
}

export async function registerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const input = {
    fullName: str(formData, 'fullName'),
    email: str(formData, 'email'),
    phone: str(formData, 'phone') || undefined,
    password: str(formData, 'password'),
  };
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return actionFailed(parsed.error.issues[0]?.message ?? 'Check your details.');

  const context = await clientContext();
  const rate = await hitRateLimit('register-ip', context.ipAddress ?? 'unknown', {
    limit: 10,
    windowSeconds: 3600,
  });
  if (!rate.allowed) return actionFailed('Too many sign-up attempts. Please try again later.');

  const message = 'If an account can be created with this email, verification instructions will be sent shortly.';
  const result = await registerCustomer(parsed.data);
  // Duplicate addresses and successful registration intentionally share the
  // same public response. Do not surface registerCustomer's internal
  // ACCOUNT_EXISTS distinction to a remote caller.
  if (!result.ok) return actionOk(message);

  try {
    await queueAuthEmail(result.user.id, result.user.email, 'verification', result.verificationToken);
  } catch (error) {
    console.error('[auth] verification email queue failed', error instanceof Error ? error.message : 'unknown');
  }
  return actionOk(message);
}

export async function requestResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = str(formData, 'email');
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return actionFailed('Enter a valid email address.');
  const context = await clientContext();
  // Separate dimensions are important. A combined IP+email bucket lets one
  // source target unlimited different addresses, while rotating source IPs
  // lets an attacker hammer one account. Cap both axes independently and keep
  // the same public response so the throttle never reveals account existence.
  const [byIp, byEmail] = await Promise.all([
    hitRateLimit('password-reset-ip', context.ipAddress ?? 'unknown', {
      limit: 20,
      windowSeconds: 3600,
    }),
    hitRateLimit('password-reset-email', parsed.data, {
      limit: 5,
      windowSeconds: 3600,
    }),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    return actionOk('If an account exists, a password reset email will be sent shortly.');
  }
  const result = await createPasswordReset(parsed.data);
  if (result.token) {
    const user = await query<{ id: string; email: string }>('SELECT id, email::text AS email FROM users WHERE email = $1', [parsed.data]);
    if (user[0]) { try { await queueAuthEmail(user[0].id, user[0].email, 'reset', result.token); } catch (error) { console.error('[auth] reset email queue failed', error instanceof Error ? error.message : 'unknown'); } }
  }
  return actionOk('If an account exists, a password reset email will be sent shortly.');
}

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetPasswordSchema.safeParse({ token: str(formData, 'token'), password: str(formData, 'password') });
  if (!parsed.success) return actionFailed(parsed.error.issues[0]?.message ?? 'Check your password.');
  const context = await clientContext();
  const attemptRate = await hitRateLimit(
    'password-reset-attempt-ip',
    context.ipAddress ?? 'unknown',
    { limit: 20, windowSeconds: 3600 },
  );
  if (!attemptRate.allowed) {
    return actionFailed('Too many reset attempts. Request a new reset link later.');
  }
  const ok = await consumePasswordReset(parsed.data.token, parsed.data.password);
  return ok ? actionOk('Password updated. You can now sign in.') : actionFailed('That reset link is invalid or expired.');
}

export async function verifyEmailAction(token: string): Promise<boolean> {
  return verifyEmailToken(token);
}

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await currentUser();
  if (!user) return actionFailed('Sign in to continue.');
  const context = await clientContext();
  const result = await deleteAccount({
    userId: user.id,
    password: str(formData, 'password') || null,
    confirm: str(formData, 'confirm') === 'yes',
    ipAddress: context.ipAddress,
  });
  if (!result.ok) return actionFailed(result.message);
  // Sessions are already revoked by deleteAccount; this clears the cookie so
  // the browser stops presenting one. Then home, as a guest — the account
  // this browser was signed into no longer exists.
  await endSession();
  redirect('/');
}
