-- Phone code login (SMS / WhatsApp OTP) for the mobile app.
--
-- A customer who has no password — or does not want to type one — asks for a
-- six-digit code on their phone and trades it for a session. The session that
-- comes back is an ordinary one: `verifyLoginCode` calls the same
-- `startSession` as password sign-in, so there is no second token system, no
-- second expiry and no second revocation path to audit.
--
-- The code itself is never stored. Only SHA-256 of `phone:code` is kept, the
-- same treatment session tokens and password-reset tokens get: a database
-- leak yields hashes of six-digit values bound to a phone number, and the
-- ten-minute expiry plus the attempt cap below make those hashes worthless
-- by the time anyone could work through them.
--
-- Phone-only accounts: `users.email` is `citext UNIQUE NOT NULL`, and making
-- it nullable would ripple through every serialiser and order read that
-- assumes a string. A customer created by phone login therefore gets a
-- clearly synthetic address on the reserved `.invalid` TLD —
-- `phone-<digits>@phone-login.uniquekitchen.invalid` — which can never
-- receive mail, can never collide with a real customer's address, and is
-- recognisable everywhere it surfaces. Their real email stays unset until
-- they add one; the address is a placeholder, not a claim.

CREATE TABLE phone_login_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- E.164, normalised by `phoneSchema` before it reaches this table:
  -- always `+234` followed by ten digits.
  phone       text NOT NULL,
  -- SHA-256 hex of `phone:code`. The plaintext code exists only in the
  -- message sent to the customer and in their memory of typing it.
  code_hash   text NOT NULL,
  channel     text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),
  -- Wrong guesses against this code. At five the code is consumed (dead)
  -- even if a later guess would have been right.
  attempts    integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- What the provider layer honestly knows about delivery. NOT_CONFIGURED is
  -- the unconfigured-provider state: the code row exists, no message was
  -- sent, and nothing anywhere claims one was.
  delivery_status text NOT NULL DEFAULT 'QUEUED'
    CHECK (delivery_status IN ('QUEUED', 'SENT', 'FAILED', 'NOT_CONFIGURED')),
  provider_message_id text,
  expires_at  timestamptz NOT NULL,
  -- Set when the code is spent, superseded by a newer request, or killed by
  -- too many attempts. One column for every way a code stops being usable,
  -- so "is this code live?" is a single IS NULL check.
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- The verify lookup: the newest live code for a phone.
CREATE INDEX phone_login_codes_live_idx
  ON phone_login_codes(phone, created_at DESC)
  WHERE consumed_at IS NULL;

-- The sweep that deletes spent and expired rows.
CREATE INDEX phone_login_codes_expiry_idx
  ON phone_login_codes(expires_at);

-- Phone login finds (or creates) the customer by this column. It was
-- unindexed: registration writes it and nothing ever looked a user up by it.
CREATE INDEX users_phone_idx
  ON users(phone)
  WHERE phone IS NOT NULL;
