package com.uniquekitchen.app.core.network.session

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.runTest
import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/**
 * The cookie jar, which is also the session store.
 *
 * `uk_session` is the session, `uk_cart` is the guest cart and `uk_orders`
 * grants a guest access to the orders it placed. Every assertion below is
 * about one of those three staying where it should and going when it should.
 */
@RunWith(RobolectricTestRunner::class)
class PersistentCookieJarTest {

    private val storefront = "https://shop.example/".toHttpUrl()

    /**
     * DataStore is a process-wide singleton keyed by file name, and these tests
     * share one JVM — which is also how production works, deliberately: two
     * `PersistentCookieJar` instances must see the same cookies. So each test
     * starts from a cleared store rather than from a fresh one.
     */
    @Before
    fun emptyTheStore() {
        jar().clear()
    }

    /**
     * The jar's writes run on this job, so a test can wait for them.
     *
     * `persist()` is deliberately fire-and-forget in production: OkHttp calls
     * `saveFromResponse` on a network thread and blocking it on disk I/O for
     * every response would be a real cost, while the in-memory cache answers
     * the next request either way. That makes "did it reach disk" a question
     * only a test that waits can ask — so it waits, rather than the production
     * path being changed to suit it.
     */
    private val writes = SupervisorJob()

    private fun jar() = PersistentCookieJar(
        // Robolectric's own application, so no extra test artifact is needed.
        context = RuntimeEnvironment.getApplication(),
        scope = CoroutineScope(writes + Dispatchers.Unconfined),
    )

    /** Let every queued `persist()` finish before reading from a new instance. */
    private suspend fun awaitWrites() {
        writes.children.toList().forEach { it.join() }
    }

    private fun sessionCookie(
        name: String = "uk_session",
        value: String = "abc123",
        maxAge: Long = 3_600,
        domain: String = "shop.example",
    ): Cookie = Cookie.Builder()
        .name(name)
        .value(value)
        .domain(domain)
        .path("/")
        .httpOnly()
        .secure()
        .expiresAt(System.currentTimeMillis() + maxAge * 1_000)
        .build()

    @Test
    fun `a saved cookie is sent back to its own origin`() = runTest {
        val jar = jar()
        jar.saveFromResponse(storefront, listOf(sessionCookie()))

        val sent = jar.loadForRequest(storefront)
        assertEquals(1, sent.size)
        assertEquals("uk_session", sent.first().name)
        assertTrue(jar.hasSession())
    }

    /**
     * Nothing is sent to a host that is not the storefront.
     *
     * The app only ever talks to one origin, so this is belt and braces — but a
     * cookie jar is exactly the object that should not be casually broad, and
     * the cost of being wrong here is a session cookie on somebody else's wire.
     */
    @Test
    fun `nothing is sent to a foreign host`() = runTest {
        val jar = jar()
        jar.saveFromResponse(storefront, listOf(sessionCookie()))

        assertTrue(jar.loadForRequest("https://evil.example/".toHttpUrl()).isEmpty())
        assertTrue(jar.loadForRequest("https://shop.example.evil.test/".toHttpUrl()).isEmpty())
    }

    /**
     * A server clearing a cookie sends it with an expiry in the past.
     *
     * Honouring that is how sign-out actually signs out — the alternative is an
     * app that keeps sending a cookie the server has already revoked and then
     * has to interpret the 401 it gets back.
     */
    @Test
    fun `a past expiry removes the cookie, which is how sign-out works`() = runTest {
        val jar = jar()
        jar.saveFromResponse(storefront, listOf(sessionCookie()))
        assertTrue(jar.hasSession())

        jar.saveFromResponse(
            storefront,
            listOf(
                Cookie.Builder()
                    .name("uk_session")
                    .value("")
                    .domain("shop.example")
                    .path("/")
                    .expiresAt(System.currentTimeMillis() - 1_000)
                    .build(),
            ),
        )

        assertFalse(jar.hasSession())
        assertTrue(jar.loadForRequest(storefront).isEmpty())
    }

    @Test
    fun `an expired cookie is dropped rather than sent`() = runTest {
        val jar = jar()
        // Already expired when it goes in.
        jar.saveFromResponse(storefront, listOf(sessionCookie(maxAge = -10)))

        assertFalse(jar.hasSession())
        assertTrue(jar.loadForRequest(storefront).isEmpty())
    }

    /**
     * It persists, which is the whole reason it is not a memory map.
     *
     * A customer who closes the app is still signed in, and a guest who added
     * to a cart yesterday still has it.
     */
    @Test
    fun `the jar survives a new instance`() = runTest {
        jar().saveFromResponse(
            storefront,
            listOf(sessionCookie(), sessionCookie(name = "uk_cart", value = "guest-token")),
        )
        awaitWrites()

        val restored = jar()
        val names = restored.loadForRequest(storefront).map { it.name }.toSet()

        assertEquals(setOf("uk_session", "uk_cart"), names)
        assertTrue(restored.hasSession())
    }

    @Test
    fun `the guest cart and the order grant survive alongside the session`() = runTest {
        val jar = jar()
        jar.saveFromResponse(
            storefront,
            listOf(
                sessionCookie(),
                sessionCookie(name = "uk_cart", value = "guest-token"),
                sessionCookie(name = "uk_orders", value = "signed-grant"),
            ),
        )

        awaitWrites()
        assertEquals(3, jar().loadForRequest(storefront).size)
    }

    /**
     * `clear()` is the "this device is not mine any more" case.
     *
     * `AccountRepository.signOut` calls it whether or not the sign-out request
     * succeeded, because a device being handed on must not keep a live session
     * because a network call timed out.
     */
    @Test
    fun `clear empties the jar and the stored copy`() = runTest {
        jar().apply {
            saveFromResponse(storefront, listOf(sessionCookie()))
            clear()
        }

        val restored = jar()
        assertFalse(restored.hasSession())
        assertTrue(restored.loadForRequest(storefront).isEmpty())
    }

    @Test
    fun `a replaced cookie does not leave the old value behind`() = runTest {
        val jar = jar()
        jar.saveFromResponse(storefront, listOf(sessionCookie(value = "first")))
        jar.saveFromResponse(storefront, listOf(sessionCookie(value = "second")))

        val sent = jar.loadForRequest(storefront)
        assertEquals(1, sent.size)
        assertEquals("second", sent.first().value)
    }

    @Test
    fun `hasSession is false when only a guest cart is held`() = runTest {
        val jar = jar()
        jar.saveFromResponse(storefront, listOf(sessionCookie(name = "uk_cart", value = "t")))

        // A guest has a cart and no session, and the app must be able to tell:
        // the orders list is signed-in only, the cart is not.
        assertFalse(jar.hasSession())
        assertEquals(1, jar.loadForRequest(storefront).size)
    }
}
