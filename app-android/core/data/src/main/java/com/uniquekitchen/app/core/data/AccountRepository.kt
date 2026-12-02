package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.model.Address
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Session
import com.uniquekitchen.app.core.model.User
import com.uniquekitchen.app.core.model.WishlistItem
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.DeleteAccountRequest
import com.uniquekitchen.app.core.network.dto.GoogleTokenRequest
import com.uniquekitchen.app.core.network.dto.PhoneCodeRequest
import com.uniquekitchen.app.core.network.dto.PhoneVerifyRequest
import com.uniquekitchen.app.core.network.dto.ProductRefRequest
import com.uniquekitchen.app.core.network.dto.ReviewRequest
import com.uniquekitchen.app.core.network.dto.SavedAddressDto
import com.uniquekitchen.app.core.network.dto.SignInRequest
import com.uniquekitchen.app.core.network.dto.SignUpRequest
import com.uniquekitchen.app.core.network.dto.toDto
import com.uniquekitchen.app.core.network.dto.toModel
import com.uniquekitchen.app.core.network.session.SessionStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Who the customer is, and the three things only a session unlocks.
 *
 * The session itself is **not** in this class. It is the `uk_session` cookie in
 * the app's [SessionStore], which is the server's own mechanism — so
 * `startSession`, `endSession` and the staff TTL behave identically for the app
 * and the website, and there is exactly one thing to revoke. This class holds
 * the *view* of that session: the user object the account screen renders.
 *
 * [session] starts at [Session.Unknown] rather than at `Guest`, because the
 * first frame after launch genuinely does not know. Rendering a "Sign in"
 * prompt and then replacing it with the customer's name is a flicker that
 * reads as a bug and, worse, as a sign-out.
 */
@Singleton
class AccountRepository @Inject constructor(
    private val api: UkApi,
    private val sessionStore: SessionStore,
    private val cart: CartRepository,
    private val catalogue: CatalogueRepository,
) {

    private val state = MutableStateFlow<Session>(Session.Unknown)

    val session: StateFlow<Session> = state.asStateFlow()

    /** True when an unexpired `uk_session` cookie is in the jar. */
    fun hasSessionCookie(): Boolean = sessionStore.hasSession()

    /**
     * Resolve the session and the cart badge in one request.
     *
     * Called at launch and after returning from the Google handoff. A failure
     * leaves the session [Session.Unknown] rather than setting it to `Guest`:
     * "we could not reach the shop" is not "you are signed out", and treating
     * it as a sign-out is how an app loses somebody's cart on a bad cell.
     */
    suspend fun refresh(): UkResult<Session> =
        when (val outcome = ApiCall.execute { api.me() }.map { it.toModel() }) {
            is UkResult.Success -> {
                val me = outcome.value
                val resolved = me.user?.let { Session.SignedIn(it) } ?: Session.Guest
                state.value = resolved
                cart.seedBadge(me.cartItemCount)
                UkResult.Success(resolved)
            }

            is UkResult.Failure -> outcome
        }

    suspend fun signIn(email: String, password: String): UkResult<User> =
        ApiCall.execute { api.signIn(SignInRequest(email.trim(), password)) }
            .map { it.user.toModel() }
            .also { outcome ->
                if (outcome is UkResult.Success) {
                    state.value = Session.SignedIn(outcome.value)
                    // The server has moved a guest cart onto the session; the
                    // held copy is now addressed by a different owner, so it is
                    // re-read rather than reused.
                    refreshCartQuietly()
                }
            }

    /** Verify a native Google ID token on the server and retain the same cookie session. */
    suspend fun signInWithGoogle(idToken: String): UkResult<User> =
        ApiCall.execute { api.signInWithGoogle(GoogleTokenRequest(idToken)) }
            .map { it.user.toModel() }
            .also { outcome ->
                if (outcome is UkResult.Success) {
                    state.value = Session.SignedIn(outcome.value)
                    refreshCartQuietly()
                }
            }

    /**
     * Register. **Does not sign the customer in**, and that is the server's
     * deliberate choice rather than a gap: `registerCustomer` creates no
     * session so that a duplicate email is indistinguishable from a new one.
     * The screen therefore says "check your email" and offers the sign-in form.
     */
    suspend fun signUp(
        fullName: String,
        email: String,
        phone: String?,
        password: String,
    ): UkResult<String> = ApiCall.execute {
        api.signUp(
            SignUpRequest(
                fullName = fullName.trim(),
                email = email.trim(),
                phone = phone?.trim()?.takeIf { it.isNotEmpty() },
                password = password,
            ),
        )
    }.map { it.message }

    /**
     * Sign out.
     *
     * The server's response clears `uk_session` with a past expiry, which the
     * CookieJar honours. The jar is then cleared outright as well — belt and
     * braces for the case where the request failed but the customer meant it:
     * a device being handed to somebody else must not keep a live session
     * because a network call timed out. The browse cache goes too, since it
     * may hold what was being looked at.
     */
    suspend fun signOut(): UkResult<Unit> {
        val outcome = ApiCall.execute { api.signOut() }
        sessionStore.clear()
        state.value = Session.Guest
        cart.forget()
        catalogue.clearCache()
        return outcome.map { }
    }

    suspend fun requestPasswordReset(email: String): UkResult<String> =
        ApiCall.execute { api.requestPasswordReset(mapOf("email" to email.trim())) }
            .map { it.message }

    /**
     * Delete the account and its data.
     *
     * On success the local session is dropped exactly as in [signOut] — the
     * server has revoked every session and cleared the cookie, so anything
     * this device kept presenting as the customer would be a lie. On failure
     * nothing local changes: the account is still there and still signed in.
     */
    suspend fun deleteAccount(password: String?, confirm: Boolean): UkResult<Unit> {
        val outcome = ApiCall.execute {
            api.deleteAccount(
                DeleteAccountRequest(
                    password = password?.takeIf { it.isNotBlank() },
                    confirm = confirm,
                ),
            )
        }
        if (outcome is UkResult.Success) {
            sessionStore.clear()
            state.value = Session.Guest
            cart.forget()
            catalogue.clearCache()
        }
        return outcome.map { }
    }

    /**
     * Ask for a login code by SMS or WhatsApp.
     *
     * Only the server's sentence comes back: the response is the same for a
     * known and an unknown number, so there is no account state here for the
     * screen to learn, and none is kept.
     */
    suspend fun requestPhoneCode(phone: String, channel: String): UkResult<String> =
        ApiCall.execute { api.requestPhoneCode(PhoneCodeRequest(phone.trim(), channel)) }
            .map { it.message }

    /**
     * Trade a login code for a session.
     *
     * The server sets the same `uk_session` cookie password sign-in sets and
     * moves the guest cart onto the session, so success here is handled
     * exactly as [signIn]'s is: publish the user, then re-read the cart
     * rather than trusting the copy held under the guest owner.
     */
    suspend fun verifyPhoneCode(phone: String, code: String): UkResult<User> =
        ApiCall.execute { api.verifyPhoneCode(PhoneVerifyRequest(phone.trim(), code.trim())) }
            .map { it.user.toModel() }
            .also { outcome ->
                if (outcome is UkResult.Success) {
                    state.value = Session.SignedIn(outcome.value)
                    refreshCartQuietly()
                }
            }

    /* --------------------------------------------------------- addresses */

    suspend fun addresses(): UkResult<List<SavedAddress>> =
        ApiCall.execute { api.addresses() }.map { r -> r.addresses.map { it.toModel() } }

    /**
     * Save an address.
     *
     * The id is server-assigned, so a new address is sent with a blank one.
     * `saveAddress` upserts by content, which is why re-saving the same address
     * does not produce a second row.
     */
    suspend fun saveAddress(address: Address, isDefault: Boolean): UkResult<List<SavedAddress>> {
        val dto = address.toDto()
        return ApiCall.execute {
            api.saveAddress(
                SavedAddressDto(
                    id = "",
                    fullName = dto.fullName,
                    phone = dto.phone,
                    street = dto.street,
                    area = dto.area,
                    city = dto.city,
                    state = dto.state,
                    postalCode = dto.postalCode,
                    country = dto.country,
                    isDefault = isDefault,
                ),
            )
        }.map { r -> r.addresses.map { it.toModel() } }
    }

    /* ---------------------------------------------------------- wishlist */

    suspend fun wishlist(): UkResult<List<WishlistItem>> =
        ApiCall.execute { api.wishlist() }.map { r -> r.items.map { it.toModel() } }

    suspend fun addToWishlist(productId: String): UkResult<Unit> =
        ApiCall.execute { api.addToWishlist(ProductRefRequest(productId)) }.map { }

    suspend fun removeFromWishlist(productId: String): UkResult<Unit> =
        ApiCall.execute { api.removeFromWishlist(ProductRefRequest(productId)) }.map { }

    /* ----------------------------------------------------------- reviews */

    /**
     * Leave a review.
     *
     * Neither `verifiedPurchase` nor an author name is sent: the server decides
     * the first from a delivered order containing the product and takes the
     * second from the session. The response says the review is held for
     * moderation, which the screen repeats rather than showing the review as
     * published.
     */
    suspend fun createReview(
        productId: String,
        rating: Int,
        title: String?,
        body: String?,
    ): UkResult<String> = ApiCall.execute {
        api.createReview(
            ReviewRequest(
                productId = productId,
                rating = rating,
                title = title?.trim()?.takeIf { it.isNotEmpty() },
                body = body?.trim()?.takeIf { it.isNotEmpty() },
            ),
        )
    }.map { it.message }

    private suspend fun refreshCartQuietly() {
        runCatching { cart.refresh() }
    }
}
