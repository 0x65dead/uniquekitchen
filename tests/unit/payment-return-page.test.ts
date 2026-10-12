import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sessionSecret: vi.fn(() => 'test-session-secret-at-least-32-characters'),
  formatNaira: vi.fn((amountKobo: number) => `NGN ${amountKobo / 100}`),
  isPaymentSettled: vi.fn((state: string) =>
    ['PAID', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'AWAITING_TRANSFER'].includes(state),
  ),
  isDatabaseConfigured: vi.fn(),
  canViewOrder: vi.fn(),
  orderViewer: vi.fn(),
  findOrder: vi.fn(),
  latestPayment: vi.fn(),
  refreshPaymentStatusFromProvider: vi.fn(),
}));

vi.mock('@/lib/config', () => ({ sessionSecret: mocks.sessionSecret }));
vi.mock('@/lib/money', () => ({ formatNaira: mocks.formatNaira }));
vi.mock('@/lib/order-state', () => ({
  isPaymentSettled: mocks.isPaymentSettled,
  PAYMENT_STATE_LABELS: {
    PENDING: 'Pending',
    PROCESSING: 'Processing',
    PAID: 'Paid',
    AWAITING_TRANSFER: 'Awaiting transfer',
    FAILED: 'Failed',
    CANCELLED: 'Cancelled',
    EXPIRED: 'Expired',
    REFUNDED: 'Refunded',
    PARTIALLY_REFUNDED: 'Partially refunded',
  },
}));
vi.mock('@/server/health', () => ({ isDatabaseConfigured: mocks.isDatabaseConfigured }));
vi.mock('@/server/order-access', () => ({
  canViewOrder: mocks.canViewOrder,
  orderViewer: mocks.orderViewer,
}));
vi.mock('@/server/order-view', () => ({ findOrder: mocks.findOrder }));
vi.mock('@/server/payments', () => ({
  latestPayment: mocks.latestPayment,
  refreshPaymentStatusFromProvider: mocks.refreshPaymentStatusFromProvider,
}));
vi.mock('@/app/orders/[orderNumber]/pay/return/AutoRefresh', () => ({ AutoRefresh: () => null }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((href: string) => {
    throw new Error(`Unexpected redirect during a return-status test: ${href}`);
  }),
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: (props: {
      href: string;
      className?: string;
      children?: import('react').ReactNode;
    }) =>
      React.createElement(
        'a',
        { href: props.href, className: props.className },
        props.children,
      ),
  };
});

const SECRET = 'test-session-secret-at-least-32-characters';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_NUMBER = 'UK-12102026-4';
const PRIVATE_MARKER = 'PRIVATE-CUSTOMER-DO-NOT-RENDER';

const ORDER = {
  id: ORDER_ID,
  orderNumber: ORDER_NUMBER,
  totalKobo: 210_000,
  contactName: PRIVATE_MARKER,
  contactPhone: '+2348000000000',
  deliveryAddress: { street: PRIVATE_MARKER },
};

const PAYMENT = {
  id: PAYMENT_ID,
  orderId: ORDER_ID,
  orderNumber: ORDER_NUMBER,
  amountKobo: 210_000,
  state: 'PENDING' as const,
};

const { default: PaymentReturnPage } = await import(
  '@/app/orders/[orderNumber]/pay/return/page'
);
const { createPaymentReturnToken } = await import('@/lib/payment-return-token');

type ReturnQuery = Record<string, string | string[] | undefined>;

async function renderReturn(query: ReturnQuery = {}): Promise<string> {
  const result = await PaymentReturnPage({
    params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
    searchParams: Promise.resolve(query),
  });
  return renderToStaticMarkup(result);
}

function token(): string {
  return createPaymentReturnToken(ORDER_ID, PAYMENT_ID, SECRET);
}

function expectGenericSafeState(html: string): void {
  expect(html).toContain('We couldn’t verify this payment return');
  expect(html).not.toContain(PRIVATE_MARKER);
  expect(html).not.toContain('+2348000000000');
  expect(html).not.toContain(ORDER_NUMBER);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sessionSecret.mockReturnValue(SECRET);
  mocks.isDatabaseConfigured.mockReturnValue(true);
  mocks.findOrder.mockResolvedValue(ORDER);
  mocks.canViewOrder.mockReturnValue(false);
  mocks.orderViewer.mockResolvedValue(null);
  mocks.latestPayment.mockResolvedValue(PAYMENT);
  mocks.refreshPaymentStatusFromProvider.mockResolvedValue({
    answered: true,
    payment: PAYMENT,
  });
});

describe('provider payment-return page', () => {
  it('renders a generic safe state rather than a 404 when a guest has no scoped capability', async () => {
    const html = await renderReturn();

    expectGenericSafeState(html);
    expect(mocks.latestPayment).not.toHaveBeenCalled();
    expect(mocks.refreshPaymentStatusFromProvider).not.toHaveBeenCalled();
  });

  it('does not reveal whether a missing order exists', async () => {
    mocks.findOrder.mockResolvedValue(null);

    const html = await renderReturn({ rt: token() });

    expectGenericSafeState(html);
    expect(mocks.latestPayment).not.toHaveBeenCalled();
  });

  it('rejects malformed and duplicated capabilities before reading payment state', async () => {
    const malformed = await renderReturn({ rt: 'not-a-token' });
    const duplicate = await renderReturn({ rt: [token(), token()] });

    expectGenericSafeState(malformed);
    expectGenericSafeState(duplicate);
    expect(mocks.latestPayment).not.toHaveBeenCalled();
  });

  it('limits a valid capability to the exact payment attempt and ignores forged success/redirect parameters', async () => {
    const html = await renderReturn({
      rt: token(),
      status: 'PAID',
      success: 'true',
      continue: 'https://evil.example/steal',
    });

    expect(html).toContain('Confirming your payment');
    expect(html).not.toContain('Payment confirmed');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain(PRIVATE_MARKER);
    expect(mocks.refreshPaymentStatusFromProvider).toHaveBeenCalledWith(
      ORDER_NUMBER,
      PAYMENT_ID,
    );
  });

  it('shows verification-unavailable instead of inventing success when the provider cannot be reached', async () => {
    mocks.refreshPaymentStatusFromProvider.mockResolvedValue({
      answered: false,
      payment: PAYMENT,
    });

    const html = await renderReturn({ rt: token() });

    expect(html).toContain('Payment verification temporarily unavailable');
    expect(html).toContain('please don’t pay again');
    expect(html).not.toContain('Payment confirmed');
    expect(html).not.toContain(PRIVATE_MARKER);
  });

  it('keeps an authorized bank-transfer customer on the return status page', async () => {
    mocks.canViewOrder.mockReturnValue(true);
    mocks.refreshPaymentStatusFromProvider.mockResolvedValue({
      answered: true,
      payment: { ...PAYMENT, state: 'AWAITING_TRANSFER' },
    });

    const html = await renderReturn();

    expect(html).toContain('Waiting for your transfer');
    expect(html).toContain(ORDER_NUMBER);
  });
});
