-- Unique Kitchen — authentication.
--
-- Sessions are stored server-side rather than encoded into a stateless token,
-- so an admin logging out, a password change, or a compromised device can
-- actually revoke access. The cookie carries only an opaque id.

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The cookie holds the raw token; only its hash is stored, so a database
  -- leak does not hand over live sessions.
  token_hash   text UNIQUE NOT NULL,
  user_agent   text,
  ip_address   inet,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at) WHERE revoked_at IS NULL;

-- Single-use tokens for password reset and email verification. Hashed for the
-- same reason as sessions.
CREATE TYPE auth_token_purpose AS ENUM ('PASSWORD_RESET', 'EMAIL_VERIFICATION');

CREATE TABLE auth_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    auth_token_purpose NOT NULL,
  token_hash text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens(user_id, purpose);

-- Rate limiting, used for login attempts, password resets, promo-code probing,
-- payment retries and media uploads. Counting in the database rather than in
-- process memory means the limit holds across multiple app instances.
CREATE TABLE rate_limits (
  bucket      text NOT NULL,        -- 'login', 'checkout', 'media-upload', ...
  identifier  text NOT NULL,        -- ip, user id, or email
  window_start timestamptz NOT NULL,
  count       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, identifier, window_start)
);
CREATE INDEX rate_limits_window_idx ON rate_limits(window_start);

-- Atomically bump a counter and return the new value for the current window.
-- Same upsert pattern as the order sequence: no read-then-write race.
CREATE OR REPLACE FUNCTION hit_rate_limit(
  p_bucket text,
  p_identifier text,
  p_window_seconds integer
)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_window timestamptz;
  v_count  integer;
BEGIN
  -- Fixed windows: floor(now / window) * window.
  v_window := to_timestamp(
    floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds
  );

  INSERT INTO rate_limits (bucket, identifier, window_start, count)
  VALUES (p_bucket, p_identifier, v_window, 1)
  ON CONFLICT (bucket, identifier, window_start)
  DO UPDATE SET count = rate_limits.count + 1
  RETURNING count INTO v_count;

  RETURN v_count;
END;
$$;
