package com.uniquekitchen.app.core.network

import com.uniquekitchen.app.core.network.dto.AddToCartRequest
import com.uniquekitchen.app.core.network.dto.AddressesResponse
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.CategoriesResponse
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteRequest
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteResponse
import com.uniquekitchen.app.core.network.dto.ConfigResponse
import com.uniquekitchen.app.core.network.dto.DeleteAccountRequest
import com.uniquekitchen.app.core.network.dto.DeliveryZonesResponse
import com.uniquekitchen.app.core.network.dto.GoogleTokenRequest
import com.uniquekitchen.app.core.network.dto.HomeResponse
import com.uniquekitchen.app.core.network.dto.MeResponse
import com.uniquekitchen.app.core.network.dto.MessageResponse
import com.uniquekitchen.app.core.network.dto.OrderDetailResponse
import com.uniquekitchen.app.core.network.dto.OrdersResponse
import com.uniquekitchen.app.core.network.dto.PaymentStatusResponse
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
import com.uniquekitchen.app.core.network.dto.AddBankAccountRequest
import com.uniquekitchen.app.core.network.dto.AddBankAccountResponse
import com.uniquekitchen.app.core.network.dto.BankListResponse
import com.uniquekitchen.app.core.network.dto.SignInRequest
import com.uniquekitchen.app.core.network.dto.SignInResponse
import com.uniquekitchen.app.core.network.dto.WalletPayRequest
import com.uniquekitchen.app.core.network.dto.WalletPayResponse
import com.uniquekitchen.app.core.network.dto.WalletResponse
import com.uniquekitchen.app.core.network.dto.WalletTopUpRequest
import com.uniquekitchen.app.core.network.dto.WalletTopUpResponse
import com.uniquekitchen.app.core.network.dto.WithdrawRequest
import com.uniquekitchen.app.core.network.dto.WithdrawResponse
import com.uniquekitchen.app.core.network.dto.SignUpRequest
import com.uniquekitchen.app.core.network.dto.StartPaymentRequest
import com.uniquekitchen.app.core.network.dto.StartPaymentResponse
import com.uniquekitchen.app.core.network.dto.SuggestionsResponse
import com.uniquekitchen.app.core.network.dto.WishlistResponse
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.HTTP
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * `/api/mobile/v1`, one method per route.
 *
 * Every method returns `Response<T>` rather than `T`. That is deliberate: the
 * interesting answers in this API are the refusals — "Only 2 available" is a
 * 409 with wording the customer needs to read — and a plain `T` would make
 * them exceptions, which is the wrong shape for the most common outcome of an
 * add-to-cart. `ApiCall.execute` turns a `Response` into a `UkResult`.
 *
 * Paths are relative to the storefront origin, which is a build constant.
 */
interface UkApi {

    @GET("api/mobile/v1/config")
    suspend fun config(): Response<ConfigResponse>

    @GET("api/mobile/v1/home")
    suspend fun home(): Response<HomeResponse>

    @GET("api/mobile/v1/categories")
    suspend fun categories(): Response<CategoriesResponse>

    @GET("api/mobile/v1/products")
    suspend fun products(
        @Query("q") query: String? = null,
        @Query("category") category: String? = null,
        @Query("minPrice") minPriceKobo: Long? = null,
        @Query("maxPrice") maxPriceKobo: Long? = null,
        @Query("tags") tags: List<String>? = null,
        @Query("inStock") inStockOnly: Boolean? = null,
        @Query("sort") sort: String? = null,
        @Query("page") page: Int = 1,
        @Query("perPage") perPage: Int = 24,
    ): Response<ProductPageResponse>

    @GET("api/mobile/v1/products/{slug}")
    suspend fun product(@Path("slug") slug: String): Response<ProductDetailResponse>

    @GET("api/mobile/v1/products/{slug}/delivery")
    suspend fun productDelivery(
        @Path("slug") slug: String,
        @Query("state") state: String,
    ): Response<ProductDeliveryResponse>

    @GET("api/mobile/v1/search/suggestions")
    suspend fun suggestions(@Query("q") term: String): Response<SuggestionsResponse>

    @GET("api/mobile/v1/recommendations")
    suspend fun recommendations(@Query("page") page: Int = 1): Response<ProductPageResponse>

    /* ---------------------------------------------------------------- cart */

    @GET("api/mobile/v1/cart")
    suspend fun cart(): Response<CartResponse>

    /** Can and does refuse. The badge follows the response, never the tap. */
    @POST("api/mobile/v1/cart/items")
    suspend fun addToCart(@Body body: AddToCartRequest): Response<CartResponse>

    @PATCH("api/mobile/v1/cart/items/{itemId}")
    suspend fun setCartQuantity(
        @Path("itemId") itemId: String,
        @Body body: QuantityRequest,
    ): Response<CartResponse>

    @DELETE("api/mobile/v1/cart/items/{itemId}")
    suspend fun removeCartItem(@Path("itemId") itemId: String): Response<CartResponse>

    /* ------------------------------------------------------------ checkout */

    @GET("api/mobile/v1/delivery/zones")
    suspend fun deliveryZones(): Response<DeliveryZonesResponse>

    @POST("api/mobile/v1/checkout/quote")
    suspend fun checkoutQuote(@Body body: CheckoutQuoteRequest): Response<CheckoutQuoteResponse>

    @POST("api/mobile/v1/orders")
    suspend fun placeOrder(@Body body: PlaceOrderRequest): Response<PlaceOrderResponse>

    /* -------------------------------------------------------------- orders */

    @GET("api/mobile/v1/orders")
    suspend fun orders(): Response<OrdersResponse>

    @GET("api/mobile/v1/orders/{orderNumber}")
    suspend fun order(@Path("orderNumber") orderNumber: String): Response<OrderDetailResponse>

    /**
     * What the app polls on the payment return.
     *
     * `settled` here is the only thing that may be read as "paid". A return
     * from the provider's page means the customer came back, nothing more.
     */
    @GET("api/mobile/v1/orders/{orderNumber}/payment")
    suspend fun paymentStatus(
        @Path("orderNumber") orderNumber: String,
    ): Response<PaymentStatusResponse>

    @POST("api/mobile/v1/orders/{orderNumber}/payment")
    suspend fun startPayment(
        @Path("orderNumber") orderNumber: String,
        @Body body: StartPaymentRequest,
    ): Response<StartPaymentResponse>

    /* -------------------------------------------------------------- wallet */

    @GET("api/mobile/v1/wallet")
    suspend fun wallet(): Response<WalletResponse>

    @POST("api/mobile/v1/wallet/topup")
    suspend fun walletTopUp(@Body body: WalletTopUpRequest): Response<WalletTopUpResponse>

    @GET("api/mobile/v1/wallet/banks")
    suspend fun walletBanks(): Response<BankListResponse>

    @POST("api/mobile/v1/wallet/banks")
    suspend fun walletAddBank(@Body body: AddBankAccountRequest): Response<AddBankAccountResponse>

    @POST("api/mobile/v1/wallet/withdraw")
    suspend fun walletWithdraw(@Body body: WithdrawRequest): Response<WithdrawResponse>

    @POST("api/mobile/v1/wallet/pay")
    suspend fun walletPay(@Body body: WalletPayRequest): Response<WalletPayResponse>

    /* ------------------------------------------------------------- session */

    @GET("api/mobile/v1/me")
    suspend fun me(): Response<MeResponse>

    @POST("api/mobile/v1/auth/sign-in")
    suspend fun signIn(@Body body: SignInRequest): Response<SignInResponse>

    /** Native Credential Manager sign-in; the server verifies the ID token and sets uk_session. */
    @POST("api/auth/mobile/google-token")
    suspend fun signInWithGoogle(@Body body: GoogleTokenRequest): Response<SignInResponse>

    @POST("api/mobile/v1/auth/sign-up")
    suspend fun signUp(@Body body: SignUpRequest): Response<MessageResponse>

    @POST("api/mobile/v1/auth/sign-out")
    suspend fun signOut(): Response<MessageResponse>

    @POST("api/mobile/v1/auth/password-reset")
    suspend fun requestPasswordReset(@Body body: Map<String, String>): Response<MessageResponse>

    /**
     * Ask for a login code by SMS or WhatsApp.
     *
     * The answer is deliberately the same for a number with an account and a
     * number without one. A 429 is the rate limiter's own wording and is
     * shown as sent.
     */
    @POST("api/mobile/v1/auth/phone/request-code")
    suspend fun requestPhoneCode(@Body body: PhoneCodeRequest): Response<PhoneCodeResponse>

    /**
     * Trade a login code for the same `uk_session` sign-in sets.
     *
     * Wrong, expired and exhausted codes are one 401 with one message: the
     * server does not say which, because each distinction is an oracle and
     * none of them changes what the customer does next.
     */
    @POST("api/mobile/v1/auth/phone/verify")
    suspend fun verifyPhoneCode(@Body body: PhoneVerifyRequest): Response<SignInResponse>

    /**
     * Delete the signed-in account and its data.
     *
     * The server deactivates and anonymises the account, revokes every
     * session and clears the cookie, so a success here means this device is
     * a guest again — the repository drops its local session exactly as it
     * does for sign-out.
     */
    @POST("api/mobile/v1/me/delete")
    suspend fun deleteAccount(@Body body: DeleteAccountRequest): Response<MessageResponse>

    @GET("api/mobile/v1/addresses")
    suspend fun addresses(): Response<AddressesResponse>

    @POST("api/mobile/v1/addresses")
    suspend fun saveAddress(@Body body: SavedAddressDto): Response<AddressesResponse>

    /* ---------------------------------------------------------------- saved */

    /**
     * The wishlist, behind `capabilities.wishlist`.
     *
     * A guest gets 401 rather than an empty list, which is why the app hides
     * the control until `GET /me` says there is a session: an empty state a
     * customer cannot act on is worse than no tab.
     */
    @GET("api/mobile/v1/wishlist")
    suspend fun wishlist(): Response<WishlistResponse>

    @POST("api/mobile/v1/wishlist")
    suspend fun addToWishlist(@Body body: ProductRefRequest): Response<MessageResponse>

    /**
     * `HTTP` rather than `DELETE`: Retrofit's `@DELETE` cannot carry a body,
     * and this route reads the product id from one.
     */
    @HTTP(method = "DELETE", path = "api/mobile/v1/wishlist", hasBody = true)
    suspend fun removeFromWishlist(@Body body: ProductRefRequest): Response<MessageResponse>

    /* -------------------------------------------------------------- content */

    @POST("api/mobile/v1/reviews")
    suspend fun createReview(@Body body: ReviewRequest): Response<MessageResponse>
}
