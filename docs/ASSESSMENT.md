# Unique Kitchen — Phase 0 Assessment

## 1. Current stack
Greenfield. `/root/unique` contained only reference material:
- `screenshots/` — 16 mobile screenshots of a reference commerce/payment experience (checkout, payment-method sheet, payment-processing modal, order-confirmation email).
- `dlocal/` — dLocal documentation: `docs.dlocal.comllms.txt` (doc index), a PDF of the dLocal **Nigeria** page, a DOCX.

No application code, package manifest, database, migrations, routes, components, auth, tests or deployment config existed. Nothing to preserve, refactor or delete.

## 2. Verified dLocal facts (from the supplied official Nigeria documentation)
Country reference: `country=NG`, `currency=NGN`, amount decimals **2**, document name **NIN**, 11 digits, document **required**.

Cards — `payment_method_id=CARD` (`payment_method_type=CARD`), brands VI (Visa), VD (Visa Debit), MC (Mastercard), MD (Mastercard Debit), VE (Verve, 16/18/19 digits). Allowed flows **DIRECT, REDIRECT**. Min amount 51 NGN. Refunds, recurring, chargebacks supported. Docs state: to offer all card options, send `payment_method_id` as `CARD`.

Alternative payment methods for Nigeria:

| `payment_method_id` | Name | `payment_method_type` | Flows | Min amount |
|---|---|---|---|---|
| `OW` | OPay Wallet | WALLET | REDIRECT | 51 NGN |
| `OP` | OPay Recurring | WALLET | DIRECT, REDIRECT | 51 NGN |
| `GW` | Paga Wallet | WALLET | REDIRECT | 15000 NGN |
| `IO` | Bank Transfer | BANK_TRANSFER | DIRECT, REDIRECT | 51 NGN |
| `NG` | Bank Transfer (Direct Debit) | BANK_TRANSFER | REDIRECT | 200 NGN |

Bank Transfer (`IO`): Nigeria supports Static and Dynamic Virtual Accounts; expiration 1 or 7 days depending on provider; notification delay immediate; refunds supported. The provider supplies the bank, account number, beneficiary and reference — these are **never** hard-coded by us.

Create-payment request shape confirmed by the Nigeria examples: `amount`, `currency`, `country`, `payment_method_id`, `payment_method_flow`, `payer{ name, email, document, document_type, phone, address{ country, state, city, zip_code, street, number } }`, `order_id`, `description`, `notification_url`, `callback_url`.

**Still to verify before writing the payment client** (must come from official docs, not memory): the exact authentication headers and signature construction, the sandbox/production base URLs, the create-payment/status/refund endpoint paths, webhook notification verification, and payment status codes.

## 3. Architectural decisions
- **Order identity before payment.** Checkout creates the Unique Kitchen order and its `UK-DDMMYYYY-N` number first; the dLocal payment is created against that order. Every attempt — paid, failed, abandoned, expired — keeps a stable business identity.
- **Order number allocation** via an atomic daily-sequence upsert (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`), never `COUNT(*)`. Unique constraint at the database level. Numbers are never reused.
- **Payment state is server-authoritative.** The browser redirect is never proof of payment; the webhook plus a server-side status fetch decide. Webhook processing is idempotent and recorded as payment events.
- **Separate identifiers**: customer-facing `UK-DDMMYYYY-N`, internal database id, and the dLocal payment/reference id are three distinct fields.
- **REDIRECT flow** for card, OPay, Paga and bank transfer so no card data ever touches our servers.
- **Media** on Pinata (public IPFS for catalogue imagery, private for customer kitchen uploads); the relational database holds all business data and only stores CIDs/metadata.

## 4. Status
Environment verification (Node/Postgres availability) and implementation were blocked at this point by a platform outage of the tool-safety classifier, which gated all command execution and network access. See `docs/STATUS.md` for the current state of work.
