/**
 * The customer wallet — a Paystack-powered balance.
 *
 * Chowdeck's shape, our rules:
 *
 *  - Every signed-in customer has one wallet and one dedicated virtual
 *    account number (Paystack DVA, Titan Bank by default). A transfer to
 *    that number from any bank app credits the wallet. Provisioning is
 *    lazy — first wallet view — because most accounts are created before
 *    the customer ever looks at a wallet, and a Paystack customer per
 *    signup would be waste we pay for in API calls.
 *
 *  - Money is recognised exactly the way order payments are: never from
 *    the customer's return, only from a signature-verified webhook whose
 *    transaction we re-read through Paystack's verify endpoint, or a
 *    verify call we make ourselves. Crediting is idempotent by Paystack
 *    reference — a unique constraint on the ledger — so a webhook
 *    delivered twice, or a webhook racing a reconcile, credits once.
 *
 *  - The ledger is the balance. Every movement is a signed row written in
 *    the same transaction as the balance update, with the wallet row
 *    locked, so two movements cannot interleave into a double-spend.
 *
 *  - Spending on an order goes through `settleOrderWithWalletPayment` in
 *    payments.ts: the debit callback runs inside the payment transaction,
 *    so balance-down and order-PAID commit together or not at all.
 *
 *  - Refund to Bank is a Paystack transfer. The wallet is debited when the
 *    transfer is initiated (the money is spoken for) and credited back by
 *    a reversal row if Paystack reports it failed or reversed. Status
 *    moves only on Paystack's webhook or our own status read.
 */

import { randomUUID } from 'node:crypto';

import { appConfig, paystackConfig, walletConfig } from '@/lib/config';
import { isPgError, PG_ERROR, query, queryMaybe, queryOne, withTransaction, type Tx } from '@/lib/db';
import { koboFromDb } from '@/lib/money';

import {
  PaystackApiError,
  PaystackNotConfiguredError,
  PaystackTransportError,
} from './paystack/client';
import {
  createCustomer,
  createDedicatedAccount,
  parseDedicatedAccountAssignment,
  type DedicatedAccount,
} from './paystack/customers';
import { initializeTransaction, verifyTransaction, type PaystackTransaction } from './paystack/payments';
import {
  classifyTransferStatus,
  createTransferRecipient,
  fetchTransfer,
  initiateTransfer,
  listNigerianBanks,
  resolveBankAccount,
  type NigerianBank,
} from './paystack/transfers';
import { settleOrderWithWalletPayment, type WalletSettleResult } from './payments';
import type { SessionUser } from './session';

/* ------------------------------------------------------------------ types -- */

export interface WalletView {
  configured: boolean;
  balanceKobo: number;
  currency: string;
  /** The customer's own account number, once Paystack has assigned it. */
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
  /** NONE = not started, PENDING = asked, waiting on Paystack, ASSIGNED = live. */
  dvaStatus: 'NONE' | 'PENDING' | 'ASSIGNED';
}

export interface WalletTransactionView {
  id: string;
  kind: string;
  amountKobo: number;
  balanceAfterKobo: number;
  referenceId: string | null;
  note: string | null;
  createdAt: Date;
}

export interface WalletBankAccountView {
  id: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  isDefault: boolean;
}

export interface WalletTransferView {
  id: string;
  amountKobo: number;
  status: string;
  reference: string;
  createdAt: Date;
}

interface WalletRow {
  id: string;
  user_id: string;
  paystack_customer_code: string | null;
  paystack_customer_id: number | null;
  dva_account_number: string | null;
  dva_bank_name: string | null;
  dva_bank_slug: string | null;
  dva_id: number | null;
  dva_status: 'NONE' | 'PENDING' | 'ASSIGNED';
  balance_kobo: string | number;
  currency: string;
}

const WALLET_COLUMNS = `
  id, user_id, paystack_customer_code, paystack_customer_id,
  dva_account_number, dva_bank_name, dva_bank_slug, dva_id, dva_status,
  balance_kobo, currency
`;

type WalletOutcome =
  | { ok: true; note: string }
  | { ok: false; status: 400 | 404 | 503; note: string };

/* ------------------------------------------------------------ provisioning -- */

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? 'Customer',
    lastName: parts.slice(1).join(' ') || 'Customer',
  };
}

async function walletRowFor(userId: string, tx?: Tx): Promise<WalletRow> {
  const exec = tx ?? { queryOne, queryMaybe, query };
  const existing = await exec.queryMaybe<WalletRow>(
    `SELECT ${WALLET_COLUMNS} FROM wallet_accounts WHERE user_id = $1`,
    [userId],
  );
  if (existing) return existing;
  try {
    return await exec.queryOne<WalletRow>(
      `INSERT INTO wallet_accounts (user_id) VALUES ($1) RETURNING ${WALLET_COLUMNS}`,
      [userId],
    );
  } catch (error) {
    // Two first-views racing: the unique constraint picks the winner and
    // the loser simply re-reads it.
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) {
      return exec.queryOne<WalletRow>(
        `SELECT ${WALLET_COLUMNS} FROM wallet_accounts WHERE user_id = $1`,
        [userId],
      );
    }
    throw error;
  }
}

/**
 * The wallet for this customer, provisioning what is missing.
 *
 * Provisioning is best-effort per step and honest about where it stopped:
 * no Paystack key → `configured: false` and no fake account number; a
 * customer created but DVA refused (the product is not enabled on the
 * business account) → the wallet exists, the number does not, and the next
 * view retries the step that failed.
 */
export async function getWallet(user: SessionUser): Promise<WalletView> {
  const config = paystackConfig();
  let row = await walletRowFor(user.id);

  if (config.configured && row.paystack_customer_code === null) {
    try {
      const name = splitName(user.fullName);
      const customer = await createCustomer({
        email: user.email,
        firstName: name.firstName,
        lastName: name.lastName,
        phone: user.phone ?? null,
      });
      row = await queryOne<WalletRow>(
        `UPDATE wallet_accounts
            SET paystack_customer_code = $2, paystack_customer_id = $3, updated_at = now()
          WHERE id = $1 RETURNING ${WALLET_COLUMNS}`,
        [row.id, customer.customerCode, customer.id],
      );
    } catch (error) {
      if (!(error instanceof PaystackNotConfiguredError)) {
        console.error('[wallet] Paystack customer creation failed:', error);
      }
    }
  }

  if (config.configured && row.paystack_customer_code !== null && row.dva_status !== 'ASSIGNED') {
    try {
      const account = await createDedicatedAccount({
        customerCode: row.paystack_customer_code,
        preferredBank: walletConfig().dvaPreferredBank,
      });
      row = await applyDvaAssignment(row.id, account);
    } catch (error) {
      if (!(error instanceof PaystackNotConfiguredError)) {
        console.error('[wallet] dedicated account assignment failed:', error);
      }
      if (row.dva_status === 'NONE') {
        row = await queryOne<WalletRow>(
          `UPDATE wallet_accounts SET dva_status = 'PENDING', updated_at = now()
            WHERE id = $1 RETURNING ${WALLET_COLUMNS}`,
          [row.id],
        );
      }
    }
  }

  return toView(row, config.configured);
}

async function applyDvaAssignment(walletId: string, account: DedicatedAccount): Promise<WalletRow> {
  return queryOne<WalletRow>(
    `UPDATE wallet_accounts
        SET dva_account_number = $2, dva_bank_name = $3, dva_bank_slug = $4,
            dva_id = $5, dva_status = $6, updated_at = now()
      WHERE id = $1 RETURNING ${WALLET_COLUMNS}`,
    [
      walletId,
      account.accountNumber,
      account.bankName,
      account.bankSlug,
      account.id,
      account.assigned ? 'ASSIGNED' : 'PENDING',
    ],
  );
}

function toView(row: WalletRow, configured: boolean): WalletView {
  return {
    configured,
    balanceKobo: koboFromDb(row.balance_kobo),
    currency: row.currency,
    accountNumber: row.dva_status === 'ASSIGNED' ? row.dva_account_number : null,
    accountName: row.dva_status === 'ASSIGNED' ? 'Unique Kitchen Wallet' : null,
    bankName: row.dva_status === 'ASSIGNED' ? row.dva_bank_name : null,
    dvaStatus: row.dva_status,
  };
}

/* ------------------------------------------------------------------ ledger -- */

/**
 * One ledger movement, inside the caller's transaction, against the locked
 * wallet row. Returns false when the movement was already recorded (a
 * provider reference seen before) — the caller treats that as success,
 * because the money is already where the event says it should be.
 */
async function recordMovement(
  tx: Tx,
  input: {
    walletId: string;
    kind: string;
    amountKobo: number;
    providerReference?: string | null;
    referenceId?: string | null;
    note?: string | null;
  },
): Promise<boolean> {
  const wallet = await tx.queryOne<{ balance_kobo: string | number }>(
    `SELECT balance_kobo FROM wallet_accounts WHERE id = $1 FOR UPDATE`,
    [input.walletId],
  );
  const balanceAfter = koboFromDb(wallet.balance_kobo) + input.amountKobo;
  if (balanceAfter < 0) {
    throw new Error(`Wallet movement would overdraw wallet ${input.walletId}.`);
  }
  try {
    await tx.query(
      `INSERT INTO wallet_transactions
         (wallet_id, kind, amount_kobo, balance_after_kobo, provider_reference, reference_id, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.walletId,
        input.kind,
        input.amountKobo,
        balanceAfter,
        input.providerReference ?? null,
        input.referenceId ?? null,
        input.note ?? null,
      ],
    );
  } catch (error) {
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) return false;
    throw error;
  }
  await tx.query(
    `UPDATE wallet_accounts SET balance_kobo = $2, updated_at = now() WHERE id = $1`,
    [input.walletId, balanceAfter],
  );
  return true;
}

export async function listWalletTransactions(
  userId: string,
  limit = 50,
): Promise<WalletTransactionView[]> {
  const rows = await query<{
    id: string;
    kind: string;
    amount_kobo: string | number;
    balance_after_kobo: string | number;
    reference_id: string | null;
    note: string | null;
    created_at: Date;
  }>(
    `SELECT t.id, t.kind, t.amount_kobo, t.balance_after_kobo, t.reference_id, t.note, t.created_at
       FROM wallet_transactions t
       JOIN wallet_accounts w ON w.id = t.wallet_id
      WHERE w.user_id = $1
      ORDER BY t.created_at DESC
      LIMIT $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    amountKobo: koboFromDb(r.amount_kobo),
    balanceAfterKobo: koboFromDb(r.balance_after_kobo),
    referenceId: r.reference_id,
    note: r.note,
    createdAt: r.created_at,
  }));
}

/* ----------------------------------------------------------------- top-ups -- */

/**
 * Start a card/transfer top-up through Paystack checkout.
 *
 * The dedicated account number is the primary way in; this is the in-app
 * alternative for a customer who would rather pay by card right now. The
 * reference and metadata are what the webhook handler will match on —
 * crediting still happens only after verify, in `creditWalletCharge`.
 */
export async function startWalletTopUp(
  user: SessionUser,
  amountKobo: number,
): Promise<{ ok: true; authorizationUrl: string; reference: string } | { ok: false; message: string }> {
  if (!paystackConfig().configured) {
    return { ok: false, message: 'Online payment is not configured on this server yet.' };
  }
  if (!Number.isInteger(amountKobo) || amountKobo < 10_000 || amountKobo > 100_000_000) {
    return { ok: false, message: 'Top up between ₦100 and ₦1,000,000 at a time.' };
  }
  await walletRowFor(user.id);
  const reference = `WALLET-${randomUUID()}`;
  try {
    const initialized = await initializeTransaction({
      email: user.email,
      amountKobo,
      reference,
      callbackUrl: `${appConfig().url}/account/wallet`,
      metadata: { purpose: 'wallet_topup', user_id: user.id },
    });
    return { ok: true, authorizationUrl: initialized.authorizationUrl, reference };
  } catch (error) {
    if (error instanceof PaystackNotConfiguredError) {
      return { ok: false, message: 'Online payment is not configured on this server yet.' };
    }
    console.error('[wallet] top-up initialize failed:', error);
    return { ok: false, message: 'We could not open the payment page. Nothing has been charged.' };
  }
}

/** Narrow the passthrough parts of a verified transaction the wallet reads. */
function transactionFacts(transaction: PaystackTransaction): {
  customerCode: string | null;
  userId: string | null;
  receiverAccountNumber: string | null;
} {
  const raw = transaction as unknown as {
    customer?: { customer_code?: unknown } | null;
    metadata?: { user_id?: unknown } | null;
    authorization?: { receiver_bank_account_number?: unknown } | null;
  };
  return {
    customerCode: typeof raw.customer?.customer_code === 'string' ? raw.customer.customer_code : null,
    userId: typeof raw.metadata?.user_id === 'string' ? raw.metadata.user_id : null,
    receiverAccountNumber:
      typeof raw.authorization?.receiver_bank_account_number === 'string'
        ? raw.authorization.receiver_bank_account_number
        : null,
  };
}

/**
 * Credit a wallet from one verified Paystack charge.
 *
 * Called for checkout top-ups and dedicated-account transfers alike. The
 * transaction is re-read through verify — the webhook body is never the
 * evidence — and the wallet is found from Paystack's own facts: the
 * metadata user for a top-up we initialized, the customer code or the
 * receiving account number for a DVA transfer. Idempotent by reference.
 */
export async function creditWalletCharge(reference: string): Promise<WalletOutcome> {
  let transaction: PaystackTransaction;
  try {
    transaction = await verifyTransaction(reference);
  } catch (error) {
    if (error instanceof PaystackApiError && error.status === 404) {
      return { ok: false, status: 404, note: `No Paystack transaction for reference ${reference}.` };
    }
    throw error;
  }

  if (transaction.status !== 'success') {
    return { ok: true, note: `Transaction ${reference} is ${transaction.status}; no credit.` };
  }
  if (transaction.currency !== 'NGN') {
    return { ok: false, status: 400, note: `Wallet credit refused: currency ${transaction.currency}.` };
  }

  const facts = transactionFacts(transaction);
  const wallet = await queryMaybe<WalletRow>(
    `SELECT ${WALLET_COLUMNS} FROM wallet_accounts
      WHERE ($1::text IS NOT NULL AND user_id = $1::uuid)
         OR ($2::text IS NOT NULL AND paystack_customer_code = $2)
         OR ($3::text IS NOT NULL AND dva_account_number = $3)
      LIMIT 1`,
    [facts.userId, facts.customerCode, facts.receiverAccountNumber],
  );
  if (!wallet) {
    return { ok: false, status: 404, note: `No wallet matches transaction ${reference}.` };
  }

  const isDva = transaction.channel === 'dedicated_nuban';
  const credited = await withTransaction((tx) =>
    recordMovement(tx, {
      walletId: wallet.id,
      kind: isDva ? 'TOPUP_DVA' : 'TOPUP_CARD',
      amountKobo: transaction.amount,
      providerReference: reference,
      note: isDva ? 'Transfer to your dedicated account number' : 'Card top-up',
    }),
  );
  return {
    ok: true,
    note: credited
      ? `Credited ${transaction.amount} kobo to wallet ${wallet.id} from ${reference}.`
      : `Transaction ${reference} was already credited; duplicate ignored.`,
  };
}

/* --------------------------------------------------------- order spending -- */

/**
 * Pay for an order from the wallet balance.
 *
 * Ownership is checked inside the payment transaction: the order must
 * belong to this customer, so a wallet can only ever settle its owner's
 * orders. The debit itself is the callback `settleOrderWithWalletPayment`
 * runs under the order lock — insufficient balance aborts the whole
 * settlement and the order is untouched.
 */
export async function payOrderFromWallet(
  user: SessionUser,
  orderNumber: string,
): Promise<WalletSettleResult> {
  const wallet = await walletRowFor(user.id);
  return settleOrderWithWalletPayment({
    orderNumber,
    debit: async (tx, order) => {
      const owner = await tx.queryMaybe<{ user_id: string | null }>(
        `SELECT user_id FROM orders WHERE id = $1`,
        [order.id],
      );
      if (owner?.user_id !== user.id) {
        return { ok: false, message: 'This order does not belong to your account.' };
      }
      const locked = await tx.queryOne<{ balance_kobo: string | number }>(
        `SELECT balance_kobo FROM wallet_accounts WHERE id = $1 FOR UPDATE`,
        [wallet.id],
      );
      const total = koboFromDb(order.total_kobo);
      if (koboFromDb(locked.balance_kobo) < total) {
        return {
          ok: false,
          message: 'Your wallet balance does not cover this order. Top up, or pay by card instead.',
        };
      }
      const ledger = await tx.queryOne<{ id: string }>(
        `INSERT INTO wallet_transactions
           (wallet_id, kind, amount_kobo, balance_after_kobo, reference_id, note)
         VALUES ($1, 'ORDER_PAYMENT', $2, $3, $4, $5) RETURNING id`,
        [wallet.id, -total, koboFromDb(locked.balance_kobo) - total, order.order_number, `Order ${order.order_number}`],
      );
      await tx.query(
        `UPDATE wallet_accounts SET balance_kobo = $2, updated_at = now() WHERE id = $1`,
        [wallet.id, koboFromDb(locked.balance_kobo) - total],
      );
      return { ok: true, ledgerReference: ledger.id };
    },
  });
}

/* -------------------------------------------------------------- bank rails -- */

export async function listBanks(): Promise<NigerianBank[]> {
  return listNigerianBanks();
}

export async function listBankAccounts(userId: string): Promise<WalletBankAccountView[]> {
  const rows = await query<{
    id: string;
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    is_default: boolean;
  }>(
    `SELECT id, bank_code, bank_name, account_number, account_name, is_default
       FROM wallet_bank_accounts WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    bankCode: r.bank_code,
    bankName: r.bank_name,
    accountNumber: r.account_number,
    accountName: r.account_name,
    isDefault: r.is_default,
  }));
}

/**
 * Add a withdrawal bank account. The name stored is Paystack's resolve
 * answer, never the customer's typing — the screen shows whose account the
 * number actually belongs to before a naira moves.
 */
export async function addBankAccount(
  user: SessionUser,
  input: { bankCode: string; bankName: string; accountNumber: string },
): Promise<{ ok: true; account: WalletBankAccountView } | { ok: false; message: string }> {
  if (!/^\d{10}$/.test(input.accountNumber)) {
    return { ok: false, message: 'Enter the 10-digit account number.' };
  }
  let resolved;
  try {
    resolved = await resolveBankAccount({ accountNumber: input.accountNumber, bankCode: input.bankCode });
  } catch (error) {
    if (error instanceof PaystackNotConfiguredError) {
      return { ok: false, message: 'Withdrawals are not configured on this server yet.' };
    }
    if (error instanceof PaystackApiError) {
      return { ok: false, message: 'Paystack could not find that account. Check the bank and number.' };
    }
    throw error;
  }
  const row = await queryOne<{
    id: string;
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    is_default: boolean;
  }>(
    `INSERT INTO wallet_bank_accounts (user_id, bank_code, bank_name, account_number, account_name, is_default)
     VALUES ($1, $2, $3, $4, $5, NOT EXISTS (SELECT 1 FROM wallet_bank_accounts WHERE user_id = $1))
     ON CONFLICT (user_id, bank_code, account_number) DO UPDATE SET account_name = EXCLUDED.account_name
     RETURNING id, bank_code, bank_name, account_number, account_name, is_default`,
    [user.id, input.bankCode, input.bankName, input.accountNumber, resolved.accountName],
  );
  return {
    ok: true,
    account: {
      id: row.id,
      bankCode: row.bank_code,
      bankName: row.bank_name,
      accountNumber: row.account_number,
      accountName: row.account_name,
      isDefault: row.is_default,
    },
  };
}

/* -------------------------------------------------------------- withdrawals -- */

interface TransferRow {
  id: string;
  wallet_id: string;
  amount_kobo: string | number;
  reference: string;
  paystack_transfer_code: string | null;
  status: string;
}

export async function listWithdrawals(userId: string, limit = 20): Promise<WalletTransferView[]> {
  const rows = await query<{ id: string; amount_kobo: string | number; status: string; reference: string; created_at: Date }>(
    `SELECT t.id, t.amount_kobo, t.status, t.reference, t.created_at
       FROM wallet_transfers t JOIN wallet_accounts w ON w.id = t.wallet_id
      WHERE w.user_id = $1 ORDER BY t.created_at DESC LIMIT $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    amountKobo: koboFromDb(r.amount_kobo),
    status: r.status,
    reference: r.reference,
    createdAt: r.created_at,
  }));
}

/**
 * Refund to Bank: move wallet balance to the customer's own bank account.
 *
 * Order of operations is the safety story:
 *  1. Limits and balance are checked and the wallet is DEBITED inside one
 *     transaction, with the transfer row created PENDING. From here the
 *     money is spoken for; a crash cannot leave it spendable twice.
 *  2. The Paystack transfer is initiated outside the transaction. A clean
 *     refusal reverses the debit immediately; a lost answer leaves the row
 *     PENDING for the webhook / reconciler to settle — never re-sent,
 *     because the reference makes a second initiation a duplicate Paystack
 *     rejects, and the first may still land.
 */
export async function requestWithdrawal(
  user: SessionUser,
  input: { bankAccountId: string; amountKobo: number },
): Promise<{ ok: true; transfer: WalletTransferView } | { ok: false; message: string }> {
  if (!paystackConfig().configured) {
    return { ok: false, message: 'Withdrawals are not configured on this server yet.' };
  }
  const limits = walletConfig();
  if (!Number.isInteger(input.amountKobo) || input.amountKobo < limits.withdrawMinKobo) {
    return { ok: false, message: `The smallest withdrawal is ₦${(limits.withdrawMinKobo / 100).toLocaleString('en-NG')}.` };
  }

  const wallet = await walletRowFor(user.id);
  const bank = await queryMaybe<{ id: string; paystack_recipient_code: string | null; account_name: string; account_number: string; bank_code: string }>(
    `SELECT id, paystack_recipient_code, account_name, account_number, bank_code
       FROM wallet_bank_accounts WHERE id = $1 AND user_id = $2`,
    [input.bankAccountId, user.id],
  );
  if (!bank) return { ok: false, message: 'Choose one of your saved bank accounts.' };

  const reference = `UKW-WD-${randomUUID()}`;

  const prepared = await withTransaction(async (tx): Promise<{ ok: true } | { ok: false; message: string }> => {
    const usage = await tx.queryOne<{ today: string | number; month: string | number }>(
      `SELECT
         COALESCE(SUM(amount_kobo) FILTER (WHERE created_at >= date_trunc('day', now())), 0) AS today,
         COALESCE(SUM(amount_kobo) FILTER (WHERE created_at >= date_trunc('month', now())), 0) AS month
       FROM wallet_transfers
       WHERE wallet_id = $1 AND status IN ('PENDING', 'SUCCESS')`,
      [wallet.id],
    );
    if (koboFromDb(usage.today) + input.amountKobo > limits.withdrawDailyLimitKobo) {
      return { ok: false, message: 'That would pass today\'s withdrawal limit. Try a smaller amount, or wait until tomorrow.' };
    }
    if (koboFromDb(usage.month) + input.amountKobo > limits.withdrawMonthlyLimitKobo) {
      return { ok: false, message: 'That would pass this month\'s withdrawal limit. Try a smaller amount, or wait until next month.' };
    }
    const debited = await recordMovement(tx, {
      walletId: wallet.id,
      kind: 'WITHDRAWAL',
      amountKobo: -input.amountKobo,
      providerReference: reference,
      referenceId: reference,
      note: `Refund to ${bank.account_name} (${bank.account_number})`,
    }).catch((error: unknown) => {
      if (error instanceof Error && error.message.includes('overdraw')) return 'INSUFFICIENT' as const;
      throw error;
    });
    if (debited === 'INSUFFICIENT') {
      return { ok: false, message: 'Your wallet balance does not cover that withdrawal.' };
    }
    await tx.query(
      `INSERT INTO wallet_transfers (wallet_id, bank_account_id, amount_kobo, reference)
       VALUES ($1, $2, $3, $4)`,
      [wallet.id, bank.id, input.amountKobo, reference],
    );
    return { ok: true };
  });
  if (!prepared.ok) return prepared;

  // The recipient is created once per bank account and reused.
  let recipientCode = bank.paystack_recipient_code;
  try {
    if (recipientCode === null) {
      const recipient = await createTransferRecipient({
        accountName: bank.account_name,
        accountNumber: bank.account_number,
        bankCode: bank.bank_code,
      });
      recipientCode = recipient.recipientCode;
      await query(
        `UPDATE wallet_bank_accounts SET paystack_recipient_code = $2 WHERE id = $1`,
        [bank.id, recipientCode],
      );
    }
    const transfer = await initiateTransfer({
      amountKobo: input.amountKobo,
      recipientCode,
      reference,
      reason: 'Unique Kitchen wallet refund to bank',
    });
    await query(
      `UPDATE wallet_transfers SET paystack_transfer_code = $2, updated_at = now() WHERE reference = $1`,
      [reference, transfer.transferCode],
    );
  } catch (error) {
    if (error instanceof PaystackApiError) {
      // A clean refusal: Paystack never took the instruction, so the debit
      // is reversed and the customer keeps their balance.
      await settleTransfer(reference, 'FAILED', error.message);
      return { ok: false, message: 'Paystack refused the transfer. Your balance has been restored.' };
    }
    // Transport/not-configured: the instruction may or may not have
    // landed. The row stays PENDING; the webhook or the reconciler settles
    // it. The customer is told the truth, not a success we cannot prove.
    console.error('[wallet] transfer initiation outcome unknown:', error);
    return {
      ok: false,
      message: 'We could not confirm the transfer with Paystack. Your withdrawal is recorded and will settle or be returned automatically — do not send it again.',
    };
  }

  const row = await queryOne<{ id: string; amount_kobo: string | number; status: string; reference: string; created_at: Date }>(
    `SELECT id, amount_kobo, status, reference, created_at FROM wallet_transfers WHERE reference = $1`,
    [reference],
  );
  return {
    ok: true,
    transfer: {
      id: row.id,
      amountKobo: koboFromDb(row.amount_kobo),
      status: row.status,
      reference: row.reference,
      createdAt: row.created_at,
    },
  };
}

/**
 * Move one transfer to its provider-reported state, reversing the wallet
 * debit when the money did not (or no longer does) leave. Idempotent: a
 * transfer already in a terminal state is left exactly as it is.
 */
export async function settleTransfer(
  reference: string,
  nextStatus: 'SUCCESS' | 'FAILED' | 'REVERSED',
  failureReason?: string | null,
): Promise<boolean> {
  return withTransaction(async (tx) => {
    const transfer = await tx.queryMaybe<TransferRow>(
      `SELECT id, wallet_id, amount_kobo, reference, paystack_transfer_code, status
         FROM wallet_transfers WHERE reference = $1 FOR UPDATE`,
      [reference],
    );
    if (!transfer) return false;
    if (transfer.status !== 'PENDING') return false;

    await tx.query(
      `UPDATE wallet_transfers SET status = $2, failure_reason = $3, updated_at = now() WHERE id = $1`,
      [transfer.id, nextStatus, failureReason ?? null],
    );

    if (nextStatus === 'FAILED' || nextStatus === 'REVERSED') {
      await recordMovement(tx, {
        walletId: transfer.wallet_id,
        kind: 'WITHDRAWAL_REVERSAL',
        amountKobo: koboFromDb(transfer.amount_kobo),
        providerReference: `${reference}:reversal`,
        referenceId: reference,
        note: nextStatus === 'FAILED' ? 'Withdrawal failed — returned to your wallet' : 'Withdrawal reversed — returned to your wallet',
      });
    }
    return true;
  });
}

/** Re-read PENDING transfers from Paystack and settle what it reports. */
export async function reconcileWalletTransfers(): Promise<{ settled: number }> {
  const pending = await query<TransferRow>(
    `SELECT id, wallet_id, amount_kobo, reference, paystack_transfer_code, status
       FROM wallet_transfers WHERE status = 'PENDING' AND paystack_transfer_code IS NOT NULL
       ORDER BY created_at ASC LIMIT 50`,
  );
  let settled = 0;
  for (const transfer of pending) {
    try {
      const fresh = await fetchTransfer(transfer.paystack_transfer_code as string);
      const status = classifyTransferStatus(fresh.status);
      if (status !== 'PENDING' && (await settleTransfer(transfer.reference, status))) settled += 1;
    } catch (error) {
      console.error('[wallet] transfer reconcile failed for', transfer.reference, error);
    }
  }
  return { settled };
}

/* --------------------------------------------------------- webhook events -- */

/**
 * Wallet webhook events, dispatched from payments.ts `handleNotification`
 * AFTER the signature has been verified there. Everything acted on here is
 * either the assignment Paystack reports or a transfer state we re-check
 * against our own rows — amounts and references come from our tables, not
 * from the event body.
 */
export async function handleWalletNotification(event: string, data: unknown): Promise<WalletOutcome> {
  if (event === 'dedicatedaccount.assign.success') {
    const assignment = parseDedicatedAccountAssignment(data);
    if (!assignment) return { ok: false, status: 400, note: 'Unrecognised assignment event.' };
    const wallet = await queryMaybe<WalletRow>(
      `SELECT ${WALLET_COLUMNS} FROM wallet_accounts WHERE paystack_customer_code = $1`,
      [assignment.customerCode],
    );
    if (!wallet) return { ok: false, status: 404, note: 'No wallet for that Paystack customer.' };
    await applyDvaAssignment(wallet.id, assignment.account);
    return { ok: true, note: `Dedicated account assigned for wallet ${wallet.id}.` };
  }

  if (event.startsWith('transfer.')) {
    const body = (data ?? {}) as { reference?: unknown };
    const reference = typeof body.reference === 'string' ? body.reference : null;
    if (reference === null) return { ok: false, status: 400, note: 'Transfer event without a reference.' };
    const status = classifyTransferStatus(event.slice('transfer.'.length));
    if (status === 'PENDING') return { ok: true, note: `Transfer event ${event} noted.` };
    const moved = await settleTransfer(reference, status);
    return {
      ok: true,
      note: moved ? `Transfer ${reference} settled as ${status}.` : `Transfer ${reference} already settled.`,
    };
  }

  return { ok: true, note: `Ignored wallet event ${event}.` };
}
