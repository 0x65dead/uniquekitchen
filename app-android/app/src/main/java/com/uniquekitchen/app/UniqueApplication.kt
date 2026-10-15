package com.uniquekitchen.app

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import dagger.hilt.android.HiltAndroidApp
import okhttp3.OkHttpClient
import okio.Path.Companion.toOkioPath
import javax.inject.Inject

/**
 * The application.
 *
 * `@HiltAndroidApp` is what makes `@AndroidEntryPoint` and `@HiltViewModel`
 * work at all; without it every injected ViewModel fails at construction with
 * an error that reads like a Dagger misconfiguration. It was the missing piece
 * when this app had a placeholder entry point: the modules existed and nothing
 * created the graph.
 *
 * It also configures the image loader, and that is not incidental. Coil gets
 * **the app's own OkHttp client**, so product images travel over the same
 * connection pool, the same timeouts and the same cookie jar as the API. The
 * alternative — Coil's default client — would mean a second TLS stack with its
 * own session state, which is both slower on a cold start and a second place
 * for a cookie to end up.
 */
@HiltAndroidApp
class UniqueApplication : Application(), SingletonImageLoader.Factory {

    /**
     * Injected rather than built here so there is exactly one client.
     *
     * `@Inject` on a field of the Application works because Hilt injects it
     * before `onCreate` returns, and [newImageLoader] is called lazily on the
     * first image request — long after that.
     */
    @Inject
    lateinit var httpClient: OkHttpClient

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components {
                add(OkHttpNetworkFetcherFactory(callFactory = { httpClient }))
            }
            .memoryCache {
                // A quarter of the available heap. Product photography at card
                // size is small; the grid is what benefits, and a larger share
                // on a 2 GB device costs more in GC than it saves in decodes.
                MemoryCache.Builder().maxSizePercent(context, 0.25).build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("image_cache").toOkioPath())
                    // 64 MB: the whole catalogue's imagery at the widths this
                    // app requests is a fraction of that, so the cap is a
                    // ceiling rather than a working limit. In `cacheDir`, so
                    // Android may reclaim it under storage pressure.
                    .maxSizeBytes(64L * 1024 * 1024)
                    .build()
            }
            .crossfade(true)
            .build()
}
