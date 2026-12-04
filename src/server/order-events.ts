/**
 * The order's history.
 *
 * Every state change writes a row here, and between them they are the only
 * record of why an order is in the state it is in. That matters most when
 * something has gone wrong: a customer says they were never told their order
 * was cancelled, a payment shows PAID with no matching notification, somebody
 * wants to know who moved an order to SHIPPED before it had shipped.
 *
 * This was private to `payments.ts` and recorded no actor, which was fine
 * while the only writer was a webhook — a provider webhook is not a person. Staff actions
 * need attribution, so it moved here and grew the `actor` argument rather than
 * being copied. One definition, one table, one shape of row.
 *
 * `actor_id` stays null for anything the system did to itself: a webhook, the
 * expiry sweep, a customer's own checkout. A null actor is a real answer, not
 * a missing one, and reads as "no human did this".
 */

import { query, type Tx } from '@/lib/db';

export type Executor = Pick<Tx, 'query'>;
const POOL: Executor = { query };

export interface EventActor {
  /** Null for system-initiated changes. */
  id: string | null;
  /** Free text shown in the order timeline, e.g. a cancellation reason. */
  message?: string | null;
}

export async function recordOrderEvent(
  exec: Executor,
  orderId: string,
  eventType: string,
  from: string | null,
  to: string | null,
  metadata: Record<string, unknown> = {},
  actor?: EventActor,
): Promise<void> {
  await exec.query(
    `INSERT INTO order_events (order_id, event_type, from_state, to_state, message, metadata, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      orderId,
      eventType,
      from,
      to,
      actor?.message ?? null,
      JSON.stringify(metadata),
      actor?.id ?? null,
    ],
  );
}

export interface OrderEvent {
  id: string;
  eventType: string;
  fromState: string | null;
  toState: string | null;
  message: string | null;
  actorName: string | null;
  createdAt: Date;
}

interface EventRow {
  id: string;
  event_type: string;
  from_state: string | null;
  to_state: string | null;
  message: string | null;
  actor_name: string | null;
  created_at: Date;
}

/**
 * The timeline for one order, oldest first.
 *
 * Joins the actor's name rather than exposing the id — a staff user's uuid is
 * of no use to anyone reading a timeline, and this projection is rendered in
 * admin where names are what identify people.
 */
export async function orderTimeline(
  orderId: string,
  exec: Executor = POOL,
): Promise<OrderEvent[]> {
  const rows = await exec.query<EventRow>(
    `SELECT e.id, e.event_type, e.from_state, e.to_state, e.message,
            u.full_name AS actor_name, e.created_at
       FROM order_events e
       LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.order_id = $1
      ORDER BY e.created_at, e.id`,
    [orderId],
  );
  return rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    fromState: row.from_state,
    toState: row.to_state,
    message: row.message,
    actorName: row.actor_name,
    createdAt: row.created_at,
  }));
}
