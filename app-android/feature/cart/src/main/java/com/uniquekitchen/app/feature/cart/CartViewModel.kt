package com.uniquekitchen.app.feature.cart

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.model.Cart
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The cart screen.
 *
 * Every mutation is a round trip and the screen renders the response. There is
 * no local arithmetic on a total anywhere in this file — not even to make the
 * stepper feel quicker — because `cart_items` has no price column on the server
 * and the figures are resolved from the catalogue on every read. A locally
 * recomputed subtotal would be right most of the time, which is the worst
 * possible property for a number somebody is about to pay.
 *
 * [busyItemId] exists so only the line being changed shows a spinner, and so a
 * second tap on the same stepper is dropped rather than queued into a race
 * between two quantities.
 */
data class CartUiState(
    val cart: Cart = Cart.EMPTY,
    val loading: Boolean = true,
    val error: UkError? = null,
    val busyItemId: String? = null,
) {
    val isEmpty: Boolean get() = !loading && error == null && cart.isEmpty && cart.unavailable.isEmpty()
}

@HiltViewModel
class CartViewModel @Inject constructor(
    private val cart: CartRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(CartUiState())
    val state: StateFlow<CartUiState> = uiState.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            uiState.update { it.copy(loading = it.cart.isEmpty, error = null) }
            when (val result = cart.refresh()) {
                is UkResult.Success -> uiState.update {
                    it.copy(cart = result.value, loading = false, error = null)
                }

                is UkResult.Failure -> uiState.update {
                    it.copy(loading = false, error = result.error)
                }
            }
        }
    }

    /**
     * Change a line's quantity.
     *
     * Zero removes it, which is what a stepper pressed to the floor means. The
     * displayed quantity does not move until the server's cart comes back: a
     * refusal — "Only 2 available" — must leave the stepper showing the
     * quantity that is actually in the cart, not the one that was asked for.
     */
    fun setQuantity(itemId: String, quantity: Int) {
        /*
         * The line is claimed here, synchronously, and not inside the launch.
         *
         * `viewModelScope.launch` does not run its body before returning — it
         * posts to the main dispatcher — so a guard set inside the coroutine is
         * not yet set when a second tap arrives. Two taps on a stepper would
         * both pass it and race two quantities at the server. Claiming the line
         * first also means the spinner appears on the tap rather than on the
         * next frame.
         */
        if (uiState.value.busyItemId != null) return
        uiState.update { it.copy(busyItemId = itemId) }

        viewModelScope.launch {
            when (val result = cart.setQuantity(itemId, quantity)) {
                is UkResult.Success -> uiState.update {
                    it.copy(cart = result.value, busyItemId = null, error = null)
                }

                is UkResult.Failure -> {
                    uiState.update { it.copy(busyItemId = null) }
                    messages.value = result.error.cartWording()
                    // The cart is re-read after a refusal: the usual cause is
                    // that it changed underneath, and the customer needs to see
                    // what it is now rather than what it was.
                    if (result.error is UkError.Refused) refresh()
                }
            }
        }
    }

    fun remove(itemId: String, productName: String) {
        if (uiState.value.busyItemId != null) return
        uiState.update { it.copy(busyItemId = itemId) }

        viewModelScope.launch {
            when (val result = cart.remove(itemId)) {
                is UkResult.Success -> {
                    uiState.update { it.copy(cart = result.value, busyItemId = null, error = null) }
                    messages.value = "$productName removed"
                }

                is UkResult.Failure -> {
                    uiState.update { it.copy(busyItemId = null) }
                    messages.value = result.error.cartWording()
                }
            }
        }
    }

    /** Clearing an `unavailable` row, which is the same DELETE. */
    fun dismissUnavailable(itemId: String) {
        if (uiState.value.busyItemId != null) return
        uiState.update { it.copy(busyItemId = itemId) }

        viewModelScope.launch {
            val result = cart.remove(itemId)
            uiState.update { state ->
                state.copy(
                    cart = (result as? UkResult.Success)?.value ?: state.cart,
                    busyItemId = null,
                )
            }
            if (result is UkResult.Failure) messages.value = result.error.cartWording()
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }
}

internal fun UkError.cartWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline. We could not update your cart."
    is UkError.Timeout -> "That took too long. Your cart is unchanged."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "That line is no longer in your cart."
    is UkError.Unexpected -> "We could not update your cart just now."
}
