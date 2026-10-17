package com.uniquekitchen.app.feature.orders

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkCard
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.FulfilmentState
import com.uniquekitchen.app.core.model.LabelledState
import com.uniquekitchen.app.core.model.OrderSummary
import com.uniquekitchen.app.core.model.PaymentState

private val ThumbSize = 56.dp

/**
 * The order list.
 *
 * Each row carries **both** states — payment and fulfilment — because they are
 * genuinely independent: a bank-transfer order can be awaiting payment while
 * fulfilment has not started, and collapsing them into one "status" chip is how
 * a customer gets told their unpaid order has shipped.
 */
@Composable
fun OrdersScreen(
    onBack: () -> Unit,
    onOpenOrder: (orderNumber: String) -> Unit,
    onSignIn: () -> Unit,
    onStartShopping: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: OrdersViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    Scaffold(
        topBar = { UkTopBar(title = "Your orders", onBack = onBack) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (val current = state) {
                OrdersUiState.Loading -> Column(
                    modifier = Modifier.padding(UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
                ) {
                    repeat(3) { UkSkeletonLine(height = 88.dp) }
                }

                is OrdersUiState.Failed -> UkErrorState(
                    error = current.error,
                    onRetry = viewModel::load,
                )

                OrdersUiState.NeedsSignIn -> UkEmptyState(
                    title = "Sign in to see your orders",
                    // Honest about the guest case rather than implying there
                    // are none: a guest's orders are reachable individually
                    // through the link in their confirmation email, but there
                    // is no list endpoint for them.
                    body = "If you ordered as a guest, use the link in your confirmation " +
                        "email to track that order.",
                    actionLabel = "Sign in",
                    onAction = onSignIn,
                )

                OrdersUiState.Empty -> UkEmptyState(
                    title = "No orders yet",
                    body = "When you order, it will appear here with its delivery progress.",
                    actionLabel = "Start shopping",
                    onAction = onStartShopping,
                )

                is OrdersUiState.Ready -> LazyColumn(
                    contentPadding = PaddingValues(UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    items(items = current.orders, key = { it.orderNumber }) { order ->
                        OrderRow(order = order, onClick = { onOpenOrder(order.orderNumber) })
                    }
                }
            }
        }
    }
}

@Composable
private fun OrderRow(order: OrderSummary, onClick: () -> Unit) {
    UkCard(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(UkTheme.space.step3),
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            UkAsyncImage(
                cid = order.image.cid,
                contentDescription = null,
                targetWidth = ThumbSize,
                card = true,
                shape = RoundedCornerShape(UkTheme.radii.sm),
                modifier = Modifier.size(ThumbSize),
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Text(
                    text = order.orderNumber,
                    style = UkTheme.type.mono,
                    color = UkTheme.colors.ink,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    UkBadge(
                        text = order.payment.label,
                        tone = order.payment.value.tone(),
                    )
                    UkBadge(
                        text = order.fulfilment.label,
                        tone = order.fulfilment.value.tone(),
                    )
                }
                order.itemCount?.let {
                    Text(
                        text = if (it == 1) "1 item" else "$it items",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkSubtle,
                    )
                }
            }
            Text(
                text = Money.formatNaira(order.totalKobo),
                style = UkTheme.type.price,
                color = UkTheme.colors.inkStrong,
            )
        }
    }
}

/**
 * The tone for a payment state.
 *
 * `Processing` and `AwaitingTransfer` are **neutral**, not positive. An amber
 * or a positive chip on a payment that has not arrived is the app expressing an
 * opinion about money it has not received.
 */
internal fun PaymentState.tone(): UkBadgeTone = when (this) {
    PaymentState.Paid -> UkBadgeTone.Positive
    PaymentState.Refunded, PaymentState.PartiallyRefunded -> UkBadgeTone.Info
    PaymentState.Failed, PaymentState.Expired, PaymentState.Cancelled -> UkBadgeTone.Negative
    PaymentState.Pending, PaymentState.Processing, PaymentState.AwaitingTransfer -> UkBadgeTone.Neutral
    PaymentState.Unknown -> UkBadgeTone.Neutral
}

internal fun FulfilmentState.tone(): UkBadgeTone = when (this) {
    FulfilmentState.Delivered -> UkBadgeTone.Positive
    FulfilmentState.Cancelled, FulfilmentState.Returned -> UkBadgeTone.Negative
    FulfilmentState.Shipped, FulfilmentState.OutForDelivery -> UkBadgeTone.Info
    else -> UkBadgeTone.Neutral
}

/** `LabelledState` reads better at a call site than two separate fields. */
internal val LabelledState<PaymentState>.isSettled: Boolean get() = value.moneyArrived
