/**
 * Wallet money movement, against an in-memory fake of the database layer.
 *
 * The fake implements exactly the SQL surface wallet.ts uses, including the
 * one property the safety story leans on: the unique constraint on
 * `wallet_transactions.provider_reference`, which is what makes crediting
 * idempotent. What is asserted is what the business cannot survive getting
 * wrong: a webhook delivered twice credits once, a failed transfer comes
 * back exactly once, a debit that would overdraw aborts, and a wallet can
 * only pay for its owner's orders.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  queryOne: vi.fn(),
  withTransaction: vi.fn(),
  isPgError: (error: unknown, code: string) =>
    typeof error === 'object' && error !== null && (error as { code?: string }).code === code,
  PG_ERROR: { UNIQUE_VIOLATION: '23505' },
}));

vi.mock('@/server/paystack/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/paystack/payments')>();
  return { ...actual, verifyTransaction: vi.fn(), initializeTransaction: vi.fn() };
});

vi.mock('@/server/paystack/transfers', () => ({
  classifyTransferStatus: (status: string) =>
    status === 'success'
      ? 'SUCCESS'
      : status === 'failed' || status === 'abandoned'
        ? 'FAILED'
        : status === 'reversed'
          ? 'REVERSED'
          : 'PENDING',
  createTransferRecipient: vi.fn(async () => ({ recipientCode: 'RCP_test' })),
  initiateTransfer: vi.fn(async (input: { reference: string }) => ({
    transferCode: 'TRF_test',
    reference: input.reference,
    status: 'pending',
    amountKobo: 0,
  })),
  fetchTransfer: vi.fn(),
  listNigerianBanks: vi.fn(async () => []),
  resolveBankAccount: vi.fn(async () => ({ accountNumber: '0123456789', accountName: 'Test User' })),
}));

// payments.ts is the heavy module; the wallet only needs its settle entry,
// which in these tests simply runs the debit callback against the fake tx,
// exactly as the real one does inside its transaction.
vi.mock('@/server/payments', () => ({
  settleOrderWithWalletPayment: vi.fn(),
}));

const db = await import('@/lib/db');
const { verifyTransaction } = await import('@/server/paystack/payments');
const { initiateTransfer } = await import('@/server/paystack/transfers');
const { settleOrderWithWalletPayment } = await import('@/server/payments');
const wallet = await import('@/server/wallet');

/* ------------------------------------------------------------- fake store -- */

const USER_ID = '11111111-1111-4111-8111-111111111111';
const WALLET_ID = '22222222-2222-4222-8222-222222222222';

interface LedgerRow {
  wallet_id: string;
  kind: string;
  amount_kobo: number;
  balance_after_kobo: number;
  provider_reference: string | null;
  reference_id: string | null;
}

interface TransferRow {
  id: string;
  wallet_id: string;
  amount_kobo: number;
  reference: string;
  status: string;
}

let balance = 0;
let ledger: LedgerRow[] = [];
let transfers: TransferRow[] = [];
let orderOwner: string | null = USER_ID;

function uniqueViolation(): Error {
  return Object.assign(new Error('duplicate key'), { code: '23505' });
}

function route(sql: string, params: readonly unknown[] = []): unknown {
  if (sql.includes('FROM wallet_accounts') && sql.includes('user_id = $1')) {
    return {
      id: WALLET_ID,
      user_id: USER_ID,
      paystack_customer_code: 'CUS_test',
      paystack_customer_id: 1,
      dva_account_number: '9631927512',
      dva_bank_name: 'Titan Paystack',
      dva_bank_slug: 'titan-paystack',
      dva_id: 1,
      dva_status: 'ASSIGNED',
      balance_kobo: balance,
      currency: 'NGN',
    };
  }
  if (sql.includes('FROM wallet_accounts') && (sql.includes('paystack_customer_code = $2') || sql.includes('dva_account_number = $3'))) {
    return {
      id: WALLET_ID,
      user_id: USER_ID,
      paystack_customer_code: 'CUS_test',
      paystack_customer_id: 1,
      dva_account_number: '9631927512',
      dva_bank_name: 'Titan Paystack',
      dva_bank_slug: 'titan-paystack',
      dva_id: 1,
      dva_status: 'ASSIGNED',
      balance_kobo: balance,
      currency: 'NGN',
    };
  }
  if (sql.includes('SELECT balance_kobo FROM wallet_accounts')) {
    return { balance_kobo: balance };
  }
  if (sql.includes('INSERT INTO wallet_transactions') && sql.includes("'ORDER_PAYMENT'")) {
    // payOrderFromWallet's direct insert: (wallet, amount, balanceAfter, orderNumber, note).
    const [walletId, amount, balanceAfter, referenceId] = params as [string, number, number, string];
    ledger.push({
      wallet_id: walletId,
      kind: 'ORDER_PAYMENT',
      amount_kobo: amount,
      balance_after_kobo: balanceAfter,
      provider_reference: null,
      reference_id: referenceId,
    });
    return { id: `ledger-${ledger.length}` };
  }
  if (sql.includes('INSERT INTO wallet_transactions')) {
    const [walletId, kind, amount, balanceAfter, providerReference, referenceId] = params as [
      string, string, number, number, string | null, string | null,
    ];
    if (providerReference !== null && ledger.some((r) => r.provider_reference === providerReference)) {
      throw uniqueViolation();
    }
    const row: LedgerRow = {
      wallet_id: walletId,
      kind,
      amount_kobo: amount,
      balance_after_kobo: balanceAfter,
      provider_reference: providerReference,
      reference_id: referenceId,
    };
    ledger.push(row);
    return { id: `ledger-${ledger.length}` };
  }
  if (sql.includes('UPDATE wallet_accounts SET balance_kobo')) {
    balance = params[1] as number;
    return [];
  }
  if (sql.includes('FROM wallet_transfers') && sql.includes('reference = $1')) {
    return transfers.find((t) => t.reference === params[0]) ?? null;
  }
  if (sql.includes('UPDATE wallet_transfers SET status')) {
    const transfer = transfers.find((t) => t.id === params[0]);
    if (transfer) transfer.status = params[1] as string;
    return [];
  }
  if (sql.includes('FROM wallet_transfers') && sql.includes('status IN')) {
    const sum = transfers
      .filter((t) => t.status === 'PENDING' || t.status === 'SUCCESS')
      .reduce((acc, t) => acc + t.amount_kobo, 0);
    return { today: sum, month: sum };
  }
  if (sql.includes('INSERT INTO wallet_transfers')) {
    transfers.push({
      id: `transfer-${transfers.length + 1}`,
      wallet_id: params[0] as string,
      amount_kobo: params[2] as number,
      reference: params[3] as string,
      status: 'PENDING',
    });
    return [];
  }
  if (sql.includes('FROM wallet_bank_accounts')) {
    return {
      id: 'bank-1',
      paystack_recipient_code: 'RCP_test',
      account_name: 'Test User',
      account_number: '0123456789',
      bank_code: '058',
    };
  }
  if (sql.includes('SELECT user_id FROM orders')) {
    return { user_id: orderOwner };
  }
  if (sql.includes('FROM wallet_transfers WHERE reference')) {
    return transfers.find((t) => t.reference === params[0]);
  }
  throw new Error(`unrouted SQL in wallet test: ${sql.slice(0, 80)}`);
}

const fakeTx = {
  query: async (sql: string, params?: readonly unknown[]) => {
    const result = route(sql, params);
    return Array.isArray(result) ? result : result === null ? [] : [result];
  },
  queryOne: async (sql: string, params?: readonly unknown[]) => route(sql, params),
  queryMaybe: async (sql: string, params?: readonly unknown[]) => route(sql, params) ?? null,
};

beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_zztest';
  balance = 0;
  ledger = [];
  transfers = [];
  orderOwner = USER_ID;
  vi.mocked(db.query).mockImplementation(fakeTx.query as never);
  vi.mocked(db.queryMaybe).mockImplementation(fakeTx.queryMaybe as never);
  vi.mocked(db.queryOne).mockImplementation(fakeTx.queryOne as never);
  vi.mocked(db.withTransaction).mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
    fn(fakeTx)) as never);
  vi.mocked(settleOrderWithWalletPayment).mockImplementation((async (input: unknown) => {
    const { orderNumber, debit } = input as {
      orderNumber: string;
      debit: (tx: unknown, order: unknown) => Promise<{ ok: boolean; message?: string; ledgerReference?: string }>;
    };
    const outcome = await debit(fakeTx, {
      id: 'order-1',
      order_number: orderNumber,
      total_kobo: 500_000,
      currency: 'NGN',
      payment_state: 'PENDING',
    });
    if (!outcome.ok) return { ok: false, reason: 'NOT_PAYABLE', message: outcome.message };
    return { ok: true, payment: { id: 'payment-1' } };
  }) as never);
});

const user = {
  id: USER_ID,
  email: 'test@example.com',
  fullName: 'Test User',
  phone: null,
} as never;

function dvaCharge(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    reference: 'DVA-REF-1',
    amount: 250_000,
    currency: 'NGN',
    status: 'success',
    channel: 'dedicated_nuban',
    customer: { customer_code: 'CUS_test' },
    authorization: { receiver_bank_account_number: '9631927512' },
    ...over,
  };
}

/* ------------------------------------------------------------------ tests -- */

describe('creditWalletCharge', () => {
  it('credits a dedicated-account transfer once, and only once', async () => {
    vi.mocked(verifyTransaction).mockResolvedValue(dvaCharge() as never);

    const first = await wallet.creditWalletCharge('DVA-REF-1');
    expect(first.ok).toBe(true);
    expect(balance).toBe(250_000);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.kind).toBe('TOPUP_DVA');

    // The same webhook delivered again (Paystack retries) must not credit twice.
    const second = await wallet.creditWalletCharge('DVA-REF-1');
    expect(second.ok).toBe(true);
    expect(balance).toBe(250_000);
    expect(ledger).toHaveLength(1);
  });

  it('does not credit an unsuccessful transaction', async () => {
    vi.mocked(verifyTransaction).mockResolvedValue(dvaCharge({ status: 'failed' }) as never);
    const outcome = await wallet.creditWalletCharge('DVA-REF-1');
    expect(outcome.ok).toBe(true);
    expect(balance).toBe(0);
    expect(ledger).toHaveLength(0);
  });

  it('refuses a non-NGN credit', async () => {
    vi.mocked(verifyTransaction).mockResolvedValue(dvaCharge({ currency: 'USD' }) as never);
    const outcome = await wallet.creditWalletCharge('DVA-REF-1');
    expect(outcome.ok).toBe(false);
    expect(balance).toBe(0);
  });
});

describe('settleTransfer', () => {
  it('a failed transfer returns the money exactly once', async () => {
    balance = 100_000;
    transfers = [{ id: 'transfer-1', wallet_id: WALLET_ID, amount_kobo: 100_000, reference: 'UKW-WD-1', status: 'PENDING' }];

    expect(await wallet.settleTransfer('UKW-WD-1', 'FAILED', 'bank refused')).toBe(true);
    expect(balance).toBe(200_000);
    expect(ledger.filter((r) => r.kind === 'WITHDRAWAL_REVERSAL')).toHaveLength(1);

    // A second delivery of the same news changes nothing.
    expect(await wallet.settleTransfer('UKW-WD-1', 'FAILED')).toBe(false);
    expect(balance).toBe(200_000);
  });

  it('a successful transfer does not touch the balance again', async () => {
    balance = 0;
    transfers = [{ id: 'transfer-1', wallet_id: WALLET_ID, amount_kobo: 100_000, reference: 'UKW-WD-2', status: 'PENDING' }];
    expect(await wallet.settleTransfer('UKW-WD-2', 'SUCCESS')).toBe(true);
    expect(balance).toBe(0);
    expect(ledger).toHaveLength(0);
  });
});

describe('payOrderFromWallet debit rules', () => {
  it('debits a covered order and records the movement against the order number', async () => {
    balance = 900_000;
    const result = await wallet.payOrderFromWallet(user, 'UK-1');
    expect(result.ok).toBe(true);
    expect(balance).toBe(400_000);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.kind).toBe('ORDER_PAYMENT');
    expect(ledger[0]?.reference_id).toBe('UK-1');
  });

  it('refuses when the balance does not cover the order, and moves nothing', async () => {
    balance = 100_000;
    const result = await wallet.payOrderFromWallet(user, 'UK-1');
    expect(result.ok).toBe(false);
    expect(balance).toBe(100_000);
    expect(ledger).toHaveLength(0);
  });

  it('refuses to pay for somebody else\'s order', async () => {
    balance = 900_000;
    orderOwner = '99999999-9999-4999-8999-999999999999';
    const result = await wallet.payOrderFromWallet(user, 'UK-1');
    expect(result.ok).toBe(false);
    expect(balance).toBe(900_000);
    expect(ledger).toHaveLength(0);
  });
});

describe('requestWithdrawal limits', () => {
  it('refuses a withdrawal past the daily limit', async () => {
    balance = 5_000_000;
    transfers = [{ id: 't0', wallet_id: WALLET_ID, amount_kobo: 19_900_000, reference: 'UKW-WD-0', status: 'SUCCESS' }];
    const result = await wallet.requestWithdrawal(user, { bankAccountId: 'bank-1', amountKobo: 1_000_000 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('today');
    expect(balance).toBe(5_000_000);
    expect(vi.mocked(initiateTransfer)).not.toHaveBeenCalled();
  });
});
