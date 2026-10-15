package com.uniquekitchen.app.feature.checkout

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CheckoutRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.model.Address
import com.uniquekitchen.app.core.model.CheckoutBlock
import com.uniquekitchen.app.core.model.CheckoutSummary
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Session
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The form, as typed. Nothing here is a price. */
data class CheckoutForm(
    val contactName: String = "",
    val contactEmail: String = "",
    val contactPhone: String = "",
    val street: String = "",
    val area: String = "",
    val city: String = "",
    val state: String = "",
    val postalCode: String = "",
    val notes: String = "",
    val promoCode: String = "",
    val saveAddress: Boolean = false,
) {
    fun toAddress(): Address = Address(
        fullName = contactName,
        phone = contactPhone,
        street = street,
        area = area.takeIf { it.isNotBlank() },
        city = city,
        state = state,
        postalCode = postalCode.takeIf { it.isNotBlank() },
    )

    /**
     * Enough filled in to be worth sending.
     *
     * Deliberately permissive: the server's schema is the authority on what is
     * valid, and a client that re-implemented `phoneSchema` would eventually
     * disagree with it. This only stops a submission that is obviously
     * incomplete, so the customer is not sent on a round trip to be told their
     * empty form is empty.
     */
    val looksComplete: Boolean
        get() = contactName.isNotBlank() &&
            contactEmail.isNotBlank() &&
            contactPhone.isNotBlank() &&
            street.isNotBlank() &&
            city.isNotBlank() &&
            state.isNotBlank()
}

data class CheckoutUiState(
    val form: CheckoutForm = CheckoutForm(),
    val summary: CheckoutSummary? = null,
    val blocked: CheckoutBlock? = null,
    val savedAddresses: List<SavedAddress> = emptyList(),
    val quoting: Boolean = false,
    val placing: Boolean = false,
    val loading: Boolean = true,
    val error: UkError? = null,
    /**
     * Per-field errors, keyed by the schema path the value was sent under
     * (`deliveryAddress.state`). Looked up by the same name the app sent, so
     * there is no translation table to drift.
     */
    val fieldErrors: Map<String, String> = emptyMap(),
) {
    val canPlaceOrder: Boolean
        get() = !placing && !loading && blocked == null && form.looksComplete && summary != null
}

/** What the screen does once the order exists. */
sealed interface CheckoutEvent {
    data class Placed(val orderNumber: String) : CheckoutEvent
}

@HiltViewModel
class CheckoutViewModel @Inject constructor(
    private val checkout: CheckoutRepository,
    private val cart: CartRepository,
    private val account: AccountRepository,
    config: ConfigRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(CheckoutUiState())
    val state: StateFlow<CheckoutUiState> = uiState.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    private val events = MutableStateFlow<CheckoutEvent?>(null)
    val event: StateFlow<CheckoutEvent?> = events.asStateFlow()

    val deliveryStates: StateFlow<List<String>> = config.config
        .map { it.commerce.states }
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    /**
     * The idempotency key for this checkout attempt.
     *
     * Minted **once**, when the screen opens — not when "Place order" is
     * pressed. A double tap, and a retry after a timeout whose response was
     * lost, therefore send the same key and the server returns the same order
     * instead of minting a second one. Regenerating it on each press would
     * defeat the whole mechanism.
     */
    private val idempotencyKey: String = CheckoutRepository.newIdempotencyKey()

    private var quoteJob: Job? = null

    init {
        viewModelScope.launch {
            // The signed-in customer's details, where there are any. A guest
            // types them; nothing is pre-filled from a cached guess.
            val session = account.session.value
            if (session is Session.SignedIn) {
                uiState.update {
                    it.copy(
                        form = it.form.copy(
                            contactName = session.user.fullName,
                            contactEmail = session.user.email,
                            contactPhone = session.user.phone.orEmpty(),
                        ),
                    )
                }
                loadSavedAddresses()
            }
            quote()
        }
    }

    private suspend fun loadSavedAddresses() {
        val result = account.addresses()
        if (result is UkResult.Success) {
            uiState.update { it.copy(savedAddresses = result.value) }
            // The default address, pre-selected. One tap saved for the common
            // case, and every field still editable.
            result.value.firstOrNull { it.isDefault }?.let(::useSavedAddress)
        }
    }

    fun useSavedAddress(saved: SavedAddress) {
        uiState.update {
            it.copy(
                form = it.form.copy(
                    contactName = it.form.contactName.ifBlank { saved.address.fullName },
                    contactPhone = it.form.contactPhone.ifBlank { saved.address.phone },
                    street = saved.address.street,
                    area = saved.address.area.orEmpty(),
                    city = saved.address.city,
                    state = saved.address.state,
                    postalCode = saved.address.postalCode.orEmpty(),
                ),
                fieldErrors = emptyMap(),
            )
        }
        quote()
    }

    fun update(transform: (CheckoutForm) -> CheckoutForm) {
        val before = uiState.value.form
        val after = transform(before)
        uiState.update { it.copy(form = after) }

        // Only a state or a promo code changes the figures, so only those two
        // trigger a re-quote. Re-pricing on every keystroke of the street line
        // would be a request per character.
        if (after.state != before.state || after.promoCode != before.promoCode) quote()
    }

    fun clearFieldError(field: String) {
        if (uiState.value.fieldErrors.containsKey(field)) {
            uiState.update { it.copy(fieldErrors = it.fieldErrors - field) }
        }
    }

    /**
     * Re-price, debounced.
     *
     * Debounced because a promo code is typed character by character and each
     * keystroke would otherwise be a `resolvePromotion` call. 400ms is long
     * enough to batch a code and short enough that choosing a state feels
     * immediate.
     */
    fun quote() {
        quoteJob?.cancel()
        quoteJob = viewModelScope.launch {
            delay(QUOTE_DEBOUNCE_MS)
            uiState.update { it.copy(quoting = true) }
            val form = uiState.value.form
            when (val result = checkout.quote(state = form.state, promoCode = form.promoCode)) {
                is UkResult.Success -> uiState.update {
                    it.copy(
                        summary = result.value.summary,
                        blocked = result.value.blocked,
                        quoting = false,
                        loading = false,
                        error = null,
                    )
                }

                is UkResult.Failure -> {
                    uiState.update { it.copy(quoting = false, loading = false) }
                    // A failed quote leaves the last good summary on screen and
                    // reports itself, rather than blanking the totals.
                    if (uiState.value.summary == null) {
                        uiState.update { it.copy(error = result.error) }
                    } else {
                        messages.value = result.error.checkoutWording()
                    }
                }
            }
        }
    }

    /**
     * Place the order.
     *
     * Sends contact details, an address, a promo code and the idempotency key.
     * **No total, no delivery fee, no discount and no payment method** —
     * `createOrder` re-derives every figure inside the transaction that
     * reserves stock, so there is nothing here a client could use to influence
     * what it is charged.
     */
    fun placeOrder() {
        val current = uiState.value
        if (!current.canPlaceOrder) return
        /*
         * `placing` is set synchronously, which is what makes `canPlaceOrder`
         * false for a second press arriving before the first coroutine runs.
         * The idempotency key would make a duplicate harmless on the server;
         * this stops it being sent at all.
         */
        uiState.update { it.copy(placing = true, fieldErrors = emptyMap()) }

        viewModelScope.launch {
            val form = current.form
            val result = checkout.placeOrder(
                contactName = form.contactName,
                contactEmail = form.contactEmail,
                contactPhone = form.contactPhone,
                address = form.toAddress(),
                saveAddress = form.saveAddress,
                promoCode = form.promoCode,
                notes = form.notes,
                idempotencyKey = idempotencyKey,
            )

            when (result) {
                is UkResult.Success -> {
                    // The cart is re-read rather than assumed empty: the server
                    // has consumed it, and the badge must follow the server.
                    cart.refresh()
                    uiState.update { it.copy(placing = false) }
                    events.value = CheckoutEvent.Placed(result.value.orderNumber)
                }

                is UkResult.Failure -> {
                    val error = result.error
                    uiState.update {
                        it.copy(
                            placing = false,
                            fieldErrors = (error as? UkError.Refused)?.fields ?: emptyMap(),
                        )
                    }
                    messages.value = error.checkoutWording()
                    // A refusal nearly always means the cart changed under the
                    // customer, so the figures are re-read.
                    if (error is UkError.Refused) quote()
                }
            }
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }

    fun consumeEvent() {
        events.update { null }
    }

    private companion object {
        const val QUOTE_DEBOUNCE_MS = 400L
    }
}

internal fun UkError.checkoutWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline. Nothing has been ordered."
    is UkError.Timeout -> "That took too long. Check your orders before trying again."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "Something in your cart is no longer available."
    is UkError.Unexpected -> "We could not complete that just now. Nothing has been charged."
}

/** The wording for each way checkout can be blocked, in the server's terms. */
internal fun CheckoutBlock.wording(): String = when (this) {
    CheckoutBlock.Empty -> "Your cart is empty."
    CheckoutBlock.SoldOut -> "Something in your cart has sold out. Open your cart to remove it."
    CheckoutBlock.QuoteOnly ->
        "One of these is made to order, so we price it with you rather than online."
    CheckoutBlock.Unavailable ->
        "Something in your cart is no longer available. Open your cart to remove it."
}
