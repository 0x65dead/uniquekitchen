package com.uniquekitchen.app.core.model

/**
 * The signed-in customer.
 *
 * No token, no session id, no expiry. The session is the `uk_session` cookie
 * in the app's own CookieJar; this object is only what the account screen
 * renders. Nothing here is a credential, so nothing here needs protecting
 * beyond the ordinary.
 */
data class User(
    val id: String,
    val email: String,
    val fullName: String,
    val phone: String?,
    val emailVerified: Boolean,
) {
    /** For an avatar monogram. Falls back to the email's first letter. */
    val initials: String
        get() {
            val fromName = fullName.trim()
                .split(Regex("\\s+"))
                .filter { it.isNotEmpty() }
                .take(2)
                .mapNotNull { it.firstOrNull()?.uppercaseChar() }
                .joinToString("")
            return fromName.ifEmpty { email.take(1).uppercase() }
        }
}

/**
 * Who the app is, right now.
 *
 * A guest is a first-class state, not a degraded one: the storefront sells to
 * guests, keeps their cart in `uk_cart` and their order access in `uk_orders`.
 * So this is a three-way answer, and `Unknown` exists because the first frame
 * after launch genuinely does not know yet — rendering a "Sign in" prompt in
 * that moment and then replacing it with the customer's name is a flicker that
 * reads as a bug.
 */
sealed interface Session {
    data object Unknown : Session
    data object Guest : Session
    data class SignedIn(val user: User) : Session

    val userOrNull: User? get() = (this as? SignedIn)?.user
    val isSignedIn: Boolean get() = this is SignedIn
}

/** `GET /me`: who we are and what the cart badge should say. */
data class MeSnapshot(
    val user: User?,
    val cartItemCount: Int,
)

/** A saved product. [available] is false once it is unpublished. */
data class WishlistItem(
    val productId: String,
    val name: String,
    val slug: String,
    val priceKobo: Long,
    val available: Boolean,
    val image: UkImage,
)
