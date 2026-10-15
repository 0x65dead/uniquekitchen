package com.uniquekitchen.app.feature.checkout

import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.data.CheckoutRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.model.CheckoutBlock
import com.uniquekitchen.app.core.network.dto.CartDto
import com.uniquekitchen.app.core.network.dto.CartLineDto
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteRequest
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteResponse
import com.uniquekitchen.app.core.network.dto.CheckoutSummaryDto
import com.uniquekitchen.app.core.network.dto.PlaceOrderRequest
import com.uniquekitchen.app.core.network.dto.PlaceOrderResponse
import com.uniquekitchen.app.core.testing.FakeCatalogueDao
import com.uniquekitchen.app.core.testing.FakeSessionStore
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.MainDispatcherRule
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import retrofit2.Response

/**
 * Checkout: the figures, the field errors, and the idempotency key.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class CheckoutViewModelTest {

    @get:Rule
    val mainDispatcher = MainDispatcherRule()

    private fun cartWithOneLine() = CartDto(
        cartId = "c-1",
        lines = listOf(
            CartLineDto(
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
    )

    /**
     * Built with real repositories over a fake API, so the wiring under test is
     * the wiring that ships. Only the HTTP boundary and the session store are
     * substituted.
     */
    private fun model(api: FakeUkApi): CheckoutViewModel {
        val cart = CartRepository(api)
        val catalogue = CatalogueRepository(api, FakeCatalogueDao())
        return CheckoutViewModel(
            checkout = CheckoutRepository(api),
            cart = cart,
            account = AccountRepository(api, FakeSessionStore(), cart, catalogue),
            config = ConfigRepository(api),
        )
    }

    private fun quoting(
        summary: CheckoutSummaryDto = CheckoutSummaryDto(
            itemCount = 1,
            subtotalKobo = 4_500_000,
            deliveryKobo = 0,
            totalKobo = 4_500_000,
            deliveryConfigured = false,
        ),
        blocked: String? = null,
        onPlace: ((PlaceOrderRequest) -> Response<PlaceOrderResponse>)? = null,
    ) = object : FakeUkApi() {
        override suspend fun checkoutQuote(body: CheckoutQuoteRequest) =
            Response.success(CheckoutQuoteResponse(cartWithOneLine(), summary, blocked))

        override suspend fun cart() = Response.success(CartResponse(cartWithOneLine()))

        override suspend fun placeOrder(body: PlaceOrderRequest): Response<PlaceOrderResponse> =
            onPlace?.invoke(body) ?: Response.success(PlaceOrderResponse("UK-14102026-1", 4_500_000))
    }

    @Test
    fun `the summary is the server's figures`() = runTest {
        val view = model(quoting())
        advanceUntilIdle()

        val summary = requireNotNull(view.state.value.summary)
        assertEquals(4_500_000L, summary.totalKobo)
        // The flag survives alongside the zero, so the UI can say "confirmed at
        // checkout" rather than "free".
        assertFalse(summary.deliveryConfigured)
        assertEquals(0L, summary.deliveryKobo)
    }

    @Test
    fun `an order cannot be placed until the form looks complete`() = runTest {
        val view = model(quoting())
        advanceUntilIdle()

        assertFalse(view.state.value.canPlaceOrder)

        fillIn(view)
        advanceUntilIdle()

        assertTrue(view.state.value.canPlaceOrder)
    }

    @Test
    fun `a blocked cart cannot place an order whatever the form says`() = runTest {
        val view = model(quoting(blocked = "SOLD_OUT"))
        advanceUntilIdle()
        fillIn(view)
        advanceUntilIdle()

        assertEquals(CheckoutBlock.SoldOut, view.state.value.blocked)
        assertFalse(view.state.value.canPlaceOrder)
    }

    /**
     * The key is minted once for the screen, not once per press.
     *
     * Two presses send the same key, so the server returns the same order
     * rather than minting a second one. A key regenerated per press would look
     * like it worked and would mint two orders on a double tap.
     */
    @Test
    fun `two presses send one idempotency key`() = runTest {
        val keys = mutableListOf<String>()
        val view = model(
            quoting(
                onPlace = { body ->
                    keys += body.idempotencyKey
                    Response.success(PlaceOrderResponse("UK-14102026-1", 4_500_000))
                },
            ),
        )
        advanceUntilIdle()
        fillIn(view)
        advanceUntilIdle()

        view.placeOrder()
        view.placeOrder()
        advanceUntilIdle()

        assertTrue("expected at least one submission", keys.isNotEmpty())
        assertEquals(1, keys.distinct().size)
    }

    @Test
    fun `placing an order emits the order number`() = runTest {
        val view = model(quoting())
        advanceUntilIdle()
        fillIn(view)
        advanceUntilIdle()

        view.placeOrder()
        advanceUntilIdle()

        assertEquals(
            CheckoutEvent.Placed("UK-14102026-1"),
            view.event.value,
        )
    }

    /**
     * Field errors come back keyed by the schema path the value was sent under,
     * so a form looks its error up by the same name it sent and there is no
     * translation table to drift.
     */
    @Test
    fun `a rejected address keeps its per-field errors`() = runTest {
        val view = model(
            quoting(
                onPlace = {
                    Response.error(
                        400,
                        """{"error":{"code":"BAD_REQUEST","message":"Check the highlighted fields",
                           "fields":{"deliveryAddress.state":"Choose a Nigerian state"}}}"""
                            .toResponseBody("application/json".toMediaType()),
                    )
                },
            ),
        )
        advanceUntilIdle()
        fillIn(view)
        advanceUntilIdle()

        view.placeOrder()
        advanceUntilIdle()

        assertEquals(
            "Choose a Nigerian state",
            view.state.value.fieldErrors["deliveryAddress.state"],
        )
        assertFalse(view.state.value.placing)
    }

    @Test
    fun `a refused order shows the server's wording and no event`() = runTest {
        val view = model(
            quoting(onPlace = { refusalResponse("Your cart is empty.") }),
        )
        advanceUntilIdle()
        fillIn(view)
        advanceUntilIdle()

        view.placeOrder()
        advanceUntilIdle()

        assertEquals("Your cart is empty.", view.message.value)
        assertEquals(null, view.event.value)
    }

    @Test
    fun `typing a street line does not re-quote, but choosing a state does`() = runTest {
        var quotes = 0
        val api = object : FakeUkApi() {
            override suspend fun checkoutQuote(body: CheckoutQuoteRequest): Response<CheckoutQuoteResponse> {
                quotes++
                return Response.success(
                    CheckoutQuoteResponse(cartWithOneLine(), CheckoutSummaryDto()),
                )
            }

            override suspend fun cart() = Response.success(CartResponse(cartWithOneLine()))
        }
        val view = CheckoutViewModel(
            checkout = CheckoutRepository(api),
            cart = CartRepository(api),
            account = AccountRepository(
                api,
                FakeSessionStore(),
                CartRepository(api),
                CatalogueRepository(api, FakeCatalogueDao()),
            ),
            config = ConfigRepository(api),
        )
        advanceUntilIdle()
        val afterInitial = quotes

        view.update { it.copy(street = "12 Bourdillon Road") }
        advanceUntilIdle()
        assertEquals("a street line must not cost a request", afterInitial, quotes)

        view.update { it.copy(state = "Lagos") }
        advanceUntilIdle()
        assertEquals(afterInitial + 1, quotes)
    }

    private fun fillIn(view: CheckoutViewModel) {
        view.update {
            it.copy(
                contactName = "Adaeze Okafor",
                contactEmail = "adaeze@example.com",
                contactPhone = "08031234567",
                street = "12 Bourdillon Road",
                city = "Lagos",
                state = "Lagos",
            )
        }
    }

    private fun refusalResponse(message: String): Response<PlaceOrderResponse> = Response.error(
        409,
        """{"error":{"code":"CONFLICT","message":"$message"}}"""
            .toResponseBody("application/json".toMediaType()),
    )
}
