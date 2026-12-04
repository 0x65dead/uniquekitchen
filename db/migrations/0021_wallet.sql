-- The customer wallet: a Paystack-powered balance, Chowdeck-style.
--
-- Every customer gets ONE wallet. Paystack provisions a dedicated virtual
-- account (DVA) for it — a real bank account number (Titan Bank by default)
-- that belongs to that customer alone. A transfer to that number from any
-- bank app arrives as a `charge.success` webhook and credits the wallet;
-- the customer can also top up by card through Paystack checkout, spend the
-- balance on orders, and withdraw ("Refund to Bank") through Paystack
-- Transfers.
--
-- The ledger is the balance. `wallet_transactions` is append-only and every
-- row carries the balance it produced, written inside the same transaction
-- that moved the money, with the wallet row locked — so the balance can be
-- rebuilt from the ledger alone and two movements can never interleave into
-- a double-spend. `balance_kobo` on the wallet row is a cache of the last
-- ledger row's `balance_after_kobo`, kept in step by the same writes.
--
-- Idempotency is a constraint, not a hope: a provider credit is keyed by the
-- Paystack transaction reference, unique across the ledger, so a webhook
-- delivered twice — or a webhook and a verify racing — credits once.

CREATE TABLE wallet_accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  -- Paystack's identifiers for this customer and their dedicated account.
  -- All nullable until provisioned: the wallet row is created lazily on
  -- first view, the Paystack customer and DVA after it, and a failure
  -- halfway leaves an honest half-provisioned row the next view retries.
  paystack_customer_code text UNIQUE,
  paystack_customer_id   bigint,
  dva_account_number     text UNIQUE,
  dva_bank_name          text,
  dva_bank_slug          text,
  dva_id                 bigint,
  -- 'NONE' until Paystack confirms assignment, then 'ASSIGNED'. The account
  -- number is only shown to the customer once Paystack has assigned it.
  dva_status    text NOT NULL DEFAULT 'NONE' CHECK (dva_status IN ('NONE', 'PENDING', 'ASSIGNED')),
  balance_kobo  bigint NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  currency      char(3) NOT NULL DEFAULT 'NGN',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wallet_transactions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id     uuid NOT NULL REFERENCES wallet_accounts(id) ON DELETE CASCADE,
  -- TOPUP_DVA       a bank transfer to the dedicated account number
  -- TOPUP_CARD      a Paystack checkout top-up
  -- ORDER_PAYMENT   spent on an order (reference_id is the order number)
  -- ORDER_REFUND    an order refund returned to the wallet
  -- WITHDRAWAL      a Refund-to-Bank transfer out (see wallet_transfers)
  -- WITHDRAWAL_REVERSAL  a failed/reversed transfer coming back
  -- ADJUSTMENT      staff correction, always with a note
  kind          text NOT NULL CHECK (kind IN (
                  'TOPUP_DVA', 'TOPUP_CARD', 'ORDER_PAYMENT', 'ORDER_REFUND',
                  'WITHDRAWAL', 'WITHDRAWAL_REVERSAL', 'ADJUSTMENT')),
  -- Signed: credits positive, debits negative. The row is the movement.
  amount_kobo   bigint NOT NULL CHECK (amount_kobo <> 0),
  balance_after_kobo bigint NOT NULL CHECK (balance_after_kobo >= 0),
  -- The Paystack reference for provider movements (transaction reference or
  -- transfer reference). Unique when present: the same provider event can
  -- never be recorded twice.
  provider_reference text UNIQUE,
  -- The order number, transfer row id, or other local reference.
  reference_id  text,
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wallet_transactions_wallet_created_idx
  ON wallet_transactions(wallet_id, created_at DESC);

-- Bank accounts the customer can withdraw to. The account name is the one
-- Paystack's resolve endpoint returned — never the customer's typing — so
-- what is shown is whose account it actually is.
CREATE TABLE wallet_bank_accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_code     text NOT NULL,
  bank_name     text NOT NULL,
  account_number text NOT NULL,
  account_name  text NOT NULL,
  -- Paystack transfer recipient for this account, created on first use.
  paystack_recipient_code text,
  is_default    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, bank_code, account_number)
);

-- One Refund-to-Bank instruction. The wallet is debited when the transfer
-- is INITIATED (the money is spoken for), and credited back by a
-- WITHDRAWAL_REVERSAL ledger row if Paystack reports the transfer failed
-- or reversed. Status moves only on Paystack's webhook or a status read we
-- make ourselves — the same rule as payments.
CREATE TABLE wallet_transfers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id     uuid NOT NULL REFERENCES wallet_accounts(id) ON DELETE CASCADE,
  bank_account_id uuid NOT NULL REFERENCES wallet_bank_accounts(id),
  amount_kobo   bigint NOT NULL CHECK (amount_kobo > 0),
  -- Our reference for the transfer, sent to Paystack and echoed back in its
  -- webhooks. Unique: one instruction, one transfer.
  reference     text NOT NULL UNIQUE,
  paystack_transfer_code text UNIQUE,
  status        text NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'REVERSED')),
  failure_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wallet_transfers_wallet_created_idx
  ON wallet_transfers(wallet_id, created_at DESC);
