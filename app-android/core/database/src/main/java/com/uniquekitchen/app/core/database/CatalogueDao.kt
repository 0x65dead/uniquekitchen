package com.uniquekitchen.app.core.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction

/**
 * Reads and writes the browse cache.
 *
 * Every write is a [Transaction]-wrapped replace of a whole section, not a
 * merge. A home screen assembled from Monday's rails and Tuesday's products
 * is a screen nobody designed, and "delete what was there, write what arrived"
 * cannot leave a product on a rail it was removed from.
 */
@Dao
interface CatalogueDao {

    /* ------------------------------------------------------------- reading */

    @Query("SELECT * FROM cached_categories WHERE parentId IS NULL ORDER BY position ASC")
    suspend fun departments(): List<CachedCategory>

    @Query("SELECT * FROM cached_categories ORDER BY position ASC")
    suspend fun categories(): List<CachedCategory>

    @Query("SELECT * FROM cached_rails ORDER BY position ASC")
    suspend fun rails(): List<CachedRail>

    /**
     * Load all home-rail products in one query rather than issuing one query
     * per rail. The join omits stale membership rows, and ordering preserves
     * the server's product order within each rail.
     */
    @Query(
        """
        SELECT i.railKey AS railKey, p.* FROM cached_products p
        INNER JOIN cached_rail_items i ON i.productId = p.id
        WHERE i.railKey IN (:railKeys)
        ORDER BY i.railKey ASC, i.position ASC
        """,
    )
    suspend fun railProducts(railKeys: List<String>): List<CachedRailProduct>

    @Query("SELECT * FROM cached_home_meta WHERE id = 1")
    suspend fun homeMeta(): CachedHomeMeta?

    /** The oldest thing in the cache, which is how fresh the cache is. */
    @Query("SELECT MIN(fetchedAt) FROM cached_products")
    suspend fun oldestProductFetchedAt(): Long?

    @Query("SELECT * FROM cached_products WHERE slug = :slug LIMIT 1")
    suspend fun productBySlug(slug: String): CachedProduct?

    /** The recently-viewed trail, newest first. */
    @Query("SELECT * FROM recently_viewed ORDER BY viewedAt DESC LIMIT :limit")
    suspend fun recentlyViewed(limit: Int): List<RecentlyViewedRow>

    @Query(
        """
        SELECT * FROM cached_products
        WHERE categorySlug = :categorySlug
        ORDER BY name ASC
        LIMIT :limit
        """,
    )
    suspend fun productsInCategory(categorySlug: String, limit: Int): List<CachedProduct>

    /* ------------------------------------------------------------- writing */

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProducts(products: List<CachedProduct>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCategories(categories: List<CachedCategory>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRails(rails: List<CachedRail>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRailItems(items: List<CachedRailItem>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertHomeMeta(meta: CachedHomeMeta)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRecentlyViewed(row: RecentlyViewedRow)

    /** Drop trail entries beyond the newest [keep]. */
    @Query(
        """
        DELETE FROM recently_viewed
        WHERE slug NOT IN (SELECT slug FROM recently_viewed ORDER BY viewedAt DESC LIMIT :keep)
        """,
    )
    suspend fun trimRecentlyViewed(keep: Int)

    @Query("DELETE FROM recently_viewed")
    suspend fun clearRecentlyViewed()

    /** Record one product-page view and keep the trail at [keep] entries. */
    @Transaction
    suspend fun recordView(row: RecentlyViewedRow, keep: Int) {
        upsertRecentlyViewed(row)
        trimRecentlyViewed(keep)
    }

    @Query("DELETE FROM cached_rails")
    suspend fun clearRails()

    @Query("DELETE FROM cached_rail_items")
    suspend fun clearRailItems()

    @Query("DELETE FROM cached_categories")
    suspend fun clearCategories()

    @Query("DELETE FROM cached_products")
    suspend fun clearProducts()

    /**
     * Keep the cache from growing without bound.
     *
     * Products not on any rail and older than the cutoff are dropped. A product
     * reached from a search or a PLP accumulates here, and the cache's job is
     * to make the *home screen* survive a dead connection, not to mirror the
     * catalogue forever.
     */
    @Query(
        """
        DELETE FROM cached_products
        WHERE fetchedAt < :cutoff
          AND id NOT IN (SELECT productId FROM cached_rail_items)
        """,
    )
    suspend fun evictStrandedProducts(cutoff: Long)

    /**
     * Replace the whole home feed.
     *
     * Rails and their membership are cleared first; products are upserted
     * rather than cleared, because a product on an old rail may still be the
     * one a product page is showing from cache.
     */
    @Transaction
    suspend fun replaceHome(
        departments: List<CachedCategory>,
        rails: List<CachedRail>,
        railItems: List<CachedRailItem>,
        products: List<CachedProduct>,
        meta: CachedHomeMeta,
    ) {
        clearRailItems()
        clearRails()
        clearCategories()
        upsertCategories(departments)
        upsertProducts(products)
        upsertRails(rails)
        upsertRailItems(railItems)
        upsertHomeMeta(meta)
        evictStrandedProducts(meta.fetchedAt - STRANDED_PRODUCT_TTL_MS)
    }

    @Transaction
    suspend fun replaceCategories(categories: List<CachedCategory>) {
        clearCategories()
        upsertCategories(categories)
    }

    /** Sign-out and "this device is not mine any more". */
    @Transaction
    suspend fun clearAll() {
        clearRailItems()
        clearRails()
        clearCategories()
        clearProducts()
        clearRecentlyViewed()
    }

    companion object {
        /** Seven days. Long enough to be useful, short enough to not be a mirror. */
        const val STRANDED_PRODUCT_TTL_MS: Long = 7L * 24 * 60 * 60 * 1000
    }
}
