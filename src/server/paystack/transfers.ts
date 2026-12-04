/**
 * Paystack Transfers — the Refund-to-Bank rail.
 *
 * Moving wallet money back to a customer's own bank account is a Paystack
 * transfer, and Paystack's shape for it is fixed: a transfer needs a
 * *recipient* first (created from a resolved bank account), then the
 * transfer itself, keyed by a reference we choose. The outcome arrives by
 * webhook (`transfer.success` / `transfer.failed` / `transfer.reversed`)
 * and can also be read back with the verify/fetch endpoint — the wallet
 * layer believes only those two, never the customer's return to the app.
 *
 * The bank list and account resolve are also Paystack's: the account name
 * we store is the one resolve returns, so a customer can see whose account
 * a number actually is before any money moves.
 *
 * Transfers is a Paystack product the business account must have enabled,
 * and Paystack requires the transfer balance to be funded. Both are
 * operator concerns; this module fails honestly when Paystack refuses.
 */

import { z } from 'zod';

import { paystackCall } from './client';

const bankSchema = z.object({ name: z.string(), code: z.string(), slug: z.string().optional() }).passthrough();

export interface NigerianBank {
  name: string;
  code: string;
}

export async function listNigerianBanks(): Promise<NigerianBank[]> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: '/bank?country=nigeria&perPage=100',
  });
  const parsed = z.array(bankSchema).parse(result.data);
  return parsed.map((b) => ({ name: b.name, code: b.code }));
}

const resolveSchema = z.object({
  account_number: z.string(),
  account_name: z.string(),
  bank_id: z.number().optional(),
}).passthrough();

export interface ResolvedAccount {
  accountNumber: string;
  accountName: string;
}

export async function resolveBankAccount(input: {
  accountNumber: string;
  bankCode: string;
}): Promise<ResolvedAccount> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: `/bank/resolve?account_number=${encodeURIComponent(input.accountNumber)}&bank_code=${encodeURIComponent(input.bankCode)}`,
  });
  const parsed = resolveSchema.parse(result.data);
  return { accountNumber: parsed.account_number, accountName: parsed.account_name };
}

const recipientSchema = z.object({ recipient_code: z.string() }).passthrough();

export async function createTransferRecipient(input: {
  accountName: string;
  accountNumber: string;
  bankCode: string;
}): Promise<{ recipientCode: string }> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/transferrecipient',
    body: {
      type: 'nuban',
      name: input.accountName,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: 'NGN',
    },
  });
  const parsed = recipientSchema.parse(result.data);
  return { recipientCode: parsed.recipient_code };
}

const transferSchema = z.object({
  transfer_code: z.string(),
  reference: z.string(),
  status: z.string(),
  amount: z.number(),
}).passthrough();

export interface PaystackTransfer {
  transferCode: string;
  reference: string;
  status: string;
  amountKobo: number;
}

export async function initiateTransfer(input: {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason: string;
}): Promise<PaystackTransfer> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/transfer',
    body: {
      source: 'balance',
      amount: input.amountKobo,
      recipient: input.recipientCode,
      reference: input.reference,
      reason: input.reason,
    },
  });
  const parsed = transferSchema.parse(result.data);
  return {
    transferCode: parsed.transfer_code,
    reference: parsed.reference,
    status: parsed.status,
    amountKobo: parsed.amount,
  };
}

export async function fetchTransfer(transferCode: string): Promise<PaystackTransfer> {
  const result = await paystackCall<unknown>({
    method: 'GET',
    path: `/transfer/${encodeURIComponent(transferCode)}`,
  });
  const parsed = transferSchema.parse(result.data);
  return {
    transferCode: parsed.transfer_code,
    reference: parsed.reference,
    status: parsed.status,
    amountKobo: parsed.amount,
  };
}

/** Map a Paystack transfer status onto the wallet's four states. */
export function classifyTransferStatus(status: string): 'PENDING' | 'SUCCESS' | 'FAILED' | 'REVERSED' {
  switch (status.toLowerCase()) {
    case 'success':
      return 'SUCCESS';
    case 'failed':
    case 'abandoned':
      return 'FAILED';
    case 'reversed':
      return 'REVERSED';
    default:
      return 'PENDING';
  }
}
