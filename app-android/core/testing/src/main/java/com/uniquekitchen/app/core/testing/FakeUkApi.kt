package com.uniquekitchen.app.core.testing

import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.AddToCartRequest
import com.uniquekitchen.app.core.network.dto.AddBankAccountRequest
import com.uniquekitchen.app.core.network.dto.AddBankAccountResponse
import com.uniquekitchen.app.core.network.dto.BankListResponse
import com.uniquekitchen.app.core.network.dto.WalletPayRequest
import com.uniquekitchen.app.core.network.dto.WalletPayResponse
import com.uniquekitchen.app.core.network.dto.WalletResponse
import com.uniquekitchen.app.core.network.dto.WalletTopUpRequest
import com.uniquekitchen.app.core.network.dto.WalletTopUpResponse
import com.uniquekitchen.app.core.network.dto.WithdrawRequest
import com.uniquekitchen.app.core.network.dto.WithdrawResponse
import com.uniquekitchen.app.core.network.dto.AddressesResponse
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.CategoriesResponse
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteRequest
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteResponse
import com.uniquekitchen.app.core.network.dto.ConfigResponse
import com.uniquekitchen.app.core.network.dto.DeliveryZonesResponse
import com.uniquekitchen.app.core.network.dto.HomeResponse
import com.uniquekitchen.app.core.network.dto.GoogleTokenRequest
import com.uniquekitchen.app.core.network.dto.MeResponse
import com.uniquekitchen.app.core.network.dto.MessageResponse
import com.uniquekitchen.app.core.network.dto.OrderDetailResponse
import com.uniquekitchen.app.core.network.dto.OrdersResponse
import com.uniquekitchen.app.core.network.dto.PaymentStatusResponse
import com.uniquekitchen.app.core.network.dto.DeleteAccountRequest
import com.uniquekitchen.app.core.network.dto.PhoneCodeRequest
import com.uniquekitchen.app.core.network.dto.PhoneCodeResponse
import com.uniquekitchen.app.core.network.dto.PhoneVerifyRequest
import com.uniquekitchen.app.core.network.dto.PlaceOrderRequest
import com.uniquekitchen.app.core.network.dto.PlaceOrderResponse
import com.uniquekitchen.app.core.network.dto.ProductDeliveryResponse
import com.uniquekitchen.app.core.network.dto.ProductDetailResponse
import com.uniquekitchen.app.core.network.dto.ProductPageResponse
import com.uniquekitchen.app.core.network.dto.ProductRefRequest
import com.uniquekitchen.app.core.network.dto.QuantityRequest
import com.uniquekitchen.app.core.network.dto.ReviewRequest
import com.uniquekitchen.app.core.network.dto.SavedAddressDto
import com.uniquekitchen.app.core.network.dto.SignInRequest
import com.uniquekitchen.app.core.network.dto.SignInResponse
import com.uniquekitchen.app.core.network.dto.SignUpRequest
import com.uniquekitchen.app.core.network.dto.StartPaymentRequest
import com.uniquekitchen.app.core.network.dto.StartPaymentResponse
import com.uniquekitchen.app.core.network.dto.SuggestionsResponse
import com.uniquekitchen.app.core.network.dto.WishlistResponse
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.Response

/**
 * A `UkApi` that answers nothing until a test says so.
 *
 * Every method fails with [notStubbed] by default, which is the behaviour a
 * fake should have: a test that exercises a path it did not set up should fail
 * loudly rather than quietly receive an empty cart and assert that nothing
 * happened.
 *
 * Override only what a test needs. [refusal] builds the 409 that the
 * interesting half of this app's behaviour hangs off.
 */
open class FakeUkApi : UkApi {

    /** The calls that were made, in order, for asserting on what was sent. */
    val calls: MutableList<String> = mutableListOf()

    protected fun record(name: String) {
        calls += name
    }

    private fun notStubbed(method: String): Nothing =
        error("FakeUkApi.$method was called but not stubbed by this test")

    /** A 409 carrying the server's own customer-facing wording. */
    fun <T> refusal(message: String, code: String = "CONFLICT"): Response<T> =
        Response.error(
            409,
            """{"error":{"code":"$code","message":"$message"}}"""
                .toResponseBody("application/json".toMediaType()),
        )

    /** A 401, which is the only thing that may prompt a sign-in. */
    fun <T> unauthenticated(): Response<T> = Response.error(
        401,
        """{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."}}"""
            .toResponseBody("application/json".toMediaType()),
    )

    /** A 404, which is also what somebody else's order looks like. */
    fun <T> notFound(): Response<T> = Response.error(
        404,
        """{"error":{"code":"NOT_FOUND","message":"We could not find that."}}"""
            .toResponseBody("application/json".toMediaType()),
    )

    /** A 500, for the "our fault, generic wording" path. */
    fun <T> serverError(): Response<T> =
        Response.error(500, "".toResponseBody("application/json".toMediaType()))

    override suspend fun config(): Response<ConfigResponse> = notStubbed("config")
    override suspend fun home(): Response<HomeResponse> = notStubbed("home")
    override suspend fun categories(): Response<CategoriesResponse> = notStubbed("categories")

    override suspend fun products(
        query: String?,
        category: String?,
        minPriceKobo: Long?,
        maxPriceKobo: Long?,
        tags: List<String>?,
        inStockOnly: Boolean?,
        sort: String?,
        page: Int,
        perPage: Int,
    ): Response<ProductPageResponse> = notStubbed("products")

    override suspend fun product(slug: String): Response<ProductDetailResponse> =
        notStubbed("product")

    override suspend fun productDelivery(
        slug: String,
        state: String,
    ): Response<ProductDeliveryResponse> = notStubbed("productDelivery")

    override suspend fun suggestions(term: String): Response<SuggestionsResponse> =
        notStubbed("suggestions")

    override suspend fun recommendations(page: Int): Response<ProductPageResponse> =
        notStubbed("recommendations")

    override suspend fun cart(): Response<CartResponse> = notStubbed("cart")

    override suspend fun addToCart(body: AddToCartRequest): Response<CartResponse> =
        notStubbed("addToCart")

    override suspend fun setCartQuantity(
        itemId: String,
        body: QuantityRequest,
    ): Response<CartResponse> = notStubbed("setCartQuantity")

    override suspend fun removeCartItem(itemId: String): Response<CartResponse> =
        notStubbed("removeCartItem")

    override suspend fun deliveryZones(): Response<DeliveryZonesResponse> =
        notStubbed("deliveryZones")

    override suspend fun checkoutQuote(
        body: CheckoutQuoteRequest,
    ): Response<CheckoutQuoteResponse> = notStubbed("checkoutQuote")

    override suspend fun placeOrder(body: PlaceOrderRequest): Response<PlaceOrderResponse> =
        notStubbed("placeOrder")

    override suspend fun orders(): Response<OrdersResponse> = notStubbed("orders")

    override suspend fun order(orderNumber: String): Response<OrderDetailResponse> =
        notStubbed("order")

    override suspend fun wallet(): Response<WalletResponse> =
        notStubbed("wallet")

    override suspend fun walletTopUp(body: WalletTopUpRequest): Response<WalletTopUpResponse> =
        notStubbed("walletTopUp")

    override suspend fun walletBanks(): Response<BankListResponse> =
        notStubbed("walletBanks")

    override suspend fun walletAddBank(body: AddBankAccountRequest): Response<AddBankAccountResponse> =
        notStubbed("walletAddBank")

    override suspend fun walletWithdraw(body: WithdrawRequest): Response<WithdrawResponse> =
        notStubbed("walletWithdraw")

    override suspend fun walletPay(body: WalletPayRequest): Response<WalletPayResponse> =
        notStubbed("walletPay")

    override suspend fun paymentStatus(orderNumber: String): Response<PaymentStatusResponse> =
        notStubbed("paymentStatus")

    override suspend fun startPayment(
        orderNumber: String,
        body: StartPaymentRequest,
    ): Response<StartPaymentResponse> = notStubbed("startPayment")

    override suspend fun me(): Response<MeResponse> = notStubbed("me")

    override suspend fun signIn(body: SignInRequest): Response<SignInResponse> =
        notStubbed("signIn")

    override suspend fun signInWithGoogle(body: GoogleTokenRequest): Response<SignInResponse> =
        notStubbed("signInWithGoogle")

    override suspend fun signUp(body: SignUpRequest): Response<MessageResponse> =
        notStubbed("signUp")

    override suspend fun signOut(): Response<MessageResponse> = notStubbed("signOut")

    override suspend fun requestPasswordReset(
        body: Map<String, String>,
    ): Response<MessageResponse> = notStubbed("requestPasswordReset")

    override suspend fun requestPhoneCode(
        body: PhoneCodeRequest,
    ): Response<PhoneCodeResponse> = notStubbed("requestPhoneCode")

    override suspend fun verifyPhoneCode(
        body: PhoneVerifyRequest,
    ): Response<SignInResponse> = notStubbed("verifyPhoneCode")

    override suspend fun deleteAccount(
        body: DeleteAccountRequest,
    ): Response<MessageResponse> = notStubbed("deleteAccount")

    override suspend fun addresses(): Response<AddressesResponse> = notStubbed("addresses")

    override suspend fun saveAddress(body: SavedAddressDto): Response<AddressesResponse> =
        notStubbed("saveAddress")

    override suspend fun wishlist(): Response<WishlistResponse> = notStubbed("wishlist")

    override suspend fun addToWishlist(body: ProductRefRequest): Response<MessageResponse> =
        notStubbed("addToWishlist")

    override suspend fun removeFromWishlist(body: ProductRefRequest): Response<MessageResponse> =
        notStubbed("removeFromWishlist")

    override suspend fun createReview(body: ReviewRequest): Response<MessageResponse> =
        notStubbed("createReview")
}
