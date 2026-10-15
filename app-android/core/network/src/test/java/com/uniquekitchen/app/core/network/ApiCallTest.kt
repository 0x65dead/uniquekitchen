package com.uniquekitchen.app.core.network

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.network.dto.CartResponse
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

/**
 * Turning an HTTP answer into something a screen can render.
 *
 * The cases that matter are the refusals. "Only 2 available" is a 409 with
 * wording the server wrote for the customer, and it has to arrive as a value
 * carrying that sentence — not as an exception, and not as the app's own
 * generic apology.
 */
class ApiCallTest {

    private lateinit var server: MockWebServer
    private lateinit var api: UkApi

    @Before
    fun start() {
        server = MockWebServer()
        server.start()
        api = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(
                OkHttpClient.Builder()
                    // Short, so the timeout case does not take 30 seconds.
                    .readTimeout(500, TimeUnit.MILLISECONDS)
                    .build(),
            )
            .addConverterFactory(
                Json { ignoreUnknownKeys = true }
                    .asConverterFactory("application/json".toMediaType()),
            )
            .build()
            .create(UkApi::class.java)
    }

    @After
    fun stop() {
        server.close()
    }

    /**
     * A 409 is the normal answer to an optimistic add, and its wording is the
     * server's.
     */
    @Test
    fun `a refusal carries the server's own sentence`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(409)
                .body("""{"error":{"code":"CONFLICT","message":"Only 2 available"}}""")
                .build(),
        )

        val result = ApiCall.execute { api.cart() }

        val error = (result as UkResult.Failure).error as UkError.Refused
        assertEquals("Only 2 available", error.message)
        assertEquals("CONFLICT", error.code)
    }

    @Test
    fun `a validation failure keeps its per-field messages`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(400)
                .body(
                    """{"error":{"code":"BAD_REQUEST","message":"Check the highlighted fields",
                       "fields":{"deliveryAddress.state":"Choose a Nigerian state"}}}""",
                )
                .build(),
        )

        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error as UkError.Refused

        // Keyed by the schema path the value was sent under, so a form looks
        // its error up by the same name it sent.
        assertEquals("Choose a Nigerian state", error.fields["deliveryAddress.state"])
    }

    @Test
    fun `401 is the only thing that prompts a sign-in`() = runTest {
        server.enqueue(MockResponse.Builder().code(401).body("""{"error":{"message":"x"}}""").build())
        assertEquals(
            UkError.Unauthenticated,
            (ApiCall.execute { api.cart() } as UkResult.Failure).error,
        )
    }

    @Test
    fun `404 is not found rather than an error to retry`() = runTest {
        server.enqueue(MockResponse.Builder().code(404).build())
        assertEquals(UkError.NotFound, (ApiCall.execute { api.cart() } as UkResult.Failure).error)
    }

    @Test
    fun `a rate limit carries the server's wait-and-retry wording`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(429)
                .body("""{"error":{"code":"RATE_LIMITED","message":"That was a lot of taps."}}""")
                .build(),
        )

        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error
        assertEquals("That was a lot of taps.", (error as UkError.RateLimited).message)
    }

    /**
     * 503 is an honest provider or configuration state, and the server words it
     * for the customer — "the payment provider did not return a usable payment
     * page". So it is a [UkError.Refused], not an [UkError.Unexpected].
     */
    @Test
    fun `503 is shown with the server's wording, not ours`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(503)
                .body("""{"error":{"code":"UNAVAILABLE","message":"That service is down."}}""")
                .build(),
        )

        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error
        assertEquals("That service is down.", (error as UkError.Refused).message)
    }

    /**
     * A body that is not our envelope must not reach a customer.
     *
     * An upstream proxy's HTML error page is the realistic case. It falls
     * through to the app's own wording rather than being printed.
     */
    @Test
    fun `an upstream HTML error page falls through to our own wording`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(409)
                .body("<html><body><h1>502 Bad Gateway</h1></body></html>")
                .build(),
        )

        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error as UkError.Refused
        assertEquals("That is no longer available.", error.message)
        assertTrue(
            "the proxy's HTML must not be shown",
            !error.message.contains("html", ignoreCase = true),
        )
    }

    @Test
    fun `a 500 gets our wording and carries the status for logs`() = runTest {
        server.enqueue(MockResponse.Builder().code(500).build())
        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error
        assertEquals(500, (error as UkError.Unexpected).status)
    }

    /**
     * A body we cannot parse is our bug or a version skew.
     *
     * Either way the app does not pretend to have data: it reports
     * [UkError.Unexpected] rather than a default-constructed cart, which would
     * render as an empty cart the customer knows is wrong.
     */
    @Test
    fun `an unparseable success body is unexpected, not an empty cart`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .body("""{"cart": "this is not an object"}""")
                .build(),
        )

        val result = ApiCall.execute { api.cart() }
        assertTrue(result is UkResult.Failure)
        assertTrue((result as UkResult.Failure).error is UkError.Unexpected)
    }

    @Test
    fun `a dropped connection reads as offline`() = runTest {
        server.close()
        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error
        // Offline rather than Timeout: there is no connection to wait on, and
        // the two ask different things of the customer.
        assertEquals(UkError.Offline, error)
    }

    @Test
    fun `a success returns the parsed body`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .body(
                    """{"cart":{"cartId":"c-1","lines":[],"itemCount":0,"subtotalKobo":0},
                       "freeDeliveryThresholdKobo":15000000}""",
                )
                .build(),
        )

        val result = ApiCall.execute { api.cart() } as UkResult.Success<CartResponse>
        assertEquals("c-1", result.value.cart.cartId)
        assertEquals(15_000_000L, result.value.freeDeliveryThresholdKobo)
    }

    /**
     * An error envelope the server sent with no message still produces a
     * sentence, because a screen cannot render a null.
     */
    @Test
    fun `a refusal with no message still gets a sentence`() = runTest {
        server.enqueue(MockResponse.Builder().code(409).body("""{"error":{"code":"CONFLICT"}}""").build())
        val error = (ApiCall.execute { api.cart() } as UkResult.Failure).error as UkError.Refused
        assertTrue(error.message.isNotBlank())
    }
}
