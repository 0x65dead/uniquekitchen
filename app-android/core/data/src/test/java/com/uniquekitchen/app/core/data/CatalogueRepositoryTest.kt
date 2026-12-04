package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.database.CachedCategory
import com.uniquekitchen.app.core.database.CachedHomeMeta
import com.uniquekitchen.app.core.database.CachedProduct
import com.uniquekitchen.app.core.database.CachedRail
import com.uniquekitchen.app.core.database.CachedRailItem
import com.uniquekitchen.app.core.database.CachedRailProduct
import com.uniquekitchen.app.core.database.CatalogueDao
import com.uniquekitchen.app.core.database.RecentlyViewedRow
import com.uniquekitchen.app.core.network.dto.CategoriesResponse
import com.uniquekitchen.app.core.network.dto.CategoryDto
import com.uniquekitchen.app.core.network.dto.HomeResponse
import com.uniquekitchen.app.core.network.dto.ProductSummaryDto
import com.uniquekitchen.app.core.network.dto.RailDto
import com.uniquekitchen.app.core.testing.FakeUkApi
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response
import java.io.IOException
import java.net.SocketTimeoutException

/**
 * The browse cache, and the one thing it must never do: answer silently.
 *
 * The cache is a *fallback*, not a first read. A customer with a working
 * connection sees live prices; a customer on a dead one sees the shop with a
 * banner saying so. Those two are different, and `fromCache` is what lets the
 * UI tell them apart.
 */
class CatalogueRepositoryTest {

    /** An in-memory stand-in for Room. Only what the repository calls. */
    private class FakeDao : CatalogueDao {
        val products = linkedMapOf<String, CachedProduct>()
        val categories = linkedMapOf<String, CachedCategory>()
        val rails = linkedMapOf<String, CachedRail>()
        val railItems = mutableListOf<CachedRailItem>()
        var meta: CachedHomeMeta? = null
        var writes = 0

        override suspend fun departments(): List<CachedCategory> =
            categories.values.filter { it.parentId == null }.sortedBy { it.position }

        override suspend fun categories(): List<CachedCategory> =
            categories.values.sortedBy { it.position }

        override suspend fun rails(): List<CachedRail> = rails.values.sortedBy { it.position }

        override suspend fun railProducts(railKeys: List<String>): List<CachedRailProduct> =
            railItems.filter { it.railKey in railKeys }
                .sortedWith(compareBy<CachedRailItem> { it.railKey }.thenBy { it.position })
                .mapNotNull { item ->
                    products[item.productId]?.let { CachedRailProduct(item.railKey, it) }
                }

        override suspend fun homeMeta(): CachedHomeMeta? = meta

        override suspend fun oldestProductFetchedAt(): Long? =
            products.values.minOfOrNull { it.fetchedAt }

        override suspend fun productBySlug(slug: String): CachedProduct? =
            products.values.firstOrNull { it.slug == slug }

        override suspend fun productsInCategory(categorySlug: String, limit: Int) =
            products.values.filter { it.categorySlug == categorySlug }.take(limit)

        override suspend fun upsertProducts(products: List<CachedProduct>) {
            writes++
            products.forEach { this.products[it.id] = it }
        }

        override suspend fun upsertCategories(categories: List<CachedCategory>) {
            categories.forEach { this.categories[it.id] = it }
        }

        override suspend fun upsertRails(rails: List<CachedRail>) {
            rails.forEach { this.rails[it.key] = it }
        }

        override suspend fun upsertRailItems(items: List<CachedRailItem>) {
            railItems += items
        }

        override suspend fun upsertHomeMeta(meta: CachedHomeMeta) {
            this.meta = meta
        }

        override suspend fun clearRails() = rails.clear()
        override suspend fun clearRailItems() = railItems.clear()
        override suspend fun clearCategories() = categories.clear()
        override suspend fun clearProducts() = products.clear()

        override suspend fun evictStrandedProducts(cutoff: Long) {
            val referenced = railItems.map { it.productId }.toSet()
            products.entries.removeAll { (id, row) ->
                row.fetchedAt < cutoff && id !in referenced
            }
        }

        val recentlyViewedRows = linkedMapOf<String, RecentlyViewedRow>()

        override suspend fun recentlyViewed(limit: Int): List<RecentlyViewedRow> =
            recentlyViewedRows.values.sortedByDescending { it.viewedAt }.take(limit)

        override suspend fun upsertRecentlyViewed(row: RecentlyViewedRow) {
            recentlyViewedRows[row.slug] = row
        }

        override suspend fun trimRecentlyViewed(keep: Int) {
            val keepers = recentlyViewedRows.values.sortedByDescending { it.viewedAt }.take(keep)
            recentlyViewedRows.clear()
            keepers.forEach { recentlyViewedRows[it.slug] = it }
        }

        override suspend fun clearRecentlyViewed() = recentlyViewedRows.clear()
    }

    private fun summary(id: String = "p-1", slug: String = "lagos-oak-island") = ProductSummaryDto(
        id = id,
        sku = "SKU-$id",
        name = "Lagos Oak Island",
        slug = slug,
        categoryId = "c-1",
        categoryName = "Islands",
        categorySlug = "islands",
        priceKobo = 4_500_000,
        inStock = true,
        quickAddVariantId = "v-1",
    )

    private fun homeResponse() = HomeResponse(
        departments = listOf(
            CategoryDto(id = "c-1", name = "Islands", slug = "islands", position = 0, productCount = 4),
        ),
        rails = listOf(
            RailDto(key = "featured", title = "Picked for the home", products = listOf(summary())),
        ),
        freeDeliveryThresholdKobo = 15_000_000,
    )

    /* ------------------------------------------------- live first, always */

    @Test
    fun `a live home is not reported as cached`() = runTest {
        val dao = FakeDao()
        val api = object : FakeUkApi() {
            override suspend fun home() = Response.success(homeResponse())
        }

        val result = CatalogueRepository(api, dao).home() as UkResult.Success

        assertFalse(result.value.fromCache)
        assertEquals(1, result.value.value.rails.size)
        // It was written through for the next dead connection.
        assertTrue(dao.products.isNotEmpty())
    }

    @Test
    fun `an offline home falls back to the cache and says so`() = runTest {
        val dao = FakeDao()
        val writing = object : FakeUkApi() {
            override suspend fun home() = Response.success(homeResponse())
        }
        CatalogueRepository(writing, dao).home()

        val offline = object : FakeUkApi() {
            override suspend fun home(): Response<HomeResponse> = throw IOException("down")
        }
        val result = CatalogueRepository(offline, dao).home() as UkResult.Success

        assertTrue(result.value.fromCache)
        assertEquals("Picked for the home", result.value.value.rails.single().title)
        // The threshold is cached too, so an offline home can still state it.
        assertEquals(15_000_000L, result.value.value.freeDeliveryThresholdKobo)
    }

    @Test
    fun `a timeout also falls back`() = runTest {
        val dao = FakeDao()
        CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        ).home()

        val slow = object : FakeUkApi() {
            override suspend fun home(): Response<HomeResponse> = throw SocketTimeoutException()
        }

        assertTrue((CatalogueRepository(slow, dao).home() as UkResult.Success).value.fromCache)
    }

    /**
     * A 401 is an answer, not a connection problem.
     *
     * Hiding it behind a cached page would stop the app reacting to an expired
     * session — the customer would browse a stale catalogue while every cart
     * action failed.
     */
    @Test
    fun `an auth failure is not hidden behind the cache`() = runTest {
        val dao = FakeDao()
        CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        ).home()

        val unauthorised = object : FakeUkApi() {
            override suspend fun home() = unauthenticated<HomeResponse>()
        }
        val result = CatalogueRepository(unauthorised, dao).home()

        assertEquals(UkError.Unauthenticated, (result as UkResult.Failure).error)
    }

    @Test
    fun `a refusal is not hidden behind the cache either`() = runTest {
        val dao = FakeDao()
        CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        ).home()

        val refusing = object : FakeUkApi() {
            override suspend fun home() = refusal<HomeResponse>("Nope")
        }

        assertTrue(CatalogueRepository(refusing, dao).home() is UkResult.Failure)
    }

    @Test
    fun `an empty cache cannot answer, so the error surfaces`() = runTest {
        val offline = object : FakeUkApi() {
            override suspend fun home(): Response<HomeResponse> = throw IOException("down")
        }

        val result = CatalogueRepository(offline, FakeDao()).home()

        assertEquals(UkError.Offline, (result as UkResult.Failure).error)
    }

    /* ----------------------------------------------- the cache is a replace */

    /**
     * A refresh replaces the rails rather than merging them.
     *
     * A home screen assembled from Monday's rails and Tuesday's products is a
     * screen nobody designed, and a merge would leave a product on a rail it
     * had been removed from.
     */
    @Test
    fun `a second home replaces the rails rather than appending`() = runTest {
        val dao = FakeDao()
        val api = object : FakeUkApi() {
            var call = 0
            override suspend fun home(): Response<HomeResponse> {
                call++
                return Response.success(
                    if (call == 1) {
                        homeResponse()
                    } else {
                        HomeResponse(
                            departments = homeResponse().departments,
                            rails = listOf(
                                RailDto(
                                    key = "new-arrival",
                                    title = "New in",
                                    products = listOf(summary(id = "p-2", slug = "abuja-walnut")),
                                ),
                            ),
                        )
                    },
                )
            }
        }
        val repository = CatalogueRepository(api, dao)

        repository.home()
        repository.home()

        assertEquals(listOf("new-arrival"), dao.rails.keys.toList())
        assertEquals(1, dao.railItems.size)
    }

    /* ----------------------------------------------- not cached on purpose */

    /**
     * A PLP and a product page are never cached.
     *
     * They carry stock figures a customer is about to act on, and a stale
     * "2 left" that turns into a refusal at the cart is worse than a spinner.
     */
    @Test
    fun `a product listing failure has no cached fallback`() = runTest {
        val dao = FakeDao()
        CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        ).home()

        val offline = object : FakeUkApi() {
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
            ): Response<com.uniquekitchen.app.core.network.dto.ProductPageResponse> =
                throw IOException("down")
        }

        val result = CatalogueRepository(offline, dao).products(ProductQuery())

        assertTrue(result is UkResult.Failure)
    }

    /**
     * The cached card is for the offline PDP, and carries only card fields.
     *
     * No description, no gallery, no variants — because that is all the browse
     * cache holds. The caller uses it to render a recognisable page behind an
     * explicit banner, never to pretend the full page loaded.
     */
    @Test
    fun `the cached card is available for an offline product page`() = runTest {
        val dao = FakeDao()
        val repository = CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        )
        repository.home()

        val card = repository.cachedProductCard("lagos-oak-island")

        assertEquals("Lagos Oak Island", card?.name)
        assertEquals(4_500_000L, card?.priceKobo)
        assertNull(repository.cachedProductCard("never-seen"))
    }

    /* ----------------------------------------------------------- categories */

    /**
     * The cache preserves the server's order, including a genuine position 0.
     *
     * `listCategories` already sorts (`ORDER BY c.position, c.name`), so the
     * wire order *is* catalogue order and the cache's job is to not scramble
     * it. The first category carrying `position = 0` is the case that broke an
     * earlier version of this: the write used `dto.position` with a fallback
     * for "absent", and 0 is indistinguishable from absent — so two rows tied
     * and `ORDER BY position` picked between them arbitrarily.
     */
    @Test
    fun `categories fall back to the cache in the server's own order`() = runTest {
        val dao = FakeDao()
        val api = object : FakeUkApi() {
            override suspend fun categories() = Response.success(
                CategoriesResponse(
                    listOf(
                        // As the server sends them: sorted, first one at 0.
                        CategoryDto(id = "c-1", name = "Islands", slug = "islands", position = 0),
                        CategoryDto(id = "c-2", name = "Worktops", slug = "worktops", position = 1),
                        CategoryDto(id = "c-3", name = "Cabinets", slug = "cabinets", position = 2),
                    ),
                ),
            )
        }
        CatalogueRepository(api, dao).categories()

        val offline = object : FakeUkApi() {
            override suspend fun categories(): Response<CategoriesResponse> = throw IOException("x")
        }
        val cached = CatalogueRepository(offline, dao).categories() as UkResult.Success

        assertTrue(cached.value.fromCache)
        assertEquals(
            listOf("Islands", "Worktops", "Cabinets"),
            cached.value.value.map { it.name },
        )
    }

    @Test
    fun `clearing the cache leaves nothing to fall back on`() = runTest {
        val dao = FakeDao()
        val repository = CatalogueRepository(
            object : FakeUkApi() {
                override suspend fun home() = Response.success(homeResponse())
            },
            dao,
        )
        repository.home()

        repository.clearCache()

        assertTrue(dao.products.isEmpty())
        assertTrue(dao.rails.isEmpty())
        assertNull(repository.cachedProductCard("lagos-oak-island"))
    }
}
