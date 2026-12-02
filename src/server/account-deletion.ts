/**
 * Deleting your own account.
 *
 * One server function behind both callers — the mobile route
 * (`POST /api/mobile/v1/me/delete`) and the web account action — so the rules
 * cannot drift between app and site.
 *
 * ── What deletion means here ─────────────────────────────────────────────
 *
 * The account is deactivated and anonymised, not vaporised:
 *
 * - `users.is_active` goes false. Sign-in already answers a deactivated
 *   account with the same generic message as a wrong password, and session
 *   resolution joins on `is_active`, so the account stops existing for every
 *   practical purpose at once.
 * - Personal data is overwritten in place: the name becomes
 *   "Deleted customer", the email becomes a synthetic address on an
 *   `.invalid` domain (RFC 2606 — it can never receive mail or collide with a
 *   real address), phone and password hash become null. The synthetic email
 *   also frees the customer's real address to register again later.
 * - Delivery addresses and wishlist rows are deleted outright — they have no
 *   existence independent of the account.
 * - Every session is revoked, including the caller's own.
 * - Orders are KEPT. They are financial records (payments, refunds, tax) and
 *   the business must be able to reconcile them. They stay attached to the
 *   now-anonymised user row, and their own contact snapshot is scrubbed:
 *   contact name/phone blanked and the delivery-address snapshot's name,
 *   phone and email values replaced. Amounts, states and order numbers —
 *   the parts that are the record — are untouched.
 *
 * ── Proving it is you ────────────────────────────────────────────────────
 *
 * An account with a password must supply it, checked with the same scrypt
 * verification sign-in uses. A phone-only or OAuth account has no password
 * to check, so it must send an explicit `confirm: true` — the clients put a
 * deliberate confirmation step in front of that flag, so it is never sent by
 * a single stray tap. Attempts are rate limited on the same terms as
 * sign-in (five per fifteen minutes per account), because this endpoint is
 * otherwise a password-guessing oracle bolted onto a destructive action.
 */

import { queryMaybe, withTransaction } from '@/lib/db';
import { verifyPassword } from './auth';
import { hitRateLimit } from './rate-limit';

/** Five tries per account per fifteen minutes — sign-in's own ceiling. */
const PER_ACCOUNT = { limit: 5, windowSeconds: 900 };
/** Looser, because an office or a phone network shares one address. */
const PER_IP = { limit: 30, windowSeconds: 900 };

export type DeleteAccountResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'invalid' | 'rate-limited' | 'confirm-required';
      message: string;
    };

const REJECTED: DeleteAccountResult = {
  ok: false,
  reason: 'invalid',
  message: 'We could not delete your account. Check your password and try again.',
};

/** The address an anonymised account is left holding. Never a real inbox. */
export function anonymisedEmailFor(userId: string): string {
  return `deleted-${userId}@deleted.uniquekitchen.invalid`;
}

const PERSONAL_KEY = /name|phone|email/i;

/**
 * Replace the personal values inside an order's delivery-address snapshot.
 *
 * The snapshot's shape is whatever checkout wrote, so this walks it rather
 * than naming keys: any key that reads as a name, phone or email gets the
 * anonymised value, everything else (street, city, state — the parts a
 * delivery record legitimately keeps) passes through untouched.
 */
export function scrubDeliveryAddress(value: unknown, anonymisedEmail: string): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => scrubDeliveryAddress(entry, anonymisedEmail));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (PERSONAL_KEY.test(key)) {
        out[key] = /email/i.test(key)
          ? anonymisedEmail
          : /phone/i.test(key)
            ? ''
            : 'Deleted customer';
      } else {
        out[key] = scrubDeliveryAddress(entry, anonymisedEmail);
      }
    }
    return out;
  }
  return value;
}

export interface DeleteAccountInput {
  userId: string;
  password?: string | null;
  confirm?: boolean;
  ipAddress?: string | null;
}

export async function deleteAccount(input: DeleteAccountInput): Promise<DeleteAccountResult> {
  const [byAccount, byIp] = await Promise.all([
    hitRateLimit('account-delete', input.userId, PER_ACCOUNT),
    hitRateLimit('account-delete-ip', input.ipAddress ?? 'unknown', PER_IP),
  ]);
  if (!byAccount.allowed || !byIp.allowed) {
    return {
      ok: false,
      reason: 'rate-limited',
      message: 'Too many attempts. Wait fifteen minutes and try again.',
    };
  }

  const row = await queryMaybe<{ password_hash: string | null; is_active: boolean }>(
    `SELECT password_hash, is_active FROM users WHERE id = $1`,
    [input.userId],
  );
  // No row, or already deactivated: the session that brought the caller here
  // should make both impossible, and neither is worth distinguishing.
  if (row === null || !row.is_active) return REJECTED;

  if (row.password_hash !== null) {
    if (!input.password) return REJECTED;
    const correct = await verifyPassword(input.password, row.password_hash);
    if (!correct) return REJECTED;
  } else if (input.confirm !== true) {
    return {
      ok: false,
      reason: 'confirm-required',
      message: 'Confirm that you want to delete your account and data.',
    };
  }

  const anonymisedEmail = anonymisedEmailFor(input.userId);

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE users
          SET full_name = 'Deleted customer',
              email = $2,
              phone = NULL,
              password_hash = NULL,
              email_verified_at = NULL,
              is_active = false,
              updated_at = now()
        WHERE id = $1`,
      [input.userId, anonymisedEmail],
    );

    await tx.query(`DELETE FROM addresses WHERE user_id = $1`, [input.userId]);
    await tx.query(`DELETE FROM wishlist_items WHERE user_id = $1`, [input.userId]);
    await tx.query(`DELETE FROM auth_tokens WHERE user_id = $1`, [input.userId]);

    // Orders stay — scrubbed. The contact columns are scrubbed in SQL; the
    // delivery snapshot is JSON whose shape belongs to checkout, so it is
    // walked in code, one order at a time.
    const orders = await tx.query<{ id: string; delivery_address: unknown }>(
      `SELECT id, delivery_address FROM orders WHERE user_id = $1`,
      [input.userId],
    );
    for (const order of orders) {
      await tx.query(
        `UPDATE orders
            SET contact_name = 'Deleted customer',
                contact_phone = '',
                guest_email = CASE WHEN guest_email IS NULL THEN NULL ELSE $2::citext END,
                delivery_address = $3::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [
          order.id,
          anonymisedEmail,
          JSON.stringify(scrubDeliveryAddress(order.delivery_address, anonymisedEmail)),
        ],
      );
    }

    await tx.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [input.userId],
    );
  });

  return { ok: true };
}
