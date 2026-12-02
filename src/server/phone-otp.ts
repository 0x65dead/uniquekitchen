/**
 * Phone code login: ask for a six-digit code by SMS or WhatsApp, trade it
 * for a session.
 *
 * ── One session mechanism ─────────────────────────────────────────────────
 *
 * A successful verify ends in `startSession`, the same call password sign-in
 * makes, with the same cookie, TTL and revocation. There is no phone-login
 * token, no second session table and no shorter "app" expiry to reason
 * about. If sessions are ever reworked, phone login is reworked with them
 * automatically, because it is not a separate thing.
 *
 * ── One answer for every failure ──────────────────────────────────────────
 *
 * Same rule as `signin.ts`, for the same reason. Requesting a code answers
 * identically whether or not the number belongs to a customer — a different
 * answer would turn the endpoint into a test for whose numbers shop here.
 * Verifying answers identically for a wrong code, an expired code, a code
 * killed by too many guesses and a number with no code outstanding: each is
 * an oracle if distinguished, and none of the distinctions help the honest
 * customer, whose remedy is the same in every case (request a new code).
 *
 * ── The code is never stored, sent anywhere else, or logged ──────────────
 *
 * Only SHA-256 of `phone:code` reaches the database. Binding the phone into
 * the hash means a hash lifted from one number's row cannot be replayed
 * against another's. The plaintext exists in exactly two places: the message
 * the provider delivers, and this process's memory while it sends it. Log
 * lines name the phone's last four digits and the delivery outcome, never
 * the code and never the message body (which contains the code).
 *
 * ── When no provider is configured ────────────────────────────────────────
 *
 * The email rule, applied to SMS. With TERMII_API_KEY / TERMII_SENDER_ID
 * unset, `requestLoginCode` still records the code row — marked
 * NOT_CONFIGURED — and queues an owed-message row in `notifications` with no
 * code in its payload, then logs the misconfiguration server-side. The API
 * answer stays the generic one. Nothing pretends a message was sent, and an
 * operator can see exactly what is owed and why it is not going out.
 */

import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

import { smsConfig } from '@/lib/config';
import { query, withTransaction, type Tx } from '@/lib/db';
import { phoneSchema } from '@/lib/validation';
import { mergeGuestCart } from './cart';
import { hitRateLimit } from './rate-limit';
import { clientContext, startSession, type Role, type SessionUser } from './session';
import { cookies } from 'next/headers';

/* -------------------------------------------------------------- constants -- */

/** Ten minutes: long enough to switch apps and read a message, no longer. */
export const LOGIN_CODE_TTL_MS = 10 * 60_000;

/** Wrong guesses before a code dies, right guesses notwithstanding. */
export const LOGIN_CODE_MAX_ATTEMPTS = 5;

/**
 * Codes per phone per fifteen minutes, and per IP — the same ceiling
 * password sign-in puts on an email address, for the same reason: each code
 * costs real money to send, and an unthrottled request endpoint is both a
 * guessing oracle and an SMS bill somebody else runs up.
 */
const PER_PHONE = { limit: 5, windowSeconds: 900 };
const PER_IP = { limit: 30, windowSeconds: 900 };
/** Verify attempts ride on top of the per-code cap, not instead of it. */
const VERIFY_PER_PHONE = { limit: 20, windowSeconds: 900 };
const VERIFY_PER_IP = { limit: 30, windowSeconds: 900 };

export type PhoneChannel = 'sms' | 'whatsapp';

const REJECTED = {
  ok: false as const,
  reason: 'invalid' as const,
  message: 'That code is not valid. Request a new code and try again.',
};

const RATE_LIMITED = {
  ok: false as const,
  reason: 'rate-limited' as const,
  message: 'Too many attempts. Wait fifteen minutes and try again.',
};

/* ------------------------------------------------------------ primitives -- */

/**
 * Normalise a Nigerian number to E.164 (`+234…`), or null.
 *
 * A thin wrapper over `phoneSchema` — the one normaliser registration,
 * checkout and saved addresses already use — so a number is written the same
 * way everywhere it is stored, and a login can find the account registration
 * created. Accepts `0803…`, `803…`, `234…` and `+234…`, with spaces.
 */
export function normaliseNigerianPhone(value: string): string | null {
  const parsed = phoneSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * SHA-256 hex of `phone:code`. The phone is part of the input so a hash is
 * only ever valid for the number the code was sent to.
 */
export function hashLoginCode(phone: string, code: string): string {
  return createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

/** Six digits from the CSPRNG, zero-padded: `004207` is a real code. */
export function generateLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function loginCodeMessage(code: string): string {
  return `Your Unique Kitchen login code is ${code}. It expires in 10 minutes. Do not share it.`;
}

/**
 * The address a phone-only account carries.
 *
 * `users.email` is NOT NULL and unique, and a phone customer may have no
 * email. The reserved `.invalid` TLD (RFC 2606) can never be registered or
 * receive mail, so this address is unmistakably a placeholder — it will
 * never collide with, or be mistaken for, a real customer's address.
 */
export function phonePlaceholderEmail(phone: string): string {
  return `phone-${phone.replace(/\D/g, '')}@phone-login.uniquekitchen.invalid`;
}

/** For log lines: enough to find the customer in a support call, no more. */
function phoneTail(phone: string): string {
  return `…${phone.slice(-4)}`;
}

/* --------------------------------------------------------------- provider -- */

export interface CodeDelivery {
  /** The provider accepted the message for delivery. */
  sent: boolean;
  /** Termii's message id, when it returned one. */
  messageId: string | null;
  /** Why not, in operator terms. Never contains the code or the API key. */
  failure: string | null;
}

/**
 * A thing that can deliver a login code. One implementation today (Termii),
 * behind an interface so a second provider — or a test double — is a new
 * class rather than a branch inside the login flow.
 */
export interface LoginCodeProvider {
  readonly configured: boolean;
  send(input: { phone: string; channel: PhoneChannel; message: string }): Promise<CodeDelivery>;
}

const TERMII_SEND_URL = 'https://api.ng.termii.com/api/sms/send';

/**
 * Termii's messaging endpoint: one POST for both channels.
 *
 * `to` is international format WITHOUT the plus (`234803…`). SMS codes go
 * on the `dnd` route, not `generic`: Termii's own docs reserve `generic`
 * for promotional traffic, warn that it does not reach numbers on the
 * Do-Not-Disturb register and that OTPs sent on it risk delivery failure
 * and sender-ID blocking. `dnd` is the transactional route and reaches
 * every number. WhatsApp is the `whatsapp` channel on the same endpoint.
 */
export class TermiiLoginCodeProvider implements LoginCodeProvider {
  readonly configured: boolean;
  readonly #apiKey: string | null;
  readonly #senderId: string | null;
  readonly #fetch: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    const config = smsConfig();
    this.configured = config.configured;
    this.#apiKey = config.apiKey;
    this.#senderId = config.senderId;
    this.#fetch = fetchImpl;
  }

  async send(input: { phone: string; channel: PhoneChannel; message: string }): Promise<CodeDelivery> {
    if (!this.configured || this.#apiKey === null || this.#senderId === null) {
      return { sent: false, messageId: null, failure: 'not-configured' };
    }
    try {
      const response = await this.#fetch(TERMII_SEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: this.#apiKey,
          to: input.phone.replace(/^\+/, ''),
          from: this.#senderId,
          sms: input.message,
          type: 'plain',
          channel: input.channel === 'whatsapp' ? 'whatsapp' : 'dnd',
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { code?: string; message_id_str?: string; message?: string }
        | null;
      if (response.ok && body?.code === 'ok') {
        return { sent: true, messageId: body.message_id_str ?? null, failure: null };
      }
      return {
        sent: false,
        messageId: null,
        failure: `termii-${response.status}${body?.message ? `-${String(body.message).slice(0, 80)}` : ''}`,
      };
    } catch {
      // Network failure. The detail is deliberately dropped: an exception
      // here can carry the request in its message, and the request carries
      // the code.
      return { sent: false, messageId: null, failure: 'termii-network-error' };
    }
  }
}

/** The provider this deployment sends through. */
export function loginCodeProvider(fetchImpl?: typeof fetch): LoginCodeProvider {
  return new TermiiLoginCodeProvider(fetchImpl);
}

/* ------------------------------------------------------------ request code -- */

export type RequestCodeResult =
  | { ok: true; delivery: 'sent' | 'not-configured' | 'failed'; expiresAt: Date }
  | typeof RATE_LIMITED;

export async function requestLoginCode(input: {
  /** Already normalised by the route's schema. */
  phone: string;
  channel: PhoneChannel;
  provider?: LoginCodeProvider;
}): Promise<RequestCodeResult> {
  const context = await clientContext();
  const ip = context.ipAddress ?? 'unknown';
  const [byPhone, byIp] = await Promise.all([
    hitRateLimit('phone-login', input.phone, PER_PHONE),
    hitRateLimit('phone-login-ip', ip, PER_IP),
  ]);
  if (!byPhone.allowed || !byIp.allowed) return RATE_LIMITED;

  const provider = input.provider ?? loginCodeProvider();
  const code = generateLoginCode();
  const expiresAt = new Date(Date.now() + LOGIN_CODE_TTL_MS);
  const codeId = randomUUID();

  // A new request supersedes every earlier live code for this number. Two
  // live codes would double the guessing surface and leave the customer
  // unsure which of two messages to type from.
  await query(
    `UPDATE phone_login_codes SET consumed_at = now()
      WHERE phone = $1 AND consumed_at IS NULL`,
    [input.phone],
  );
  await query(
    `INSERT INTO phone_login_codes
       (id, phone, code_hash, channel, delivery_status, expires_at)
     VALUES ($1, $2, $3, $4, 'QUEUED', $5)`,
    [codeId, input.phone, hashLoginCode(input.phone, code), input.channel, expiresAt],
  );

  if (!provider.configured) {
    // Record what is owed, without the code: a notifications row whose
    // payload names the channel and the expiry, nothing that could be
    // replayed. The code's ten minutes will lapse long before a drain could
    // usefully send it, so the row is a record for the operator, not a queue
    // entry that pretends delivery is merely delayed.
    await query(
      `INSERT INTO notifications (channel, template, recipient, payload, status)
       VALUES ($1, 'auth.phone-login-code', $2, $3::jsonb, 'PENDING')`,
      [
        input.channel === 'whatsapp' ? 'WHATSAPP' : 'SMS',
        input.phone,
        JSON.stringify({ channel: input.channel, expiresInMinutes: 10 }),
      ],
    );
    await query(
      `UPDATE phone_login_codes SET delivery_status = 'NOT_CONFIGURED' WHERE id = $1`,
      [codeId],
    );
    console.error(
      `[phone-otp] SMS provider not configured (TERMII_API_KEY / TERMII_SENDER_ID unset); ` +
        `login code for ${phoneTail(input.phone)} recorded but NOT sent`,
    );
    return { ok: true, delivery: 'not-configured', expiresAt };
  }

  const delivery = await provider.send({
    phone: input.phone,
    channel: input.channel,
    message: loginCodeMessage(code),
  });

  await query(
    `UPDATE phone_login_codes
        SET delivery_status = $2, provider_message_id = $3
      WHERE id = $1`,
    [codeId, delivery.sent ? 'SENT' : 'FAILED', delivery.messageId],
  );

  if (!delivery.sent) {
    console.error(
      `[phone-otp] login code delivery failed for ${phoneTail(input.phone)}: ${delivery.failure ?? 'unknown'}`,
    );
    return { ok: true, delivery: 'failed', expiresAt };
  }

  return { ok: true, delivery: 'sent', expiresAt };
}

/* ------------------------------------------------------------- verify code -- */

export type VerifyCodeResult =
  | { ok: true; user: SessionUser; expiresAt: Date }
  | typeof REJECTED
  | typeof RATE_LIMITED;

interface CodeRow {
  id: string;
  code_hash: string;
  attempts: number;
  expires_at: Date;
}

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  is_active: boolean;
  email_verified_at: Date | null;
}

const USER_COLUMNS = `id, email::text AS email, full_name, phone, role, is_active, email_verified_at`;

/**
 * Find the customer for a phone number, or create a phone-only one.
 *
 * Runs inside the verify transaction so two simultaneous first logins for
 * the same number cannot both create an account. An existing account found
 * by phone keeps its real email and name untouched — this only fills the
 * gap where no account exists at all.
 */
async function findOrCreatePhoneCustomer(tx: Tx, phone: string): Promise<UserRow> {
  const existing = await tx.queryMaybe<UserRow>(
    `SELECT ${USER_COLUMNS} FROM users
      WHERE phone = $1 AND role = 'CUSTOMER'
      ORDER BY created_at ASC
      LIMIT 1
      FOR UPDATE`,
    [phone],
  );
  if (existing) return existing;

  return tx.queryOne<UserRow>(
    `INSERT INTO users (email, phone, full_name, password_hash)
     VALUES ($1, $2, $3, NULL)
     RETURNING ${USER_COLUMNS}`,
    // No name yet: the app collects it after first sign-in. What is stored
    // meanwhile is a plain description, not an invented person's name.
    [phonePlaceholderEmail(phone), phone, 'Unique Kitchen customer'],
  );
}

export async function verifyLoginCode(input: {
  /** Already normalised by the route's schema. */
  phone: string;
  code: string;
  /** Whether to mark the session cookie Secure. False only on a dev server. */
  secure: boolean;
}): Promise<VerifyCodeResult> {
  const context = await clientContext();
  const ip = context.ipAddress ?? 'unknown';
  const [byPhone, byIp] = await Promise.all([
    hitRateLimit('phone-login-verify', input.phone, VERIFY_PER_PHONE),
    hitRateLimit('phone-login-verify-ip', ip, VERIFY_PER_IP),
  ]);
  if (!byPhone.allowed || !byIp.allowed) return RATE_LIMITED;

  const outcome = await withTransaction(async (tx) => {
    // The newest live code, locked: two simultaneous verifies cannot both
    // spend it, and an attempt increment cannot be lost between them.
    const row = await tx.queryMaybe<CodeRow>(
      `SELECT id, code_hash, attempts, expires_at
         FROM phone_login_codes
        WHERE phone = $1 AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE`,
      [input.phone],
    );

    // No code outstanding, or the newest one has lapsed. Identical answer.
    if (!row || row.expires_at.getTime() <= Date.now()) return REJECTED;
    if (row.attempts >= LOGIN_CODE_MAX_ATTEMPTS) return REJECTED;

    const expected = Buffer.from(row.code_hash, 'hex');
    const actual = Buffer.from(hashLoginCode(input.phone, input.code), 'hex');
    const correct = expected.length === actual.length && timingSafeEqual(expected, actual);

    if (!correct) {
      const attempts = row.attempts + 1;
      // The fifth wrong guess kills the code outright. Leaving it live with
      // attempts == max would be the same thing enforced one check later,
      // but consuming it here makes "dead" a stored fact, not an inference.
      await tx.query(
        `UPDATE phone_login_codes
            SET attempts = $2, consumed_at = CASE WHEN $2 >= $3 THEN now() ELSE consumed_at END
          WHERE id = $1`,
        [row.id, attempts, LOGIN_CODE_MAX_ATTEMPTS],
      );
      return REJECTED;
    }

    // Spent before the session is minted, inside the same transaction: a
    // crash between the two must not leave a code that can be spent twice.
    await tx.query(`UPDATE phone_login_codes SET consumed_at = now() WHERE id = $1`, [row.id]);

    const user = await findOrCreatePhoneCustomer(tx, input.phone);
    // Checked here, not before the code: answering "this account is
    // disabled" to a wrong code would confirm the number has an account.
    if (!user.is_active) return REJECTED;

    return { ok: true as const, user };
  });

  if (!outcome.ok) return outcome;

  const { user } = outcome;
  const sessionUser: SessionUser = {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    phone: user.phone,
    role: user.role,
    emailVerifiedAt: user.email_verified_at,
  };

  const expiresAt = await startSession(user.id, user.role, context, input.secure);
  const guestCartToken = (await cookies()).get('uk_cart')?.value ?? null;
  await mergeGuestCart(user.id, guestCartToken);

  return { ok: true, user: sessionUser, expiresAt };
}

/* ------------------------------------------------------------------ sweep -- */

/** Delete spent and expired code rows. Called by the maintenance sweep. */
export async function pruneExpiredLoginCodes(): Promise<number> {
  const deleted = await query<{ id: string }>(
    `DELETE FROM phone_login_codes
      WHERE expires_at < now() - interval '1 day'
         OR consumed_at < now() - interval '1 day'
      RETURNING id`,
  );
  return deleted.length;
}
