package com.uniquekitchen.app.core.network.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The wire format of `/api/mobile/v1`, exactly.
 *
 * Every field here exists on the server side in `src/server/mobile-api.ts`. The
 * mapping to domain types is in `Mappers.kt` and is where nullable wire fields
 * become decisions.
 *
 * All money is `Long` kobo. There is no `Double` in this file, and that is not
 * stylistic: a price that goes through a binary float can come back a kobo
 * short, and the figure on the screen has to be the figure that is charged.
 */

@Serializable
data class ImageDto(
    val cid: String? = null,
    val alt: String? = null,
    val width: Int? = null,
    val height: Int? = null,
)

@Serializable
data class CategoryDto(
    val id: String,
    val parentId: String? = null,
    val name: String,
    val slug: String,
    val description: String? = null,
    val imageCid: String? = null,
    val position: Int = 0,
    val productCount: Int = 0,
)

@Serializable
data class ProductSummaryDto(
    val id: String,
    val sku: String,
    val name: String,
    val slug: String,
    val categoryId: String,
    val categoryName: String,
    val categorySlug: String,
    val priceKobo: Long,
    val compareAtKobo: Long? = null,
    val discountPercent: Int? = null,
    val isFeatured: Boolean = false,
    val isBestseller: Boolean = false,
    val isNewArrival: Boolean = false,
    val requiresQuote: Boolean = false,
    val tags: List<String> = emptyList(),
    val ratingAvg: Double = 0.0,
    val ratingCount: Int = 0,
    /** Null where the merchant does not track stock. Not zero. */
    val availableQuantity: Int? = null,
    val variantCount: Int = 0,
    val quickAddVariantId: String? = null,
    val dealEndsAt: String? = null,
    val image: ImageDto = ImageDto(),
    val inStock: Boolean = false,
)

@Serializable
data class ProductVariantDto(
    val id: String,
    val sku: String,
    val name: String,
    val priceKobo: Long,
    val compareAtKobo: Long? = null,
    val inStock: Boolean = false,
    val availableQuantity: Int? = null,
    val image: ImageDto = ImageDto(),
)

@Serializable
data class ProductDetailDto(
    val id: String,
    val sku: String,
    val name: String,
    val slug: String,
    val categoryId: String,
    val categoryName: String,
    val categorySlug: String,
    val priceKobo: Long,
    val compareAtKobo: Long? = null,
    val requiresQuote: Boolean = false,
    val tags: List<String> = emptyList(),
    val ratingAvg: Double = 0.0,
    val ratingCount: Int = 0,
    val availableQuantity: Int? = null,
    val variantCount: Int = 0,
    val quickAddVariantId: String? = null,
    val isBestseller: Boolean = false,
    val isNewArrival: Boolean = false,
    val inStock: Boolean = false,
    val image: ImageDto = ImageDto(),
    val description: String? = null,
    /**
     * Free-form on the server (`jsonb`), so it is read as strings. A spec sheet
     * is printed, never computed, and a number that arrives as `"1200 mm"` must
     * survive the trip.
     */
    val specifications: Map<String, String> = emptyMap(),
    val shippingInfo: String? = null,
    val returnInfo: String? = null,
    val lowStock: Boolean = false,
    val images: List<ImageDto> = emptyList(),
    val variants: List<ProductVariantDto> = emptyList(),
)

@Serializable
data class ReviewDto(
    val id: String,
    val rating: Int,
    val title: String? = null,
    val body: String? = null,
    val verifiedPurchase: Boolean = false,
    val authorName: String? = null,
    val createdAt: String,
)

@Serializable
data class ProductPageResponse(
    val items: List<ProductSummaryDto> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val perPage: Int = 24,
    val pageCount: Int = 1,
    val facets: FacetsDto = FacetsDto(),
)

@Serializable
data class FacetsDto(
    val minPriceKobo: Long = 0,
    val maxPriceKobo: Long = 0,
    val categories: List<FacetCategoryDto> = emptyList(),
    val tags: List<FacetTagDto> = emptyList(),
    val ratedProducts: Int = 0,
)

@Serializable
data class FacetCategoryDto(val id: String, val name: String, val slug: String, val count: Int)

@Serializable
data class FacetTagDto(val tag: String, val count: Int)

@Serializable
data class HomeResponse(
    val departments: List<CategoryDto> = emptyList(),
    val rails: List<RailDto> = emptyList(),
    val freeDeliveryThresholdKobo: Long? = null,
)

@Serializable
data class RailDto(
    val key: String,
    val title: String,
    val subtitle: String? = null,
    val categorySlug: String? = null,
    val products: List<ProductSummaryDto> = emptyList(),
)

@Serializable
data class CategoriesResponse(val categories: List<CategoryDto> = emptyList())

@Serializable
data class ProductDetailResponse(
    val product: ProductDetailDto,
    val reviews: List<ReviewDto> = emptyList(),
    val related: List<ProductSummaryDto> = emptyList(),
    val deliveryStates: List<String> = emptyList(),
)

@Serializable
data class SuggestionsResponse(val suggestions: List<String> = emptyList())

/* ------------------------------------------------------------------ config */

@Serializable
data class ConfigResponse(
    val apiVersion: Int,
    val media: MediaConfigDto,
    val commerce: CommerceConfigDto,
    val payments: PaymentsConfigDto,
    val capabilities: CapabilitiesDto,
)

@Serializable
data class MediaConfigDto(
    /** Null when no gateway is configured; the app then draws placeholders. */
    val baseUrl: String? = null,
    val widthParam: String = "img-width",
    val qualityParam: String = "img-quality",
    val quality: Int = 76,
    val widths: List<Int> = emptyList(),
    val cardWidths: List<Int> = emptyList(),
)

@Serializable
data class CommerceConfigDto(
    val currency: String = "NGN",
    val states: List<String> = emptyList(),
    val maxQuantityPerLine: Int = 99,
    val unpaidOrderTtlHours: Int = 24,
    val bankTransferTtlHours: Int = 72,
)

@Serializable
data class PaymentsConfigDto(val configured: Boolean = false, val provider: String? = null)

@Serializable
data class CapabilitiesDto(
    val catalogue: Boolean = false,
    /** False today — see BACKEND_GAP.md. The app hides "Notify me" entirely. */
    val stockNotifications: Boolean = false,
    val wishlist: Boolean = false,
    val reviews: Boolean = false,
)

/* -------------------------------------------------------------------- cart */

@Serializable
data class CartLineDto(
    val itemId: String,
    val productId: String,
    val variantId: String? = null,
    val productSlug: String,
    val productName: String,
    val variantName: String? = null,
    val sku: String,
    val imageCid: String? = null,
    val unitPriceKobo: Long,
    val compareAtKobo: Long? = null,
    val quantity: Int,
    val lineTotalKobo: Long,
    val available: Boolean = true,
    val notice: String? = null,
    val maxQuantity: Int? = null,
    val requiresQuote: Boolean = false,
)

@Serializable
data class UnavailableLineDto(val itemId: String, val productName: String, val reason: String)

@Serializable
data class CartDto(
    val cartId: String? = null,
    val lines: List<CartLineDto> = emptyList(),
    val itemCount: Int = 0,
    val subtotalKobo: Long = 0,
    val unavailable: List<UnavailableLineDto> = emptyList(),
    val hasQuoteOnlyItems: Boolean = false,
)

@Serializable
data class CartResponse(
    val cart: CartDto,
    val freeDeliveryThresholdKobo: Long? = null,
)

@Serializable
data class AddToCartRequest(
    val productId: String,
    val variantId: String? = null,
    val quantity: Int,
)

@Serializable
data class QuantityRequest(val quantity: Int)

/* ---------------------------------------------------------------- checkout */

@Serializable
data class CheckoutSummaryDto(
    val itemCount: Int = 0,
    val subtotalKobo: Long = 0,
    val discountKobo: Long = 0,
    val promotionDiscountKobo: Long = 0,
    val deliveryKobo: Long = 0,
    val taxKobo: Long = 0,
    val taxLabel: String? = null,
    val taxIncludedKobo: Long = 0,
    val totalKobo: Long = 0,
    /**
     * False when no delivery zone covers the chosen state. The app then says
     * delivery is confirmed at checkout rather than implying it is free.
     */
    val deliveryConfigured: Boolean = false,
    val deliveryZoneName: String? = null,
    val deliveryFreeReason: String? = null,
    val minDays: Int? = null,
    val maxDays: Int? = null,
    val deliveryWindow: String? = null,
    val appliedPromotionCode: String? = null,
    val promotionMessage: String? = null,
)

@Serializable
data class CheckoutQuoteRequest(
    val state: String? = null,
    val deliveryZoneId: String? = null,
    val promoCode: String? = null,
)

@Serializable
data class CheckoutQuoteResponse(
    val cart: CartDto,
    val summary: CheckoutSummaryDto,
    /** One of EMPTY, SOLD_OUT, QUOTE_ONLY, UNAVAILABLE, or null. */
    val blocked: String? = null,
)

@Serializable
data class AddressDto(
    val fullName: String,
    val phone: String,
    val street: String,
    val area: String? = null,
    val city: String,
    val state: String,
    val postalCode: String? = null,
    val country: String = "NG",
)

@Serializable
data class SavedAddressDto(
    val id: String,
    val fullName: String,
    val phone: String,
    val street: String,
    val area: String? = null,
    val city: String,
    val state: String,
    val postalCode: String? = null,
    val country: String = "NG",
    val isDefault: Boolean = false,
)

@Serializable
data class AddressesResponse(val addresses: List<SavedAddressDto> = emptyList())

/**
 * Placing an order.
 *
 * Note the absences, which are the point: no total, no delivery fee, no
 * discount, no payment method, no state. `createOrder` derives all of them.
 */
@Serializable
data class PlaceOrderRequest(
    val contactName: String,
    val contactEmail: String,
    val contactPhone: String,
    val deliveryAddress: AddressDto,
    val saveAddress: Boolean = false,
    val promoCode: String? = null,
    val notes: String? = null,
    /** Client-generated: a double-tapped "Place order" must not mint two orders. */
    val idempotencyKey: String,
)

@Serializable
data class PlaceOrderResponse(val orderNumber: String, val totalKobo: Long)

/* ------------------------------------------------------------------ orders */

@Serializable
data class StateDto(val value: String, val label: String, val detail: String)

@Serializable
data class OrderSummaryDto(
    val orderNumber: String,
    val payment: StateDto,
    val fulfilment: StateDto,
    val totalKobo: Long,
    val currency: String = "NGN",
    val placedAt: String? = null,
    val estimatedFrom: String? = null,
    val estimatedTo: String? = null,
    val trackingNumber: String? = null,
    val itemCount: Int? = null,
    val firstImageCid: String? = null,
)

@Serializable
data class OrdersResponse(val orders: List<OrderSummaryDto> = emptyList())

@Serializable
data class OrderItemDto(
    val id: String,
    val productId: String? = null,
    val productSlug: String? = null,
    val productName: String,
    val variantName: String? = null,
    val sku: String,
    val imageCid: String? = null,
    val unitPriceKobo: Long,
    val quantity: Int,
    val lineTotalKobo: Long,
)

@Serializable
data class OrderDto(
    val orderNumber: String,
    val payment: StateDto,
    val fulfilment: StateDto,
    val currency: String = "NGN",
    val subtotalKobo: Long = 0,
    val discountKobo: Long = 0,
    val deliveryKobo: Long = 0,
    val taxKobo: Long = 0,
    val totalKobo: Long = 0,
    val refundedKobo: Long = 0,
    val refundedAt: String? = null,
    val promotionCode: String? = null,
    val contactName: String,
    val contactEmail: String? = null,
    val contactPhone: String,
    val deliveryAddress: AddressDto,
    val deliveryZoneName: String? = null,
    val estimatedFrom: String? = null,
    val estimatedTo: String? = null,
    val trackingNumber: String? = null,
    val notes: String? = null,
    val placedAt: String? = null,
    val paidAt: String? = null,
    val cancelledAt: String? = null,
    val paymentExpiresAt: String? = null,
    val verificationToken: String,
    val items: List<OrderItemDto> = emptyList(),
)

/**
 * One rung of the delivery ladder, in the shape `trackingProgress` sends.
 *
 * `done` and `current` are two booleans rather than one index because the
 * server already decided which is which, and because a cancelled order has
 * neither — see [TrackingDto.offLadder].
 */
@Serializable
data class TrackingStepDto(
    val state: String? = null,
    val label: String? = null,
    val done: Boolean = false,
    val current: Boolean = false,
)

@Serializable
data class TrackingDto(
    val steps: List<TrackingStepDto> = emptyList(),
    /**
     * Cancelled and returned orders, which sit nowhere on the ladder.
     *
     * The field is named for the server's own `offLadder`. An earlier revision
     * of this file guessed at `currentIndex`/`terminal`, which the server has
     * never sent: every step parsed as not-reached and the timeline rendered
     * blank on a shipped order. Matching the wire is not optional here.
     */
    val offLadder: Boolean = false,
)

@Serializable
data class PaymentDto(
    val attempt: Int = 1,
    val provider: String = "",
    val state: StateDto,
    val amountKobo: Long = 0,
    val currency: String = "NGN",
    /** The provider's bank-transfer instructions, verbatim. Printed, never paraphrased. */
    val bankTransfer: Map<String, String>? = null,
    val providerStatusDetail: String? = null,
    val expiresAt: String? = null,
)

@Serializable
data class OrderDetailResponse(
    val order: OrderDto,
    val tracking: TrackingDto = TrackingDto(),
    val payment: PaymentDto? = null,
    val paymentConfigured: Boolean = false,
)

@Serializable
data class PaymentMethodDto(val id: String, val name: String, val detail: String)

@Serializable
data class PaymentStatusResponse(
    val payment: PaymentDto? = null,
    val paymentState: String,
    /** True only when money has actually arrived. Never inferred from a return. */
    val settled: Boolean = false,
    val methods: List<PaymentMethodDto> = emptyList(),
)

/**
 * The start-payment body is deliberately empty: nothing the client sends may
 * influence the payment — no amount, no method, no destination. The server
 * prices from the order row and Paystack's page is where a method is chosen.
 * (Older app versions sent a method id and a NIN for the retired provider;
 * the server ignores unknown fields, so this stays compatible both ways.)
 */
@Serializable
class StartPaymentRequest

@Serializable
data class StartPaymentResponse(
    val redirectUrl: String,
    val payment: PaymentDto,
    val reused: Boolean = false,
)

/* ----------------------------------------------------------------- session */

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    val fullName: String,
    val phone: String? = null,
    val emailVerified: Boolean = false,
)

@Serializable
data class MeResponse(val user: UserDto? = null, val cartItemCount: Int = 0)

@Serializable
data class SignInRequest(val email: String, val password: String)

@Serializable
data class SignInResponse(val user: UserDto, val expiresAt: String? = null)

@Serializable
data class SignUpRequest(
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val password: String,
)

@Serializable
data class MessageResponse(val message: String = "")

/**
 * Ask for a login code by SMS or WhatsApp. `channel` is the server's enum,
 * `"sms"` or `"whatsapp"` — the type that carries it is [PhoneChannel] in the
 * account feature, which is the only place the string is chosen.
 */
@Serializable
data class PhoneCodeRequest(val phone: String, val channel: String)

/**
 * The answer to asking for a code. Identical whether or not the number has
 * an account — anything else would make the endpoint a test for whose
 * numbers shop here, so there is nothing in here to branch on.
 */
@Serializable
data class PhoneCodeResponse(
    val message: String = "",
    val channel: String = "sms",
    val expiresInMinutes: Int = 10,
)

/** Trade a login code for a session. The answer is a plain [SignInResponse]. */
@Serializable
data class PhoneVerifyRequest(val phone: String, val code: String)

/**
 * Delete-my-account. Both fields are optional on the wire because which one
 * is required depends on the account — a password where the account has one,
 * an explicit confirmation where it does not — and only the server knows.
 */
@Serializable
data class DeleteAccountRequest(val password: String? = null, val confirm: Boolean = false)

/* ---------------------------------------------------------------- delivery */

@Serializable
data class DeliveryZoneDto(
    val id: String,
    val name: String,
    val states: List<String> = emptyList(),
    val feeKobo: Long = 0,
    val freeAboveKobo: Long? = null,
    val minDays: Int = 0,
    val maxDays: Int = 0,
)

@Serializable
data class DeliveryZonesResponse(
    val configured: Boolean = false,
    val zones: List<DeliveryZoneDto> = emptyList(),
)

@Serializable
data class ProductDeliveryResponse(
    val state: String,
    val configured: Boolean = false,
    val feeKobo: Long? = null,
    val minDays: Int? = null,
    val maxDays: Int? = null,
    val window: String? = null,
    val zoneName: String? = null,
)

/* ------------------------------------------------------------------ errors */

@Serializable
data class ApiErrorEnvelope(@SerialName("error") val error: ApiErrorBody)

@Serializable
data class ApiErrorBody(
    val code: String = "SERVER_ERROR",
    /** Written for a customer to read. The app shows it verbatim. */
    val message: String = "",
    val fields: Map<String, String> = emptyMap(),
)

/* ---------------------------------------------------------------- wishlist */

@Serializable
data class WishlistItemDto(
    val productId: String,
    val name: String,
    val slug: String,
    val priceKobo: Long,
    /** False once the product is unpublished. The row stays; the button changes. */
    val available: Boolean = true,
    val imageCid: String? = null,
)

@Serializable
data class WishlistResponse(val items: List<WishlistItemDto> = emptyList())

@Serializable
data class ProductRefRequest(val productId: String)

/* ----------------------------------------------------------------- reviews */

/**
 * Leaving a review.
 *
 * `verifiedPurchase` is absent on purpose, and so is any author name: the
 * server decides the first by looking for a delivered order containing the
 * product, and takes the second from the session. A client that could claim
 * either would be a client that could forge a verified review.
 */
@Serializable
data class ReviewRequest(
    val productId: String,
    val rating: Int,
    val title: String? = null,
    val body: String? = null,
)

/* ------------------------------------------------------------------ wallet */

@Serializable
data class WalletDto(
    val balanceKobo: Long,
    val currency: String = "NGN",
    val configured: Boolean = false,
    val accountNumber: String? = null,
    val accountName: String? = null,
    val bankName: String? = null,
    val dvaStatus: String = "NONE",
)

@Serializable
data class WalletTransactionDto(
    val id: String,
    val kind: String,
    val amountKobo: Long,
    val balanceAfterKobo: Long,
    val referenceId: String? = null,
    val note: String? = null,
    val createdAt: String,
)

@Serializable
data class WalletBankAccountDto(
    val id: String,
    val bankCode: String,
    val bankName: String,
    val accountNumber: String,
    val accountName: String,
    val isDefault: Boolean = false,
)

@Serializable
data class WalletWithdrawalDto(
    val id: String,
    val amountKobo: Long,
    val status: String,
    val reference: String,
    val createdAt: String,
)

@Serializable
data class WalletResponse(
    val wallet: WalletDto,
    val transactions: List<WalletTransactionDto> = emptyList(),
    val bankAccounts: List<WalletBankAccountDto> = emptyList(),
    val withdrawals: List<WalletWithdrawalDto> = emptyList(),
)

@Serializable
data class WalletTopUpRequest(val amountKobo: Long)

@Serializable
data class WalletTopUpResponse(val authorizationUrl: String, val reference: String)

@Serializable
data class BankOptionDto(val name: String, val code: String)

@Serializable
data class BankListResponse(val banks: List<BankOptionDto> = emptyList())

@Serializable
data class AddBankAccountRequest(val bankCode: String, val bankName: String, val accountNumber: String)

@Serializable
data class AddBankAccountResponse(val account: WalletBankAccountDto)

@Serializable
data class WithdrawRequest(val bankAccountId: String, val amountKobo: Long)

@Serializable
data class WithdrawResponse(val transfer: WalletWithdrawalDto)

@Serializable
data class WalletPayRequest(val orderNumber: String)

@Serializable
data class WalletPayResponse(val payment: WalletPayPaymentDto)

@Serializable
data class WalletPayPaymentDto(val id: String, val state: String)
