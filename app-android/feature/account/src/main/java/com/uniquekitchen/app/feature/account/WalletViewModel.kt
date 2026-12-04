package com.uniquekitchen.app.feature.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.WalletRepository
import com.uniquekitchen.app.core.model.BankOption
import com.uniquekitchen.app.core.model.WalletOverview
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface WalletUiState {
    data object Loading : WalletUiState
    data class Ready(val overview: WalletOverview) : WalletUiState
    data class Failed(val message: String) : WalletUiState
}

/**
 * The wallet screen's state.
 *
 * The balance shown is always a fresh server read — on load, after every
 * action, and when the app returns from a top-up. A top-up is never added
 * locally: the customer comes back from Paystack's page, the wallet is
 * re-read, and whatever the server has verified is what appears. Money
 * that has not been verified has not arrived, whatever the browser did.
 */
@HiltViewModel
class WalletViewModel @Inject constructor(
    private val wallet: WalletRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow<WalletUiState>(WalletUiState.Loading)
    val state: StateFlow<WalletUiState> = uiState.asStateFlow()

    private val bankList = MutableStateFlow<List<BankOption>>(emptyList())
    val banks: StateFlow<List<BankOption>> = bankList.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    /** The Paystack URL to hand to a Custom Tab. Consumed once, by the screen. */
    private val handoff = MutableStateFlow<String?>(null)
    val topUpUrl: StateFlow<String?> = handoff.asStateFlow()

    private val busy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = busy.asStateFlow()

    fun load() {
        viewModelScope.launch {
            when (val result = wallet.overview()) {
                is UkResult.Success -> uiState.value = WalletUiState.Ready(result.value)
                is UkResult.Failure -> uiState.value =
                    WalletUiState.Failed(result.error.messageOrFallback())
            }
            if (bankList.value.isEmpty()) {
                val banksResult = wallet.banks()
                if (banksResult is UkResult.Success) bankList.value = banksResult.value
            }
        }
    }

    /** Called when the app resumes — a top-up may have landed meanwhile. */
    fun refresh() {
        viewModelScope.launch {
            val result = wallet.overview()
            if (result is UkResult.Success) uiState.value = WalletUiState.Ready(result.value)
        }
    }

    fun topUp(amountKobo: Long) {
        if (busy.value) return
        busy.value = true
        viewModelScope.launch {
            when (val result = wallet.topUp(amountKobo)) {
                is UkResult.Success -> handoff.value = result.value
                is UkResult.Failure -> messages.value = result.error.messageOrFallback()
            }
            busy.value = false
        }
    }

    fun consumeTopUpUrl() {
        handoff.value = null
    }

    fun addBank(bankCode: String, bankName: String, accountNumber: String) {
        if (busy.value) return
        busy.value = true
        viewModelScope.launch {
            when (val result = wallet.addBank(bankCode, bankName, accountNumber)) {
                is UkResult.Success -> {
                    messages.value = "Saved — ${result.value.accountName}, ${result.value.bankName}."
                    refresh()
                }
                is UkResult.Failure -> messages.value = result.error.messageOrFallback()
            }
            busy.value = false
        }
    }

    fun withdraw(bankAccountId: String, amountKobo: Long) {
        if (busy.value) return
        busy.value = true
        viewModelScope.launch {
            when (val result = wallet.withdraw(bankAccountId, amountKobo)) {
                is UkResult.Success -> {
                    messages.value = "Sent — Paystack is moving it to your bank."
                    refresh()
                }
                is UkResult.Failure -> messages.value = result.error.messageOrFallback()
            }
            busy.value = false
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }
}

private fun UkError.messageOrFallback(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline. Your balance is unchanged."
    is UkError.Timeout -> "We did not hear back. Check your wallet before trying again."
    else -> "Something went wrong. Your balance is unchanged."
}
