package com.uniquekitchen.app.core.model

/**
 * The priced checkout, as `summariseCart` computed it.
 *
 * Every figure here is a *view* of the server's calculation and never an input
 * to it. `POST /orders` re-derives all of them from the catalogue, the
 * promotion table and the delivery zone inside the transaction that reserves
 * stock, so a client that tampered with what it displays would only mislead
 * itself.
 */
data class CheckoutSummary(
    val itemCount: Int,
    val subtotalKobo: Long,
    val discountKobo: Long,
    val promotionDiscountKobo: Long,
    val deliveryKobo: Long,
    val taxKobo: Long,
    val taxLabel: String?,
    val taxIncludedKobo: Long,
    val totalKobo: Long,
    /**
     * False when no zone covers the chosen state.
     *
     * The honest line then is "Delivery confirmed at checkout", **not** a free
     * delivery claim and not a ₦0 row. The seeded database has no zones at
     * all, so this is the default path here rather than an edge case.
     */
    val deliveryConfigured: Boolean,
    val deliveryZoneName: String?,
    /** Why delivery came out free — a threshold met, a zone rule. Server's words. */
    val deliveryFreeReason: String?,
    val minDays: Int?,
    val maxDays: Int?,
    val deliveryWindow: String?,
    val appliedPromotionCode: String?,
    /** Whether a promo was applied, declined, or expired — in the server's wording. */
    val promotionMessage: String?,
)

/**
 * Why checkout cannot proceed, as the server decides it.
 *
 * These are the four conditions `createOrder` refuses on. The app disables
 * "Place order" and sends the customer back to the cart, which is where the
 * offending line is visible and removable.
 */
enum class CheckoutBlock {
    /** Nothing in the cart. */
    Empty,
    /** A line went out of stock while the customer was filling the form in. */
    SoldOut,
    /** A made-to-order product cannot go through self-service checkout. */
    QuoteOnly,
    /** A line the catalogue can no longer honour at all. */
    Unavailable,
    ;

    companion object {
        /**
         * An unrecognised code maps to [Unavailable] rather than to null.
         *
         * A server that learns a new block reason must not silently become a
         * client that lets the order through.
         */
        fun fromWire(value: String?): CheckoutBlock? = when (value) {
            null, "" -> null
            "EMPTY" -> Empty
            "SOLD_OUT" -> SoldOut
            "QUOTE_ONLY" -> QuoteOnly
            else -> Unavailable
        }
    }
}

data class CheckoutQuote(
    val cart: Cart,
    val summary: CheckoutSummary,
    val blocked: CheckoutBlock?,
) {
    val canPlaceOrder: Boolean get() = blocked == null && !cart.isEmpty
}

/**
 * A delivery address, in the shape `addressSchema` validates.
 *
 * [state] must be one of the states `GET /config` sent: the server's schema is
 * an enum over them, so a free-typed state is a 400 the customer cannot fix.
 * [phone] is normalised server-side to `+234XXXXXXXXXX`; the app sends what
 * was typed and shows the server's complaint if it cannot be read.
 */
data class Address(
    val fullName: String,
    val phone: String,
    val street: String,
    val area: String?,
    val city: String,
    val state: String,
    val postalCode: String?,
    val country: String = "NG",
) {
    /** One-line rendering for a review step and an order detail screen. */
    val oneLine: String
        get() = listOfNotNull(
            street.takeIf { it.isNotBlank() },
            area?.takeIf { it.isNotBlank() },
            city.takeIf { it.isNotBlank() },
            state.takeIf { it.isNotBlank() },
        ).joinToString(", ")
}

data class SavedAddress(
    val id: String,
    val address: Address,
    val isDefault: Boolean,
)
