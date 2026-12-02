import { deleteAccountSchema } from '@/lib/validation';
import { deleteAccount } from '@/server/account-deletion';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { clientContext, currentUser, endSession } from '@/server/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Delete your own account and data.
 *
 * Requires a live session — the session IS the first proof this is the
 * account holder, and `deleteAccount` adds the second: the account password
 * where the account has one, an explicit confirmation where it does not.
 * Everything else (deactivation, anonymisation, order scrubbing, session
 * revocation) lives in that one function, shared with the web action.
 *
 * On success the cookie is cleared as well as the sessions revoked, so the
 * app drops straight back to guest browsing rather than holding a token for
 * an account that no longer exists.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return apiError('UNAUTHENTICATED', 'Sign in to continue.');
  }

  const parsed = await readJson(request, deleteAccountSchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Check the details and try again.'),
      parsed.errors,
    );
  }

  const context = await clientContext();
  const result = await deleteAccount({
    userId: user.id,
    password: parsed.data.password ?? null,
    confirm: parsed.data.confirm === true,
    ipAddress: context.ipAddress,
  });

  if (!result.ok) {
    return apiError(result.reason === 'rate-limited' ? 'RATE_LIMITED' : 'BAD_REQUEST', result.message);
  }

  await endSession();
  return apiOk({ deleted: true });
}
