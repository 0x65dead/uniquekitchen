package com.uniquekitchen.app.navigation

/**
 * Every screen in the app, as one closed set.
 *
 * Declared in `:app` because `:app` is the only module that knows the whole
 * graph — a feature must not be able to name another feature's screen, or the
 * two stop being separable. A feature exposes composables with callbacks; this
 * file is where those callbacks are given somewhere to go.
 *
 * The routes mirror the website's paths so that a link in an email and a tap in
 * the app arrive at the same place, and so [DeepLinks.resolve] has something
 * obvious to map onto.
 *
 * Arguments are encoded on the way in ([route]) because a slug is server data:
 * a product called `50% oak` would otherwise truncate its own route at the `%`.
 */
sealed interface UkDestination {

    /** The concrete route for this instance, arguments filled in and encoded. */
    val route: String

    /**
     * The brand film.
     *
     * The graph's start destination on every cold launch: it plays once and
     * then hands over to the real start destination (home, or wherever a deep
     * link pointed), popping itself off the stack as it goes — so back from
     * the first real screen never returns to a video that has already played.
     * It is not a place the customer can navigate to, which is why nothing
     * else in the graph names it.
     */
    data object Intro : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "intro"
    }

    data object Home : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "home"
    }

    /**
     * The all-products shop: the plain "Shop everything" grid.
     *
     * Its own destination because [Shop] with no term is the search screen —
     * that route's blank-term branch renders the search field, not the grid —
     * so until now the grid was only reachable inside a category, a
     * collection, or a submitted search. The bottom bar's Shop tab needs the
     * grid itself, and it needs a route the tab can recognise as its own.
     */
    data object Browse : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "browse"
    }

    data class Shop(val term: String? = null) : UkDestination {
        override val route: String = "shop?term=${encode(term.orEmpty())}"

        companion object {
            const val PATTERN = "shop?term={term}"
            const val ARG_TERM = "term"
        }
    }

    data class Category(val slug: String) : UkDestination {
        override val route: String = "category/${encode(slug)}"

        companion object {
            const val PATTERN = "category/{slug}"
            const val ARG_SLUG = "slug"
        }
    }

    /**
     * One of the home screen's Collections shortcuts, as a pre-filtered
     * shop listing.
     *
     * [kind] is the home feature's collection key — "under-100k",
     * "ready-to-deliver" or "customer-picks" — and the nav graph maps it
     * to the filter it names (a price ceiling, in-stock only, the
     * best-sellers ordering). A kind the graph does not know lands on the
     * plain shop rather than failing: a shortcut that errors is worse
     * than a shortcut that browses.
     */
    data class Collection(val kind: String) : UkDestination {
        override val route: String = "collection/${encode(kind)}"

        companion object {
            const val PATTERN = "collection/{kind}"
            const val ARG_KIND = "kind"
        }
    }

    data class Product(val slug: String) : UkDestination {
        override val route: String = "product/${encode(slug)}"

        companion object {
            const val PATTERN = "product/{slug}"
            const val ARG_SLUG = "slug"
        }
    }

    data object Cart : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "cart"
    }

    data object Checkout : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "checkout"
    }

    /**
     * One order.
     *
     * Also where a payment return lands. [fromPaymentReturn] is carried **in
     * the route** rather than in a field, so it survives a configuration change
     * and process death and cannot be re-triggered by a recomposition.
     *
     * It is a reason to *ask* the server about the payment, never an answer: a
     * customer coming back from Paystack's page means they came back.
     */
    data class Order(
        val orderNumber: String,
        val fromPaymentReturn: Boolean = false,
    ) : UkDestination {
        override val route: String =
            "order/${encode(orderNumber)}?$ARG_PAYMENT_RETURN=$fromPaymentReturn"

        companion object {
            const val PATTERN = "order/{orderNumber}?paymentReturn={paymentReturn}"
            const val ARG_ORDER_NUMBER = "orderNumber"
            const val ARG_PAYMENT_RETURN = "paymentReturn"
        }
    }

    data object Orders : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "orders"
    }

    data object Account : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "account"
    }

    data object Wallet : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "wallet"
    }

    data object ManageAddresses : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "manage-addresses"
    }

    data object PasswordReset : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "password-reset"
    }

    data object Help : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "account-help"
    }

    data object Appearance : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "account-appearance"
    }

    data object Faq : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "account-faq"
    }

    data object DeleteAccount : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "account-delete"
    }

    data object SignIn : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "signin"
    }

    data object Wishlist : UkDestination {
        override val route: String = PATTERN
        const val PATTERN = "wishlist"
    }

    companion object {
        /** RFC 3986 unreserved: everything else is escaped. */
        private const val UNRESERVED =
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~"

        /**
         * Percent-encode a route argument.
         *
         * Hand-rolled rather than `android.net.Uri.encode`, for the same reason
         * `DeepLinks` holds no `Uri`: this is route construction, and
         * `android.net.Uri` is an unmocked stub in a JVM unit test, so using it
         * would make every destination in this file untestable without an
         * emulator. The set below is RFC 3986's unreserved set, which is
         * stricter than `Uri.encode`'s and therefore safe where it is.
         *
         * The characters this exists for are `/`, `%` and `?`: a product slug
         * is server data, and one containing any of them would otherwise add a
         * path segment or truncate the route and land on a different screen.
         */
        internal fun encode(value: String): String {
            if (value.all { it in UNRESERVED }) return value
            val out = StringBuilder(value.length + 8)
            for (byte in value.toByteArray(Charsets.UTF_8)) {
                val char = byte.toInt().toChar()
                if (byte >= 0 && char in UNRESERVED) {
                    out.append(char)
                } else {
                    // Masked to a byte before formatting: a negative Byte from
                    // a multi-byte UTF-8 sequence would otherwise print as
                    // "%FFFFFFC3".
                    out.append('%').append("%02X".format(byte.toInt() and 0xFF))
                }
            }
            return out.toString()
        }
    }
}
