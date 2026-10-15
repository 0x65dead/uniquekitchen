package com.uniquekitchen.app.core.network

import android.content.Context
import com.uniquekitchen.app.core.network.session.PersistentCookieJar
import com.uniquekitchen.app.core.network.session.SessionStore
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

/**
 * The network stack.
 *
 * Decisions worth keeping visible:
 *
 *  - **The origin is a build constant**, validated at build time to be https.
 *    There is no setting, no override and no debug text field: an APK that
 *    could be pointed at another host is an APK that can be pointed at an
 *    attacker's host, and the session cookie would go with it.
 *
 *  - **Retries are bounded and only for safe methods.** `retryOnConnectionFailure`
 *    handles a dropped socket; [RetryInterceptor] adds two backed-off retries
 *    for GETs only. A POST is never retried here — `POST /orders` and
 *    `POST /payment` are not idempotent in the sense that matters (an order has
 *    an idempotency key; a payment attempt does not), and the one thing worse
 *    than a failed payment is two of them.
 *
 *  - **Unknown fields are ignored.** The server may add a field before the app
 *    knows about it; a strict parser would turn that into a crash on every
 *    screen rather than a feature the app simply does not use yet.
 */
@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun json(): Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    /**
     * A scope for the cookie jar's writes, which outlive any one screen.
     *
     * `SupervisorJob` so a failed write cannot cancel the next one, and IO
     * because DataStore writes to disk.
     */
    @Provides
    @Singleton
    fun networkScope(): CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Provides
    @Singleton
    fun cookieJar(
        @ApplicationContext context: Context,
        scope: CoroutineScope,
    ): PersistentCookieJar = PersistentCookieJar(context, scope)

    /**
     * The jar, as the narrow thing a repository should see.
     *
     * `:core:data` asks for a [SessionStore] rather than the jar itself, so it
     * can end a session without being able to read a cookie.
     */
    @Provides
    @Singleton
    fun sessionStore(cookieJar: PersistentCookieJar): SessionStore = cookieJar

    @Provides
    @Singleton
    fun okHttp(cookieJar: PersistentCookieJar): OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(15, TimeUnit.SECONDS)
        // Generous, because a Nigerian mobile connection on a bad cell is slow
        // rather than absent, and a customer would rather wait than retype an
        // address. The UI shows a skeleton throughout, so the wait is visible.
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor(ClientHeaderInterceptor())
        .addInterceptor(RetryInterceptor())
        .build()

    @Provides
    @Singleton
    fun retrofit(client: OkHttpClient, json: Json): Retrofit = Retrofit.Builder()
        // The trailing slash matters: without it Retrofit drops the last path
        // segment of the base URL when resolving a relative path.
        .baseUrl(BuildConfig.STOREFRONT_ORIGIN.trimEnd('/') + "/")
        .client(client)
        .addConverterFactory(
            json.asConverterFactory("application/json".toMediaType()),
        )
        .build()

    @Provides
    @Singleton
    fun api(retrofit: Retrofit): UkApi = retrofit.create(UkApi::class.java)
}

/**
 * Says who is calling, so a server-side log can tell the app from a browser.
 *
 * Carries no device identifier. A user agent is sent on every request by
 * definition, so anything in it is effectively public, and an installation id
 * in there would be a tracking identifier nobody asked for.
 */
private class ClientHeaderInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request().newBuilder()
            .header("X-UK-Client", "android/${BuildConfig.STOREFRONT_ORIGIN.hashCode().toString(16)}")
            .header("Accept", "application/json")
            .build()
        return chain.proceed(request)
    }
}

/**
 * Two retries with backoff, for GETs only.
 *
 * 500ms then 1.5s: long enough for a cell to re-associate, short enough that a
 * customer staring at a skeleton does not conclude the app is broken. A 5xx is
 * retried as well as a transport failure, because a single bad upstream request
 * is the common case and the second attempt usually lands.
 */
private class RetryInterceptor(private val maxAttempts: Int = 3) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (!request.method.equals("GET", ignoreCase = true)) return chain.proceed(request)

        var lastFailure: IOException? = null
        for (attempt in 1..maxAttempts) {
            try {
                val response = chain.proceed(request)
                if (response.code < 500 || attempt == maxAttempts) return response
                response.close()
            } catch (io: IOException) {
                lastFailure = io
                if (attempt == maxAttempts) throw io
            }
            Thread.sleep(if (attempt == 1) 500L else 1_500L)
        }
        throw lastFailure ?: IOException("retry exhausted")
    }
}
