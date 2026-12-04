package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.database.CachedCategory
import com.uniquekitchen.app.core.database.CachedHomeMeta
import com.uniquekitchen.app.core.database.CachedProduct
import com.uniquekitchen.app.core.database.CachedRail
import com.uniquekitchen.app.core.database.CachedRailItem
import com.uniquekitchen.app.core.database.CatalogueDao
import com.uniquekitchen.app.core.database.RecentlyViewedRow
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.DeliveryQuote
import com.uniquekitchen.app.core.model.HomeFeed
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.ProductPage
import com.uniquekitchen.app.core.model.ProductRail
import com.uniquekitchen.app.core.model.RecentlyViewedProduct
import com.uniquekitchen.app.core.model.UkImage
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.toModel
import javax.inject.Inject
import javax.inject.Singleton

/** How a browse read may be answered. */
data class Cached<T>(val value: T, val fromCache: Boolean, val fetchedAtMs: Long?)

/** Sort orders the server's `searchSchema` accepts. Nothing else is sendable. */
enum class ProductSort(val wire: String, val label: String) {
    Relevance("relevance", "Most relevant"),
    Newest("newest", "Newest first"),
    PriceLowToHigh("price-asc", "Price: low to high"),
    PriceHighToLow("price-desc", "Price: high to low"),
    BestSelling("best-selling", "Best selling"),
    /** Offered only when `facets.ratedProducts > 0`: ranking nothing is not a sort. */
    Rating("rating", "Top rated"),
}

/** Everything a PLP query can carry. Mirrors `searchSchema` exactly. */
data class ProductQuery(
    val term: String? = null,
    val categorySlug: String? = null,
    val minPriceKobo: Long? = null,
    val maxPriceKobo: Long? = null,
    val tags: List<String> = emptyList(),
    val inStockOnly: Boolean = false,
    val sort: ProductSort = ProductSort.Relevance,
    val page: Int = 1,
) {
    val hasFilters: Boolean
        get() = minPriceKobo != null || maxPriceKobo != null || tags.isNotEmpty() || inStockOnly
}

/**
 * Catalogue reads, with the browse cache in front of the home feed.
 *
 * The cache is for **browse only**, and only the home feed and the category
 * list go through it. A product page, a search and a PLP are read live: they
 * carry stock figures a customer is about to act on, and a stale "2 left" that
 * turns into a refusal at the cart is a worse experience than a spinner.
 *
 * The cache is a *fallback*, not a first read. The network is always tried
 * first and the cache answers only when it fails — so a customer with a working
 * connection never sees yesterday's prices, and a customer on a dead one sees
 * the shop instead of an error page. [Cached.fromCache] is carried out so the
 * UI can say "showing what we last loaded" rather than implying it is current.
 */
@Singleton
class CatalogueRepository @Inject constructor(
    private val api: UkApi,
    private val dao: CatalogueDao,
) {

    suspend fun home(): UkResult<Cached<HomeFeed>> {
        return when (val live = ApiCall.execute { api.home() }) {
            is UkResult.Success -> {
                val feed = live.value.toModel()
                runCatching { store(feed) }
                UkResult.Success(Cached(feed, fromCache = false, fetchedAtMs = null))
            }

            is UkResult.Failure -> {
                val cached = runCatching { readCachedHome() }.getOrNull()
                // Only a transport failure falls back. A 500 with a usable
                // cache is still worth showing; a 401 is not a browse problem
                // and must surface so the session handling can react.
                if (cached != null && live.error.isWorthFallingBackFrom()) {
                    UkResult.Success(cached)
                } else {
                    live
                }
            }
        }
    }

    suspend fun categories(): UkResult<Cached<List<Category>>> {
        return when (val live = ApiCall.execute { api.categories() }) {
            is UkResult.Success -> {
                val categories = live.value.categories.map { it.toModel() }
                runCatching {
                    dao.replaceCategories(
                        live.value.categories.mapIndexed { index, dto ->
                            CachedCategory(
                                id = dto.id,
                                parentId = dto.parentId,
                                name = dto.name,
                                slug = dto.slug,
                                description = dto.description,
                                imageCid = dto.imageCid,
                                productCount = dto.productCount,
                                /*
                                 * The response's own index, not `dto.position`.
                                 *
                                 * `listCategories` already returns them in
                                 * catalogue order, so the index is the order.
                                 * Reading `dto.position` instead looked more
                                 * faithful and was not: the field defaults to 0
                                 * when absent, so a genuine first-position 0
                                 * and a missing value are the same number, and
                                 * two categories ended up tied — which `ORDER
                                 * BY position` then broke arbitrarily.
                                 */
                                position = index,
                                fetchedAt = System.currentTimeMillis(),
                            )
                        },
                    )
                }
                UkResult.Success(Cached(categories, fromCache = false, fetchedAtMs = null))
            }

            is UkResult.Failure -> {
                val rows = runCatching { dao.categories() }.getOrNull()
                if (!rows.isNullOrEmpty() && live.error.isWorthFallingBackFrom()) {
                    UkResult.Success(
                        Cached(
                            rows.map { it.toCategory() },
                            fromCache = true,
                            fetchedAtMs = rows.minOf { it.fetchedAt },
                        ),
                    )
                } else {
                    live
                }
            }
        }
    }

    /** Live, always. See the class note on why a PLP is not cached. */
    suspend fun products(query: ProductQuery): UkResult<ProductPage> =
        ApiCall.execute {
            api.products(
                query = query.term?.takeIf { it.isNotBlank() },
                category = query.categorySlug,
                minPriceKobo = query.minPriceKobo,
                maxPriceKobo = query.maxPriceKobo,
                tags = query.tags.takeIf { it.isNotEmpty() },
                // Sent only when true: `inStock=false` is a filter meaning
                // "only out-of-stock items", which nobody asked for.
                inStockOnly = true.takeIf { query.inStockOnly },
                sort = query.sort.wire,
                page = query.page,
            )
        }.map { it.toModel() }

    suspend fun product(slug: String): UkResult<ProductDetail> =
        ApiCall.execute { api.product(slug) }.map { it.toModel() }

    suspend fun suggestions(term: String): UkResult<List<String>> =
        ApiCall.execute { api.suggestions(term) }.map { it.suggestions }

    suspend fun recommendations(page: Int = 1): UkResult<ProductPage> =
        ApiCall.execute { api.recommendations(page) }.map { it.toModel() }

    suspend fun productDelivery(slug: String, state: String): UkResult<DeliveryQuote> =
        ApiCall.execute { api.productDelivery(slug, state) }.map { it.toModel() }

    /**
     * What the cache holds for a product page, for the offline case only.
     *
     * Returns the *card* fields and nothing else — no description, no gallery,
     * no variants, no reviews — because that is all the browse cache stores. A
     * caller uses it to render a recognisable page with an explicit "we could
     * not reach the shop" banner, never to pretend the full page loaded.
     */
    suspend fun cachedProductCard(slug: String): Product? =
        runCatching { dao.productBySlug(slug)?.toProduct() }.getOrNull()

    /**
     * Note that a product page was opened, for the home screen's trail.
     *
     * Fire-and-forget by design: the trail is a convenience, and a failed
     * write must never fail or delay the page that recorded it. The stored
     * fields are the snapshot the home rail renders (see [RecentlyViewedRow]).
     */
    suspend fun recordRecentlyViewed(product: Product) {
        runCatching {
            dao.recordView(
                RecentlyViewedRow(
                    slug = product.slug,
                    productId = product.id,
                    name = product.name,
                    categoryName = product.categoryName,
                    priceKobo = product.priceKobo,
                    imageCid = product.image.cid,
                    viewedAt = System.currentTimeMillis(),
                ),
                RECENTLY_VIEWED_LIMIT,
            )
        }
    }

    /** The trail, newest first. Empty when nothing has been viewed yet. */
    suspend fun recentlyViewed(): List<RecentlyViewedProduct> =
        runCatching { dao.recentlyViewed(RECENTLY_VIEWED_LIMIT) }
            .getOrDefault(emptyList())
            .map { row ->
                RecentlyViewedProduct(
                    id = row.productId,
                    slug = row.slug,
                    name = row.name,
                    categoryName = row.categoryName,
                    priceKobo = row.priceKobo,
                    imageCid = row.imageCid,
                    viewedAtMs = row.viewedAt,
                )
            }

    suspend fun clearCache() {
        runCatching { dao.clearAll() }
    }

    /* --------------------------------------------------------------- cache */

    private suspend fun store(feed: HomeFeed) {
        val now = System.currentTimeMillis()
        val products = linkedMapOf<String, CachedProduct>()
        val railItems = mutableListOf<CachedRailItem>()

        // A product on two rails is stored once (the map is keyed by id) and
        // referenced twice, so one price edit cannot leave two prices behind.
        feed.rails.forEach { rail ->
            rail.products.forEachIndexed { itemIndex, product ->
                products[product.id] = product.toCached(now)
                railItems += CachedRailItem(
                    railKey = rail.key,
                    productId = product.id,
                    position = itemIndex,
                )
            }
        }

        dao.replaceHome(
            departments = feed.departments.mapIndexed { index, category ->
                CachedCategory(
                    id = category.id,
                    parentId = category.parentId,
                    name = category.name,
                    slug = category.slug,
                    description = category.description,
                    imageCid = category.image.cid,
                    productCount = category.productCount,
                    position = index,
                    fetchedAt = now,
                )
            },
            rails = feed.rails.mapIndexed { index, rail ->
                CachedRail(
                    key = rail.key,
                    title = rail.title,
                    subtitle = rail.subtitle,
                    categorySlug = rail.categorySlug,
                    position = index,
                    fetchedAt = now,
                )
            },
            railItems = railItems,
            products = products.values.toList(),
            meta = CachedHomeMeta(
                freeDeliveryThresholdKobo = feed.freeDeliveryThresholdKobo,
                fetchedAt = now,
            ),
        )
    }

    private suspend fun readCachedHome(): Cached<HomeFeed>? {
        val rails = dao.rails()
        val departments = dao.departments()
        if (rails.isEmpty() && departments.isEmpty()) return null

        val railProducts = if (rails.isEmpty()) {
            emptyMap()
        } else {
            dao.railProducts(rails.map { it.key }).groupBy(
                keySelector = { it.railKey },
                valueTransform = { it.product },
            )
        }
        val meta = dao.homeMeta()
        val feed = HomeFeed(
            departments = departments.map { it.toCategory() },
            rails = rails
                .map { rail ->
                    ProductRail(
                        key = rail.key,
                        title = rail.title,
                        subtitle = rail.subtitle,
                        categorySlug = rail.categorySlug,
                        products = railProducts[rail.key].orEmpty().map { it.toProduct() },
                    )
                }
                .filter { it.products.isNotEmpty() },
            freeDeliveryThresholdKobo = meta?.freeDeliveryThresholdKobo,
        )
        if (feed.rails.isEmpty() && feed.departments.isEmpty()) return null

        return Cached(
            feed,
            fromCache = true,
            fetchedAtMs = meta?.fetchedAt ?: dao.oldestProductFetchedAt(),
        )
    }
}

/**
 * Whether a cached answer is better than this error.
 *
 * Offline and a timeout: yes — the shop is there, the connection is not. A
 * 401, a refusal or a 404: no — those are answers, and hiding one behind a
 * cached page would stop the app reacting to an expired session.
 */
/** How many entries the recently-viewed trail keeps. Matches the website's 12. */
private const val RECENTLY_VIEWED_LIMIT = 12

private fun UkError.isWorthFallingBackFrom(): Boolean = when (this) {
    UkError.Offline -> true
    is UkError.Timeout -> true
    is UkError.Unexpected -> true
    UkError.Unauthenticated, UkError.NotFound, is UkError.Refused, is UkError.RateLimited -> false
}


private fun CachedCategory.toCategory(): Category = Category(
    id = id,
    parentId = parentId,
    name = name,
    slug = slug,
    description = description,
    image = UkImage(cid = imageCid, alt = name),
    productCount = productCount,
)

private fun Product.toCached(now: Long): CachedProduct = CachedProduct(
    id = id,
    sku = sku,
    name = name,
    slug = slug,
    categoryName = categoryName,
    categorySlug = categorySlug,
    priceKobo = priceKobo,
    compareAtKobo = compareAtKobo,
    inStock = availability is Availability.InStock,
    requiresQuote = availability is Availability.QuoteOnly,
    availableQuantity = (availability as? Availability.InStock)?.remaining,
    imageCid = image.cid,
    imageAlt = image.alt,
    ratingAverage = ratingAverage,
    ratingCount = ratingCount,
    variantCount = variantCount,
    quickAddVariantId = quickAddVariantId,
    isNewArrival = isNewArrival,
    isBestseller = isBestseller,
    fetchedAt = now,
)

private fun CachedProduct.toProduct(): Product = Product(
    id = id,
    sku = sku,
    name = name,
    slug = slug,
    categoryName = categoryName,
    categorySlug = categorySlug,
    priceKobo = priceKobo,
    compareAtKobo = compareAtKobo,
    availability = when {
        requiresQuote -> Availability.QuoteOnly
        !inStock -> Availability.OutOfStock
        else -> Availability.InStock(availableQuantity)
    },
    image = UkImage(cid = imageCid, alt = imageAlt ?: name),
    ratingAverage = ratingAverage,
    ratingCount = ratingCount,
    variantCount = variantCount,
    quickAddVariantId = quickAddVariantId,
    isNewArrival = isNewArrival,
    isBestseller = isBestseller,
)
