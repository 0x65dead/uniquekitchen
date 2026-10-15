package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.model.Cart
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.AddToCartRequest
import com.uniquekitchen.app.core.network.dto.QuantityRequest
import com.uniquekitchen.app.core.network.dto.toModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The cart, and the badge.
 *
 * **Nothing here is optimistic.** Every method returns the server's own cart
 * and the badge is updated from that response, never from the tap that caused
 * it. That is the single most important rule in this file, and it is not
 * stylistic: `addToCart` refuses an out-of-stock line, a quote-only product,
 * and a quantity beyond stock, each with wording the customer needs to read
 * ("Only 2 available"). A badge that went up and then came back down would be
 * the app inventing a fact and then retracting it.
 *
 * The cart is held in memory so the badge survives navigation, and is **never
 * written to disk**: `cart_items` has no price column on the server, so a
 * stored cart goes stale the moment an admin edits a price. Guest continuity
 * comes from the `uk_cart` cookie in the CookieJar, which is the server's own
 * mechanism — the app re-reads the cart, it does not remember it.
 */
@Singleton
class CartRepository @Inject constructor(private val api: UkApi) {

    private val state = MutableStateFlow(Cart.EMPTY)

    /**
     * The badge, as its own flow rather than derived from [cart].
     *
     * Two reasons it is not `cart.map { it.itemCount }`. First, deriving would
     * need a scope this singleton has no business owning. Second — the real
     * one — `GET /me` carries a count without the lines, so the badge can be
     * correct at launch while the cart is still unread. One writer keeps them
     * in step: [adopt].
     */
    private val counts = MutableStateFlow(0)

    /** The last cart the server sent. [Cart.EMPTY] until the first read. */
    val cart: StateFlow<Cart> = state.asStateFlow()

    /** What the badge shows. Always a figure the server supplied. */
    val itemCount: StateFlow<Int> = counts.asStateFlow()

    suspend fun refresh(): UkResult<Cart> = ApiCall.execute { api.cart() }.adopt()

    /**
     * Add a line, or refuse.
     *
     * [variantId] must be the server's `quickAddVariantId` for a one-tap add,
     * or the variant the customer chose. Sending null for a product that needs
     * a choice is a refusal the server words, which is correct — but the UI
     * should not have offered the control (`Product.canQuickAdd`).
     */
    suspend fun add(productId: String, variantId: String?, quantity: Int = 1): UkResult<Cart> =
        ApiCall.execute {
            api.addToCart(AddToCartRequest(productId = productId, variantId = variantId, quantity = quantity))
        }.adopt()

    /** Zero removes the line, which is what a stepper pressed down to 0 means. */
    suspend fun setQuantity(itemId: String, quantity: Int): UkResult<Cart> =
        ApiCall.execute { api.setCartQuantity(itemId, QuantityRequest(quantity)) }.adopt()

    suspend fun remove(itemId: String): UkResult<Cart> =
        ApiCall.execute { api.removeCartItem(itemId) }.adopt()

    /**
     * Seed the badge from `GET /me` at launch.
     *
     * `/me` carries a count but not the lines, so this sets the badge without
     * claiming to have the cart. The cart screen still reads `GET /cart`.
     */
    fun seedBadge(count: Int) {
        if (count >= 0) counts.value = count
    }

    /** Sign-out: the session cookie is gone, so the cart it addressed is too. */
    fun forget() {
        state.value = Cart.EMPTY
        counts.value = 0
    }

    private fun UkResult<com.uniquekitchen.app.core.network.dto.CartResponse>.adopt(): UkResult<Cart> =
        when (this) {
            is UkResult.Success -> {
                val cart = value.toModel()
                state.value = cart
                counts.value = cart.itemCount
                UkResult.Success(cart)
            }
            // A refusal leaves the held cart exactly as it was. The caller
            // shows `error.message` verbatim and the badge does not move.
            is UkResult.Failure -> this
        }
}
