import { requestResetAction } from '@/app/_actions/account';
import { requestPasswordResetSchema } from '@/lib/validation';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Ask for a password reset link.
 *
 * Delegates to the web action, which rate-limits by address and by IP, mints
 * the single-use token and queues the email. Reaching past it to
 * `createPasswordReset` would skip the send and produce a reset nobody
 * receives.
 *
 * **The answer is the same whether or not the address has an account**, and
 * this handler does not narrow it. An endpoint that said "no such account"
 * would be a free test for whether an address shops here. The app shows the
 * server's wording and sends the customer to their inbox either way.
 *
 * The link in that email opens the website's reset page, not the app: a reset
 * token arriving in a browser is already in the right place to be spent, and
 * an App Link intercept would add a failure mode (an unverified domain) to the
 * one flow a locked-out customer cannot afford to have fail.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, requestPasswordResetSchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Enter the email address on your account.'),
      parsed.errors,
    );
  }

  const form = new FormData();
  form.set('email', parsed.data.email);
  const state = await requestResetAction({ ok: false, message: '', at: 0 }, form);

  // A failure here is a rate limit, never "that address is unknown".
  if (!state.ok) return apiError('RATE_LIMITED', state.message);

  return apiOk({ message: state.message });
}
