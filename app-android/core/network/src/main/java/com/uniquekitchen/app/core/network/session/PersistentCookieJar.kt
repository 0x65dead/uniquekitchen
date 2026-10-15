package com.uniquekitchen.app.core.network.session

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The cookie jar — which is also the session store, and deliberately so.
 *
 * The web app's session is an `HttpOnly` cookie (`uk_session`), its guest cart
 * is a cookie (`uk_cart`), and a guest's proof that it placed an order is a
 * signed cookie (`uk_orders`). The native app could have invented a bearer
 * token instead; it does not, because then there would be two ways to be signed
 * in, two expiry rules, and two things to revoke. Holding the server's own
 * cookies means `startSession`, `endSession` and the staff TTL work identically
 * for both clients, and the Google PKCE handoff keeps working unchanged.
 *
 * Three properties this implementation has to have:
 *
 *  - **It persists.** A customer who closes the app is still signed in, and a
 *    guest who added to a cart yesterday still has it. So the jar is backed by
 *    DataStore, not by memory.
 *
 *  - **It is scoped to our own origin.** `loadForRequest` returns nothing for a
 *    host that is not the storefront. The app only ever talks to one origin, so
 *    this is belt-and-braces, but a cookie jar is exactly the object that
 *    should not be casually broad.
 *
 *  - **It drops expired cookies rather than sending them.** An expired session
 *    cookie on the wire is a request the server will reject, and a 401 the app
 *    would have to interpret.
 *
 * Not backed up: `android:allowBackup="false"` and the data-extraction rules
 * keep this file out of cloud backup and device transfer. A restored session
 * cookie is a restored login, on hardware the account holder may no longer own.
 */
@Singleton
class PersistentCookieJar @Inject constructor(
    private val context: Context,
    private val scope: CoroutineScope,
) : CookieJar, SessionStore {

    private val cache = mutableMapOf<String, Cookie>()
    private var loaded = false

    private fun key(cookie: Cookie): String = "${cookie.domain}|${cookie.path}|${cookie.name}"

    /**
     * OkHttp calls this synchronously on a network thread, so the first call
     * blocks on the stored value. Once. Every later call reads the cache.
     */
    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        ensureLoaded()
        val now = System.currentTimeMillis()
        val expired = cache.values.filter { it.expiresAt <= now }
        if (expired.isNotEmpty()) {
            expired.forEach { cache.remove(key(it)) }
            persist()
        }
        return cache.values.filter { it.matches(url) }
    }

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        ensureLoaded()
        var changed = false
        for (cookie in cookies) {
            // A server clearing a cookie sends it with an expiry in the past.
            // Honouring that is how sign-out actually signs out.
            if (cookie.expiresAt <= System.currentTimeMillis()) {
                changed = cache.remove(key(cookie)) != null || changed
            } else {
                cache[key(cookie)] = cookie
                changed = true
            }
        }
        if (changed) persist()
    }

    /**
     * Sign-out, and the "this device is not mine any more" case.
     *
     * The only write in this class that blocks until it has landed on disk.
     * [persist] is fire-and-forget for ordinary saves, which is right — the
     * in-memory cache is the source of truth for the next request, and a lost
     * write costs one re-login at worst. Sign-out is the opposite: if the
     * process dies between clearing the cache and the write completing, the
     * next launch reads the session cookie back off disk and the customer is
     * signed in again on a device they may have just handed to somebody else.
     *
     * The window is milliseconds. It is also exactly the window that matters.
     */
    @Synchronized
    override fun clear() {
        ensureLoaded()
        cache.clear()
        runBlocking { context.cookieStore.edit { it[SERIALISED] = "" } }
    }

    /** True when a session cookie is present and unexpired. */
    @Synchronized
    override fun hasSession(): Boolean {
        ensureLoaded()
        val now = System.currentTimeMillis()
        return cache.values.any { it.name == SESSION_COOKIE && it.expiresAt > now }
    }

    private fun ensureLoaded() {
        if (loaded) return
        loaded = true
        val stored = runBlocking { context.cookieStore.data.map { it[SERIALISED] }.first() }
        if (stored.isNullOrEmpty()) return
        for (line in stored.split(RECORD_SEPARATOR)) {
            if (line.isEmpty()) continue
            val url = line.substringBefore(FIELD_SEPARATOR)
            val header = line.substringAfter(FIELD_SEPARATOR)
            val parsed = url.toHttpUrlOrNull()?.let { Cookie.parse(it, header) } ?: continue
            if (parsed.expiresAt > System.currentTimeMillis()) cache[key(parsed)] = parsed
        }
    }

    /**
     * Re-serialise the whole jar on every change.
     *
     * There are never more than a handful of cookies — session, guest cart,
     * order grants — so a full rewrite is cheaper than tracking deltas, and it
     * cannot leave a stale entry behind.
     */
    private fun persist() {
        val snapshot = cache.values.joinToString(RECORD_SEPARATOR) { cookie ->
            val scheme = if (cookie.secure) "https" else "http"
            "$scheme://${cookie.domain}${cookie.path}$FIELD_SEPARATOR${cookie.toString()}"
        }
        scope.launch {
            context.cookieStore.edit { it[SERIALISED] = snapshot }
        }
    }

    private companion object {
        const val SESSION_COOKIE = "uk_session"
        const val RECORD_SEPARATOR = "\n"
        const val FIELD_SEPARATOR = "\u0000"
        val SERIALISED = stringPreferencesKey("cookies")
    }
}

private val Context.cookieStore by preferencesDataStore(name = "uk_session")
