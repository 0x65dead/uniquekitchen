-- Unique Kitchen — retry accounting for the notification queue.
--
-- The queue as first written retried anything in FAILED on every drain, for
-- ever. Two problems, both of which only show up in production:
--
--  1. A message that can never succeed — a customer who typed their address
--     wrong, a domain that no longer resolves — is retried every five minutes
--     until somebody notices. Some relays treat that as abuse.
--
--  2. Worse, it starves the queue. The drain claims in `created_at` order, so
--     the oldest rows go first, and a permanently-failing row IS the oldest
--     row. Enough of them and every claim slot is spent on messages that will
--     never send while today's order confirmations sit behind them, unsent and
--     apparently healthy.
--
-- So attempts are counted and failures are spaced out. A row that has used its
-- attempts stops being claimed: it stays FAILED with its last error, visible to
-- anyone looking at the queue, and needs a human rather than another retry.
--
--   SELECT template, recipient, attempts, error, created_at
--     FROM notifications
--    WHERE status = 'FAILED' AND attempts >= 6
--    ORDER BY created_at;
--
-- To hand one back to the queue after fixing the cause, clear the counter:
--
--   UPDATE notifications SET attempts = 0, next_attempt_at = NULL
--    WHERE id = '...';
--
-- The same is how a row stranded in SENDING by a drain that was killed
-- mid-flight gets recovered. That is deliberately manual — the process died
-- without knowing whether the relay had accepted the message, and re-sending
-- automatically would mean sending some customers two copies of the same
-- receipt.

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS attempts        integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;

-- The drain's claim query, indexed. Partial, because the sendable rows are a
-- small and shrinking fraction of a table that only ever grows: every message
-- ever sent stays in here as a record that it was.
CREATE INDEX IF NOT EXISTS notifications_sendable_idx
  ON notifications (created_at)
  WHERE status IN ('PENDING', 'FAILED');
