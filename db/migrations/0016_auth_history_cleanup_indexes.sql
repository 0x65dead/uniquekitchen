-- Support bounded cleanup of expired one-time auth tokens and old sessions.
--
-- The authenticated maintenance sweep runs frequently and deletes in small
-- SKIP LOCKED batches. These indexes let PostgreSQL locate old rows rather
-- than repeatedly scanning all historical token/session records.

CREATE INDEX auth_tokens_expiry_cleanup_idx
  ON auth_tokens(expires_at);

CREATE INDEX auth_tokens_used_cleanup_idx
  ON auth_tokens(used_at)
  WHERE used_at IS NOT NULL;

CREATE INDEX sessions_revoked_retention_idx
  ON sessions(revoked_at)
  WHERE revoked_at IS NOT NULL;
