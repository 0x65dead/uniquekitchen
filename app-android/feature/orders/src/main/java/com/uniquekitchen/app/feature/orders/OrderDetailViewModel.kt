package com.uniquekitchen.app.feature.orders

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.data.OrdersRepository
import com.uniquekitchen.app.core.data.WalletRepository
import com.uniquekitchen.app.core.model.OrderDetail
import com.uniquekitchen.app.core.model.PaymentState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface OrderDetailUiState {
    data object Loading : OrderDetailUiState

    data class Ready(val detail: OrderDetail) : OrderDetailUiState

    /**
     * Not found — which is also what somebody else's order looks like.
     *
     * The server answers identically for a number that does not exist and one
     * that is not yours, because a "this exists but is not yours" response
     * would confirm which numbers are real. Order numbers are sequential by
     * design, so that distinction would be an enumeration hole with a
     * customer's address behind it. The app repeats the server's
     * indistinguishable answer rather than guessing which case it was.
     */
    data object NotFound : OrderDetailUiState

    data class Failed(val error: UkError) : OrderDetailUiState
}

/**
 * Where the payment flow is.
 *
 * [Verifying] is the state the whole design turns on. A customer returning
 * from Paystack's hosted page means they came back — nothing more. The app shows
 * "verifying" and polls `GET /orders/{n}/payment`, which reports what the
 * provider and the webhook have actually confirmed. **No path in this file
 * sets [Settled] from a redirect, a deep link or an app resume.**
 */
sealed interface PaymentUiState {
    data object Idle : PaymentUiState

    /** Opening an attempt with the provider. */
    data object Starting : PaymentUiState

    /** The customer is on the provider's page, or has just come back. */
    data object Verifying : PaymentUiState

    data object Settled : PaymentUiState

    /** The provider reported a failure, in the server's wording. */
    data class Failed(val message: String) : PaymentUiState
}

@HiltViewModel
class OrderDetailViewModel @Inject constructor(
    private val orders: OrdersRepository,
    private val config: ConfigRepository,
    private val walletRepo: WalletRepository,
) : ViewModel() {

    private val walletBalance = MutableStateFlow<Long?>(null)
    /** The customer's wallet balance, when signed in and loaded. Null = unknown. */
    val walletBalanceKobo: StateFlow<Long?> = walletBalance.asStateFlow()

    private val uiState = MutableStateFlow<OrderDetailUiState>(OrderDetailUiState.Loading)
    val state: StateFlow<OrderDetailUiState> = uiState.asStateFlow()

    private val payment = MutableStateFlow<PaymentUiState>(PaymentUiState.Idle)
    val paymentState: StateFlow<PaymentUiState> = payment.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    /** The URL to hand to a Custom Tab. Consumed once, by `:app`. */
    private val handoff = MutableStateFlow<String?>(null)
    val paymentUrl: StateFlow<String?> = handoff.asStateFlow()

    private var orderNumber: String? = null

    fun load(number: String) {
        orderNumber = number
        viewModelScope.launch {
            uiState.value = OrderDetailUiState.Loading
            refresh(showLoading = false)
        }
    }

    /**
     * Re-read the order.
     *
     * [seedPayment] exists because there are two writers of [payment] and only
     * one of them may win at a time. Opening the screen seeds the panel from
     * the order's own state; [verifyPayment] has just asked the provider and
     * knows more. An earlier version always seeded, which meant a detected
     * failure was immediately overwritten — the poll set `Failed` with the
     * provider's reason, the refresh that followed mapped a FAILED order back
     * to `Idle`, and the customer saw a plain "Pay now" panel instead of being
     * told their card was declined.
     */
    private suspend fun refresh(showLoading: Boolean, seedPayment: Boolean = true) {
        val number = orderNumber ?: return
        if (showLoading) uiState.value = OrderDetailUiState.Loading

        uiState.value = when (val result = orders.order(number)) {
            is UkResult.Success -> OrderDetailUiState.Ready(result.value)
            is UkResult.Failure -> when (result.error) {
                UkError.NotFound -> OrderDetailUiState.NotFound
                else -> OrderDetailUiState.Failed(result.error)
            }
        }

        if (!seedPayment) return
        (uiState.value as? OrderDetailUiState.Ready)?.let { ready ->
            payment.value = ready.detail.paymentUiState()
        }
    }

    /**
     * The panel's state as the order itself implies it.
     *
     * A screen opened on a paid order does not start by offering to pay, and
     * one opened on a failed order says so rather than pretending nothing has
     * been tried. The wording is the server's `detail`, not ours.
     */
    private fun OrderDetail.paymentUiState(): PaymentUiState {
        val state = order.payment.value
        return when {
            state.moneyArrived -> PaymentUiState.Settled
            state == PaymentState.Processing -> PaymentUiState.Verifying
            state == PaymentState.Failed ||
                state == PaymentState.Expired ||
                state == PaymentState.Cancelled ->
                PaymentUiState.Failed(order.payment.detail)
            else -> PaymentUiState.Idle
        }
    }

    fun retry() {
        viewModelScope.launch { refresh(showLoading = true) }
    }

    /**
     * Open a payment attempt.
     *
     * Nothing is collected from the customer first: Paystack's page is where
     * a method is chosen and details are entered.
     *
     * A failure here is not retried automatically. The server distinguishes
     * "not payable" from "the provider did not answer", and an attempt whose
     * outcome we never learned must not be re-sent — the one thing worse than a
     * failed payment is two of them.
     */
    fun startPayment() {
        val number = orderNumber ?: return
        if (payment.value == PaymentUiState.Starting) return
        /*
         * Synchronous, and here it matters most in the app: two taps on "Pay
         * now" before the first coroutine dispatches would open two payment
         * attempts with the provider. The server rate-limits per order, but the
         * client must not be the thing relying on that.
         */
        payment.value = PaymentUiState.Starting

        viewModelScope.launch {
            when (val result = orders.startPayment(number)) {
                is UkResult.Success -> {
                    // Handing the URL out moves the screen to "verifying": the
                    // customer is about to leave, and when they come back the
                    // honest state is "we are checking", not "paid".
                    handoff.value = result.value.redirectUrl
                    payment.value = PaymentUiState.Verifying
                    if (result.value.reused) {
                        messages.value = "Taking you back to the payment you already started."
                    }
                }

                is UkResult.Failure -> {
                    val wording = when (val error = result.error) {
                        is UkError.Refused -> error.message
                        is UkError.RateLimited -> error.message
                        UkError.Offline -> "You are offline. Nothing has been charged."
                        is UkError.Timeout ->
                            "We did not hear back. Check this order before trying again."
                        else -> "We could not open the payment page. Nothing has been charged."
                    }
                    payment.value = PaymentUiState.Failed(wording)
                    messages.value = wording
                }
            }
        }
    }

    fun consumePaymentUrl() {
        handoff.value = null
    }

    /**
     * Called when the app comes back to the foreground on this screen, and on
     * a payment-return deep link.
     *
     * Polls `GET /orders/{n}/payment`, which asks the provider and re-reads the
     * order. `settled` is the **only** thing read as paid, and it comes from
     * the server having confirmed it. A few attempts with a growing gap, then
     * it stops and leaves the screen saying "verifying" with a manual refresh —
     * a bank transfer can take hours, and a poll that never gives up is a
     * battery drain that still cannot answer.
     */
    fun verifyPayment() {
        val number = orderNumber ?: return
        viewModelScope.launch {
            payment.value = PaymentUiState.Verifying
            for (attempt in 0 until VERIFY_ATTEMPTS) {
                if (attempt > 0) delay(VERIFY_DELAYS_MS[attempt - 1])

                when (val result = orders.paymentStatus(number)) {
                    is UkResult.Success -> {
                        val status = result.value
                        if (status.settled) {
                            refresh(showLoading = false, seedPayment = false)
                            payment.value = PaymentUiState.Settled
                            return@launch
                        }
                        if (status.state == PaymentState.Failed ||
                            status.state == PaymentState.Expired ||
                            status.state == PaymentState.Cancelled
                        ) {
                            val reason = status.payment?.state?.detail
                                ?: "That payment did not go through. You can try again."
                            // Refresh first, then claim the state: the order
                            // read must not be the thing that decides what this
                            // panel says once we have asked the provider.
                            refresh(showLoading = false, seedPayment = false)
                            payment.value = PaymentUiState.Failed(reason)
                            return@launch
                        }
                    }

                    is UkResult.Failure -> {
                        // A failed poll is not a failed payment. The screen
                        // stays on "verifying" and the customer can refresh.
                        if (attempt == VERIFY_ATTEMPTS - 1) {
                            messages.value =
                                "We are still waiting for confirmation. Pull to refresh in a moment."
                        }
                    }
                }
            }
            // Still unconfirmed: the order is re-read so the screen shows the
            // latest recorded state, and it keeps saying "verifying" rather
            // than falling back to an invitation to pay again.
            refresh(showLoading = false, seedPayment = false)
            payment.value = PaymentUiState.Verifying
        }
    }

    /**
     * Pay this order from the wallet balance.
     *
     * Atomic on the server — the debit and the PAID transition commit
     * together — so a success here is a settled order, and the screen is
     * re-read to show it. A refusal is shown in the server's wording.
     */
    fun payFromWallet() {
        val number = orderNumber ?: return
        if (payment.value == PaymentUiState.Starting) return
        payment.value = PaymentUiState.Starting
        viewModelScope.launch {
            when (val result = walletRepo.payOrder(number)) {
                is UkResult.Success -> {
                    payment.value = PaymentUiState.Settled
                    messages.value = "Paid from your wallet."
                }
                is UkResult.Failure -> {
                    val wording = when (val error = result.error) {
                        is UkError.Refused -> error.message
                        else -> "We could not pay from your wallet. Your balance is unchanged."
                    }
                    payment.value = PaymentUiState.Failed(wording)
                    messages.value = wording
                }
            }
            refresh(showLoading = false, seedPayment = false)
        }
    }

    /** Re-read the payment state without opening an attempt. */
    fun loadPaymentMethods() {
        val number = orderNumber ?: return
        viewModelScope.launch {
            val result = orders.paymentStatus(number)
            if (result is UkResult.Success) {
                if (result.value.settled) payment.value = PaymentUiState.Settled
            }
            val walletResult = walletRepo.overview()
            if (walletResult is UkResult.Success) {
                walletBalance.value = walletResult.value.wallet.balanceKobo
            }
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }

    private companion object {
        const val VERIFY_ATTEMPTS = 5

        /**
         * Growing gaps: 1s, 2s, 4s, 8s.
         *
         * A card payment is usually confirmed by the time the customer is back,
         * and the first poll catches it. A bank transfer will not be confirmed
         * for hours, and backing off quickly is how the app stops asking
         * without pretending to know.
         */
        val VERIFY_DELAYS_MS = longArrayOf(1_000, 2_000, 4_000, 8_000)
    }
}
