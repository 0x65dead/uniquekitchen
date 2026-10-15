package com.uniquekitchen.app.feature.home

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.network.dto.AddToCartRequest
import com.uniquekitchen.app.core.network.dto.CartDto
import com.uniquekitchen.app.core.network.dto.CartResponse
import com.uniquekitchen.app.core.network.dto.CategoryDto
import com.uniquekitchen.app.core.network.dto.HomeResponse
import com.uniquekitchen.app.core.network.dto.ProductSummaryDto
import com.uniquekitchen.app.core.network.dto.RailDto
import com.uniquekitchen.app.core.testing.FakeCatalogueDao
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import retrofit2.Response
import java.io.IOException

/**
 * The home screen's states, which are the states every screen in this app has
 * to be able to be: loading, ready, empty, failed — and ready-but-stale.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class HomeViewModelTest {

    @get:Rule
    val mainDispatcher = MainDispatcherRule()

    private fun summary() = ProductSummaryDto(
        id = "p-1",
        sku = "SKU-1",
        name = "Lagos Oak Island",
        slug = "lagos-oak-island",
        categoryId = "c-1",
        categoryName = "Islands",
        categorySlug = "islands",
        priceKobo = 4_500_000,
        inStock = true,
        quickAddVariantId = "v-1",
    )

    private fun feed() = HomeResponse(
        departments = listOf(CategoryDto(id = "c-1", name = "Islands", slug = "islands")),
        rails = listOf(RailDto(key = "featured", title = "Picked for the home", products = listOf(summary()))),
    )

    private fun viewModel(api: FakeUkApi, dao: FakeCatalogueDao = FakeCatalogueDao()) =
        HomeViewModel(CatalogueRepository(api, dao), CartRepository(api))

    @Test
    fun `it starts loading and then shows the feed`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
            },
        )

        // Before the coroutine runs: skeletons, not an empty screen.
        assertEquals(HomeUiState.Loading, model.state.value)

        advanceUntilIdle()

        val ready = model.state.value as HomeUiState.Ready
        assertEquals(1, ready.feed.rails.size)
        assertFalse(ready.stale)
    }

    /**
     * An empty catalogue is not an error.
     *
     * "There is nothing here yet" and "we could not reach the shop" need
     * different words and different buttons; conflating them is how a new
     * storefront looks broken on its first day.
     */
    @Test
    fun `an answered-but-empty catalogue is Empty, not Failed`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(HomeResponse())
            },
        )
        advanceUntilIdle()

        assertEquals(HomeUiState.Empty, model.state.value)
    }

    @Test
    fun `no cache and no connection is Failed with the real reason`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home(): Response<HomeResponse> = throw IOException("down")
            },
        )
        advanceUntilIdle()

        assertEquals(UkError.Offline, (model.state.value as HomeUiState.Failed).error)
    }

    /**
     * A cached feed is shown, and labelled.
     *
     * `stale` is what the banner is driven from. Rendering yesterday's prices
     * without saying so is the one thing a browse cache must never do.
     */
    @Test
    fun `an offline load shows the cache and marks it stale`() = runTest {
        val dao = FakeCatalogueDao()
        // Warm the cache through a successful load.
        viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
            },
            dao,
        ).also { advanceUntilIdle() }

        val offline = viewModel(
            object : FakeUkApi() {
                override suspend fun home(): Response<HomeResponse> = throw IOException("down")
            },
            dao,
        )
        advanceUntilIdle()

        val ready = offline.state.value as HomeUiState.Ready
        assertTrue(ready.stale)
        assertEquals("Picked for the home", ready.feed.rails.single().title)
    }

    /* ----------------------------------------------------------- quick add */

    /**
     * The rule, on the screen most likely to break it.
     *
     * A refused quick-add shows the server's sentence and the badge does not
     * move. A card is exactly where an optimistic increment is tempting.
     */
    @Test
    fun `a refused quick add shows the server's wording and leaves the badge alone`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
                override suspend fun addToCart(body: AddToCartRequest) =
                    refusal<CartResponse>("Only 2 available")
            },
        )
        advanceUntilIdle()
        assertEquals(0, model.cartItemCount.value)

        model.quickAdd("p-1", "v-1", "Lagos Oak Island")
        advanceUntilIdle()

        assertEquals(0, model.cartItemCount.value)
        assertEquals("Only 2 available", model.message.value?.text)
    }

    @Test
    fun `a successful quick add takes the badge from the response`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
                override suspend fun addToCart(body: AddToCartRequest) = Response.success(
                    CartResponse(cart = CartDto(cartId = "c", itemCount = 1, subtotalKobo = 4_500_000)),
                )
            },
        )
        advanceUntilIdle()

        model.quickAdd("p-1", "v-1", "Lagos Oak Island")
        advanceUntilIdle()

        assertEquals(1, model.cartItemCount.value)
        assertTrue(model.message.value?.text?.contains("added to your cart") == true)
    }

    @Test
    fun `only one add is in flight at a time`() = runTest {
        var calls = 0
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
                override suspend fun addToCart(body: AddToCartRequest): Response<CartResponse> {
                    calls++
                    return Response.success(CartResponse(cart = CartDto(itemCount = 1)))
                }
            },
        )
        advanceUntilIdle()

        // Two taps before the first finishes.
        model.quickAdd("p-1", "v-1", "A")
        model.quickAdd("p-1", "v-1", "A")
        advanceUntilIdle()

        assertEquals(1, calls)
    }

    @Test
    fun `the spinner is on the product being added and no other`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
                override suspend fun addToCart(body: AddToCartRequest) =
                    Response.success(CartResponse(cart = CartDto(itemCount = 1)))
            },
        )
        advanceUntilIdle()

        model.quickAdd("p-1", "v-1", "A")
        assertEquals("p-1", model.addingProductId.value)

        advanceUntilIdle()
        assertEquals(null, model.addingProductId.value)
    }

    @Test
    fun `a message is consumed once so it cannot re-show on recomposition`() = runTest {
        val model = viewModel(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(feed())
                override suspend fun addToCart(body: AddToCartRequest) =
                    refusal<CartResponse>("Only 2 available")
            },
        )
        advanceUntilIdle()
        model.quickAdd("p-1", "v-1", "A")
        advanceUntilIdle()

        val id = requireNotNull(model.message.value).id
        model.consumeMessage(id)

        assertEquals(null, model.message.value)
    }

    /* ------------------------------------------------------------- wording */

    @Test
    fun `a refusal is shown verbatim and a fault gets our own words`() {
        assertEquals("Only 2 available", UkError.Refused("Only 2 available").addToCartWording())
        assertEquals(
            "You are offline, so we could not add that.",
            UkError.Offline.addToCartWording(),
        )
        // No status codes, no exception names: the cause is not the customer's
        // business.
        val unexpected = UkError.Unexpected(status = 500).addToCartWording()
        assertFalse(unexpected.contains("500"))
    }
}
