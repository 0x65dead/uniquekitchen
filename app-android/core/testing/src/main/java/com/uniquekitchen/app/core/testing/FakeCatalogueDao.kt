package com.uniquekitchen.app.core.testing

import com.uniquekitchen.app.core.database.CachedCategory
import com.uniquekitchen.app.core.database.CachedHomeMeta
import com.uniquekitchen.app.core.database.CachedProduct
import com.uniquekitchen.app.core.database.CachedRail
import com.uniquekitchen.app.core.database.CachedRailItem
import com.uniquekitchen.app.core.database.CachedRailProduct
import com.uniquekitchen.app.core.database.CatalogueDao
import com.uniquekitchen.app.core.database.RecentlyViewedRow

/**
 * The browse cache, in memory.
 *
 * Room's own in-memory builder would need Robolectric and a real SQLite, which
 * is a lot of machinery for a cache whose only interesting behaviour is "does
 * the fallback answer and does it say it is a fallback". The DAO's transaction
 * defaults are inherited from the interface, so `replaceHome` and `clearAll`
 * run their real bodies against this — which is the part worth exercising.
 */
class FakeCatalogueDao : CatalogueDao {

    val products: LinkedHashMap<String, CachedProduct> = linkedMapOf()
    val categories: LinkedHashMap<String, CachedCategory> = linkedMapOf()
    val rails: LinkedHashMap<String, CachedRail> = linkedMapOf()
    val railItems: MutableList<CachedRailItem> = mutableListOf()
    var meta: CachedHomeMeta? = null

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

    override suspend fun productsInCategory(categorySlug: String, limit: Int): List<CachedProduct> =
        products.values.filter { it.categorySlug == categorySlug }.take(limit)

    override suspend fun upsertProducts(products: List<CachedProduct>) {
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

    override suspend fun clearRails() {
        rails.clear()
    }

    override suspend fun clearRailItems() {
        railItems.clear()
    }

    override suspend fun clearCategories() {
        categories.clear()
    }

    override suspend fun clearProducts() {
        products.clear()
    }

    override suspend fun evictStrandedProducts(cutoff: Long) {
        val referenced = railItems.map { it.productId }.toSet()
        products.entries.removeAll { (id, row) -> row.fetchedAt < cutoff && id !in referenced }
    }

    val recentlyViewedRows: LinkedHashMap<String, RecentlyViewedRow> = linkedMapOf()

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

    override suspend fun clearRecentlyViewed() {
        recentlyViewedRows.clear()
    }
}
