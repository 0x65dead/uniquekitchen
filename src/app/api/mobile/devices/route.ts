import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { query } from '@/lib/db';
import { currentUser } from '@/server/session';
import { clientContext } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import { readBodyAtMost } from '@/server/request-body';

/**
 * Push-token registration for the Android app.
 *
 * Authenticated, because a push token has to be tied to a person for an order
 * update to be addressed to anybody. Anonymous registration would build a list
 * of devices nobody could ever send anything to.
 *
 * The token is UNIQUE in the schema rather than (user_id, token), and the
 * upsert below moves it. A handset that changes hands — resold, or handed to a
 * family member who signs in with their own account — must stop receiving the
 * previous owner's order updates, and moving the row is what guarantees that.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** FCM tokens are long and opaque; this bounds them without guessing a format. */
const payload = z.object({
  token: z.string().trim().min(64).max(4096),
  platform: z.literal('android'),
  appVersion: z.string().trim().max(32).optional(),
});

const MAX_BODY_BYTES = 8 * 1024;

export async function POST(request: Request): Promise<NextResponse> {
  const user = await currentUser();
  // 401 and not 403: the app's response is to prompt a sign-in, not to give up.
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  const context = await clientContext();
  const limit = await hitRateLimit('mobile_device_register', user.id, {
    // A device registers on install, on token rotation and on sign-in. Twenty
    // in an hour is generous for that and still bounds a reinstall loop.
    limit: 20,
    windowSeconds: 3600,
  });
  if (!limit.allowed) return NextResponse.json({ ok: false }, { status: 429 });

  let body: unknown;
  try {
    const raw = await readBodyAtMost(request, MAX_BODY_BYTES);
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = payload.safeParse(body);
  if (!parsed.success) {
    // No field detail: the only client is our own app, and a validation
    // transcript is free reconnaissance for anything else.
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }

  await query(
    `INSERT INTO mobile_devices (id, user_id, token, platform, app_version)
          VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (token) DO UPDATE
            SET user_id = EXCLUDED.user_id,
                app_version = EXCLUDED.app_version,
                last_seen_at = now()`,
    [randomUUID(), user.id, parsed.data.token, parsed.data.platform, parsed.data.appVersion ?? null],
  );

  void context;
  return NextResponse.json({ ok: true }, { status: 200 });
}

/**
 * Unregister, on sign-out.
 *
 * Called by the app before it ends the session. Without it, the next person to
 * sign in on that handset keeps receiving the previous customer's order
 * updates until their token happens to rotate.
 *
 * Scoped to the caller's own rows: a token is not a capability to delete
 * somebody else's registration.
 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  let body: unknown;
  try {
    const raw = await readBodyAtMost(request, MAX_BODY_BYTES);
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = z.object({ token: z.string().trim().min(64).max(4096) }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }

  await query(`DELETE FROM mobile_devices WHERE token = $1 AND user_id = $2`, [
    parsed.data.token,
    user.id,
  ]);

  return NextResponse.json({ ok: true }, { status: 200 });
}
