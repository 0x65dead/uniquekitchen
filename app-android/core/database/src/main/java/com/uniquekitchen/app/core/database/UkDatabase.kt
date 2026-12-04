package com.uniquekitchen.app.core.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

/**
 * The browse cache's database.
 *
 * `fallbackToDestructiveMigration` is correct *here* and would be wrong almost
 * anywhere else: every row in this file is a copy of something the server will
 * hand over again on the next request. Losing it costs one network round trip.
 * Shipping a migration bug for a cache would cost a crash loop on launch.
 */
@Database(
    entities = [
        CachedProduct::class,
        CachedCategory::class,
        CachedRail::class,
        CachedRailItem::class,
        CachedHomeMeta::class,
        RecentlyViewedRow::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class UkDatabase : RoomDatabase() {
    abstract fun catalogueDao(): CatalogueDao
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun database(@ApplicationContext context: Context): UkDatabase =
        Room.databaseBuilder(context, UkDatabase::class.java, "uk-browse-cache.db")
            .fallbackToDestructiveMigration(dropAllTables = true)
            .build()

    @Provides
    fun catalogueDao(database: UkDatabase): CatalogueDao = database.catalogueDao()
}
