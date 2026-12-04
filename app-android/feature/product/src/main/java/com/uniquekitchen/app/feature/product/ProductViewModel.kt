package com.uniquekitchen.app.feature.product

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.DeliveryQuote
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.ProductVariant
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * What the product page can be.
 *
 * [Offline] is its own state rather than an error, because the browse cache may
 * hold the card for this product even when the page cannot be fetched. Showing
 * the name, the photo and the last-known price with an explicit "we could not
 * reach the shop" banner is more use than an error screen — and it is honest,
 * because the banner says the figures may have moved and the add-to-cart
 * control is not offered.
 */
sealed interface ProductUiState {
    data object Loading : ProductUiState

    data class Ready(val detail: ProductDetail) : ProductUiState

    /** Cached card fields only. No description, no variants, no reviews. */
    data class Offline(val card: Product) : ProductUiState

    data class Failed(val error: UkError) : ProductUiState
}

/** The delivery panel's state for the chosen state. */
sealed interface DeliveryUiState {
    data object Idle : DeliveryUiState
    data object Loading : DeliveryUiState
    data class Quoted(val quote: DeliveryQuote) : DeliveryUiState
    data class Failed(val message: String) : DeliveryUiState
}

@HiltViewModel
class ProductViewModel @Inject constructor(
    private val catalogue: CatalogueRepository,
    private val cart: CartRepository,
    private val config: ConfigRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow<ProductUiState>(ProductUiState.Loading)
    val state: StateFlow<ProductUiState> = uiState.asStateFlow()

    private val delivery = MutableStateFlow<DeliveryUiState>(DeliveryUiState.Idle)
    val deliveryState: StateFlow<DeliveryUiState> = delivery.asStateFlow()

    private val chosenVariant = MutableStateFlow<ProductVariant?>(null)
    val selectedVariant: StateFlow<ProductVariant?> = chosenVariant.asStateFlow()

    private val chosenState = MutableStateFlow<String?>(null)
    val selectedDeliveryState: StateFlow<String?> = chosenState.asStateFlow()

    private val quantityState = MutableStateFlow(1)
    val quantity: StateFlow<Int> = quantityState.asStateFlow()

    private val addingState = MutableStateFlow(false)
    val adding: StateFlow<Boolean> = addingState.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    val cartItemCount: StateFlow<Int> = cart.itemCount

    /**
     * The states the shop delivers to, from `GET /config`.
     *
     * Observed rather than read once: `/config` may land after this screen
     * does, and an empty list means "we have not been told yet", which the UI
     * renders as no state picker rather than as a picker with nothing in it.
     * The server's address schema is an enum over exactly this list, so a
     * free-typed state would be a 400 the customer cannot fix.
     */
    val deliveryStates: StateFlow<List<String>> = config.config
        .map { it.commerce.states }
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    /**
     * Whether a "Notify me" control may be shown at all.
     *
     * False on this deployment. There is no table, no endpoint and no sender
     * (BACKEND_GAP.md §1), so the sold-out page offers "See similar" and **no
     * notify affordance** — a button that accepts a tap and discards it is
     * worse than no button, because the customer stops watching the product
     * believing they will be told.
     */
    val canNotifyWhenInStock: Boolean get() = config.current().capabilities.stockNotifications

    /** Whether the reviews block may offer a "write a review" entry. */
    val reviewsEnabled: Boolean get() = config.current().capabilities.reviews

    private var slug: String? = null

    fun load(productSlug: String) {
        if (slug == productSlug && uiState.value is ProductUiState.Ready) return
        slug = productSlug

        viewModelScope.launch {
            uiState.value = ProductUiState.Loading
            delivery.value = DeliveryUiState.Idle
            quantityState.value = 1

            when (val result = catalogue.product(productSlug)) {
                is UkResult.Success -> {
                    val detail = result.value
                    uiState.value = ProductUiState.Ready(detail)
                    // The home screen's "Recently viewed" trail. A snapshot
                    // write that cannot fail the page (see the repository).
                    catalogue.recordRecentlyViewed(detail.product)
                    // Preselect only when the server resolved a quick-add
                    // variant, which is its way of saying "there is no choice
                    // left to make". Otherwise the customer chooses.
                    chosenVariant.value = detail.variants.firstOrNull {
                        it.id == detail.product.quickAddVariantId
                    }
                }

                is UkResult.Failure -> {
                    val cachedCard = catalogue.cachedProductCard(productSlug)
                    uiState.value = when {
                        cachedCard != null && result.error.isConnectionProblem() ->
                            ProductUiState.Offline(cachedCard)
                        else -> ProductUiState.Failed(result.error)
                    }
                    // The page was still opened, so it still joins the trail.
                    if (cachedCard != null && result.error.isConnectionProblem()) {
                        catalogue.recordRecentlyViewed(cachedCard)
                    }
                }
            }
        }
    }

    fun retry() {
        val current = slug ?: return
        slug = null
        load(current)
    }

    fun selectVariant(variant: ProductVariant) {
        chosenVariant.value = variant
        // A variant change can change the ceiling, so a quantity that was fine
        // for the last one is clamped rather than sent and refused.
        val max = (variant.availability as? Availability.InStock)?.remaining
        if (max != null && quantityState.value > max) quantityState.value = max.coerceAtLeast(1)
    }

    fun setQuantity(value: Int) {
        val detail = (uiState.value as? ProductUiState.Ready)?.detail ?: return
        val ceiling = effectiveCeiling(detail)
        quantityState.value = value.coerceIn(1, ceiling ?: config.current().commerce.maxQuantityPerLine)
    }

    /**
     * Add to cart, with no optimism anywhere.
     *
     * The badge moves only when the server's cart comes back. A refusal shows
     * the server's own sentence — "Only 2 available" — and nothing on screen
     * changes except the message.
     */
    fun addToCart() {
        val detail = (uiState.value as? ProductUiState.Ready)?.detail ?: return
        val variantId = chosenVariant.value?.id ?: detail.product.quickAddVariantId

        // The UI should not have offered this, but a race — a variant going out
        // of stock while the sheet was open — is possible, so it is checked
        // here too rather than relying on the button being hidden.
        if (variantId == null && detail.variants.isNotEmpty()) {
            messages.value = "Choose an option first."
            return
        }
        if (addingState.value) return
        // Synchronous, so a double tap cannot open two requests. See the note
        // in `CartViewModel.setQuantity`.
        addingState.value = true

        viewModelScope.launch {
            val result = cart.add(
                productId = detail.product.id,
                variantId = variantId,
                quantity = quantityState.value,
            )
            messages.value = when (result) {
                is UkResult.Success -> {
                    val quantity = quantityState.value
                    if (quantity == 1) {
                        "${detail.product.name} added to your cart"
                    } else {
                        "$quantity × ${detail.product.name} added to your cart"
                    }
                }

                is UkResult.Failure -> result.error.cartWording()
            }
            addingState.value = false
        }
    }

    /**
     * Quote delivery to a state.
     *
     * A `configured = false` answer is a success, not a failure: no zone covers
     * that state, and the screen says delivery is confirmed at checkout. It
     * does **not** say free and does not show ₦0. With no delivery zones seeded
     * at all, this is the default answer on this deployment.
     */
    fun quoteDelivery(state: String) {
        val productSlug = slug ?: return
        chosenState.value = state
        viewModelScope.launch {
            delivery.value = DeliveryUiState.Loading
            delivery.value = when (val result = catalogue.productDelivery(productSlug, state)) {
                is UkResult.Success -> DeliveryUiState.Quoted(result.value)
                is UkResult.Failure -> DeliveryUiState.Failed(
                    when (val error = result.error) {
                        is UkError.Refused -> error.message
                        UkError.Offline -> "You are offline, so we could not check delivery."
                        else -> "We could not check delivery to $state just now."
                    },
                )
            }
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }

    /**
     * The quantity ceiling, from the chosen variant if there is one.
     *
     * Null means untracked stock — no ceiling the server told us about — and
     * the stepper then uses the configured per-line maximum rather than
     * inventing one.
     */
    private fun effectiveCeiling(detail: ProductDetail): Int? {
        val variant = chosenVariant.value
        val availability = variant?.availability ?: detail.product.availability
        return (availability as? Availability.InStock)?.remaining
    }

    fun ceilingFor(detail: ProductDetail): Int? = effectiveCeiling(detail)
}

private fun UkError.isConnectionProblem(): Boolean =
    this == UkError.Offline || this is UkError.Timeout

internal fun UkError.cartWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline, so we could not add that."
    is UkError.Timeout -> "That took too long. Nothing was added."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "That product is no longer available."
    is UkError.Unexpected -> "We could not add that just now."
}
