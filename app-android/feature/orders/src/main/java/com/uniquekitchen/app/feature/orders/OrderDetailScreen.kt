package com.uniquekitchen.app.feature.orders

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.Order
import com.uniquekitchen.app.core.model.OrderDetail
import com.uniquekitchen.app.core.model.Payment
import com.uniquekitchen.app.core.model.Tracking

/**
 * One order.
 *
 * Also the payment screen and the payment-return screen, which is deliberate:
 * there is one place that reports what the server says about this order's
 * money, so there is no second screen that could disagree with it.
 *
 * [onOpenPaymentPage] hands a URL up to `:app`, which opens it in a Chrome
 * Custom Tab. The feature does not open it itself, and nothing in this app
 * opens a provider page in a WebView it owns: Paystack's page cannot be framed,
 * and a third-party payment page must not run anywhere near the session.
 */
@Composable
fun OrderDetailScreen(
    orderNumber: String,
    /** True when arriving from a payment-return link. Triggers verification. */
    returningFromPayment: Boolean,
    onBack: () -> Unit,
    onOpenPaymentPage: (url: String) -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onStartShopping: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: OrderDetailViewModel = hiltViewModel(),
) {
    LaunchedEffect(orderNumber) { viewModel.load(orderNumber) }

    val state by viewModel.state.collectAsStateWithLifecycle()
    val payment by viewModel.paymentState.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val paymentUrl by viewModel.paymentUrl.collectAsStateWithLifecycle()
    val walletBalance by viewModel.walletBalanceKobo.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    // Arriving from the provider's return URL does not mean paid. It means ask.
    LaunchedEffect(returningFromPayment, orderNumber) {
        if (returningFromPayment) viewModel.verifyPayment()
    }

    LaunchedEffect(paymentUrl) {
        val url = paymentUrl ?: return@LaunchedEffect
        viewModel.consumePaymentUrl()
        onOpenPaymentPage(url)
    }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    var showPaySheet by remember { mutableStateOf(false) }

    Scaffold(
        topBar = { UkTopBar(title = "Order", onBack = onBack) },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (val current = state) {
                OrderDetailUiState.Loading -> Column(
                    modifier = Modifier.padding(UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    UkSkeletonLine(height = 22.dp, widthFraction = 0.5f)
                    UkSkeletonLine(height = 64.dp)
                    repeat(4) { UkSkeletonLine(height = 16.dp) }
                }

                // Deliberately the same words for "no such order" and "not
                // yours". The server does not distinguish them, and neither
                // should the screen: order numbers are sequential, so a
                // distinguishable answer would confirm which exist.
                OrderDetailUiState.NotFound -> UkEmptyState(
                    title = "We could not find that order",
                    body = "Check the order number, or sign in with the account that " +
                        "placed it.",
                    actionLabel = "Start shopping",
                    onAction = onStartShopping,
                )

                is OrderDetailUiState.Failed -> UkErrorState(
                    error = current.error,
                    onRetry = viewModel::retry,
                )

                is OrderDetailUiState.Ready -> OrderBody(
                    detail = current.detail,
                    payment = payment,
                    onPay = {
                        viewModel.loadPaymentMethods()
                        showPaySheet = true
                    },
                    onRefresh = viewModel::verifyPayment,
                    onOpenProduct = onOpenProduct,
                )
            }
        }
    }

    val ready = state as? OrderDetailUiState.Ready
    if (showPaySheet && ready != null) {
        PaymentSheet(
            totalKobo = ready.detail.order.totalKobo,
            starting = payment == PaymentUiState.Starting,
            onPay = {
                showPaySheet = false
                viewModel.startPayment()
            },
            onDismiss = { showPaySheet = false },
            walletBalanceKobo = walletBalance,
            onPayFromWallet = {
                showPaySheet = false
                viewModel.payFromWallet()
            },
        )
    }
}

@Composable
private fun OrderBody(
    detail: OrderDetail,
    payment: PaymentUiState,
    onPay: () -> Unit,
    onRefresh: () -> Unit,
    onOpenProduct: (String) -> Unit,
) {
    val order = detail.order

    LazyColumn(
        contentPadding = PaddingValues(
            start = UkTheme.space.gutter,
            end = UkTheme.space.gutter,
            top = UkTheme.space.step3,
            bottom = UkTheme.space.sectionY,
        ),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        item(key = "header") {
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                Text(
                    text = order.orderNumber,
                    style = UkTheme.type.mono,
                    color = UkTheme.colors.ink,
                    // Spoken a character at a time would be unusable; spoken as
                    // a phrase it is the thing a customer reads out on a call.
                    modifier = Modifier.semantics {
                        contentDescription = "Order number ${order.orderNumber}"
                    },
                )
                Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    UkBadge(text = order.payment.label, tone = order.payment.value.tone())
                    UkBadge(text = order.fulfilment.label, tone = order.fulfilment.value.tone())
                }
                Text(
                    text = order.payment.detail,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
        }

        // The demo video's order for this page: what you ordered first,
        // then Progress, then the payment panel. The header (order number
        // and badges) stays on top — it names the page.
        item(key = "items") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
                    .padding(UkTheme.space.step4),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Text(
                    text = "What you ordered",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.ink,
                )
                detail.order.items.forEach { item ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        UkAsyncImage(
                            cid = item.image.cid,
                            contentDescription = null,
                            targetWidth = 56.dp,
                            card = true,
                            shape = RoundedCornerShape(UkTheme.radii.sm),
                            modifier = Modifier.size(56.dp),
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = item.productName,
                                style = UkTheme.type.titleSmall,
                                color = UkTheme.colors.ink,
                            )
                            item.variantName?.let {
                                Text(
                                    text = it,
                                    style = UkTheme.type.bodySmall,
                                    color = UkTheme.colors.inkMuted,
                                )
                            }
                            Text(
                                text = "${item.quantity} × ${Money.formatNaira(item.unitPriceKobo)}",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                            // A link only where the product still exists. The
                            // server sends a null slug once it is gone, and a
                            // dead link is worse than plain text.
                            item.productSlug?.let { slug ->
                                UkButton(
                                    text = "View product",
                                    onClick = { onOpenProduct(slug) },
                                    tone = UkButtonTone.Ghost,
                                )
                            }
                        }
                        Text(
                            text = Money.formatNaira(item.lineTotalKobo),
                            style = UkTheme.type.price,
                            color = UkTheme.colors.primaryInk,
                        )
                    }
                }
            }
        }

        if (detail.tracking.steps.isNotEmpty()) {
            item(key = "tracking") {
                TrackingTimeline(
                    tracking = detail.tracking,
                    fulfilmentLabel = order.fulfilment.label,
                )
            }
        }

        item(key = "payment") {
            PaymentPanel(
                detail = detail,
                payment = payment,
                onPay = onPay,
                onRefresh = onRefresh,
            )
        }

        item(key = "totals") { Totals(order = order) }

        item(key = "delivery") {
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
                Text(
                    text = "Delivering to",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.ink,
                )
                Text(
                    text = order.contactName,
                    style = UkTheme.type.body,
                    color = UkTheme.colors.ink,
                )
                Text(
                    text = order.deliveryAddress.oneLine,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                Text(
                    text = order.contactPhone,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                order.trackingNumber?.let {
                    Text(
                        text = "Tracking: $it",
                        style = UkTheme.type.mono,
                        color = UkTheme.colors.ink,
                    )
                }
            }
        }
    }
}

/**
 * The payment panel — the one screen that decides what to say about money.
 *
 * Five answers, and the ordering is the point:
 *
 *  1. **Not configured.** No provider on this deployment. The order is saved
 *     and the number is the thing to quote. No dead "Pay now".
 *  2. **Settled.** The server says the money arrived.
 *  3. **Verifying.** The customer has come back from the provider. This is what
 *     a return produces — never "paid".
 *  4. **Failed.** The provider reported a failure, in the server's wording.
 *  5. **Payable.** An attempt can be opened.
 */
@Composable
private fun PaymentPanel(
    detail: OrderDetail,
    payment: PaymentUiState,
    onPay: () -> Unit,
    onRefresh: () -> Unit,
) {
    val order = detail.order

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step4),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        if (!detail.paymentConfigured) {
            Text(text = "Payment", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
            Text(
                text = "Your order is saved. Our team will contact you on " +
                    "${order.contactPhone} to arrange payment — quote " +
                    "${order.orderNumber}.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )
            return@Column
        }

        when {
            payment == PaymentUiState.Settled || order.payment.value.moneyArrived -> {
                Text(
                    text = "✓ Paid",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.inkMuted,
                )
                Text(
                    text = order.payment.detail,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                if (order.refundedKobo > 0) {
                    Text(
                        text = "${Money.formatNaira(order.refundedKobo)} refunded",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.info,
                    )
                }
            }

            payment == PaymentUiState.Verifying || payment == PaymentUiState.Starting -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    CircularProgressIndicator(
                        strokeWidth = 2.dp,
                        color = UkTheme.colors.primary,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = "Verifying your payment",
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.ink,
                    )
                }
                Text(
                    // The exact promise the app can keep. It does not say
                    // "payment received" and it does not say "failed".
                    text = "We are confirming this with the payment provider. " +
                        "You do not need to pay again — if anything was taken, it will " +
                        "show here.",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                UkButton(
                    text = "Check again",
                    onClick = onRefresh,
                    tone = UkButtonTone.Secondary,
                )
            }

            payment is PaymentUiState.Failed -> {
                Text(
                    text = "That payment did not go through",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.danger,
                )
                Text(
                    text = payment.message,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                if (order.payment.value.canRetryPayment) {
                    UkButton(text = "Try paying again", onClick = onPay)
                }
            }

            order.payment.value.canActOnPayment -> {
                Text(
                    text = "Pay ${Money.formatNaira(order.totalKobo)}",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.ink,
                )
                detail.payment?.let { attempt -> BankTransferBlock(attempt) }
                order.paymentExpiresAtIso?.let {
                    Text(
                        // A plain instant, never a ticking countdown.
                        text = "This order is held until ${it.asReadableDate()}.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
                UkButton(
                    text = if (detail.payment != null) "Continue payment" else "Pay now",
                    onClick = onPay,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            else -> {
                Text(
                    text = order.payment.label,
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.ink,
                )
                Text(
                    text = order.payment.detail,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
        }
    }
}

/**
 * the provider's bank-transfer instructions, printed verbatim.
 *
 * Not paraphrased, not reformatted, not relabelled. These are account numbers
 * and references somebody will copy into a banking app, and a "helpful" tidy-up
 * is a misdirected payment.
 */
@Composable
private fun BankTransferBlock(payment: Payment) {
    if (payment.bankTransfer.isEmpty()) return

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surfaceSunken, RoundedCornerShape(UkTheme.radii.sm))
            .padding(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        Text(
            text = "Transfer details",
            style = UkTheme.type.titleSmall,
            color = UkTheme.colors.ink,
        )
        payment.bankTransfer.forEach { (key, value) ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { contentDescription = "$key, $value" },
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                Text(
                    text = key,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                    modifier = Modifier.weight(0.4f),
                )
                Text(
                    text = value,
                    style = UkTheme.type.mono,
                    color = UkTheme.colors.ink,
                    modifier = Modifier.weight(0.6f),
                )
            }
        }
    }
}

/**
 * The delivery timeline.
 *
 * `offLadder` — a cancelled or returned order — gets no progress bar at all,
 * because placing such an order somewhere between "shipped" and "delivered"
 * would be a falsehood with a tick beside it. The server decides this.
 */
@Composable
private fun TrackingTimeline(tracking: Tracking, fulfilmentLabel: String) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        Text(text = "Progress", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)

        if (tracking.offLadder) {
            Text(
                text = fulfilmentLabel,
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )
            return@Column
        }

        // A horizontal stepper — circles joined by a line, ticks for the
        // steps behind, the label under each — as the demo video draws
        // Progress. Each step keeps its own spoken state.
        Row(modifier = Modifier.fillMaxWidth()) {
            tracking.steps.forEachIndexed { index, step ->
                if (index > 0) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            // Level with the circles' centres (24dp circle,
                            // 2dp line).
                            .padding(top = 11.dp)
                            .height(2.dp)
                            .background(
                                if (tracking.steps[index - 1].done) {
                                    UkTheme.colors.primary
                                } else {
                                    UkTheme.colors.lineStrong
                                },
                            ),
                    )
                }
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
                    modifier = Modifier.semantics {
                        contentDescription = when {
                            step.current -> "${step.label}, current step"
                            step.done -> "${step.label}, done"
                            else -> "${step.label}, not yet"
                        }
                    },
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(24.dp)
                            .background(
                                color = if (step.done) {
                                    UkTheme.colors.primary
                                } else {
                                    UkTheme.colors.surface
                                },
                                shape = CircleShape,
                            )
                            .then(
                                when {
                                    step.done -> Modifier
                                    step.current -> Modifier.border(
                                        width = 2.dp,
                                        color = UkTheme.colors.primaryInk,
                                        shape = CircleShape,
                                    )
                                    else -> Modifier.border(
                                        width = 2.dp,
                                        color = UkTheme.colors.lineStrong,
                                        shape = CircleShape,
                                    )
                                },
                            ),
                    ) {
                        when {
                            step.done -> Icon(
                                imageVector = Icons.Filled.Check,
                                contentDescription = null,
                                tint = UkTheme.colors.onDark,
                                modifier = Modifier.size(14.dp),
                            )
                            step.current -> Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .background(UkTheme.colors.primaryInk, CircleShape),
                            )
                        }
                    }
                    Text(
                        text = step.label,
                        style = UkTheme.type.labelSmall,
                        color = if (step.done || step.current) {
                            UkTheme.colors.ink
                        } else {
                            UkTheme.colors.inkSubtle
                        },
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                    )
                }
            }
        }
    }
}

@Composable
private fun Totals(order: Order) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
        TotalRow("Subtotal", Money.formatNaira(order.subtotalKobo))
        if (order.discountKobo > 0) {
            TotalRow(
                order.promotionCode?.let { "Discount ($it)" } ?: "Discount",
                "-${Money.formatNaira(order.discountKobo)}",
            )
        }
        TotalRow("Delivery", Money.formatNaira(order.deliveryKobo))
        if (order.taxKobo > 0) TotalRow("Tax", Money.formatNaira(order.taxKobo))
        UkDivider()
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(text = "Total", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
            Text(
                text = Money.formatNaira(order.totalKobo),
                style = UkTheme.type.price,
                color = UkTheme.colors.primaryInk,
            )
        }
    }
}

@Composable
private fun TotalRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(text = label, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
        Text(text = value, style = UkTheme.type.bodySmall, color = UkTheme.colors.ink)
    }
}

/**
 * An ISO instant as a date a customer can read.
 *
 * Deliberately a date and not a countdown: `dealEndsAt` and
 * `paymentExpiresAt` are both instants the app prints, and a ticking clock on
 * either is the pressure tactic the rules forbid. Falls back to the raw string
 * rather than throwing — a date we cannot parse is still better shown than a
 * screen that crashed.
 */
internal fun String.asReadableDate(): String = runCatching {
    val instant = java.time.Instant.parse(this)
    java.time.format.DateTimeFormatter
        .ofPattern("d MMM yyyy, HH:mm")
        .withZone(java.time.ZoneId.systemDefault())
        .format(instant)
}.getOrDefault(this)
