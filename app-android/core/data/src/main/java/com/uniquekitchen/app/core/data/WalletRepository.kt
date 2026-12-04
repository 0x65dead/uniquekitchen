package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.model.BankOption
import com.uniquekitchen.app.core.model.WalletBankAccount
import com.uniquekitchen.app.core.model.WalletOverview
import com.uniquekitchen.app.core.model.WalletWithdrawal
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.AddBankAccountRequest
import com.uniquekitchen.app.core.network.dto.WalletPayRequest
import com.uniquekitchen.app.core.network.dto.WalletTopUpRequest
import com.uniquekitchen.app.core.network.dto.WithdrawRequest
import com.uniquekitchen.app.core.network.dto.toModel
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The wallet. Nothing here is cached either — a balance is money, and a
 * remembered balance is a lie waiting for a customer to act on it. Every
 * read is the server's current word, and every movement is confirmed by
 * re-reading, never by assuming the request we sent did what we hoped.
 */
@Singleton
class WalletRepository @Inject constructor(private val api: UkApi) {

    suspend fun overview(): UkResult<WalletOverview> =
        ApiCall.execute { api.wallet() }.map { it.toModel() }

    /** Open a Paystack checkout top-up; returns the URL for a Custom Tab. */
    suspend fun topUp(amountKobo: Long): UkResult<String> =
        ApiCall.execute { api.walletTopUp(WalletTopUpRequest(amountKobo)) }
            .map { it.authorizationUrl }

    suspend fun banks(): UkResult<List<BankOption>> =
        ApiCall.execute { api.walletBanks() }
            .map { response -> response.banks.map { BankOption(it.name, it.code) } }

    suspend fun addBank(bankCode: String, bankName: String, accountNumber: String): UkResult<WalletBankAccount> =
        ApiCall.execute { api.walletAddBank(AddBankAccountRequest(bankCode, bankName, accountNumber)) }
            .map { it.account.toModel() }

    suspend fun withdraw(bankAccountId: String, amountKobo: Long): UkResult<WalletWithdrawal> =
        ApiCall.execute { api.walletWithdraw(WithdrawRequest(bankAccountId, amountKobo)) }
            .map { it.transfer.toModel() }

    /** Pay for an order from the balance. Success means the order is PAID. */
    suspend fun payOrder(orderNumber: String): UkResult<Unit> =
        ApiCall.execute { api.walletPay(WalletPayRequest(orderNumber)) }.map { }
}
