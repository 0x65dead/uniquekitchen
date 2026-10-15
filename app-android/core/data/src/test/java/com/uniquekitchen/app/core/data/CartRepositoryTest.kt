package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.network.dto.AddToCartRequest
import com.uniquekitchen.app.core.network.dto.CartDto
import com.uniquekitchen.app.core.network.dto.CartLineDto
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.QuantityRequest
import com.uniquekitchen.app.core.network.dto.UnavailableLineDto
import com.uniquekitchen.app.core.testing.FakeUkApi
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

/**
 * The cart, and the one rule the whole app is built around:
 *
 * **the badge follows the server's response, never the tap.**
 *
 * A refusal is the *common* case for an add-to-cart, not the exception — out of
 * stock, only two left, cart changed — so a badge that went up and then came
 * back down would be the app inventing a fact and then retracting it in front
 * of the customer. Several of these tests exist purely to make that regression
 * impossible to land.
 */
class CartRepositoryTest {

    private fun cartResponse(
        lines: List<CartLineDto> = emptyList(),
        unavailable: List<UnavailableLineDto> = emptyList(),
        freeDeliveryThresholdKobo: Long? = null,
    ) = CartResponse(
        cart = CartDto(
            cartId = "cart-1",
            lines = lines,
            itemCount = lines.sumOf { it.quantity },
            subtotalKobo = lines.sumOf { it.lineTotalKobo },
            unavailable = unavailable,
        ),
        freeDeliveryThresholdKobo = freeDeliveryThresholdKobo,
    )

    private fun line(
        itemId: String = "i-1",
        quantity: Int = 1,
        unitPriceKobo: Long = 4_500_000,
        maxQuantity: Int? = null,
        available: Boolean = true,
        notice: String? = null,
    ) = CartLineDto(
        itemId = itemId,
        productId = "p-1",
        variantId = "v-1",
        productSlug = "lagos-oak-island",
        productName = "Lagos Oak Island",
        sku = "SKU-1",
        unitPriceKobo = unitPriceKobo,
        quantity = quantity,
        lineTotalKobo = unitPriceKobo * quantity,
        available = available,
        notice = notice,
        maxQuantity = maxQuantity,
    )

    /* -------------------------------------------------- no optimism, ever */

    @Test
    fun `a refused add leaves the badge exactly where it was`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(cartResponse(listOf(line(quantity = 2))))
            override suspend fun addToCart(body: AddToCartRequest) =
                refusal<CartResponse>("You already have all 2 available in your cart")
        }
        val repository = CartRepository(api)

        repository.refresh()
        assertEquals(2, repository.itemCount.value)

        val result = repository.add("p-1", "v-1", 1)

        // The badge did not move, and the server's sentence came through whole.
        assertEquals(2, repository.itemCount.value)
        val error = (result as UkResult.Failure).error
        assertEquals(
            "You already have all 2 available in your cart",
            (error as UkError.Refused).message,
        )
    }

    @Test
    fun `a successful add takes the badge from the response, not from the quantity sent`() =
        runTest {
            val api = object : FakeUkApi() {
                override suspend fun addToCart(body: AddToCartRequest): Response<CartResponse> {
                    record("addToCart:${body.quantity}")
                    // The customer asked for 5; the server allowed 2 and said
                    // so. The badge must read 2.
                    return Response.success(
                        cartResponse(listOf(line(quantity = 2, notice = "Only 2 available"))),
                    )
                }
            }
            val repository = CartRepository(api)

            repository.add("p-1", "v-1", quantity = 5)

            assertEquals(listOf("addToCart:5"), api.calls)
            assertEquals(2, repository.itemCount.value)
            assertEquals("Only 2 available", repository.cart.value.lines.first().notice)
        }

    @Test
    fun `the held cart is untouched by a failure`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(cartResponse(listOf(line(quantity = 3))))
            override suspend fun setCartQuantity(itemId: String, body: QuantityRequest) =
                refusal<CartResponse>("Only 3 available")
        }
        val repository = CartRepository(api)
        repository.refresh()
        val before = repository.cart.value

        repository.setQuantity("i-1", 9)

        assertEquals(before, repository.cart.value)
        assertEquals(3, repository.itemCount.value)
    }

    @Test
    fun `an offline add does not change the badge`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun addToCart(body: AddToCartRequest): Response<CartResponse> =
                throw java.io.IOException("no route to host")
        }
        val repository = CartRepository(api)
        repository.seedBadge(4)

        val result = repository.add("p-1", "v-1", 1)

        assertEquals(UkError.Offline, (result as UkResult.Failure).error)
        assertEquals(4, repository.itemCount.value)
    }

    /* ----------------------------------------------------------- arithmetic */

    /**
     * No arithmetic. The subtotal is the server's figure, verbatim.
     *
     * `cart_items` has no price column on the server — every figure is resolved
     * from the catalogue at read time — so a locally recomputed subtotal would
     * be right most of the time, which is the worst possible property for a
     * number somebody is about to pay.
     */
    @Test
    fun `the subtotal is the server's figure and is not recomputed`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart(): Response<CartResponse> = Response.success(
                CartResponse(
                    cart = CartDto(
                        cartId = "c",
                        lines = listOf(line(quantity = 2, unitPriceKobo = 4_500_000)),
                        itemCount = 2,
                        // Deliberately not 2 × 4,500,000: a promotion, a
                        // repriced line. The app shows what it is told.
                        subtotalKobo = 8_000_000,
                    ),
                ),
            )
        }
        val repository = CartRepository(api)

        repository.refresh()

        assertEquals(8_000_000L, repository.cart.value.subtotalKobo)
        assertEquals(2, repository.cart.value.itemCount)
    }

    @Test
    fun `zero quantity is sent as the removal the stepper means`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun setCartQuantity(
                itemId: String,
                body: QuantityRequest,
            ): Response<CartResponse> {
                record("quantity:$itemId:${body.quantity}")
                return Response.success(cartResponse())
            }
        }
        val repository = CartRepository(api)

        repository.setQuantity("i-1", 0)

        assertEquals(listOf("quantity:i-1:0"), api.calls)
        assertEquals(0, repository.itemCount.value)
    }

    /* ------------------------------------------------------- free delivery */

    @Test
    fun `the free delivery shortfall is null when there is no threshold`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(
                cartResponse(listOf(line()), freeDeliveryThresholdKobo = null),
            )
        }
        val repository = CartRepository(api)
        repository.refresh()

        // Null, not zero: a call site cannot render "₦0 to go" from a null.
        assertEquals(null, repository.cart.value.remainingForFreeDeliveryKobo)
    }

    @Test
    fun `the shortfall is null once the threshold is met`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(
                cartResponse(
                    listOf(line(unitPriceKobo = 20_000_000)),
                    freeDeliveryThresholdKobo = 15_000_000,
                ),
            )
        }
        val repository = CartRepository(api)
        repository.refresh()

        assertEquals(null, repository.cart.value.remainingForFreeDeliveryKobo)
    }

    @Test
    fun `the shortfall is the real difference when there is one`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(
                cartResponse(
                    listOf(line(unitPriceKobo = 4_500_000)),
                    freeDeliveryThresholdKobo = 15_000_000,
                ),
            )
        }
        val repository = CartRepository(api)
        repository.refresh()

        assertEquals(10_500_000L, repository.cart.value.remainingForFreeDeliveryKobo)
    }

    /* --------------------------------------------------------- unavailable */

    /**
     * An unavailable line is kept and explained, never silently dropped.
     *
     * The server leaves the row in `cart_items` on purpose — an admin
     * unpublishing a product for ten minutes must not permanently empty every
     * open cart — so the app's job is to show the reason and let the customer
     * clear it.
     */
    @Test
    fun `unavailable lines are carried through with the server's reason`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(
                cartResponse(
                    lines = listOf(line()),
                    unavailable = listOf(
                        UnavailableLineDto(
                            itemId = "i-9",
                            productName = "Abuja Walnut Run",
                            reason = "This product is no longer available",
                        ),
                    ),
                ),
            )
        }
        val repository = CartRepository(api)
        repository.refresh()

        val unavailable = repository.cart.value.unavailable.single()
        assertEquals("Abuja Walnut Run", unavailable.productName)
        assertEquals("This product is no longer available", unavailable.reason)
        // Excluded from the count and the subtotal, as the server excludes it.
        assertEquals(1, repository.cart.value.itemCount)
    }

    /* --------------------------------------------------------- sign-out */

    @Test
    fun `forget empties the cart and the badge`() = runTest {
        val api = object : FakeUkApi() {
            override suspend fun cart() = Response.success(cartResponse(listOf(line(quantity = 3))))
        }
        val repository = CartRepository(api)
        repository.refresh()
        assertEquals(3, repository.itemCount.value)

        repository.forget()

        assertEquals(0, repository.itemCount.value)
        assertTrue(repository.cart.value.isEmpty)
    }

    @Test
    fun `seedBadge takes the count from me without claiming to have the cart`() = runTest {
        val repository = CartRepository(FakeUkApi())

        repository.seedBadge(7)

        assertEquals(7, repository.itemCount.value)
        // The lines are still unknown: `/me` carries a count, not a cart.
        assertTrue(repository.cart.value.isEmpty)
    }

    @Test
    fun `a negative count from a malformed response is ignored`() = runTest {
        val repository = CartRepository(FakeUkApi())
        repository.seedBadge(3)

        repository.seedBadge(-1)

        assertEquals(3, repository.itemCount.value)
    }
}
