/**
 * The email queue, against a real database.
 *
 * What is worth testing here is not that nodemailer can send — it is the claim
 * query, which is the only part of this system that can lose or duplicate a
 * customer's receipt. So SMTP is mocked at the provider boundary and
 * everything below it is real: real Postgres, real SQL, real transaction
 * semantics, real `FOR UPDATE SKIP LOCKED`.
 *
 * ── Why nothing here asserts on the drain's return counts ──────────────────
 *
 * `deliverPending()` drains the queue, not a slice of it — that is the whole
 * job, and it must not grow a filter just to make a test easier. But the other
 * integration files create real orders, and a real order queues a real
 * confirmation, so by the time this file runs the queue holds rows it does not
 * own. `result.sent` is therefore a number about the database, not about this
 * test. Every assertion below is scoped to a row this file inserted or a call
 * made to this file's own recipient address.
 *
 * The starvation test is the reason this file exists. The queue drains in
 * `created_at` order, and a message that can never be delivered is, by
 * definition, always the oldest. Without an attempt cap the claim window fills
 * with corpses and today's order confirmations never go out — while every
 * dashboard reports the drain running happily every five minutes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { query } from '@/lib/db';

const sendMail = vi.fn();

vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail }) },
  createTransport: () => ({ sendMail }),
}));

const { deliverPending, resetEmailTransport, MAX_ATTEMPTS, retryDelayMinutes } = await import(
  '@/server/notifications'
);

const MARK = 'queue-test@uniquekitchen.test';

/** Spacing between this file's own rows, in seconds. See `claimEpoch`. */
const DAY = 86_400;

/**
 * The instant this file's rows are backdated from.
 *
 * The claim drains oldest-first in a bounded batch, so a row inserted here is
 * only reachable if it is among the oldest claimable rows in the whole table. A
 * fixed backdate is not enough for that, and this is the bug that made seven of
 * these tests fail: a database that has run these suites before holds
 * undeliverable rows from those runs — 748 of them on the machine this was
 * diagnosed on, the oldest three days old, none of which will ever send because
 * dev has no SMTP host. Every slot in the claim window went to those, this
 * file's mail was never claimed, and the assertions read `PENDING`.
 *
 * So the backdate is measured against the queue as it actually is rather than
 * assumed, and `agoSeconds` continues to order this file's own rows relative to
 * one another — which is what the starvation test needs.
 */
let epoch = new Date().toISOString();

/** A day older than the oldest row that could compete for a slot. */
async function claimEpoch(): Promise<string> {
  const rows = await query<{ at: Date }>(
    `SELECT least(coalesce(min(created_at), now()), now()) - interval '1 day' AS at
       FROM notifications
      WHERE status IN ('PENDING', 'FAILED')`,
  );
  return rows[0]!.at.toISOString();
}

/**
 * How many of this file's own sends should be rejected, and why.
 *
 * Set per test. The mock decides by recipient rather than by call order,
 * because `mockRejectedValueOnce` would spend its one rejection on whichever
 * message the drain happened to reach first — and in a full run that is
 * usually a row another test file queued. Keying on the address makes each
 * test deterministic no matter what else is in the queue, and leaves other
 * files' mail succeeding rather than being marked FAILED underneath them.
 */
let failNext = 0;
let failReason = 'send rejected';

/** How many times the mocked relay was handed a message for this file's address. */
function callsToMark(): number {
  return sendMail.mock.calls.filter(
    (call) => (call[0] as { to?: string } | undefined)?.to === MARK,
  ).length;
}

function payload(orderNumber: string): Record<string, unknown> {
  return {
    orderNumber,
    contactName: 'Adaeze Okonkwo',
    placedOn: '14 September 2026',
    currency: 'NGN',
    subtotalKobo: 16_800_000,
    discountKobo: 0,
    deliveryKobo: 0,
    taxKobo: 0,
    totalKobo: 16_800_000,
    promotionCode: null,
    items: [],
    paymentStatus: 'Paid',
    fulfilmentStatus: 'Processing',
    deliveryCity: 'Ikoyi',
    deliveryState: 'Lagos',
    orderUrl: null,
  };
}

/**
 * Insert a queued message. `agoSeconds` controls `created_at`, which is what
 * the claim orders by — the starvation test needs the poison to be genuinely
 * older than the good mail, not merely inserted first within the same tick.
 */
async function enqueue(options: {
  orderNumber: string;
  recipient?: string;
  status?: string;
  attempts?: number;
  nextAttemptAt?: string | null;
  agoSeconds?: number;
  template?: string;
}): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO notifications
       (channel, template, recipient, subject, payload, status, attempts, next_attempt_at, created_at)
     VALUES ('EMAIL', $1, $2, 'Test', $3::jsonb, $4, $5, $6,
             $8::timestamptz - ($7 || ' seconds')::interval)
     RETURNING id`,
    [
      options.template ?? 'order.created',
      options.recipient ?? MARK,
      JSON.stringify(payload(options.orderNumber)),
      options.status ?? 'PENDING',
      options.attempts ?? 0,
      options.nextAttemptAt ?? null,
      String(options.agoSeconds ?? DAY),
      epoch,
    ],
  );
  return rows[0]!.id;
}

async function readRow(id: string) {
  const rows = await query<{
    status: string;
    attempts: number;
    next_attempt_at: Date | null;
    error: string | null;
  }>(`SELECT status, attempts, next_attempt_at, error FROM notifications WHERE id = $1`, [id]);
  return rows[0]!;
}

describe('email queue', () => {
  beforeEach(async () => {
    process.env.SMTP_HOST = 'smtp.test.invalid';
    process.env.EMAIL_FROM = 'Unique Kitchen <no-reply@uniquekitchen.test>';
    resetEmailTransport();
    sendMail.mockReset();
    failNext = 0;
    failReason = 'send rejected';
    sendMail.mockImplementation((message: { to?: string }) => {
      if (message.to !== MARK) return Promise.resolve({ messageId: 'not-ours' });
      if (failNext > 0) {
        if (Number.isFinite(failNext)) failNext -= 1;
        return Promise.reject(new Error(failReason));
      }
      return Promise.resolve({ messageId: 'ok' });
    });
    // Only ever this file's rows. A developer's real queue is not the test's
    // to delete.
    await query(`DELETE FROM notifications WHERE recipient = $1`, [MARK]);
    // After the delete, so this file's own rows from an earlier test in the run
    // cannot drag the epoch further back on every case.
    epoch = await claimEpoch();
  });

  afterEach(async () => {
    await query(`DELETE FROM notifications WHERE recipient = $1`, [MARK]);
    delete process.env.SMTP_HOST;
    resetEmailTransport();
  });

  it('claims a pending message, sends it once, and marks it sent', async () => {
    const id = await enqueue({ orderNumber: 'UK-14092026-1' });

    const result = await deliverPending(10);

    expect(result.configured).toBe(true);
    expect(callsToMark()).toBe(1);
    const row = await readRow(id);
    expect(row.status).toBe('SENT');
    expect(row.attempts).toBe(1);
  });

  it('does not send the same message twice', async () => {
    await enqueue({ orderNumber: 'UK-14092026-1' });

    await deliverPending(10);
    await deliverPending(10);

    expect(callsToMark()).toBe(1);
  });

  it('records a failure with a future retry time rather than retrying at once', async () => {
    failNext = Infinity;
    failReason = '550 mailbox unavailable';
    const id = await enqueue({ orderNumber: 'UK-14092026-2' });

    await deliverPending(10);

    const row = await readRow(id);
    expect(row.status).toBe('FAILED');
    expect(row.attempts).toBe(1);
    expect(row.error).toContain('550 mailbox unavailable');
    expect(row.next_attempt_at).not.toBeNull();
    expect(row.next_attempt_at!.getTime()).toBeGreaterThan(Date.now());

    // The whole point of the timestamp: an immediate second drain leaves it be.
    await deliverPending(10);
    expect(callsToMark()).toBe(1);
  });

  it('retries once the backoff has elapsed', async () => {
    failNext = 1;
    failReason = 'transient';
    const id = await enqueue({ orderNumber: 'UK-14092026-3' });

    await deliverPending(10);
    // Stand in for the wait, so the test does not.
    await query(`UPDATE notifications SET next_attempt_at = now() - interval '1 minute' WHERE id = $1`, [id]);

    await deliverPending(10);
    const row = await readRow(id);
    expect(row.status).toBe('SENT');
    expect(row.attempts).toBe(2);
  });

  it('stops claiming a message that has used every attempt', async () => {
    failNext = Infinity;
    failReason = '550 no such user';
    const id = await enqueue({
      orderNumber: 'UK-14092026-4',
      status: 'FAILED',
      attempts: MAX_ATTEMPTS - 1,
      nextAttemptAt: null,
    });

    await deliverPending(10);
    expect((await readRow(id)).attempts).toBe(MAX_ATTEMPTS);
    const triedOnce = callsToMark();

    await query(`UPDATE notifications SET next_attempt_at = now() - interval '1 day' WHERE id = $1`, [id]);
    await deliverPending(10);
    // Past due, still FAILED, and deliberately never picked up again.
    expect(callsToMark()).toBe(triedOnce);
    expect((await readRow(id)).attempts).toBe(MAX_ATTEMPTS);
  });

  it('does not let undeliverable mail starve the messages behind it', async () => {
    // The failure this was written for. Ten dead rows, all older than the
    // customer's receipt, and a claim window of five.
    for (let i = 0; i < 10; i += 1) {
      await enqueue({
        orderNumber: `UK-14092026-${i + 1}`,
        status: 'FAILED',
        attempts: MAX_ATTEMPTS,
        agoSeconds: DAY + 3600 - i,
      });
    }
    const live = await enqueue({ orderNumber: 'UK-14092026-99', agoSeconds: DAY });

    await deliverPending(5);

    // Without the cap, all five slots would go to the corpses and this row
    // would still be PENDING — the receipt sitting unsent behind them while
    // the drain reports itself healthy every five minutes.
    expect((await readRow(live)).status).toBe('SENT');
  });

  it('spends an unreadable payload immediately instead of retrying it for hours', async () => {
    const rows = await query<{ id: string }>(
      `INSERT INTO notifications (channel, template, recipient, subject, payload, status, created_at)
       VALUES ('EMAIL', 'order.created', $1, 'Test', '{"orderNumber": 42}'::jsonb, 'PENDING',
               $2::timestamptz - ($3 || ' seconds')::interval)
       RETURNING id`,
      [MARK, epoch, String(DAY)],
    );
    const id = rows[0]!.id;

    await deliverPending(10);
    expect(callsToMark()).toBe(0);
    const row = await readRow(id);
    expect(row.status).toBe('FAILED');
    expect(row.attempts).toBeGreaterThanOrEqual(MAX_ATTEMPTS);
  });

  it('claims nothing when no SMTP host is configured, leaving messages owed', async () => {
    delete process.env.SMTP_HOST;
    resetEmailTransport();
    const id = await enqueue({ orderNumber: 'UK-14092026-5' });

    const result = await deliverPending(10);

    expect(result).toMatchObject({ configured: false, claimed: 0, sent: 0 });
    expect(callsToMark()).toBe(0);
    expect((await readRow(id)).status).toBe('PENDING');
  });
});

describe('retry schedule', () => {
  it('backs off exponentially from five minutes', () => {
    expect([1, 2, 3, 4, 5, 6].map(retryDelayMinutes)).toEqual([5, 10, 20, 40, 80, 160]);
  });

  it('spans hours rather than minutes across the full attempt budget', () => {
    const total = Array.from({ length: MAX_ATTEMPTS }, (_, i) => retryDelayMinutes(i + 1)).reduce(
      (a, b) => a + b,
      0,
    );
    // Long enough to outlast a relay outage, short enough to fail within a day.
    expect(total).toBeGreaterThan(4 * 60);
    expect(total).toBeLessThan(12 * 60);
  });
});
