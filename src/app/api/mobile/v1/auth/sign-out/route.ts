import { endSession } from '@/server/session';
import { apiOk } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Sign out, server-side.
 *
 * `endSession` deletes the session row as well as clearing the cookie, so a
 * copy of the cookie that survived somewhere is already useless. The app
 * clears its own CookieJar afterwards and unregisters its push token through
 * `DELETE /api/mobile/devices` first — otherwise the next person to sign in on
 * that handset keeps receiving the previous customer's order updates.
 */
export async function POST() {
  await endSession();
  return apiOk({ signedOut: true });
}
