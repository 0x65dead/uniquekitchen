package com.uniquekitchen.app.core.model

/**
 * The domain types the UI renders.
 *
 * Separate from the network DTOs on purpose. A DTO mirrors the wire and may
 * carry nullable fields, raw CIDs and ISO strings; these carry the decisions
 * already made — a resolved image reference, a stock position the UI can
 * `when` over, a quick-add variant that is either present or absent.
 *
 * The one rule worth stating: **there is no `soldCount` here and no deal
 * countdown.** The server sends neither (see `serialiseProductSummary`), and
 * adding either to this model would be the first step to rendering it.
 */

/** A product image, as a CID the image loader turns into a sized URL. */
data class UkImage(
    val cid: String?,
    val alt: String?,
    val width: Int? = null,
    val height: Int? = null,
) {
    val isPresent: Boolean get() = cid != null
}

/**
 * Whether this line can be bought, as one value rather than three booleans.
 *
 * `InStock` carries `remaining` only when the merchant tracks stock AND the
 * figure is low enough to be worth stating. Null means "available", not
 * "unknown" — an untracked or backorder-friendly product has no ceiling, and a
 * UI that showed "null left" or invented "many left" would be making something
 * up. See `src/lib/stock.ts`, which is where this distinction is decided.
 */
sealed interface Availability {
    data class InStock(val remaining: Int?) : Availability
    data object OutOfStock : Availability
    /** Made to order: there is a price, but the path is an enquiry, not a cart. */
    data object QuoteOnly : Availability

    val canAddToCart: Boolean get() = this is InStock
}

data class Category(
    val id: String,
    val parentId: String?,
    val name: String,
    val slug: String,
    val description: String?,
    val image: UkImage,
    val productCount: Int,
) {
    val isDepartment: Boolean get() = parentId == null
}

data class Product(
    val id: String,
    val sku: String,
    val name: String,
    val slug: String,
    val categoryName: String,
    val categorySlug: String,
    val priceKobo: Long,
    val compareAtKobo: Long?,
    val availability: Availability,
    val image: UkImage,
    val ratingAverage: Double,
    val ratingCount: Int,
    val variantCount: Int,
    /**
     * The variant a one-tap add would use, or null.
     *
     * Null means a required choice is unresolved, and **the UI must not offer a
     * quick add** — the customer picks a variant on the product page first. The
     * server decides this; the app only honours it.
     */
    val quickAddVariantId: String?,
    /** The admin's own flags. Rendered as quiet labels, never as a ranking. */
    val isNewArrival: Boolean,
    val isBestseller: Boolean,
) {
    val canQuickAdd: Boolean get() = availability.canAddToCart && quickAddVariantId != null
}

data class ProductVariant(
    val id: String,
    val sku: String,
    val name: String,
    val priceKobo: Long,
    val compareAtKobo: Long?,
    val availability: Availability,
    val image: UkImage = UkImage(null, null),
)

data class Review(
    val id: String,
    val rating: Int,
    val title: String?,
    val body: String?,
    val verifiedPurchase: Boolean,
    val authorName: String?,
    val createdAtIso: String,
)

data class ProductDetail(
    val product: Product,
    val description: String?,
    val specifications: Map<String, String>,
    val shippingInfo: String?,
    val returnInfo: String?,
    val images: List<UkImage>,
    val variants: List<ProductVariant>,
    val lowStock: Boolean,
    val reviews: List<Review>,
    val related: List<Product>,
    /** States this product has its own delivery rule for. May be empty. */
    val deliveryStates: List<String>,
)

/** One horizontally scrolling row on the home screen. */
data class ProductRail(
    val key: String,
    val title: String,
    val subtitle: String?,
    /** Set when the rail maps to a browsable category. */
    val categorySlug: String?,
    val products: List<Product>,
)

data class HomeFeed(
    val departments: List<Category>,
    val rails: List<ProductRail>,
    /** Null when no free-delivery threshold is configured. Never assumed. */
    val freeDeliveryThresholdKobo: Long?,
)

/**
 * One entry in the on-device "Recently viewed" trail.
 *
 * A snapshot, taken when the product page was opened — the same fields the
 * website's trail keeps in local storage (name, category, price, image) and
 * nothing more. There is deliberately no availability here: the trail is a
 * shortcut back to a page, not a claim about stock, and the product page
 * re-reads the live position when it opens.
 */
data class RecentlyViewedProduct(
    val id: String,
    val slug: String,
    val name: String,
    val categoryName: String,
    val priceKobo: Long,
    val imageCid: String?,
    val viewedAtMs: Long,
)

/** A page of the product grid, with the facets its filter sheet is built from. */
data class ProductPage(
    val items: List<Product>,
    val total: Int,
    val page: Int,
    val pageCount: Int,
    val facets: CatalogueFacets,
) {
    val hasMore: Boolean get() = page < pageCount
}

data class CatalogueFacets(
    val minPriceKobo: Long,
    val maxPriceKobo: Long,
    val categories: List<FacetCategory>,
    val tags: List<FacetTag>,
    /**
     * How many products carry a review. Zero means a "Top rated" sort has
     * nothing to rank, so the control is not offered rather than offered and
     * useless.
     */
    val ratedProducts: Int,
)

data class FacetCategory(val id: String, val name: String, val slug: String, val count: Int)
data class FacetTag(val tag: String, val count: Int)
