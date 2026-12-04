package com.uniquekitchen.app.core.database

import androidx.room.ColumnInfo
import androidx.room.Embedded
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * The browse cache. **Catalogue only.**
 *
 * What is cached: products, categories and the home rails' composition — the
 * things a customer looks at before they commit to anything. What is *not*
 * cached, ever: the cart, a total, a delivery fee, an order, a payment state.
 *
 * That line is not a matter of taste. `cart_items` has no price column on the
 * server — every figure is resolved from the catalogue at read time — so a
 * stored cart is a stored lie as soon as an admin edits a price. The same goes
 * for a total and for a payment state. Anything authoritative is read live or
 * not shown.
 *
 * The prices stored here are therefore **display prices for a browse screen**,
 * not figures anything is charged against. They are shown with the catalogue
 * they came from while the network is away, and the moment a customer taps
 * "add to cart" the server re-prices the line and can refuse it.
 *
 * `fetchedAt` is on every row rather than on a separate metadata table so a
 * partial cache cannot pretend to be fresher than its oldest row.
 */
@Entity(tableName = "cached_products")
data class CachedProduct(
    @PrimaryKey val id: String,
    val sku: String,
    val name: String,
    val slug: String,
    val categoryName: String,
    val categorySlug: String,
    val priceKobo: Long,
    val compareAtKobo: Long?,
    /** The wire's three stock fields, stored raw so the mapper stays the one
     *  place that folds them into an `Availability`. */
    val inStock: Boolean,
    val requiresQuote: Boolean,
    val availableQuantity: Int?,
    val imageCid: String?,
    val imageAlt: String?,
    val ratingAverage: Double,
    val ratingCount: Int,
    val variantCount: Int,
    val quickAddVariantId: String?,
    val isNewArrival: Boolean,
    val isBestseller: Boolean,
    @ColumnInfo(index = true) val fetchedAt: Long,
)

@Entity(tableName = "cached_categories")
data class CachedCategory(
    @PrimaryKey val id: String,
    val parentId: String?,
    val name: String,
    val slug: String,
    val description: String?,
    val imageCid: String?,
    val productCount: Int,
    /** Catalogue order, so a restored home screen lists departments as the
     *  admin arranged them rather than alphabetically. */
    val position: Int,
    @ColumnInfo(index = true) val fetchedAt: Long,
)

/**
 * A home rail's identity and its membership, kept apart from the products.
 *
 * Two tables rather than one denormalised blob because the same product appears
 * on several rails, and storing it per-rail would mean one price update leaving
 * four different prices in the cache.
 */
@Entity(tableName = "cached_rails")
data class CachedRail(
    @PrimaryKey val key: String,
    val title: String,
    val subtitle: String?,
    val categorySlug: String?,
    val position: Int,
    @ColumnInfo(index = true) val fetchedAt: Long,
)

@Entity(tableName = "cached_rail_items", primaryKeys = ["railKey", "productId"])
data class CachedRailItem(
    @ColumnInfo(index = true) val railKey: String,
    val productId: String,
    val position: Int,
)

data class CachedRailProduct(
    val railKey: String,
    @Embedded val product: CachedProduct,
)

/**
 * The one non-catalogue row, and the only thing worth explaining twice.
 *
 * `GET /home` carries a free-delivery threshold. It is a *configuration*
 * figure, not a price or a total — the server decides whether it is met, every
 * time, inside `summariseCart`. Caching it lets an offline home screen say
 * "free delivery over ₦150,000" instead of saying nothing, and no arithmetic
 * anywhere depends on it.
 */
@Entity(tableName = "cached_home_meta")
data class CachedHomeMeta(
    @PrimaryKey val id: Int = 1,
    val freeDeliveryThresholdKobo: Long?,
    val fetchedAt: Long,
)

/**
 * The on-device "Recently viewed" trail: one snapshot row per product page
 * opened, newest first, capped by the DAO.
 *
 * Like the website's local-storage trail, this is a snapshot — the name,
 * category, price and image as they were when the page was opened — so the
 * home rail can render without a round trip per entry. It is a shortcut
 * back to the product page, never a stock or price claim: the page itself
 * re-reads the live figures when it opens. Nothing here is charged against.
 */
@Entity(tableName = "recently_viewed")
data class RecentlyViewedRow(
    @PrimaryKey val slug: String,
    val productId: String,
    val name: String,
    val categoryName: String,
    val priceKobo: Long,
    val imageCid: String?,
    val viewedAt: Long,
)
