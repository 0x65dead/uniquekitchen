package com.uniquekitchen.app.feature.cart

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkCard
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkPrice
import com.uniquekitchen.app.core.designsystem.component.UkQuantityStepper
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.Cart
import com.uniquekitchen.app.core.model.CartLine
import com.uniquekitchen.app.core.model.UnavailableLine

private val ThumbWidth = 72.dp

/**
 * The cart.
 *
 * The subtotal in the footer is the server's `subtotalKobo` and nothing else.
 * Delivery and tax are deliberately **not** shown here — they are not known
 * until a state is chosen — and the footer says so rather than printing a
 * ₦0 delivery row that would read as a promise.
 */
@Composable
fun CartScreen(
    onBack: () -> Unit,
    onCheckout: () -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onKeepShopping: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: CartViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    Scaffold(
        topBar = {
            UkTopBar(
                title = "Your cart",
                // The count rides inside the yellow band, under the
                // title, as the demo video heads the cart.
                subtitle = if (!state.loading && !state.cart.isEmpty) {
                    if (state.cart.itemCount == 1) "1 item" else "${state.cart.itemCount} items"
                } else {
                    null
                },
                onBack = onBack,
            )
        },
        bottomBar = {
            if (!state.loading && state.error == null && !state.cart.isEmpty) {
                CartFooter(cart = state.cart, onCheckout = onCheckout)
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when {
                state.loading -> CartSkeleton()

                state.error != null -> UkErrorState(
                    error = requireNotNull(state.error),
                    onRetry = viewModel::refresh,
                )

                state.isEmpty -> UkEmptyState(
                    title = "Your cart is empty",
                    body = "Everything you add stays here, even if you close the app.",
                    actionLabel = "Start shopping",
                    onAction = onKeepShopping,
                )

                else -> LazyColumn(
                    contentPadding = PaddingValues(
                        start = UkTheme.space.gutter,
                        end = UkTheme.space.gutter,
                        top = UkTheme.space.step3,
                        bottom = UkTheme.space.step6,
                    ),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    items(items = state.cart.lines, key = { it.itemId }) { line ->
                        CartLineRow(
                            line = line,
                            busy = state.busyItemId == line.itemId,
                            onOpen = { onOpenProduct(line.productSlug) },
                            onQuantity = { viewModel.setQuantity(line.itemId, it) },
                            onRemove = { viewModel.remove(line.itemId, line.productName) },
                        )
                    }

                    if (state.cart.unavailable.isNotEmpty()) {
                        item(key = "unavailable-header") {
                            Text(
                                text = "No longer available",
                                style = UkTheme.type.titleSmall,
                                color = UkTheme.colors.ink,
                                modifier = Modifier.padding(top = UkTheme.space.step3),
                            )
                        }
                        items(items = state.cart.unavailable, key = { "u-${it.itemId}" }) { line ->
                            UnavailableRow(
                                line = line,
                                busy = state.busyItemId == line.itemId,
                                onDismiss = { viewModel.dismissUnavailable(line.itemId) },
                            )
                        }
                    }

                    if (state.cart.hasQuoteOnlyItems) {
                        item(key = "quote-only") {
                            Text(
                                text = "One of these is made to order, so we will price it " +
                                    "with you before you pay.",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(
                                        UkTheme.colors.infoSoft,
                                        RoundedCornerShape(UkTheme.radii.md),
                                    )
                                    .padding(UkTheme.space.step3),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CartLineRow(
    line: CartLine,
    busy: Boolean,
    onOpen: () -> Unit,
    onQuantity: (Int) -> Unit,
    onRemove: () -> Unit,
) {
    // Each line is its own white card, as the demo video draws the cart —
    // no divider-ruled list.
    UkCard(modifier = Modifier.fillMaxWidth()) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(UkTheme.space.step3),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        UkAsyncImage(
            cid = line.image.cid,
            contentDescription = null,
            targetWidth = ThumbWidth,
            card = true,
            shape = RoundedCornerShape(UkTheme.radii.sm),
            modifier = Modifier.width(ThumbWidth).size(ThumbWidth),
        )

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
        ) {
            Text(
                text = line.productName,
                style = UkTheme.type.titleSmall,
                color = UkTheme.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            line.variantName?.takeIf { it.isNotBlank() }?.let {
                Text(
                    text = "Variant: $it",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
            UkPrice(priceKobo = line.unitPriceKobo, compareAtKobo = line.compareAtKobo)

            // The server's own notice for this line ("Only 2 left, so we
            // reduced the quantity"). Shown verbatim: it explains something the
            // customer is about to notice anyway.
            line.notice?.takeIf { it.isNotBlank() }?.let {
                UkBadge(text = it, tone = UkBadgeTone.Warning)
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                UkQuantityStepper(
                    quantity = line.quantity,
                    onChange = onQuantity,
                    max = line.maxQuantity,
                    // Zero is allowed here and means remove.
                    min = 0,
                    busy = busy,
                    itemLabel = line.productName,
                )
                UkButton(
                    text = "Remove",
                    onClick = onRemove,
                    tone = UkButtonTone.Ghost,
                    enabled = !busy,
                    spokenLabel = "Remove ${line.productName} from your cart",
                    modifier = Modifier.weight(1f),
                )
            }

            Text(
                text = "Subtotal: ${Money.formatNaira(line.lineTotalKobo)}",
                style = UkTheme.type.price,
                color = UkTheme.colors.primaryInk,
            )
        }
    }
    }
}

/**
 * A line the catalogue can no longer honour.
 *
 * Kept visible with the server's reason, and removable by the customer. The row
 * is deliberately left in the cart server-side — an admin unpublishing a
 * product for ten minutes must not permanently empty every open cart — so the
 * app's job is to explain it, not to hide it.
 */
@Composable
private fun UnavailableRow(line: UnavailableLine, busy: Boolean, onDismiss: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surfaceSunken, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = line.productName,
                style = UkTheme.type.titleSmall,
                color = UkTheme.colors.inkMuted,
            )
            Text(
                text = line.reason,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
        }
        UkButton(
            text = "Remove",
            onClick = onDismiss,
            tone = UkButtonTone.Ghost,
            enabled = !busy,
            spokenLabel = "Remove ${line.productName}",
        )
    }
}

/**
 * The footer.
 *
 * Subtotal only, with an explicit line saying delivery is calculated at
 * checkout. Showing a total here would mean inventing a delivery figure before
 * a state has been chosen, and showing "Delivery ₦0" would be a promise the
 * shop has not made.
 */
@Composable
private fun CartFooter(cart: Cart, onCheckout: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface)
            .navigationBarsPadding()
            .padding(UkTheme.space.step4),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Bottom,
        ) {
            // The item count moved up into the top bar's subtitle, as
            // the demo video heads the cart; the footer is the one
            // subtotal row the video shows.
            Text(
                text = "Subtotal",
                style = UkTheme.type.titleSmall,
                color = UkTheme.colors.ink,
            )
            Text(
                text = Money.formatNaira(cart.subtotalKobo),
                style = UkTheme.type.priceLarge,
                color = UkTheme.colors.primaryInk,
            )
        }

        // Only when a threshold is configured and not yet met. No threshold
        // means no free-delivery claim at all.
        cart.remainingForFreeDeliveryKobo?.let { remaining ->
            Text(
                text = "Add ${Money.formatNaira(remaining)} more for free delivery.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.brassInk,
            )
        }

        Text(
            text = "Delivery is calculated at checkout, once you choose your state.",
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.inkMuted,
        )

        UkButton(
            text = "Checkout",
            onClick = onCheckout,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun CartSkeleton() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        repeat(3) {
            Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
                UkSkeletonLine(height = ThumbWidth, widthFraction = 0.22f)
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    UkSkeletonLine(height = 14.dp)
                    UkSkeletonLine(height = 14.dp, widthFraction = 0.6f)
                    UkSkeletonLine(height = 18.dp, widthFraction = 0.4f)
                }
            }
        }
    }
}
