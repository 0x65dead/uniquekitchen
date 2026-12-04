'use server';

import { redirect } from 'next/navigation';

import { actionFailed, actionOk, type ActionState } from '@/lib/action-state';
import { nairaToKobo } from '@/lib/money';
import { requireUser } from '@/server/session';
import {
  addBankAccount,
  payOrderFromWallet,
  requestWithdrawal,
  startWalletTopUp,
} from '@/server/wallet';

/**
 * Wallet actions. Every one re-reads the session server-side — the wallet
 * belongs to the signed-in customer, and no form field can name a different
 * owner. Amounts arrive as naira text the customer typed and are converted
 * once, here; the wallet layer re-validates the kobo figure.
 */

function parseAmount(formData: FormData, field: string): number | null {
  const raw = String(formData.get(field) ?? '').replace(/[,\s₦]/g, '');
  const naira = Number(raw);
  if (!Number.isFinite(naira) || naira <= 0) return null;
  return nairaToKobo(naira);
}

export async function topUpWallet(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const amountKobo = parseAmount(formData, 'amount');
  if (amountKobo === null) return actionFailed('Enter the amount to add, in naira.');

  const result = await startWalletTopUp(user, amountKobo);
  if (!result.ok) return actionFailed(result.message);
  redirect(result.authorizationUrl);
}

export async function addWalletBank(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const bankCode = String(formData.get('bankCode') ?? '').trim();
  const bankName = String(formData.get('bankName') ?? '').trim();
  const accountNumber = String(formData.get('accountNumber') ?? '').replace(/\D/g, '');
  if (!bankCode || !bankName) return actionFailed('Choose your bank.');

  const result = await addBankAccount(user, { bankCode, bankName, accountNumber });
  if (!result.ok) return actionFailed(result.message);
  return actionOk(`Saved — ${result.account.accountName}, ${result.account.bankName}.`);
}

export async function withdrawFromWallet(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const bankAccountId = String(formData.get('bankAccountId') ?? '').trim();
  const amountKobo = parseAmount(formData, 'amount');
  if (!bankAccountId) return actionFailed('Choose the bank account to refund to.');
  if (amountKobo === null) return actionFailed('Enter the amount to withdraw, in naira.');

  const result = await requestWithdrawal(user, { bankAccountId, amountKobo });
  if (!result.ok) return actionFailed(result.message);
  return actionOk('Sent. Paystack is moving it to your bank — it usually lands within a day.');
}

export async function payOrderWithWallet(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const orderNumber = String(formData.get('orderNumber') ?? '').trim();
  if (!orderNumber) return actionFailed('We could not tell which order to pay for.');

  const result = await payOrderFromWallet(user, orderNumber);
  if (!result.ok) return actionFailed(result.message);
  redirect(`/orders/${encodeURIComponent(orderNumber)}`);
}
