package com.uniquekitchen.app.navigation

/**
 * Turning an incoming link into a destination in this app.
 *
 * Carried over from the Capacitor build's `DeepLinks.java`, with the same
 * contract and the same tests, because the rule it encodes survives the change
 * of platform:
 *
 * **A caller may say where in the shop to go. It may never say which shop.**
 *
 * The host is therefore discarded rather than trusted. The app holds a live
 * session cookie for one origin, and a link that could choose its own origin
 * would be a way to hand that session to somebody else's page. In the native
 * app the consequence is narrower than it was in a WebView — there is no URL
 * to load — but the same input reaches the same decision, so the same checks
 * run on it.
 *
 * Free of `android.net.Uri` on purpose. This is the security boundary of the
 * feature, and a boundary that needs an emulator to test does not get tested.
 */
object DeepLinks {

    /**
     * Normalise an incoming link to an absolute path on our own origin.
     *
     * @param scheme the incoming scheme, `https` or `unique`
     * @param host the authority — for `unique://account/orders` this is
     *   `account`, and for an App Link it is our own domain
     * @param path the path component, possibly empty or null
     * @param query the encoded query, or null
     */
    fun toPath(scheme: String?, host: String?, path: String?, query: String?): String {
        var resolved = path ?: ""

        if (isPrivateScheme(scheme) && !host.isNullOrEmpty()) {
            // `unique://account/orders` parses "account" as the authority and
            // "/orders" as the path. Rejoin them.
            resolved = "/$host$resolved"
        } else if (resolved.isEmpty()) {
            // `unique://cart` has no path at all, only an authority. An https
            // link with no path is the storefront home.
            resolved = if (!host.isNullOrEmpty() && isPrivateScheme(scheme)) "/$host" else "/"
        }

        if (!resolved.startsWith("/")) resolved = "/$resolved"

        // A protocol-relative path such as "//evil.example/x" is a URL, not a
        // path: resolved against an origin, the host becomes evil's.
        while (resolved.startsWith("//")) resolved = resolved.substring(1)

        // A backslash is a separator to some parsers and not others, which is
        // the whole trick behind "/\evil.example".
        if (resolved.startsWith("/\\")) resolved = "/"

        return if (!query.isNullOrEmpty()) "$resolved?$query" else resolved
    }

    /**
     * Which screen a path opens, or null to leave the app where it is.
     *
     * Null rather than "home" for an unrecognised path, and that distinction
     * matters: a notification for a feature this build does not have should
     * leave the customer on the screen they were on, not silently throw them
     * back to the home screen having lost their place.
     *
     * The paths mirror the website's own routes, so a link that works in an
     * email works here.
     */
    fun resolve(path: String): UkDestination? {
        val withoutQuery = path.substringBefore('?')
        val segments = withoutQuery.split('/').filter { it.isNotEmpty() }
        val query = path.substringAfter('?', missingDelimiterValue = "")

        return when {
            segments.isEmpty() -> UkDestination.Home

            segments[0] == "p" && segments.size >= 2 ->
                UkDestination.Product(segments[1])

            segments[0] == "c" && segments.size >= 2 ->
                UkDestination.Category(segments[1])

            segments[0] == "shop" ->
                UkDestination.Shop(term = query.queryValue("q"))

            segments[0] == "cart" -> UkDestination.Cart

            segments[0] == "checkout" -> UkDestination.Checkout

            /*
             * `/orders/UK-.../pay/return` and `/orders/UK-.../pay` both land on
             * the order, which is the one screen that reports payment state.
             *
             * The `/return` suffix sets `fromPaymentReturn`, which makes the
             * screen *poll the server*. It is never read as "paid": the only
             * thing that may be, is `settled` from
             * `GET /orders/{n}/payment`, and that comes from the provider or a
             * verified webhook. A link anybody can craft must not be able to
             * tell this app that money arrived.
             */
            segments[0] == "orders" && segments.size >= 2 -> UkDestination.Order(
                orderNumber = segments[1].uppercase(),
                fromPaymentReturn = segments.drop(2).any { it == "return" },
            )

            segments[0] == "account" && segments.getOrNull(1) == "orders" ->
                UkDestination.Orders

            segments[0] == "account" -> UkDestination.Account

            segments[0] == "signin" -> UkDestination.SignIn

            segments[0] == "kitchen-design" -> UkDestination.KitchenDesign

            else -> null
        }
    }

    private fun String.queryValue(key: String): String? = split('&')
        .asSequence()
        .map { it.split('=', limit = 2) }
        .firstOrNull { it.size == 2 && it[0] == key }
        ?.get(1)
        ?.let { decodeComponent(it) }
        ?.takeIf { it.isNotBlank() }

    /** `+` and `%XX`, without pulling in `java.net.URLDecoder`'s exceptions. */
    private fun decodeComponent(value: String): String = runCatching {
        java.net.URLDecoder.decode(value, "UTF-8")
    }.getOrDefault(value)

    private fun isPrivateScheme(scheme: String?): Boolean = scheme.equals("unique", ignoreCase = true)
}
