import { registerAction } from '@/app/_actions/account';
import { registerSchema } from '@/lib/validation';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Create an account.
 *
 * This calls the web registration action rather than reimplementing it. A
 * server action is a plain async function, and `registerAction` is the one
 * place that rate-limits by IP, hashes the password, mints the
 * email-verification token and queues the verification email. Reaching past it
 * to `registerCustomer` would mean this endpoint silently skipped the email —
 * an account that can never verify.
 *
 * **It answers identically whether or not the address was already taken**, and
 * so does this handler. That is deliberate: a different response for a
 * duplicate would turn sign-up into a test for whether an address is a
 * customer here. For the same reason no session is created — the customer signs
 * in afterwards, so there is no redirect or cookie side effect to distinguish
 * the two cases either.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, registerSchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors), parsed.errors);
  }

  const form = new FormData();
  form.set('fullName', parsed.data.fullName);
  form.set('email', parsed.data.email);
  if (parsed.data.phone) form.set('phone', parsed.data.phone);
  form.set('password', parsed.data.password);

  const state = await registerAction({ ok: false, message: '', at: 0 }, form);

  // A failure here is a rate limit or a validation message, never "that
  // address exists" — the action does not report that and neither does this.
  if (!state.ok) return apiError('RATE_LIMITED', state.message);

  return apiOk({ message: state.message, signedIn: false });
}
