package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.model.OrderDetail
import com.uniquekitchen.app.core.model.OrderSummary
import com.uniquekitchen.app.core.model.PaymentHandoff
import com.uniquekitchen.app.core.model.PaymentStatus
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.StartPaymentRequest
import com.uniquekitchen.app.core.network.dto.toModel
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Orders and payment state.
 *
 * **Nothing in this class is cached, and that is a privacy decision as much as
 * a correctness one.** An order carries a name, a phone number and a street
 * address. Holding it on disk means a device handed on, repaired or resold
 * carries somebody's address with it, for a screen that is one network request
 * away. The server re-checks access on every read — a guest's grant lives in
 * the signed `uk_orders` cookie — so a cached copy would also be a copy with no
 * access check in front of it.
 *
 * Order numbers are sequential by design (`UK-19092026-3` follows `-2`), which
 * is why the app never derives one. It only ever asks for a number the server
 * gave it.
 */
@Singleton
class OrdersRepository @Inject constructor(private val api: UkApi) {

    suspend fun orders(): UkResult<List<OrderSummary>> =
        ApiCall.execute { api.orders() }.map { response -> response.orders.map { it.toModel() } }

    suspend fun order(orderNumber: String): UkResult<OrderDetail> =
        ApiCall.execute { api.order(orderNumber) }.map { it.toModel() }

    /**
     * What the app polls on a payment return.
     *
     * The server asks the provider and re-reads the order, so `settled` here is
     * a confirmed fact. **The app never infers payment from the return itself**
     * — a customer coming back from dLocal's page means they came back.
     */
    suspend fun paymentStatus(orderNumber: String): UkResult<PaymentStatus> =
        ApiCall.execute { api.paymentStatus(orderNumber) }.map { it.toModel() }

    /**
     * Open a payment attempt and get the URL to hand to a Custom Tab.
     *
     * [nin] is the 11-digit National Identification Number dLocal requires for
     * Nigeria. It is passed straight through and **never logged, stored or kept
     * in saved state**: the only copy is the one in the text field the customer
     * is looking at.
     *
     * Not retried automatically. A `PROVIDER_AMBIGUOUS` attempt is one whose
     * outcome we never learned, and re-sending it could charge somebody twice;
     * the server's message says to contact support instead.
     */
    suspend fun startPayment(
        orderNumber: String,
        paymentMethodId: String?,
        nin: String,
    ): UkResult<PaymentHandoff> = ApiCall.execute {
        api.startPayment(
            orderNumber,
            StartPaymentRequest(
                paymentMethodId = paymentMethodId?.takeIf { it.isNotBlank() },
                nin = nin.filter { it.isDigit() },
            ),
        )
    }.map { it.toModel() }
}
