/**
 * Order state machines.
 *
 * Payment state and fulfilment state are deliberately separate. A bank
 * transfer order can sit in AWAITING_TRANSFER for a day while fulfilment is
 * still UNFULFILLED; a paid order moves through fulfilment independently of
 * any later refund. Conflating them is how commerce systems end up shipping
 * unpaid goods.
 *
 * Every transition goes through `assertPaymentTransition` /
 * `assertFulfilmentTransition`. Nothing writes a state column directly.
 */

export const PAYMENT_STATES = [
  'PENDING',
  'PROCESSING',
  'AWAITING_TRANSFER',
  'PAID',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;

export type PaymentState = (typeof PAYMENT_STATES)[number];

export const FULFILMENT_STATES = [
  'UNFULFILLED',
  'CONFIRMED',
  'PROCESSING',
  'READY_TO_SHIP',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'RETURNED',
] as const;

export type FulfilmentState = (typeof FULFILMENT_STATES)[number];

export class StateTransitionError extends Error {
  readonly from: string;
  readonly to: string;

  constructor(kind: string, from: string, to: string) {
    super(`invalid ${kind} transition: ${from} -> ${to}`);
    this.name = 'StateTransitionError';
    this.from = from;
    this.to = to;
  }
}

/**
 * Permitted payment transitions.
 *
 * Notes on the shape of this graph:
 *  - PAID is reachable from PENDING/PROCESSING/AWAITING_TRANSFER, because a
 *    webhook can arrive before we have polled, and a transfer can land while
 *    we are still showing instructions.
 *  - FAILED -> PROCESSING is allowed: a customer may retry payment on the same
 *    order, which is the whole point of minting the order number up front.
 *  - Nothing leaves PAID except a refund. There is no path back to PENDING.
 *  - Nothing leaves REFUNDED. PARTIALLY_REFUNDED may become REFUNDED.
 */
const PAYMENT_TRANSITIONS: Record<PaymentState, readonly PaymentState[]> = {
  PENDING: ['PROCESSING', 'AWAITING_TRANSFER', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED'],
  PROCESSING: ['PAID', 'FAILED', 'AWAITING_TRANSFER', 'CANCELLED', 'EXPIRED'],
  AWAITING_TRANSFER: ['PAID', 'FAILED', 'CANCELLED', 'EXPIRED'],
  PAID: ['REFUNDED', 'PARTIALLY_REFUNDED'],
  // A provider-confirmed PAID result may arrive after an earlier rejection was recorded.
  // Provider identity, amount, currency and order id are validated before this transition.
  FAILED: ['PROCESSING', 'AWAITING_TRANSFER', 'PENDING', 'PAID', 'CANCELLED'],
  // PAID is reachable from EXPIRED on purpose. Expiry is *our* inference that
  // a customer walked away; a provider confirmation is *fact* that money
  // arrived. A bank transfer raised on Monday can settle on Thursday, long
  // after the sweep gave up on it, and refusing that notification would mean
  // collecting the money and recording no order against it. Fact outranks
  // inference. The stock the sweep released may be gone, which `commitStock`
  // reports as an oversell for an operator rather than throwing.
  EXPIRED: ['PROCESSING', 'AWAITING_TRANSFER', 'PENDING', 'PAID', 'CANCELLED'],
  CANCELLED: [],
  PARTIALLY_REFUNDED: ['REFUNDED'],
  REFUNDED: [],
};

/**
 * Permitted fulfilment transitions.
 *
 * CONFIRMED is only entered once payment is PAID — enforced by
 * `assertFulfilmentTransition`, which takes the payment state into account.
 */
const FULFILMENT_TRANSITIONS: Record<FulfilmentState, readonly FulfilmentState[]> = {
  UNFULFILLED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['READY_TO_SHIP', 'CANCELLED'],
  READY_TO_SHIP: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
};

export function canTransitionPayment(from: PaymentState, to: PaymentState): boolean {
  if (from === to) return true; // idempotent re-application of the same state
  return PAYMENT_TRANSITIONS[from].includes(to);
}

export function assertPaymentTransition(from: PaymentState, to: PaymentState): void {
  if (!canTransitionPayment(from, to)) {
    throw new StateTransitionError('payment', from, to);
  }
}

export function canTransitionFulfilment(
  from: FulfilmentState,
  to: FulfilmentState,
  paymentState: PaymentState,
): boolean {
  if (from === to) return true;
  if (!FULFILMENT_TRANSITIONS[from].includes(to)) return false;
  // Goods only move once money has actually arrived. Cancelling is always
  // allowed regardless of payment state.
  if (to !== 'CANCELLED' && from === 'UNFULFILLED' && paymentState !== 'PAID') {
    return false;
  }
  return true;
}

export function assertFulfilmentTransition(
  from: FulfilmentState,
  to: FulfilmentState,
  paymentState: PaymentState,
): void {
  if (!canTransitionFulfilment(from, to, paymentState)) {
    throw new StateTransitionError('fulfilment', from, to);
  }
}

/** Terminal states never change again; workers skip them. */
export function isTerminalPaymentState(state: PaymentState): boolean {
  return PAYMENT_TRANSITIONS[state].length === 0;
}

export function isTerminalFulfilmentState(state: FulfilmentState): boolean {
  return FULFILMENT_TRANSITIONS[state].length === 0;
}

/** Whether the storefront should keep polling for a payment result. */
export function isPaymentSettled(state: PaymentState): boolean {
  return state !== 'PENDING' && state !== 'PROCESSING';
}

/** Whether the customer may still cancel the order themselves. */
export function customerCanCancel(
  paymentState: PaymentState,
  fulfilmentState: FulfilmentState,
): boolean {
  if (fulfilmentState !== 'UNFULFILLED' && fulfilmentState !== 'CONFIRMED') return false;
  return ['PENDING', 'PROCESSING', 'AWAITING_TRANSFER', 'FAILED', 'EXPIRED'].includes(paymentState);
}

/** Whether the customer may retry payment on this order. */
export function customerCanRetryPayment(paymentState: PaymentState): boolean {
  return ['PENDING', 'FAILED', 'EXPIRED', 'AWAITING_TRANSFER'].includes(paymentState);
}

/**
 * May the customer do anything about payment right now — resume the attempt
 * already open, or start a fresh one?
 *
 * Wider than `customerCanRetryPayment`, and deliberately so. A PROCESSING
 * order must not be allowed to open a *second* payment, but the customer who
 * closed the provider's tab by accident still needs the way back to the one that is
 * already open. Hiding the button in that state strands them with a live
 * payment and no link to it.
 */
export function customerCanActOnPayment(paymentState: PaymentState): boolean {
  return customerCanRetryPayment(paymentState) || OPEN_PAYMENT_STATES.includes(paymentState);
}

/** Customer-facing wording. The admin UI uses the raw state. */
export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  PENDING: 'Awaiting payment',
  PROCESSING: 'Payment processing',
  AWAITING_TRANSFER: 'Awaiting bank transfer',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Payment expired',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partially refunded',
};

export const FULFILMENT_STATE_LABELS: Record<FulfilmentState, string> = {
  UNFULFILLED: 'Not yet processed',
  CONFIRMED: 'Order confirmed',
  PROCESSING: 'Being prepared',
  READY_TO_SHIP: 'Ready for dispatch',
  SHIPPED: 'Shipped',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RETURNED: 'Returned',
};

/** The tracking timeline shown to customers, in order. */
export const TRACKING_STEPS: readonly FulfilmentState[] = [
  'CONFIRMED',
  'PROCESSING',
  'READY_TO_SHIP',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export function trackingStepIndex(state: FulfilmentState): number {
  return TRACKING_STEPS.indexOf(state);
}

export const KITCHEN_STATUSES = [
  'NEW',
  'CONTACTED',
  'MEASURING',
  'DESIGNING',
  'QUOTED',
  'NEGOTIATING',
  'APPROVED',
  'IN_PRODUCTION',
  'INSTALLATION',
  'COMPLETED',
  'CANCELLED',
] as const;

export type KitchenStatus = (typeof KITCHEN_STATUSES)[number];

/**
 * Kitchen enquiries move forward through the pipeline, may be cancelled from
 * any live state, and may step back one stage (a quote gets revised, a design
 * goes back to measuring). Arbitrary jumps are rejected so the admin board
 * reflects real progress.
 */
const KITCHEN_TRANSITIONS: Record<KitchenStatus, readonly KitchenStatus[]> = {
  NEW: ['CONTACTED', 'CANCELLED'],
  CONTACTED: ['MEASURING', 'DESIGNING', 'NEW', 'CANCELLED'],
  MEASURING: ['DESIGNING', 'CONTACTED', 'CANCELLED'],
  DESIGNING: ['QUOTED', 'MEASURING', 'CANCELLED'],
  QUOTED: ['NEGOTIATING', 'APPROVED', 'DESIGNING', 'CANCELLED'],
  NEGOTIATING: ['QUOTED', 'APPROVED', 'CANCELLED'],
  APPROVED: ['IN_PRODUCTION', 'NEGOTIATING', 'CANCELLED'],
  IN_PRODUCTION: ['INSTALLATION', 'CANCELLED'],
  INSTALLATION: ['COMPLETED', 'IN_PRODUCTION', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionKitchen(from: KitchenStatus, to: KitchenStatus): boolean {
  if (from === to) return true;
  return KITCHEN_TRANSITIONS[from].includes(to);
}

export function assertKitchenTransition(from: KitchenStatus, to: KitchenStatus): void {
  if (!canTransitionKitchen(from, to)) {
    throw new StateTransitionError('kitchen request', from, to);
  }
}

export const KITCHEN_STATUS_LABELS: Record<KitchenStatus, string> = {
  NEW: 'New enquiry',
  CONTACTED: 'Contacted',
  MEASURING: 'Site measurement',
  DESIGNING: 'Design in progress',
  QUOTED: 'Quote sent',
  NEGOTIATING: 'In discussion',
  APPROVED: 'Approved',
  IN_PRODUCTION: 'In production',
  INSTALLATION: 'Installation',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/* --------------------------------------------------- presentation & queries -- */

/**
 * Payment states in which the customer still has something to do, and which the
 * unpaid-order sweeper is therefore allowed to expire.
 *
 * Kept in sync with the partial index `orders_payment_expiry_idx`, whose WHERE
 * clause lists these same three states.
 */
export const OPEN_PAYMENT_STATES: readonly PaymentState[] = [
  'PENDING',
  'PROCESSING',
  'AWAITING_TRANSFER',
];

/**
 * Whether money has actually arrived.
 *
 * Deliberately distinct from `isPaymentSettled`, which answers a different
 * question — "should the browser stop polling for a result" — and is true for
 * AWAITING_TRANSFER even though nothing has been paid yet. Confusing the two
 * would let an order be treated as paid while we are still showing bank details.
 */
export function paymentMoneyArrived(state: PaymentState): boolean {
  return state === 'PAID' || state === 'REFUNDED' || state === 'PARTIALLY_REFUNDED';
}

/**
 * The fulfilment states an admin may legitimately move this order to right now.
 *
 * The admin UI renders exactly this list, so an impossible transition is never
 * offered. The server still re-asserts via `assertFulfilmentTransition` — the
 * narrowed dropdown is a courtesy, not the control.
 */
export function allowedFulfilmentTargets(
  from: FulfilmentState,
  paymentState: PaymentState,
): FulfilmentState[] {
  return FULFILMENT_TRANSITIONS[from].filter((target) =>
    canTransitionFulfilment(from, target, paymentState),
  );
}

export function allowedKitchenTargets(from: KitchenStatus): KitchenStatus[] {
  return [...KITCHEN_TRANSITIONS[from]];
}

/** Drives badge colour. Semantic rather than naming a colour, so themes can map it. */
export type StateTone = 'neutral' | 'progress' | 'positive' | 'warning' | 'negative';

export const PAYMENT_STATE_TONES: Record<PaymentState, StateTone> = {
  PENDING: 'warning',
  PROCESSING: 'progress',
  AWAITING_TRANSFER: 'warning',
  PAID: 'positive',
  FAILED: 'negative',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
  REFUNDED: 'neutral',
  PARTIALLY_REFUNDED: 'neutral',
};

export const FULFILMENT_STATE_TONES: Record<FulfilmentState, StateTone> = {
  UNFULFILLED: 'neutral',
  CONFIRMED: 'progress',
  PROCESSING: 'progress',
  READY_TO_SHIP: 'progress',
  SHIPPED: 'progress',
  OUT_FOR_DELIVERY: 'progress',
  DELIVERED: 'positive',
  CANCELLED: 'neutral',
  RETURNED: 'neutral',
};

/**
 * One line of plain explanation per state, written for a customer rather than an
 * operator. These appear under the status badge on the order page and in email,
 * so they say what is happening and what the customer should do — never a raw
 * enum name.
 */
export const PAYMENT_STATE_DETAILS: Record<PaymentState, string> = {
  PENDING: 'We have held your items. Complete payment to confirm this order.',
  PROCESSING: 'Your payment is being confirmed. This usually takes under a minute.',
  AWAITING_TRANSFER: 'Transfer the exact amount to the account shown. We confirm automatically.',
  PAID: 'Payment confirmed. Thank you.',
  FAILED: 'Your payment did not go through. You can try again with another method.',
  CANCELLED: 'This order was cancelled and no payment was taken.',
  EXPIRED: 'The payment window closed and your items were released.',
  REFUNDED: 'This order has been fully refunded.',
  PARTIALLY_REFUNDED: 'Part of this order has been refunded.',
};

export const FULFILMENT_STATE_DETAILS: Record<FulfilmentState, string> = {
  UNFULFILLED: 'We begin preparing your order once payment is confirmed.',
  CONFIRMED: 'Your order is confirmed and queued for preparation.',
  PROCESSING: 'We are picking and packing your items.',
  READY_TO_SHIP: 'Packed and waiting for the courier.',
  SHIPPED: 'Your order has left our warehouse.',
  OUT_FOR_DELIVERY: 'Arriving today. Please keep your phone nearby.',
  DELIVERED: 'Delivered. We hope you love it.',
  CANCELLED: 'This order was cancelled.',
  RETURNED: 'This order was returned to us.',
};

export interface TrackingStep {
  state: FulfilmentState;
  label: string;
  done: boolean;
  current: boolean;
}

/**
 * The tracking ladder with the current position resolved.
 *
 * Cancelled and returned orders are `offLadder`: the UI shows their state on its
 * own rather than pretending a cancelled order sits somewhere between shipped
 * and delivered.
 */
export function trackingProgress(state: FulfilmentState): {
  steps: TrackingStep[];
  offLadder: boolean;
} {
  const offLadder = state === 'CANCELLED' || state === 'RETURNED';
  const index = trackingStepIndex(state);
  return {
    offLadder,
    steps: TRACKING_STEPS.map((step, position) => ({
      state: step,
      label: FULFILMENT_STATE_LABELS[step],
      done: !offLadder && index >= 0 && position < index,
      current: !offLadder && position === index,
    })),
  };
}
