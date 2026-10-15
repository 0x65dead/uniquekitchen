package com.uniquekitchen.app.feature.orders

import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.data.OrdersRepository
import com.uniquekitchen.app.core.network.dto.AddressDto
import com.uniquekitchen.app.core.network.dto.OrderDetailResponse
import com.uniquekitchen.app.core.network.dto.OrderDto
import com.uniquekitchen.app.core.network.dto.PaymentDto
import com.uniquekitchen.app.core.network.dto.PaymentStatusResponse
import com.uniquekitchen.app.core.network.dto.StartPaymentRequest
import com.uniquekitchen.app.core.network.dto.StartPaymentResponse
import com.uniquekitchen.app.core.network.dto.StateDto
import com.uniquekitchen.app.core.network.dto.TrackingDto
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import retrofit2.Response

/**
 * The order screen, which is also the payment screen.
 *
 * Every test here is about the same rule: **a return from the provider is a
 * reason to ask, never an answer.** The app says "verifying" and polls; only
 * the server's `settled` may be read as paid.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class OrderDetailViewModelTest {

    @get:Rule
    val mainDispatcher = MainDispatcherRule()

    private fun order(paymentState: String = "PENDING") = OrderDto(
        orderNumber = "UK-14102026-1",
        payment = StateDto(paymentState, "Awaiting payment", "We have not received payment yet."),
        fulfilment = StateDto("UNFULFILLED", "Not yet processed", "We will confirm shortly."),
        totalKobo = 5_000_000,
        contactName = "Adaeze Okafor",
        contactPhone = "+2348031234567",
        deliveryAddress = AddressDto(
            fullName = "Adaeze Okafor",
            phone = "+2348031234567",
            street = "12 Bourdillon Road",
            city = "Lagos",
            state = "Lagos",
        ),
        verificationToken = "token",
    )

    private fun detail(paymentState: String = "PENDING") = OrderDetailResponse(
        order = order(paymentState),
        tracking = TrackingDto(),
        payment = null,
        paymentConfigured = true,
    )

    private fun model(api: FakeUkApi) = OrderDetailViewModel(
        OrdersRepository(api),
        ConfigRepository(api),
    )

    @Test
    fun `an unpaid order opens in Idle, ready to pay`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail())
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        assertTrue(view.state.value is OrderDetailUiState.Ready)
        assertEquals(PaymentUiState.Idle, view.paymentState.value)
    }

    @Test
    fun `an already-paid order does not open by offering to pay`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail("PAID"))
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        assertEquals(PaymentUiState.Settled, view.paymentState.value)
    }

    /**
     * Opening the provider's page moves the screen to "verifying".
     *
     * Not to "paid", and not back to "idle". The customer is about to leave;
     * when they come back the only honest state is "we are checking".
     */
    @Test
    fun `starting a payment hands out the URL and says verifying`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail())
                override suspend fun startPayment(
                    orderNumber: String,
                    body: StartPaymentRequest,
                ) = Response.success(
                    StartPaymentResponse(
                        redirectUrl = "https://checkout.dlocal.com/abc",
                        payment = PaymentDto(
                            state = StateDto("PROCESSING", "Payment processing", "detail"),
                        ),
                    ),
                )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.startPayment(methodId = "CARD", nin = "12345678901")
        advanceUntilIdle()

        assertEquals("https://checkout.dlocal.com/abc", view.paymentUrl.value)
        assertEquals(PaymentUiState.Verifying, view.paymentState.value)
        assertNotEquals(PaymentUiState.Settled, view.paymentState.value)
    }

    @Test
    fun `the URL is consumed once so a recomposition cannot reopen the tab`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail())
                override suspend fun startPayment(orderNumber: String, body: StartPaymentRequest) =
                    Response.success(
                        StartPaymentResponse(
                            redirectUrl = "https://checkout.dlocal.com/abc",
                            payment = PaymentDto(state = StateDto("PROCESSING", "x", "y")),
                        ),
                    )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()
        view.startPayment("CARD", "12345678901")
        advanceUntilIdle()

        view.consumePaymentUrl()

        assertNull(view.paymentUrl.value)
    }

    /**
     * A return with no confirmation stays "verifying" — it does not become paid.
     *
     * This is the single most important test in the project. The provider's
     * return URL has fired, the poll came back unsettled, and the screen is
     * still honest about it.
     */
    @Test
    fun `a payment return that is not settled stays verifying`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) =
                    Response.success(detail("PROCESSING"))

                override suspend fun paymentStatus(orderNumber: String) = Response.success(
                    PaymentStatusResponse(paymentState = "PROCESSING", settled = false),
                )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.verifyPayment()
        advanceUntilIdle()

        assertEquals(PaymentUiState.Verifying, view.paymentState.value)
    }

    @Test
    fun `a settled poll is what moves the screen to paid`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail("PAID"))
                override suspend fun paymentStatus(orderNumber: String) = Response.success(
                    PaymentStatusResponse(paymentState = "PAID", settled = true),
                )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.verifyPayment()
        advanceUntilIdle()

        assertEquals(PaymentUiState.Settled, view.paymentState.value)
    }

    @Test
    fun `a provider failure is reported with the server's own detail`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) =
                    Response.success(detail("FAILED"))

                override suspend fun paymentStatus(orderNumber: String) = Response.success(
                    PaymentStatusResponse(
                        payment = PaymentDto(
                            state = StateDto(
                                "FAILED",
                                "Payment failed",
                                "Your bank declined the card.",
                            ),
                        ),
                        paymentState = "FAILED",
                        settled = false,
                    ),
                )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.verifyPayment()
        advanceUntilIdle()

        val failed = view.paymentState.value as PaymentUiState.Failed
        assertEquals("Your bank declined the card.", failed.message)
    }

    /**
     * A poll that fails is not a payment that failed.
     *
     * The screen stays on "verifying" and the customer is told to refresh,
     * rather than being shown a failure the server never reported.
     */
    @Test
    fun `a failed poll does not become a failed payment`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) =
                    Response.success(detail("PROCESSING"))

                override suspend fun paymentStatus(orderNumber: String): Response<PaymentStatusResponse> =
                    throw java.io.IOException("down")
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.verifyPayment()
        advanceUntilIdle()

        assertEquals(PaymentUiState.Verifying, view.paymentState.value)
        assertTrue(view.message.value?.contains("still waiting") == true)
    }

    /**
     * A refused start is reported and **not** retried.
     *
     * An attempt whose outcome we never learned must not be re-sent: the one
     * thing worse than a failed payment is two of them.
     */
    @Test
    fun `a refused payment start is reported once and not retried`() = runTest {
        var attempts = 0
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail())
                override suspend fun startPayment(
                    orderNumber: String,
                    body: StartPaymentRequest,
                ): Response<StartPaymentResponse> {
                    attempts++
                    return refusal("There is nothing left to pay on this order.")
                }
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.startPayment("CARD", "12345678901")
        advanceUntilIdle()

        assertEquals(1, attempts)
        assertEquals(
            "There is nothing left to pay on this order.",
            (view.paymentState.value as PaymentUiState.Failed).message,
        )
        assertNull(view.paymentUrl.value)
    }

    /**
     * Somebody else's order is indistinguishable from one that never existed.
     *
     * Order numbers are sequential, so a distinguishable answer would confirm
     * which ones are real — with a customer's address behind them.
     */
    @Test
    fun `another customer's order is NotFound, with no detail leaked`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = notFound<OrderDetailResponse>()
            },
        )
        view.load("UK-14102026-2")
        advanceUntilIdle()

        assertEquals(OrderDetailUiState.NotFound, view.state.value)
    }

    @Test
    fun `a reused attempt says so rather than claiming a new one`() = runTest {
        val view = model(
            object : FakeUkApi() {
                override suspend fun order(orderNumber: String) = Response.success(detail())
                override suspend fun startPayment(orderNumber: String, body: StartPaymentRequest) =
                    Response.success(
                        StartPaymentResponse(
                            redirectUrl = "https://checkout.dlocal.com/abc",
                            payment = PaymentDto(state = StateDto("PROCESSING", "x", "y")),
                            reused = true,
                        ),
                    )
            },
        )
        view.load("UK-14102026-1")
        advanceUntilIdle()

        view.startPayment("CARD", "12345678901")
        advanceUntilIdle()

        assertTrue(view.message.value?.contains("already started") == true)
    }
}
