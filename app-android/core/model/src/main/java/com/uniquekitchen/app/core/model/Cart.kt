package com.uniquekitchen.app.core.model

/**
 * The cart, as the server priced it a moment ago.
 *
 * Deliberately not cached anywhere. `cart_items` has no price column — every
 * figure is resolved from the catalogue at read time — so there is no version
 * of this object that stays true while it sits on disk. The app re-reads it;
 * it never remembers it.
 */
data class Cart(
    /** Null when no cart exists yet. A guest has one only after the first add. */
    val cartId: String?,
    val lines: List<CartLine>,
    val itemCount: Int,
    val subtotalKobo: Long,
    /**
     * Lines the catalogue can no longer honour — unpublished, deleted, or
     * out of stock since they went in. Shown separately and removable, never
     * silently dropped: a customer who put something in the cart is owed an
     * explanation rather than a cart that quietly got shorter.
     */
    val unavailable: List<UnavailableLine>,
    val hasQuoteOnlyItems: Boolean,
    /** Null when no threshold is configured. Never assumed to exist. */
    val freeDeliveryThresholdKobo: Long?,
) {
    val isEmpty: Boolean get() = lines.isEmpty()

    /**
     * What is still needed to reach free delivery, or null.
     *
     * Null both when there is no threshold and when it is already met, so a
     * call site cannot render "₦0 to go".
     */
    val remainingForFreeDeliveryKobo: Long?
        get() {
            val threshold = freeDeliveryThresholdKobo ?: return null
            val remaining = threshold - subtotalKobo
            return if (remaining > 0) remaining else null
        }

    companion object {
        val EMPTY = Cart(
            cartId = null,
            lines = emptyList(),
            itemCount = 0,
            subtotalKobo = 0,
            unavailable = emptyList(),
            hasQuoteOnlyItems = false,
            freeDeliveryThresholdKobo = null,
        )
    }
}

data class CartLine(
    val itemId: String,
    val productId: String,
    val variantId: String?,
    val productSlug: String,
    val productName: String,
    val variantName: String?,
    val sku: String,
    val image: UkImage,
    val unitPriceKobo: Long,
    val compareAtKobo: Long?,
    val quantity: Int,
    val lineTotalKobo: Long,
    val available: Boolean,
    /** The server's own wording about this line ("Only 2 left"). Shown verbatim. */
    val notice: String?,
    /** The ceiling the stepper may reach, or null where stock is untracked. */
    val maxQuantity: Int?,
    val requiresQuote: Boolean,
)

data class UnavailableLine(
    val itemId: String,
    val productName: String,
    /** The server's reason. The app does not paraphrase it. */
    val reason: String,
)
