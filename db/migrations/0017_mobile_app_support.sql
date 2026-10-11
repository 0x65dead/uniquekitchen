-- Support for the Android app.
--
-- Two tables, for the two things a native client needs that a browser does not.
--
-- `mobile_auth_handoffs` closes a gap that is specific to Google sign-in on
-- Android. Google refuses OAuth inside an embedded WebView
-- (`disallowed_useragent`), so the consent screen has to run in a Custom Tab —
-- which is the system browser, with its own cookie jar. The flow therefore
-- completes, and sets its session cookie, somewhere the app cannot read. A
-- handoff row is the one-time, short-lived permission to mint a second session
-- for the same user inside the app's WebView.
--
-- It is deliberately not a transferable credential. The row stores only a hash
-- of the token, and a challenge: the app generates a random verifier before
-- the flow starts, sends only SHA-256 of it, and must present the verifier to
-- claim. Intercepting the token alone — which another app registering the same
-- private URI scheme could do — is then not enough to obtain a session.

CREATE TABLE mobile_auth_handoffs (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- SHA-256 of the raw token. The raw value exists only in the redirect that
  -- carries it; a database leak must not yield usable sign-in tokens.
  token_hash  text NOT NULL UNIQUE,
  -- base64url(SHA-256(verifier)), supplied by the app before the flow began.
  challenge   text NOT NULL,
  -- Where to land after claiming. Always an internal path; validated on both
  -- write and read.
  next_path   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  -- Set on first successful claim. The claim is a conditional UPDATE on this
  -- column being NULL, so concurrent claims cannot both win.
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- The sweep that deletes expired rows, and the lookup that claims one.
CREATE INDEX mobile_auth_handoffs_expiry_idx
  ON mobile_auth_handoffs(expires_at)
  WHERE used_at IS NULL;

-- `mobile_devices` holds push tokens. One row per device token, owned by the
-- customer who was signed in when it was registered.
--
-- The token is UNIQUE rather than (user_id, token): a handset that changes
-- hands must not deliver one customer's order updates to another, so a
-- re-registration moves the row instead of adding a second one.
CREATE TABLE mobile_devices (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE,
  platform      text NOT NULL CHECK (platform IN ('android')),
  app_version   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mobile_devices_user_idx
  ON mobile_devices(user_id, last_seen_at DESC);
