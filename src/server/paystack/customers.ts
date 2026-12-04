/**
 * Paystack customers and Dedicated Virtual Accounts (DVA).
 *
 * A wallet needs a bank account number the customer can transfer to from
 * any banking app. Paystack provisions one per customer: create the
 * customer, then assign a dedicated account with a preferred bank (Titan by
 * default — the "Paystack-Titan" number on Chowdeck-style wallets).
 *
 * Assignment is asynchronous. The create call returns the account details
 * when Paystack assigns immediately, and `dedicatedaccount.assign.success`
 * confirms it by webhook; until one of those lands, the wallet honestly
 * shows "being set up" rather than a number that might not be live.
 *
 * DVA is a Paystack product the business account must have enabled —
 * without it these calls fail with a provider error, which the wallet layer
 * surfaces as "not available yet" rather than inventing a number.
 */

import { z } from 'zod';

import { paystackCall } from './client';

const customerSchema = z.object({
  id: z.number(),
  customer_code: z.string(),
  email: z.string(),
});

export interface PaystackCustomer {
  id: number;
  customerCode: string;
  email: string;
}

export async function createCustomer(input: {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
}): Promise<PaystackCustomer> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/customer',
    body: {
      email: input.email,
      first_name: input.firstName,
      last_name: input.lastName,
      ...(input.phone ? { phone: input.phone } : {}),
    },
  });
  const parsed = customerSchema.parse(result.data);
  return { id: parsed.id, customerCode: parsed.customer_code, email: parsed.email };
}

const dedicatedAccountSchema = z.object({
  bank: z.object({ name: z.string(), id: z.number().optional(), slug: z.string().optional() }).passthrough(),
  account_name: z.string(),
  account_number: z.string(),
  assigned: z.boolean().optional(),
  currency: z.string().optional(),
  id: z.number().optional(),
  customer: z.object({ id: z.number().optional(), customer_code: z.string().optional() }).passthrough().optional(),
}).passthrough();

export interface DedicatedAccount {
  accountNumber: string;
  bankName: string;
  bankSlug: string | null;
  accountName: string;
  id: number | null;
  assigned: boolean;
}

/**
 * Ask Paystack to assign a dedicated account to a customer.
 *
 * `split_code` is not used: the whole amount belongs to the shop's balance,
 * and the wallet ledger — not a Paystack split — decides whose it is.
 */
export async function createDedicatedAccount(input: {
  customerCode: string;
  preferredBank: string;
}): Promise<DedicatedAccount> {
  const result = await paystackCall<unknown>({
    method: 'POST',
    path: '/dedicated_account',
    body: { customer: input.customerCode, preferred_bank: input.preferredBank },
  });
  const parsed = dedicatedAccountSchema.parse(result.data);
  return {
    accountNumber: parsed.account_number,
    bankName: parsed.bank.name,
    bankSlug: parsed.bank.slug ?? null,
    accountName: parsed.account_name,
    id: parsed.id ?? null,
    assigned: parsed.assigned ?? false,
  };
}

/** The account block of a `dedicatedaccount.assign.success` webhook event. */
const assignEventSchema = z.object({
  customer: z.object({
    id: z.number().optional(),
    customer_code: z.string(),
    email: z.string().optional(),
  }).passthrough(),
  dedicated_account: z.object({
    id: z.number().optional(),
    bank: z.object({ name: z.string(), slug: z.string().optional() }).passthrough(),
    account_name: z.string(),
    account_number: z.string(),
  }).passthrough(),
}).passthrough();

export interface DedicatedAccountAssignment {
  customerCode: string;
  account: DedicatedAccount;
}

export function parseDedicatedAccountAssignment(data: unknown): DedicatedAccountAssignment | null {
  const parsed = assignEventSchema.safeParse(data);
  if (!parsed.success) return null;
  const d = parsed.data.dedicated_account;
  return {
    customerCode: parsed.data.customer.customer_code,
    account: {
      accountNumber: d.account_number,
      bankName: d.bank.name,
      bankSlug: d.bank.slug ?? null,
      accountName: d.account_name,
      id: d.id ?? null,
      assigned: true,
    },
  };
}
