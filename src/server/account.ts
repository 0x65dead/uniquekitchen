import { createHash, randomBytes } from 'node:crypto';

import { query, queryMaybe, queryOne, withTransaction } from '@/lib/db';
import { emailSchema, resetPasswordSchema, registerSchema } from '@/lib/validation';
import { hashPassword } from './auth';
import type { SessionUser } from './session';
import type { FulfilmentState, PaymentState } from '@/lib/order-state';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function registerCustomer(input: unknown): Promise<
  | { ok: true; user: SessionUser; verificationToken: string }
  | { ok: false; message: string }
> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check your details.' };

  const email = parsed.data.email;
  const passwordHash = await hashPassword(parsed.data.password);
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);

  try {
    const result = await withTransaction(async (tx) => {
      const existing = await tx.queryMaybe<{ id: string; is_active: boolean }>(
        'SELECT id, is_active FROM users WHERE email = $1',
        [email],
      );
      if (existing) throw new Error('ACCOUNT_EXISTS');

      const user = await tx.queryOne<{
        id: string; email: string; full_name: string; phone: string | null; role: SessionUser['role'];
        email_verified_at: Date | null;
      }>(
        `INSERT INTO users (email, phone, full_name, password_hash)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email::text AS email, full_name, phone, role, email_verified_at`,
        [email, parsed.data.phone ?? null, parsed.data.fullName, passwordHash],
      );

      await tx.query(
        `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ($1, 'EMAIL_VERIFICATION', $2, now() + interval '24 hours')`,
        [user.id, tokenHash],
      );

      return user;
    });

    // Do not create a browser session here. Registration returns the same
    // public confirmation as an existing address, so an attacker cannot
    // distinguish account existence from the redirect/session side effects.
    // Customers can sign in after registration; email verification remains a
    // separate, single-use token flow.
    return {
      ok: true,
      verificationToken: token,
      user: {
        id: result.id,
        email: result.email,
        fullName: result.full_name,
        phone: result.phone,
        role: result.role,
        emailVerifiedAt: result.email_verified_at,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_EXISTS') {
      // The public action deliberately suppresses this internal distinction.
      return { ok: false, message: 'REGISTRATION_NOT_COMPLETED' };
    }
    throw error;
  }
}

export async function createPasswordReset(emailInput: unknown): Promise<{ ok: true; token: string | null }> {
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) return { ok: true, token: null };

  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);

  // Serialize reset issuance per account. Without the user-row lock, two
  // requests can both invalidate old tokens and then each insert a new one,
  // leaving two live reset links. The lock plus one transaction ensures the
  // last committed issuance is the only usable token.
  return withTransaction(async (tx) => {
    const user = await tx.queryMaybe<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM users WHERE email = $1 FOR UPDATE',
      [parsed.data],
    );
    if (!user || !user.is_active) return { ok: true as const, token: null };

    await tx.query(
      `UPDATE auth_tokens
          SET used_at = now()
        WHERE user_id = $1
          AND purpose = 'PASSWORD_RESET'
          AND used_at IS NULL`,
      [user.id],
    );
    await tx.query(
      `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, now() + interval '60 minutes')`,
      [user.id, tokenHash],
    );

    return { ok: true as const, token };
  });
}

export async function consumePasswordReset(token: string, password: string): Promise<boolean> {
  const parsed = resetPasswordSchema.safeParse({ token, password });
  if (!parsed.success) return false;

  // Do not run scrypt for an invalid, expired or already-consumed token. The
  // reset form is public, and hashing before checking the bearer token allowed
  // arbitrary requests to consume substantial CPU and memory.
  const tokenHash = hashToken(parsed.data.token);
  const candidate = await queryMaybe<{ id: string }>(
    `SELECT id FROM auth_tokens
     WHERE token_hash = $1 AND purpose = 'PASSWORD_RESET' AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  if (!candidate) return false;

  const passwordHash = await hashPassword(parsed.data.password);
  // Re-check under row lock: another request may have consumed the token while
  // the expensive hash was running. Only one concurrent submission may win.
  return withTransaction(async (tx) => {
    const row = await tx.queryMaybe<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'PASSWORD_RESET' AND used_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    if (!row) return false;
    await tx.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [passwordHash, row.user_id]);
    await tx.query('UPDATE auth_tokens SET used_at = now() WHERE id = $1', [row.id]);
    await tx.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [row.user_id]);
    return true;
  });
}

export async function verifyEmailToken(token: string): Promise<boolean> {
  if (!token || token.length < 20 || token.length > 200) return false;
  return withTransaction(async (tx) => {
    const row = await tx.queryMaybe<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'EMAIL_VERIFICATION' AND used_at IS NULL AND expires_at > now()
       FOR UPDATE`, [hashToken(token)],
    );
    if (!row) return false;
    await tx.query('UPDATE users SET email_verified_at = now(), updated_at = now() WHERE id = $1', [row.user_id]);
    await tx.query('UPDATE auth_tokens SET used_at = now() WHERE id = $1', [row.id]);
    return true;
  });
}

/*
 * Row shapes for the three account reads below.
 *
 * `*_kobo` is `bigint` in the schema and `src/lib/db.ts` installs an INT8
 * parser that hands back the raw string rather than risk a silent precision
 * loss through a float. It is therefore `string` here, not `number` — which is
 * exactly why every call site wraps it in `Number()` before `formatNaira`.
 * Likewise `date` columns come back as strings (DATE parser) while
 * `timestamptz` arrives as a real `Date`.
 *
 * These are `type` aliases rather than `interface` declarations on purpose:
 * `query<T extends QueryResultRow>` needs the implicit index signature that
 * only an object type alias carries. An interface here fails to satisfy the
 * constraint.
 */
export type AccountOrderRow = {
  order_number: string;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
  total_kobo: string;
  currency: string;
  placed_at: Date;
};

export type WishlistRow = {
  id: string;
  name: string;
  slug: string;
  price_kobo: string;
  currency: string;
  status: string;
  image_cid: string | null;
};

export type CustomerOrderRow = {
  order_number: string;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
  total_kobo: string;
  currency: string;
  placed_at: Date;
  estimated_delivery_from: string | null;
  estimated_delivery_to: string | null;
  tracking_number: string | null;
};

export async function accountOverview(userId: string) {
  const [user, orders, wishlist, totals] = await Promise.all([
    queryMaybe<{ id: string; email: string; full_name: string; phone: string | null; email_verified_at: Date | null }>(
      'SELECT id, email::text AS email, full_name, phone, email_verified_at FROM users WHERE id = $1', [userId],
    ),
    query<AccountOrderRow>(
      `SELECT order_number, payment_state, fulfilment_state, total_kobo, currency, placed_at
       FROM orders WHERE user_id = $1 ORDER BY placed_at DESC LIMIT 20`, [userId],
    ),
    query<WishlistRow>(
      `SELECT p.id, p.name, p.slug, p.price_kobo, p.currency, p.status,
              (SELECT ma.cid FROM product_media pm JOIN media_assets ma ON ma.id = pm.media_id
               WHERE pm.product_id = p.id ORDER BY pm.position LIMIT 1) AS image_cid
       FROM wishlist_items w JOIN products p ON p.id = w.product_id
       WHERE w.user_id = $1 ORDER BY w.created_at DESC`, [userId],
    ),
    // `orders` above is capped at 20, so its length is not the number of
    // orders this customer has placed. The account hub prints that number, and
    // printing 20 to somebody on their thirty-fifth order is a lie about their
    // own history. `count(*)` is bigint, which `src/lib/db.ts` hands back as a
    // string — cast and convert at the edge rather than trusting a float.
    queryOne<{ total: string }>(
      'SELECT count(*)::text AS total FROM orders WHERE user_id = $1', [userId],
    ),
  ]);
  return { user, orders, wishlist, orderCount: Number(totals.total) };
}

export async function customerOrders(userId: string) {
  return query<CustomerOrderRow>(
    `SELECT order_number, payment_state, fulfilment_state, total_kobo, currency, placed_at,
            estimated_delivery_from, estimated_delivery_to, tracking_number
       FROM orders WHERE user_id = $1 ORDER BY placed_at DESC`, [userId],
  );
}

export type CustomerAddressRow = {
  id: string;
  full_name: string;
  phone: string;
  street: string;
  area: string | null;
  city: string;
  state: string;
  postal_code: string | null;
  is_default: boolean;
};

/**
 * A customer's saved delivery addresses, default first.
 *
 * Read by both the account hub — which shows the default one and a count — and
 * the address page itself, which lists them all. One query rather than two
 * copies of the same SQL: the ordering is part of the meaning here, because
 * "the default address" is defined as the first row.
 */
export async function customerAddresses(userId: string) {
  return query<CustomerAddressRow>(
    `SELECT id, full_name, phone, street, area, city, state, postal_code, is_default
       FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
    [userId],
  );
}

/**
 * Delete consumed or expired one-time auth tokens after a short retention
 * window. The raw token is never stored, and no password-reset or verification
 * token older than its expiry can be used; retaining those hashes forever
 * provides no authentication value while growing this table indefinitely.
 */
export async function pruneExpiredAuthTokens(): Promise<number> {
  const rows = await query<{ id: string }>(
    `WITH expired AS (
       SELECT id
         FROM auth_tokens
        WHERE expires_at < now() - interval '7 days'
           OR used_at < now() - interval '7 days'
        ORDER BY created_at ASC
        LIMIT 5000
        FOR UPDATE SKIP LOCKED
     )
     DELETE FROM auth_tokens AS token
      USING expired
      WHERE token.id = expired.id
     RETURNING token.id`,
  );
  return rows.length;
}
