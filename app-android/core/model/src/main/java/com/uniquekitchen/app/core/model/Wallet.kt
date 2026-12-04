package com.uniquekitchen.app.core.model

/**
 * The customer's wallet, as the server reports it.
 *
 * [accountNumber] is a real bank account number (Paystack's dedicated
 * virtual account, Titan Bank by default) that belongs to this customer
 * alone. It is null until Paystack has assigned it — the app then shows
 * "being set up", never a number that is not live.
 *
 * [balanceKobo] is only ever what the server says. The app never adds a
 * top-up locally: money appears when the server has verified it arrived,
 * which is the same rule the order payment flow lives by.
 */
data class Wallet(
    val balanceKobo: Long,
    val currency: String,
    val configured: Boolean,
    val accountNumber: String?,
    val accountName: String?,
    val bankName: String?,
    /** NONE | PENDING | ASSIGNED */
    val dvaStatus: String,
)

data class WalletTransaction(
    val id: String,
    val kind: String,
    val amountKobo: Long,
    val balanceAfterKobo: Long,
    val referenceId: String?,
    val note: String?,
    val createdAt: String,
)

data class WalletBankAccount(
    val id: String,
    val bankCode: String,
    val bankName: String,
    val accountNumber: String,
    val accountName: String,
    val isDefault: Boolean,
)

data class WalletWithdrawal(
    val id: String,
    val amountKobo: Long,
    val status: String,
    val reference: String,
    val createdAt: String,
)

data class WalletOverview(
    val wallet: Wallet,
    val transactions: List<WalletTransaction>,
    val bankAccounts: List<WalletBankAccount>,
    val withdrawals: List<WalletWithdrawal>,
)

data class BankOption(
    val name: String,
    val code: String,
)
