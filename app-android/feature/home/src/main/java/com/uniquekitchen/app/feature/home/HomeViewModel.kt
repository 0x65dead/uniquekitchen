package com.uniquekitchen.app.feature.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.model.HomeFeed
import com.uniquekitchen.app.core.model.RecentlyViewedProduct
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * What the home screen can be.
 *
 * `Loading` carries no data, so the screen shows skeletons at the real
 * components' dimensions and nothing shifts when the feed lands. `Ready`
 * carries [HomeUiState.Ready.stale] rather than hiding the fact: a cached feed
 * is shown with a line saying when it was loaded, because showing yesterday's
 * prices silently is the one thing a browse cache must not do.
 */
sealed interface HomeUiState {
    data object Loading : HomeUiState

    data class Ready(
        val feed: HomeFeed,
        /** True when this came from the browse cache after a failed request. */
        val stale: Boolean,
        val lastLoadedAtMs: Long?,
    ) : HomeUiState

    /** Nothing cached and nothing reachable. */
    data class Failed(val error: UkError) : HomeUiState

    /**
     * The server answered, and the catalogue is genuinely empty.
     *
     * Distinct from [Failed] on purpose: "there is nothing here yet" and "we
     * could not reach the shop" need different words and different buttons, and
     * conflating them is how a new storefront looks broken on its first day.
     */
    data object Empty : HomeUiState
}

/** A one-shot message for the snackbar. The server's wording, never ours. */
data class HomeMessage(val text: String, val id: Long)

@HiltViewModel
class HomeViewModel @Inject constructor(
    private val catalogue: CatalogueRepository,
    private val cart: CartRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow<HomeUiState>(HomeUiState.Loading)
    val state: StateFlow<HomeUiState> = uiState.asStateFlow()

    val cartItemCount: StateFlow<Int> = cart.itemCount

    private val messages = MutableStateFlow<HomeMessage?>(null)
    val message: StateFlow<HomeMessage?> = messages.asStateFlow()

    /** The product currently being added, so only its own button spins. */
    private val adding = MutableStateFlow<String?>(null)
    val addingProductId: StateFlow<String?> = adding.asStateFlow()

    /**
     * The on-device recently-viewed trail, newest first.
     *
     * Separate from the feed state on purpose: it is local, instant and
     * unrelated to whether the network answered, so it must not wait for —
     * or fail with — the home feed.
     */
    private val recent = MutableStateFlow<List<RecentlyViewedProduct>>(emptyList())
    val recentlyViewed: StateFlow<List<RecentlyViewedProduct>> = recent.asStateFlow()

    init {
        load()
        refreshRecentlyViewed()
    }

    /** Re-read the trail. Called on start and whenever home is refreshed. */
    fun refreshRecentlyViewed() {
        viewModelScope.launch {
            recent.value = catalogue.recentlyViewed()
        }
    }

    fun load() {
        viewModelScope.launch {
            // Only the first load shows skeletons. A pull-to-refresh keeps the
            // current feed on screen, because replacing a full page with
            // skeletons to refresh it is a worse experience than a brief wait.
            if (uiState.value !is HomeUiState.Ready) uiState.value = HomeUiState.Loading

            when (val result = catalogue.home()) {
                is UkResult.Success -> {
                    val cached = result.value
                    uiState.value = if (cached.value.rails.isEmpty() && cached.value.departments.isEmpty()) {
                        HomeUiState.Empty
                    } else {
                        HomeUiState.Ready(
                            feed = cached.value,
                            stale = cached.fromCache,
                            lastLoadedAtMs = cached.fetchedAtMs,
                        )
                    }
                }

                is UkResult.Failure -> {
                    // A failed refresh over a feed already on screen leaves the
                    // feed there and says so, rather than throwing away
                    // something readable.
                    val current = uiState.value
                    if (current is HomeUiState.Ready) {
                        uiState.value = current.copy(stale = true)
                        show(result.error.browseWording())
                    } else {
                        uiState.value = HomeUiState.Failed(result.error)
                    }
                }
            }
        }
    }

    /**
     * Add one, from a rail card.
     *
     * The badge is **not** incremented here. `CartRepository.add` returns the
     * server's cart and the badge follows that; a refusal shows the server's
     * own wording and the badge does not move. This is the rule the whole app
     * is built around and the one that is easiest to break on a card.
     */
    fun quickAdd(productId: String, variantId: String?, productName: String) {
        // Claimed synchronously: `launch` has not run its body yet when a
        // second tap arrives, so a guard set inside the coroutine lets both
        // through. See the longer note in `CartViewModel.setQuantity`.
        if (adding.value != null) return
        adding.value = productId

        viewModelScope.launch {
            when (val result = cart.add(productId = productId, variantId = variantId, quantity = 1)) {
                is UkResult.Success -> show("$productName added to your cart")
                is UkResult.Failure -> show(result.error.addToCartWording())
            }
            adding.value = null
        }
    }

    fun consumeMessage(id: Long) {
        messages.update { current -> if (current?.id == id) null else current }
    }

    private fun show(text: String) {
        messages.value = HomeMessage(text, System.nanoTime())
    }
}

/**
 * Wording for a failed browse refresh.
 *
 * A refusal or a rate limit carries the server's own sentence and is shown
 * verbatim. Everything else gets the app's wording, because the cause is not
 * the customer's business.
 */
internal fun UkError.browseWording(): String = when (this) {
    UkError.Offline -> "You are offline. Showing what we last loaded."
    is UkError.Timeout -> "That took too long. Showing what we last loaded."
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Unauthenticated -> "Your session has ended."
    UkError.NotFound -> "That is no longer available."
    is UkError.Unexpected -> "We could not refresh just now."
}

/**
 * Wording for a refused add-to-cart.
 *
 * [UkError.Refused] is the common case here, not the exception — out of stock,
 * only two left, cart changed — and its message was written by the server for
 * the customer to read. It is shown exactly as sent.
 */
internal fun UkError.addToCartWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline, so we could not add that."
    is UkError.Timeout -> "That took too long. Nothing was added."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "That product is no longer available."
    is UkError.Unexpected -> "We could not add that just now."
}
