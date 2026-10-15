package com.uniquekitchen.app.feature.cart

import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.network.dto.CartDto
import com.uniquekitchen.app.core.network.dto.CartLineDto
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.QuantityRequest
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import retrofit2.Response

@OptIn(ExperimentalCoroutinesApi::class)
class CartViewModelTest {

    @get:Rule
    val mainDispatcher = MainDispatcherRule()

    private fun line(quantity: Int = 1, maxQuantity: Int? = null) = CartLineDto(
        itemId = "i-1",
        productId = "p-1",
        productSlug = "lagos-oak-island",
        productName = "Lagos Oak Island",
        sku = "SKU-1",
        unitPriceKobo = 4_500_000,
        quantity = quantity,
        lineTotalKobo = 4_500_000L * quantity,
        maxQuantity = maxQuantity,
    )

    private fun response(lines: List<CartLineDto>) = CartResponse(
        cart = CartDto(
            cartId = "c-1",
            lines = lines,
            itemCount = lines.sumOf { it.quantity },
            subtotalKobo = lines.sumOf { it.lineTotalKobo },
        ),
    )

    @Test
    fun `an empty cart is Empty rather than an error`() = runTest {
        val model = CartViewModel(
            CartRepository(
                object : FakeUkApi() {
                    override suspend fun cart() = Response.success(response(emptyList()))
                },
            ),
        )
        advanceUntilIdle()

        assertTrue(model.state.value.isEmpty)
        assertNull(model.state.value.error)
    }

    /**
     * The quantity on screen stays the server's.
     *
     * A refused increase must leave the stepper showing what is *in* the cart,
     * not what was asked for. A stepper that moved to 9 and then snapped back
     * to 3 has told the customer two different things about their own cart.
     */
    @Test
    fun `a refused quantity leaves the displayed quantity alone`() = runTest {
        val api = object : FakeUkApi() {
            var refreshes = 0
            override suspend fun cart(): Response<CartResponse> {
                refreshes++
                return Response.success(response(listOf(line(quantity = 3, maxQuantity = 3))))
            }

            override suspend fun setCartQuantity(itemId: String, body: QuantityRequest) =
                refusal<CartResponse>("Only 3 available")
        }
        val model = CartViewModel(CartRepository(api))
        advanceUntilIdle()

        model.setQuantity("i-1", 9)
        advanceUntilIdle()

        assertEquals(3, model.state.value.cart.lines.single().quantity)
        assertEquals("Only 3 available", model.message.value)
        // Re-read after a refusal: the usual cause is the cart changing
        // underneath, and the customer needs to see what it is now.
        assertEquals(2, api.refreshes)
    }

    @Test
    fun `only the line being changed is busy`() = runTest {
        val model = CartViewModel(
            CartRepository(
                object : FakeUkApi() {
                    override suspend fun cart() = Response.success(response(listOf(line())))
                    override suspend fun setCartQuantity(itemId: String, body: QuantityRequest) =
                        Response.success(response(listOf(line(quantity = 2))))
                },
            ),
        )
        advanceUntilIdle()

        model.setQuantity("i-1", 2)
        assertEquals("i-1", model.state.value.busyItemId)

        advanceUntilIdle()
        assertNull(model.state.value.busyItemId)
        assertEquals(2, model.state.value.cart.lines.single().quantity)
    }

    @Test
    fun `a second tap while one change is in flight is dropped`() = runTest {
        var calls = 0
        val model = CartViewModel(
            CartRepository(
                object : FakeUkApi() {
                    override suspend fun cart() = Response.success(response(listOf(line())))
                    override suspend fun setCartQuantity(
                        itemId: String,
                        body: QuantityRequest,
                    ): Response<CartResponse> {
                        calls++
                        return Response.success(response(listOf(line(quantity = 2))))
                    }
                },
            ),
        )
        advanceUntilIdle()

        model.setQuantity("i-1", 2)
        model.setQuantity("i-1", 3)
        advanceUntilIdle()

        assertEquals(1, calls)
    }

    @Test
    fun `removing a line names it in the confirmation`() = runTest {
        val model = CartViewModel(
            CartRepository(
                object : FakeUkApi() {
                    override suspend fun cart() = Response.success(response(listOf(line())))
                    override suspend fun removeCartItem(itemId: String) =
                        Response.success(response(emptyList()))
                },
            ),
        )
        advanceUntilIdle()

        model.remove("i-1", "Lagos Oak Island")
        advanceUntilIdle()

        assertEquals("Lagos Oak Island removed", model.message.value)
        assertTrue(model.state.value.cart.isEmpty)
    }

    @Test
    fun `an offline refresh reports itself rather than showing an empty cart`() = runTest {
        val model = CartViewModel(
            CartRepository(
                object : FakeUkApi() {
                    override suspend fun cart(): Response<CartResponse> =
                        throw java.io.IOException("down")
                },
            ),
        )
        advanceUntilIdle()

        assertEquals(
            com.uniquekitchen.app.core.common.UkError.Offline,
            model.state.value.error,
        )
        // Not "empty": an empty cart and an unreachable one are different
        // statements, and only one of them has a "start shopping" button.
        assertTrue(!model.state.value.isEmpty)
    }
}
