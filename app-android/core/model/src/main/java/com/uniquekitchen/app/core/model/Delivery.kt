package com.uniquekitchen.app.core.model

/**
 * A delivery zone, as an admin configured it.
 *
 * The seeded database has none, which makes [DeliveryQuote.configured] false
 * on every quote here. That is a real, shippable state and not a bug to code
 * around — see the note on [DeliveryQuote].
 */
data class DeliveryZone(
    val id: String,
    val name: String,
    val states: List<String>,
    val feeKobo: Long,
    /** Free above this subtotal, where the zone says so. Null otherwise. */
    val freeAboveKobo: Long?,
    val minDays: Int,
    val maxDays: Int,
)

data class DeliveryZones(
    val configured: Boolean,
    val zones: List<DeliveryZone>,
)

/**
 * What delivery to one state costs for one product.
 *
 * When [configured] is false the app says "Delivery confirmed at checkout".
 * It does **not** say free, and it does not show ₦0: a storefront that quotes
 * nothing and then charges something at the door is the single most expensive
 * kind of honesty failure in Nigerian ecommerce, and a ₦0 row is that promise
 * made silently.
 */
data class DeliveryQuote(
    val state: String,
    val configured: Boolean,
    val feeKobo: Long?,
    val minDays: Int?,
    val maxDays: Int?,
    /** The server's own phrasing of the window, where it produced one. */
    val window: String?,
    val zoneName: String?,
) {
    val isFree: Boolean get() = configured && feeKobo == 0L
}
