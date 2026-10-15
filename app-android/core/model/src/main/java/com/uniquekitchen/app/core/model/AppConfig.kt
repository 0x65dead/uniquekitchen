package com.uniquekitchen.app.core.model

/**
 * What the app is told before it renders anything.
 *
 * Fetched once per launch from `GET /config`. Three jobs:
 *
 *  - **Image delivery.** The gateway base and the width ladder arrive from the
 *    server rather than being compiled in, so re-measuring the ladder stays a
 *    one-file server change.
 *  - **Capabilities.** A control whose server half does not exist is not
 *    rendered. A capability is never assumed true.
 *  - **Commerce facts the app must not invent** — the states delivered to, and
 *    whether payment is configured at all.
 */
data class AppConfig(
    val apiVersion: Int,
    val media: MediaConfig,
    val commerce: CommerceConfig,
    val payments: PaymentsConfig,
    val capabilities: Capabilities,
) {
    companion object {
        /**
         * What the app assumes before `/config` answers, and if it never does.
         *
         * Every capability is false and no media gateway is set, so a launch
         * with no network shows placeholders and omits optional controls rather
         * than offering buttons whose server half may not be there.
         */
        val FALLBACK = AppConfig(
            apiVersion = 1,
            media = MediaConfig(
                baseUrl = null,
                widthParam = "img-width",
                qualityParam = "img-quality",
                quality = 76,
                widths = listOf(320, 480, 640, 800, 1000, 1200),
                cardWidths = listOf(320, 480, 640, 800),
            ),
            commerce = CommerceConfig(
                currency = "NGN",
                states = emptyList(),
                maxQuantityPerLine = 99,
                unpaidOrderTtlHours = 24,
                bankTransferTtlHours = 72,
            ),
            payments = PaymentsConfig(configured = false, provider = null),
            capabilities = Capabilities(
                catalogue = false,
                stockNotifications = false,
                wishlist = false,
                reviews = false,
                kitchenDesign = false,
            ),
        )
    }
}

data class MediaConfig(
    /** Null when no gateway is configured; the app then draws placeholders. */
    val baseUrl: String?,
    val widthParam: String,
    val qualityParam: String,
    val quality: Int,
    val widths: List<Int>,
    val cardWidths: List<Int>,
) {
    val isConfigured: Boolean get() = !baseUrl.isNullOrBlank()
}

data class CommerceConfig(
    val currency: String,
    /**
     * The states the shop delivers to.
     *
     * The server's address schema is an enum over exactly this list, so a
     * free-typed state is a 400 the customer cannot fix. An empty list means
     * the app has not been told yet and must not offer a state picker.
     */
    val states: List<String>,
    val maxQuantityPerLine: Int,
    val unpaidOrderTtlHours: Int,
    val bankTransferTtlHours: Int,
)

data class PaymentsConfig(
    val configured: Boolean,
    val provider: String?,
) {
    /** dLocal Go takes no method id, so the app shows no chooser for it. */
    val offersMethodChoice: Boolean
        get() = configured && provider != null && !provider.contains("go", ignoreCase = true)
}

/**
 * What the server can actually do.
 *
 * `stockNotifications` is false today and BACKEND_GAP.md records the contract
 * that would make it true. The app omits the "Notify me" control entirely
 * rather than accepting a tap and discarding it — a button that makes somebody
 * stop watching a product because they believe they will be told is worse than
 * no button.
 */
data class Capabilities(
    val catalogue: Boolean,
    val stockNotifications: Boolean,
    val wishlist: Boolean,
    val reviews: Boolean,
    val kitchenDesign: Boolean,
)
