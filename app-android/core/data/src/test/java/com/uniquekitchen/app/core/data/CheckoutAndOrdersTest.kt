package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.model.PaymentState
import com.uniquekitchen.app.core.network.dto.CartDto
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteRequest
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteResponse
import com.uniquekitchen.app.core.network.dto.CheckoutSummaryDto
import com.uniquekitchen.app.core.network.dto.OrderDetailResponse
import com.uniquekitchen.app.core.network.dto.PaymentDto
import com.uniquekitchen.app.core.network.dto.PaymentStatusResponse
import com.uniquekitchen.app.core.network.dto.PlaceOrderRequest
import com.uniquekitchen.app.core.network.dto.PlaceOrderResponse
import com.uniquekitchen.app.core.network.dto.StartPaymentRequest
import com.uniquekitchen.app.core.network.dto.StateDto
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.Fixtures
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

/**
 * Checkout, orders and payment — the three places where getting it wrong costs
 * somebody money.
 */
class CheckoutAndOrdersTest {

    /* ------------------------------------------------------- idempotency */

    /**
     * A double-tapped "Place order" sends the same key twice.
     *
     * The key is minted once per checkout attempt, not per press, which is what
     * lets the server return the same order instead of minting a second one. A
     * key regenerated on each press would defeat the entire mechanism while
     * looking like it worked.
     */
    @Test
    fun `the same idempotency key is sent on a retry`() = runTest {
        val keysSeen = mutableListOf<String>()
        val api = object : FakeUkApi() {
            override suspend fun placeOrder(body: PlaceOrderRequest): Response<PlaceOrderResponse> {
                keysSeen += body.idempotencyKey
                return Response.success(PlaceOrderResponse("UK-14102026-1", 5_000_000))
            }
        }
        val repository = CheckoutRepository(api)
        val key = CheckoutRepository.newIdempotencyKey()

        repeat(2) {
            repository.placeOrder(
                contactName = "Adaeze Okafor",
                contactEmail = "adaeze@example.com",
                contactPhone = "08031234567",
                address = Fixtures.address(),
                saveAddress = false,
                promoCode = null,
                notes = null,
                idempotencyKey = key,
            )
        }

        assertEquals(2, keysSeen.size)
        assertEquals(keysSeen[0], keysSeen[1])
    }

    @Test
    fun `two separate attempts get separate keys`() {
        // Two genuinely separate orders for the same basket must be allowed, so
        // the key is a UUID rather than a hash of the cart.
        assertTrue(
            CheckoutRepository.newIdempotencyKey() != CheckoutRepository.newIdempotencyKey(),
        )
    }

    /**
     * The order payload carries no money.
     *
     * This asserts it on the wire type itself: there is no field for a total, a
     * delivery fee, a discount or a payment method, so there is nothing a
     * client could tamper with. `createOrder` re-derives every figure.
     */
    @Test
    fun `the place-order payload has no field for any amount`() {
        val fields = PlaceOrderRequest::class.java.declaredFields.map { it.name }
        // Money words only. `deliveryAddress` is a *where*, not a *how much*,
        // so "delivery" is not on the list; a delivery fee would be caught by
        // "fee" or "kobo" either way.
        val money = fields.filter { name ->
            listOf("total", "kobo", "price", "amount", "discount", "fee", "subtotal", "tax")
                .any { name.contains(it, ignoreCase = true) }
        }
        assertEquals(emptyList<String>(), money)
        // And no payment method: payment is the step after the order exists.
        assertFalse(fields.any { it.contains("payment", ignoreCase = true) })
    }

    @Test
    fun `a refused order reports the server's wording and no order number`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun placeOrder(body: PlaceOrderRequest) =
                refusal<PlaceOrderResponse>("Your cart is empty.")
        }

        val result = CheckoutRepository(api).placeOrder(
            contactName = "A",
            contactEmail = "a@example.com",
            contactPhone = "08031234567",
            address = Fixtures.address(),
            saveAddress = false,
            promoCode = null,
            notes = null,
            idempotencyKey = "key-123",
        )

        assertEquals("Your cart is empty.", ((result as UkResult.Failure).error as UkError.Refused).message)
    }

    /* ------------------------------------------------------------- quoting */

    @Test
    fun `a promo code is upper-cased so the echo matches the field`() = runTest {
        var sent: CheckoutQuoteRequest? = null
        val api = object : FakeUkApi() {
            override suspend fun checkoutQuote(
                body: CheckoutQuoteRequest,
            ): Response<CheckoutQuoteResponse> {
                sent = body
                return Response.success(
                    CheckoutQuoteResponse(
                        cart = CartDto(),
                        summary = CheckoutSummaryDto(appliedPromotionCode = "SAVE10"),
                    ),
                )
            }
        }

        CheckoutRepository(api).quote(state = "Lagos", promoCode = " save10 ")

        assertEquals("SAVE10", sent?.promoCode)
        assertEquals("Lagos", sent?.state)
    }

    @Test
    fun `a blank state is sent as absent rather than as an empty string`() = runTest {
        var sent: CheckoutQuoteRequest? = null
        val api = object : FakeUkApi() {
            override suspend fun checkoutQuote(
                body: CheckoutQuoteRequest,
            ): Response<CheckoutQuoteResponse> {
                sent = body
                return Response.success(
                    CheckoutQuoteResponse(cart = CartDto(), summary = CheckoutSummaryDto()),
                )
            }
        }

        CheckoutRepository(api).quote(state = "   ", promoCode = "")

        assertNull(sent?.state)
        assertNull(sent?.promoCode)
    }

    /**
     * The delivery trap: `configured = false` with a zero fee.
     *
     * A UI that read the figure without the flag would print "Delivery ₦0" and
     * promise free delivery nobody agreed to. With no zones seeded on this
     * deployment, this is the default answer rather than an edge case.
     */
    @Test
    fun `an unconfigured delivery keeps its flag so the UI can tell`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun checkoutQuote(body: CheckoutQuoteRequest) = Response.success(
                CheckoutQuoteResponse(
                    cart = CartDto(
                        cartId = "c-1",
                        lines = listOf(
                            com.uniquekitchen.app.core.network.dto.CartLineDto(
                                itemId = "i-1",
                                productId = "p-1",
                                productSlug = "lagos-oak-island",
                                productName = "Lagos Oak Island",
                                sku = "SKU-1",
                                unitPriceKobo = 4_500_000,
                                quantity = 1,
                                lineTotalKobo = 4_500_000,
                            ),
                        ),
                        itemCount = 1,
                        subtotalKobo = 4_500_000,
                    ),
                    summary = CheckoutSummaryDto(
                        subtotalKobo = 4_500_000,
                        deliveryKobo = 0,
                        totalKobo = 4_500_000,
                        deliveryConfigured = false,
                    ),
                ),
            )
        }

        val quote = (CheckoutRepository(api).quote("Yobe", null) as UkResult.Success).value

        assertFalse(quote.summary.deliveryConfigured)
        assertEquals(0L, quote.summary.deliveryKobo)
        // Still orderable: "we will confirm delivery with you" is a shippable
        // state on this deployment, not a blocked checkout.
        assertTrue(quote.canPlaceOrder)
    }

    @Test
    fun `a blocked quote cannot place an order`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun checkoutQuote(body: CheckoutQuoteRequest) = Response.success(
                CheckoutQuoteResponse(
                    cart = CartDto(subtotalKobo = 1),
                    summary = CheckoutSummaryDto(),
                    blocked = "SOLD_OUT",
                ),
            )
        }

        val quote = (CheckoutRepository(api).quote("Lagos", null) as UkResult.Success).value
        assertFalse(quote.canPlaceOrder)
    }

    /* ------------------------------------------------------------ payment */

    /**
     * `settled` comes from the server and is never derived.
     *
     * The server says PROCESSING and settled=true — it has asked the provider.
     * An app that computed `settled` from the state would disagree with the
     * only party that actually knows.
     */
    @Test
    fun `settled is taken from the server even when the state looks unfinished`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun paymentStatus(orderNumber: String) = Response.success(
                PaymentStatusResponse(paymentState = "PROCESSING", settled = true),
            )
        }

        val status = (OrdersRepository(api).paymentStatus("UK-1-1") as UkResult.Success).value

        assertTrue(status.settled)
        assertEquals(PaymentState.Processing, status.state)
    }

    @Test
    fun `a pending payment is not settled`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun paymentStatus(orderNumber: String) =
                Response.success(PaymentStatusResponse(paymentState = "PENDING", settled = false))
        }

        val status = (OrdersRepository(api).paymentStatus("UK-1-1") as UkResult.Success).value
        assertFalse(status.settled)
        assertTrue(status.state.canRetryPayment)
    }

    @Test
    fun `the NIN is sent as digits only and nothing else is added`() = runTest {
        var sent: StartPaymentRequest? = null
        val api = object : FakeUkApi() {
            override suspend fun startPayment(orderNumber: String, body: StartPaymentRequest) =
                sent.let {
                    sent = body
                    refusal<com.uniquekitchen.app.core.network.dto.StartPaymentResponse>("stop here")
                }
        }

        OrdersRepository(api).startPayment("UK-1-1", paymentMethodId = "CARD", nin = "123 4567 8901")

        assertEquals("12345678901", sent?.nin)
        assertEquals("CARD", sent?.paymentMethodId)
    }

    @Test
    fun `a blank payment method is sent as absent so dLocal lists everything`() = runTest {
        var sent: StartPaymentRequest? = null
        val api = object : FakeUkApi() {
            override suspend fun startPayment(orderNumber: String, body: StartPaymentRequest) =
                sent.let {
                    sent = body
                    refusal<com.uniquekitchen.app.core.network.dto.StartPaymentResponse>("stop")
                }
        }

        OrdersRepository(api).startPayment("UK-1-1", paymentMethodId = "", nin = "12345678901")

        assertNull(sent?.paymentMethodId)
    }

    /* ------------------------------------------------------ order privacy */

    /**
     * Somebody else's order is indistinguishable from one that does not exist.
     *
     * The server answers 404 for both, because a "this exists but is not yours"
     * response would confirm which order numbers are real — and they are
     * sequential by design. The app must surface that as [UkError.NotFound]
     * and must not try to tell the two apart.
     */
    @Test
    fun `another customer's order reads as not found`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun order(orderNumber: String) = notFound<OrderDetailResponse>()
        }

        val result = OrdersRepository(api).order("UK-14102026-2")

        assertEquals(UkError.NotFound, (result as UkResult.Failure).error)
    }

    @Test
    fun `a guest asking for the orders list is told to sign in, not shown an empty list`() =
        runTest {
            val api = object : FakeUkApi() {
                override suspend fun orders() =
                    unauthenticated<com.uniquekitchen.app.core.network.dto.OrdersResponse>()
            }

            val result = OrdersRepository(api).orders()

            // Unauthenticated, not an empty success: an empty list would imply
            // the customer has no orders, which is a different statement.
            assertEquals(UkError.Unauthenticated, (result as UkResult.Failure).error)
        }

    /**
     * Bank-transfer instructions are carried verbatim.
     *
     * These are account numbers somebody will copy into a banking app. A
     * "helpful" reformat is a misdirected payment.
     */
    @Test
    fun `bank transfer instructions survive the mapping unchanged`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun paymentStatus(orderNumber: String) = Response.success(
                PaymentStatusResponse(
                    payment = PaymentDto(
                        state = StateDto("AWAITING_TRANSFER", "Awaiting bank transfer", "detail"),
                        bankTransfer = mapOf(
                            "Bank" to "Wema Bank",
                            "Account number" to "0123456789",
                            "Reference" to "UK-14102026-1",
                        ),
                    ),
                    paymentState = "AWAITING_TRANSFER",
                    settled = false,
                ),
            )
        }

        val status = (OrdersRepository(api).paymentStatus("UK-1-1") as UkResult.Success).value

        assertEquals("0123456789", status.payment?.bankTransfer?.get("Account number"))
        assertEquals("Wema Bank", status.payment?.bankTransfer?.get("Bank"))
    }
}
