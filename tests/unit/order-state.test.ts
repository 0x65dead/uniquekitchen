import { describe, expect, it } from 'vitest';
import {
  FULFILMENT_STATES,
  PAYMENT_STATES,
  StateTransitionError,
  assertFulfilmentTransition,
  assertKitchenTransition,
  assertPaymentTransition,
  canTransitionFulfilment,
  canTransitionPayment,
  customerCanCancel,
  customerCanRetryPayment,
  isPaymentSettled,
  isTerminalPaymentState,
  trackingStepIndex,
} from '@/lib/order-state';

describe('payment transitions', () => {
  it('walks the happy path', () => {
    expect(canTransitionPayment('PENDING', 'PROCESSING')).toBe(true);
    expect(canTransitionPayment('PROCESSING', 'PAID')).toBe(true);
  });

  it('accepts a webhook that arrives before we have polled', () => {
    expect(canTransitionPayment('PENDING', 'PAID')).toBe(true);
  });

  it('accepts a transfer landing while instructions are on screen', () => {
    expect(canTransitionPayment('AWAITING_TRANSFER', 'PAID')).toBe(true);
  });

  it('lets a customer retry after failure — the order number survives', () => {
    expect(canTransitionPayment('FAILED', 'PROCESSING')).toBe(true);
    expect(canTransitionPayment('EXPIRED', 'AWAITING_TRANSFER')).toBe(true);
  });

  it('accepts authoritative provider confirmation after a failure was recorded', () => {
    // The provider result is identity/amount/currency validated before the
    // recorder invokes this state transition. A prior FAILED result must not
    // strand a later confirmed payment in an unpaid order.
    expect(canTransitionPayment('FAILED', 'PAID')).toBe(true);
    expect(canTransitionPayment('PAID', 'FAILED')).toBe(false);
  });

  it('never un-pays an order', () => {
    expect(canTransitionPayment('PAID', 'PENDING')).toBe(false);
    expect(canTransitionPayment('PAID', 'FAILED')).toBe(false);
    expect(canTransitionPayment('PAID', 'PROCESSING')).toBe(false);
    expect(canTransitionPayment('PAID', 'CANCELLED')).toBe(false);
  });

  it('only allows refunds out of PAID', () => {
    expect(canTransitionPayment('PAID', 'REFUNDED')).toBe(true);
    expect(canTransitionPayment('PAID', 'PARTIALLY_REFUNDED')).toBe(true);
    expect(canTransitionPayment('PENDING', 'REFUNDED')).toBe(false);
    expect(canTransitionPayment('FAILED', 'REFUNDED')).toBe(false);
  });

  it('treats a repeated state as a no-op, so a replayed webhook is harmless', () => {
    for (const state of PAYMENT_STATES) {
      expect(canTransitionPayment(state, state)).toBe(true);
      expect(() => assertPaymentTransition(state, state)).not.toThrow();
    }
  });

  it('throws a typed error carrying both states', () => {
    try {
      assertPaymentTransition('PAID', 'PENDING');
      throw new Error('expected a StateTransitionError');
    } catch (error) {
      expect(error).toBeInstanceOf(StateTransitionError);
      expect((error as StateTransitionError).from).toBe('PAID');
      expect((error as StateTransitionError).to).toBe('PENDING');
    }
  });

  it('marks CANCELLED and REFUNDED as terminal', () => {
    expect(isTerminalPaymentState('CANCELLED')).toBe(true);
    expect(isTerminalPaymentState('REFUNDED')).toBe(true);
    expect(isTerminalPaymentState('PAID')).toBe(false);
  });

  it('knows when to stop polling', () => {
    expect(isPaymentSettled('PENDING')).toBe(false);
    expect(isPaymentSettled('PROCESSING')).toBe(false);
    expect(isPaymentSettled('AWAITING_TRANSFER')).toBe(true);
    expect(isPaymentSettled('PAID')).toBe(true);
    expect(isPaymentSettled('FAILED')).toBe(true);
  });
});

describe('fulfilment transitions', () => {
  it('will not start fulfilment on an unpaid order', () => {
    expect(canTransitionFulfilment('UNFULFILLED', 'CONFIRMED', 'PENDING')).toBe(false);
    expect(canTransitionFulfilment('UNFULFILLED', 'CONFIRMED', 'AWAITING_TRANSFER')).toBe(false);
    expect(canTransitionFulfilment('UNFULFILLED', 'CONFIRMED', 'FAILED')).toBe(false);
    expect(canTransitionFulfilment('UNFULFILLED', 'CONFIRMED', 'PAID')).toBe(true);
  });

  it('allows cancellation regardless of payment state', () => {
    expect(canTransitionFulfilment('UNFULFILLED', 'CANCELLED', 'PENDING')).toBe(true);
    expect(canTransitionFulfilment('CONFIRMED', 'CANCELLED', 'PAID')).toBe(true);
  });

  it('walks the delivery pipeline in order', () => {
    const path = [
      'CONFIRMED',
      'PROCESSING',
      'READY_TO_SHIP',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ] as const;
    for (let i = 0; i < path.length - 1; i += 1) {
      expect(canTransitionFulfilment(path[i]!, path[i + 1]!, 'PAID')).toBe(true);
    }
  });

  it('does not skip stages', () => {
    expect(canTransitionFulfilment('CONFIRMED', 'SHIPPED', 'PAID')).toBe(false);
    expect(canTransitionFulfilment('PROCESSING', 'DELIVERED', 'PAID')).toBe(false);
  });

  it('does not un-deliver or un-cancel', () => {
    expect(canTransitionFulfilment('DELIVERED', 'SHIPPED', 'PAID')).toBe(false);
    expect(canTransitionFulfilment('CANCELLED', 'CONFIRMED', 'PAID')).toBe(false);
  });

  it('allows a return from any delivered-ish state', () => {
    expect(canTransitionFulfilment('DELIVERED', 'RETURNED', 'PAID')).toBe(true);
    expect(canTransitionFulfilment('SHIPPED', 'RETURNED', 'PAID')).toBe(true);
  });

  it('throws on an invalid transition', () => {
    expect(() => assertFulfilmentTransition('UNFULFILLED', 'SHIPPED', 'PAID')).toThrow(
      StateTransitionError,
    );
  });

  it('covers every declared state in the transition table', () => {
    for (const state of FULFILMENT_STATES) {
      expect(() => canTransitionFulfilment(state, state, 'PAID')).not.toThrow();
    }
  });
});

describe('customer-facing capabilities', () => {
  it('lets a customer cancel before fulfilment starts', () => {
    expect(customerCanCancel('PENDING', 'UNFULFILLED')).toBe(true);
    expect(customerCanCancel('AWAITING_TRANSFER', 'UNFULFILLED')).toBe(true);
    expect(customerCanCancel('FAILED', 'UNFULFILLED')).toBe(true);
  });

  it('stops a customer cancelling once goods are moving or already paid-and-shipped', () => {
    expect(customerCanCancel('PAID', 'SHIPPED')).toBe(false);
    expect(customerCanCancel('PAID', 'PROCESSING')).toBe(false);
    expect(customerCanCancel('REFUNDED', 'CANCELLED')).toBe(false);
  });

  it('offers a retry only where paying again makes sense', () => {
    expect(customerCanRetryPayment('FAILED')).toBe(true);
    expect(customerCanRetryPayment('EXPIRED')).toBe(true);
    expect(customerCanRetryPayment('PAID')).toBe(false);
    expect(customerCanRetryPayment('REFUNDED')).toBe(false);
  });
});

describe('tracking timeline', () => {
  it('orders the steps for the progress indicator', () => {
    expect(trackingStepIndex('CONFIRMED')).toBe(0);
    expect(trackingStepIndex('DELIVERED')).toBe(5);
  });

  it('returns -1 for states that are not on the timeline', () => {
    expect(trackingStepIndex('CANCELLED')).toBe(-1);
    expect(trackingStepIndex('UNFULFILLED')).toBe(-1);
  });
});

describe('kitchen enquiry transitions', () => {
  it('walks the full pipeline', () => {
    const path = [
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
    ] as const;
    for (let i = 0; i < path.length - 1; i += 1) {
      expect(() => assertKitchenTransition(path[i]!, path[i + 1]!)).not.toThrow();
    }
  });

  it('allows stepping back one stage when a design is revised', () => {
    expect(() => assertKitchenTransition('QUOTED', 'DESIGNING')).not.toThrow();
    expect(() => assertKitchenTransition('DESIGNING', 'MEASURING')).not.toThrow();
  });

  it('rejects arbitrary jumps', () => {
    expect(() => assertKitchenTransition('NEW', 'IN_PRODUCTION')).toThrow(StateTransitionError);
    expect(() => assertKitchenTransition('COMPLETED', 'NEW')).toThrow(StateTransitionError);
  });

  it('allows cancelling from any live stage', () => {
    for (const state of ['NEW', 'CONTACTED', 'MEASURING', 'DESIGNING', 'QUOTED'] as const) {
      expect(() => assertKitchenTransition(state, 'CANCELLED')).not.toThrow();
    }
  });
});
