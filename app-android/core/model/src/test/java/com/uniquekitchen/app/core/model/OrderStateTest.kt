package com.uniquekitchen.app.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Payment and fulfilment state, against `src/lib/order-state.ts`.
 *
 * These are not enum round-trip tests. Each one is a case where the app
 * deciding differently from the server means telling somebody their money has
 * or has not arrived when the opposite is true.
 */
class OrderStateTest {

    /* ------------------------------------------------------ money arrived */

    /**
     * Mirrors `paymentMoneyArrived`: PAID, REFUNDED, PARTIALLY_REFUNDED.
     *
     * A refunded order counts because the money *did* arrive before it went
     * back — the payment step is finished either way, and the refund is shown
     * as its own fact rather than by reopening the pay button.
     */
    @Test
    fun `only three states mean money arrived`() {
        val arrived = PaymentState.entries.filter { it.moneyArrived }
        assertEquals(
            setOf(PaymentState.Paid, PaymentState.Refunded, PaymentState.PartiallyRefunded),
            arrived.toSet(),
        )
    }

    @Test
    fun `nothing in flight counts as arrived`() {
        listOf(
            PaymentState.Pending,
            PaymentState.Processing,
            PaymentState.AwaitingTransfer,
        ).forEach {
            assertFalse("$it must not read as paid", it.moneyArrived)
        }
    }

    @Test
    fun `a failure does not count as arrived`() {
        listOf(PaymentState.Failed, PaymentState.Cancelled, PaymentState.Expired).forEach {
            assertFalse("$it must not read as paid", it.moneyArrived)
        }
    }

    /**
     * An unreadable answer is never a finished one.
     *
     * A server that learns a new payment state must not turn this app into one
     * that reports a payment as settled because it could not parse the reply.
     */
    @Test
    fun `an unknown state is not paid and offers no action`() {
        assertFalse(PaymentState.Unknown.moneyArrived)
        assertFalse(PaymentState.Unknown.canRetryPayment)
        assertFalse(PaymentState.Unknown.canActOnPayment)
    }

    /* ------------------------------------------------------------- retry */

    /** Mirrors `customerCanRetryPayment`. */
    @Test
    fun `a retry is offered on pending, failed, expired and awaiting transfer`() {
        assertEquals(
            setOf(
                PaymentState.Pending,
                PaymentState.Failed,
                PaymentState.Expired,
                PaymentState.AwaitingTransfer,
            ),
            PaymentState.entries.filter { it.canRetryPayment }.toSet(),
        )
    }

    @Test
    fun `a paid order offers no retry`() {
        assertFalse(PaymentState.Paid.canRetryPayment)
        assertFalse(PaymentState.Paid.canActOnPayment)
    }

    /**
     * Mirrors `customerCanActOnPayment`, which is wider than a retry.
     *
     * A PROCESSING order must not open a *second* payment, but the customer
     * who closed dLocal's tab by accident still needs the way back to the one
     * already open. Hiding the control there strands them with a live payment
     * and no link to it.
     */
    @Test
    fun `processing can be acted on but not retried`() {
        assertTrue(PaymentState.Processing.canActOnPayment)
        assertFalse(PaymentState.Processing.canRetryPayment)
    }

    @Test
    fun `a cancelled payment offers nothing`() {
        assertFalse(PaymentState.Cancelled.canActOnPayment)
    }

    /* -------------------------------------------------------- the ladder */

    @Test
    fun `cancelled and returned are off the delivery ladder`() {
        assertTrue(FulfilmentState.Cancelled.offLadder)
        assertTrue(FulfilmentState.Returned.offLadder)
    }

    @Test
    fun `every other fulfilment state is on the ladder`() {
        FulfilmentState.entries
            .filterNot { it == FulfilmentState.Cancelled || it == FulfilmentState.Returned }
            .forEach { assertFalse("$it", it.offLadder) }
    }

    /* ----------------------------------------------------------- the wire */

    @Test
    fun `every server payment state has a mapping`() {
        val wire = listOf(
            "PENDING" to PaymentState.Pending,
            "PROCESSING" to PaymentState.Processing,
            "AWAITING_TRANSFER" to PaymentState.AwaitingTransfer,
            "PAID" to PaymentState.Paid,
            "FAILED" to PaymentState.Failed,
            "CANCELLED" to PaymentState.Cancelled,
            "EXPIRED" to PaymentState.Expired,
            "REFUNDED" to PaymentState.Refunded,
            "PARTIALLY_REFUNDED" to PaymentState.PartiallyRefunded,
        )
        wire.forEach { (value, expected) ->
            assertEquals(value, expected, PaymentState.fromWire(value))
        }
    }

    @Test
    fun `every server fulfilment state has a mapping`() {
        val wire = listOf(
            "UNFULFILLED" to FulfilmentState.Unfulfilled,
            "CONFIRMED" to FulfilmentState.Confirmed,
            "PROCESSING" to FulfilmentState.Processing,
            "READY_TO_SHIP" to FulfilmentState.ReadyToShip,
            "SHIPPED" to FulfilmentState.Shipped,
            "OUT_FOR_DELIVERY" to FulfilmentState.OutForDelivery,
            "DELIVERED" to FulfilmentState.Delivered,
            "CANCELLED" to FulfilmentState.Cancelled,
            "RETURNED" to FulfilmentState.Returned,
        )
        wire.forEach { (value, expected) ->
            assertEquals(value, expected, FulfilmentState.fromWire(value))
        }
    }

    @Test
    fun `a null or unrecognised value is Unknown, never a default success`() {
        assertEquals(PaymentState.Unknown, PaymentState.fromWire(null))
        assertEquals(PaymentState.Unknown, PaymentState.fromWire(""))
        assertEquals(PaymentState.Unknown, PaymentState.fromWire("paid"))
        assertEquals(FulfilmentState.Unknown, FulfilmentState.fromWire(null))
        // Lower case is not the wire format. Accepting it loosely would mean
        // accepting anything that merely looks right.
        assertEquals(FulfilmentState.Unknown, FulfilmentState.fromWire("delivered"))
    }

    /* ------------------------------------------------------- availability */

    @Test
    fun `only in-stock can be added to a cart`() {
        assertTrue(Availability.InStock(remaining = null).canAddToCart)
        assertTrue(Availability.InStock(remaining = 2).canAddToCart)
        assertFalse(Availability.OutOfStock.canAddToCart)
        assertFalse(Availability.QuoteOnly.canAddToCart)
    }

    /* ------------------------------------------------------------ tracking */

    @Test
    fun `an off-ladder tracking has no current position`() {
        val tracking = Tracking(
            steps = listOf(
                TrackingStep(FulfilmentState.Confirmed, "Order confirmed", done = false, current = false),
            ),
            offLadder = true,
        )
        assertEquals(-1, tracking.currentIndex)
    }

    @Test
    fun `the current index is where the server put it`() {
        val tracking = Tracking(
            steps = listOf(
                TrackingStep(FulfilmentState.Confirmed, "Order confirmed", done = true, current = false),
                TrackingStep(FulfilmentState.Shipped, "Shipped", done = false, current = true),
            ),
            offLadder = false,
        )
        assertEquals(1, tracking.currentIndex)
    }

    /* ---------------------------------------------------------------- user */

    @Test
    fun `initials come from the name, falling back to the email`() {
        assertEquals("AO", user(fullName = "Adaeze Okafor").initials)
        assertEquals("A", user(fullName = "Adaeze").initials)
        // Three names take the first two, not the last.
        assertEquals("AN", user(fullName = "Adaeze Ngozi Okafor").initials)
        assertEquals("A", user(fullName = "   ").initials)
        assertEquals("A", user(fullName = "", email = "adaeze@example.com").initials)
    }

    /* -------------------------------------------------------- the session */

    /**
     * `Unknown` is not `Guest`.
     *
     * The first frame after launch does not know yet, and rendering a "Sign in"
     * prompt then replacing it with the customer's name is a flicker that reads
     * as having been signed out.
     */
    @Test
    fun `an unknown session is neither signed in nor a guest`() {
        assertFalse(Session.Unknown.isSignedIn)
        assertEquals(null, Session.Unknown.userOrNull)
        assertFalse(Session.Guest.isSignedIn)
        assertTrue(Session.SignedIn(user()).isSignedIn)
    }

    /* ------------------------------------------------------------- config */

    /**
     * The fallback config promises nothing.
     *
     * A launch with no network must omit optional controls rather than offering
     * a button whose server half may not exist.
     */
    @Test
    fun `the fallback config has every capability off and no media gateway`() {
        val capabilities = AppConfig.FALLBACK.capabilities
        assertFalse(capabilities.wishlist)
        assertFalse(capabilities.reviews)
        assertFalse(capabilities.kitchenDesign)
        assertFalse(capabilities.stockNotifications)
        assertFalse(capabilities.catalogue)
        assertFalse(AppConfig.FALLBACK.media.isConfigured)
        assertFalse(AppConfig.FALLBACK.payments.configured)
        // And no state list, so no state picker is offered.
        assertTrue(AppConfig.FALLBACK.commerce.states.isEmpty())
    }

    /** dLocal Go takes no method id, so no chooser is offered for it. */
    @Test
    fun `dLocal Go offers no payment method choice`() {
        assertFalse(PaymentsConfig(configured = true, provider = "dlocal-go").offersMethodChoice)
        assertFalse(PaymentsConfig(configured = true, provider = "dLocal Go").offersMethodChoice)
        assertTrue(PaymentsConfig(configured = true, provider = "dlocal").offersMethodChoice)
        assertFalse(PaymentsConfig(configured = false, provider = "dlocal").offersMethodChoice)
    }

    /* ------------------------------------------------------------ delivery */

    @Test
    fun `an unconfigured quote is not free`() {
        val quote = DeliveryQuote(
            state = "Yobe",
            configured = false,
            feeKobo = null,
            minDays = null,
            maxDays = null,
            window = null,
            zoneName = null,
        )
        // The trap: `isFree` must be false, because "we have not priced this"
        // is not "this costs nothing".
        assertFalse(quote.isFree)
    }

    @Test
    fun `a configured zero fee really is free`() {
        val quote = DeliveryQuote(
            state = "Lagos",
            configured = true,
            feeKobo = 0,
            minDays = 2,
            maxDays = 4,
            window = null,
            zoneName = "Lagos Mainland",
        )
        assertTrue(quote.isFree)
    }

    private fun user(
        fullName: String = "Adaeze Okafor",
        email: String = "adaeze@example.com",
    ) = User(
        id = "u-1",
        email = email,
        fullName = fullName,
        phone = null,
        emailVerified = true,
    )
}
