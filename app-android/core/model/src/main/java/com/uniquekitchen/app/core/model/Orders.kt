package com.uniquekitchen.app.core.model

/**
 * Order state, as `src/lib/order-state.ts` defines it.
 *
 * Payment state and fulfilment state are separate types here for the same
 * reason they are separate columns there: a bank-transfer order sits in
 * `AwaitingTransfer` while fulfilment is still `Unfulfilled`, and a paid order
 * moves through fulfilment independently of any later refund. Collapsing them
 * into one "order status" is how a commerce UI ends up telling somebody their
 * unpaid order has shipped.
 *
 * The *labels* are not in this file. They arrive on the wire from the server's
 * own `PAYMENT_STATE_LABELS` / `FULFILMENT_STATE_LABELS`, so the app and the
 * website say the same words and a wording change is one edit, not two. What
 * the app decides locally is only what a state *permits* — see [canRetryPayment]
 * and [moneyArrived].
 */
enum class PaymentState {
    Pending,
    Processing,
    AwaitingTransfer,
    Paid,
    Failed,
    Cancelled,
    Expired,
    Refunded,
    PartiallyRefunded,
    /** A state this build of the app does not know. Treated as "not settled". */
    Unknown,
    ;

    /**
     * True only once money has actually arrived.
     *
     * Mirrors `paymentMoneyArrived`. A refunded order counts because the money
     * did arrive before it went back — the payment step is finished either way,
     * and the refund is shown as its own fact.
     *
     * Nothing in the app may infer this from a payment return. A customer
     * coming back from Paystack's page means they came back.
     */
    val moneyArrived: Boolean
        get() = this == Paid || this == Refunded || this == PartiallyRefunded

    /** Mirrors `customerCanRetryPayment`: a fresh attempt is allowed. */
    val canRetryPayment: Boolean
        get() = this == Pending || this == Failed || this == Expired || this == AwaitingTransfer

    /**
     * Mirrors `customerCanActOnPayment` — wider than [canRetryPayment].
     *
     * `Processing` must not open a *second* payment, but a customer who closed
     * Paystack's tab by accident still needs the way back to the attempt already
     * open. Hiding the control there strands them with a live payment and no
     * link to it.
     */
    val canActOnPayment: Boolean
        get() = canRetryPayment || this == Pending || this == Processing || this == AwaitingTransfer

    companion object {
        fun fromWire(value: String?): PaymentState = when (value) {
            "PENDING" -> Pending
            "PROCESSING" -> Processing
            "AWAITING_TRANSFER" -> AwaitingTransfer
            "PAID" -> Paid
            "FAILED" -> Failed
            "CANCELLED" -> Cancelled
            "EXPIRED" -> Expired
            "REFUNDED" -> Refunded
            "PARTIALLY_REFUNDED" -> PartiallyRefunded
            else -> Unknown
        }
    }
}

enum class FulfilmentState {
    Unfulfilled,
    Confirmed,
    Processing,
    ReadyToShip,
    Shipped,
    OutForDelivery,
    Delivered,
    Cancelled,
    Returned,
    Unknown,
    ;

    /** Cancelled and returned orders are off the delivery ladder entirely. */
    val offLadder: Boolean get() = this == Cancelled || this == Returned

    companion object {
        fun fromWire(value: String?): FulfilmentState = when (value) {
            "UNFULFILLED" -> Unfulfilled
            "CONFIRMED" -> Confirmed
            "PROCESSING" -> Processing
            "READY_TO_SHIP" -> ReadyToShip
            "SHIPPED" -> Shipped
            "OUT_FOR_DELIVERY" -> OutForDelivery
            "DELIVERED" -> Delivered
            "CANCELLED" -> Cancelled
            "RETURNED" -> Returned
            else -> Unknown
        }
    }
}

/**
 * A state with the server's own customer-facing wording.
 *
 * [label] and [detail] come from the server. [value] is what the app branches
 * on. Carrying both means a screen can render the sentence the website renders
 * without the app owning a second copy of the copy.
 */
data class LabelledState<T>(
    val value: T,
    val label: String,
    val detail: String,
)

data class OrderSummary(
    val orderNumber: String,
    val payment: LabelledState<PaymentState>,
    val fulfilment: LabelledState<FulfilmentState>,
    val totalKobo: Long,
    val currency: String,
    val placedAtIso: String?,
    val estimatedFromIso: String?,
    val estimatedToIso: String?,
    val trackingNumber: String?,
    val itemCount: Int?,
    val image: UkImage,
)

data class OrderItem(
    val id: String,
    val productId: String?,
    /** Null once the product is gone. The line is then text, not a link. */
    val productSlug: String?,
    val productName: String,
    val variantName: String?,
    val sku: String,
    val image: UkImage,
    val unitPriceKobo: Long,
    val quantity: Int,
    val lineTotalKobo: Long,
)

/** One rung of the delivery ladder. */
data class TrackingStep(
    val state: FulfilmentState,
    val label: String,
    /** Passed. */
    val done: Boolean,
    /** Where the order is now. */
    val current: Boolean,
)

/**
 * The delivery timeline.
 *
 * [offLadder] is the server's own `offLadder`: a cancelled or returned order
 * gets no progress bar, because placing it somewhere between "shipped" and
 * "delivered" would be a lie with a tick next to it.
 */
data class Tracking(
    val steps: List<TrackingStep>,
    val offLadder: Boolean,
) {
    val currentIndex: Int get() = steps.indexOfFirst { it.current }

    companion object {
        val NONE = Tracking(steps = emptyList(), offLadder = false)
    }
}

data class Payment(
    val attempt: Int,
    val provider: String,
    val state: LabelledState<PaymentState>,
    val amountKobo: Long,
    val currency: String,
    /**
     * the provider's bank-transfer instructions, verbatim.
     *
     * Printed as given and never paraphrased: these are account numbers and
     * references somebody will copy into a banking app, and a "helpful"
     * reformat is a misdirected payment.
     */
    val bankTransfer: Map<String, String>,
    val providerStatusDetail: String?,
    val expiresAtIso: String?,
)

data class Order(
    val orderNumber: String,
    val payment: LabelledState<PaymentState>,
    val fulfilment: LabelledState<FulfilmentState>,
    val currency: String,
    val subtotalKobo: Long,
    val discountKobo: Long,
    val deliveryKobo: Long,
    val taxKobo: Long,
    val totalKobo: Long,
    val refundedKobo: Long,
    val refundedAtIso: String?,
    val promotionCode: String?,
    val contactName: String,
    val contactEmail: String?,
    val contactPhone: String,
    val deliveryAddress: Address,
    val deliveryZoneName: String?,
    val estimatedFromIso: String?,
    val estimatedToIso: String?,
    val trackingNumber: String?,
    val notes: String?,
    val placedAtIso: String?,
    val paidAtIso: String?,
    val cancelledAtIso: String?,
    val paymentExpiresAtIso: String?,
    /**
     * The receipt QR's token.
     *
     * Grants the thin `/verify` view and nothing else — never the order. Kept
     * so the app can render the same QR the PDF does.
     */
    val verificationToken: String,
    val items: List<OrderItem>,
)

/** One order, with its timeline and its latest payment attempt. */
data class OrderDetail(
    val order: Order,
    val tracking: Tracking,
    val payment: Payment?,
    /**
     * False when the deployment has no payment provider at all.
     *
     * The screen then says the order is saved and gives the number to quote. It
     * does not show a "Pay now" button that cannot work.
     */
    val paymentConfigured: Boolean,
)

data class PaymentMethod(
    val id: String,
    val name: String,
    val detail: String,
)

/**
 * What the app polls after a payment return.
 *
 * [settled] is the **only** field that may be read as "paid", and it comes
 * from the server having checked the provider or having received a verified
 * webhook. Until it is true the honest screen says "verifying".
 */
data class PaymentStatus(
    val payment: Payment?,
    val state: PaymentState,
    val settled: Boolean,
    val methods: List<PaymentMethod>,
)

/** What `POST /orders` returns: a real order number, before any payment. */
data class PlacedOrder(
    val orderNumber: String,
    val totalKobo: Long,
)

/** Where to send the customer, and the attempt it belongs to. */
data class PaymentHandoff(
    val redirectUrl: String,
    val payment: Payment,
    /**
     * True when the server handed back the attempt that was already open
     * rather than opening a new one. The UI says "Continue payment" instead
     * of "Pay now" so the customer is not told they are starting over.
     */
    val reused: Boolean,
)
