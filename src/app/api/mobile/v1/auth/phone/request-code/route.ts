import { phoneLoginRequestSchema } from '@/lib/validation';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';
import { requestLoginCode } from '@/server/phone-otp';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Ask for a login code by SMS or WhatsApp.
 *
 * **The answer is the same whether or not the number has an account**, and
 * this handler does not narrow it: a different response for a known number
 * would turn the endpoint into a test for whose numbers shop here. The app
 * moves to the code step on this answer either way, and a number with no
 * account simply gets an account created for it at verify time.
 *
 * The answer is also the same when no SMS provider is configured on this
 * deployment. That state is recorded on the code row and logged server-side
 * (see `phone-otp.ts`); reporting it to the client would tell a stranger
 * exactly how this deployment is misconfigured, and reporting "sent" would
 * be a lie the code is careful not to tell anywhere it can be acted on.
 *
 * Rate limiting is `requestLoginCode`'s own, per phone and per IP, at the
 * same five-per-fifteen-minutes ceiling as password sign-in.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, phoneLoginRequestSchema);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Enter a valid Nigerian phone number.'),
      parsed.errors,
    );
  }

  const result = await requestLoginCode({
    phone: parsed.data.phone,
    channel: parsed.data.channel,
  });

  if (!result.ok) {
    return apiError('RATE_LIMITED', result.message);
  }

  return apiOk({
    message:
      'If that number can receive a code, one is on its way. It expires in 10 minutes.',
    channel: parsed.data.channel,
    expiresInMinutes: 10,
  });
}
