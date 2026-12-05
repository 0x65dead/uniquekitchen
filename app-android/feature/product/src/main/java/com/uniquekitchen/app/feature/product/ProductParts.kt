package com.uniquekitchen.app.feature.product

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkChip
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkQuantityStepper
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.ProductVariant
import kotlin.math.abs

/**
 * The gallery.
 *
 * A pager rather than a vertical strip, with page dots and a tap-to-zoom. The
 * dots carry the position for TalkBack ("Image 2 of 5") because a pager with no
 * announced position is a control a screen-reader user cannot tell they have
 * moved.
 */
@Composable
internal fun Gallery(
    images: List<Pair<String?, String?>>,
    productName: String,
    onZoom: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (images.isEmpty()) {
        UkAsyncImage(
            cid = null,
            contentDescription = null,
            modifier = modifier.fillMaxWidth().aspectRatio(1f),
        )
        return
    }

    val pager = rememberPagerState(pageCount = { images.size })
    val screenWidth = LocalConfiguration.current.screenWidthDp.dp

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        HorizontalPager(
            state = pager,
            modifier = Modifier.fillMaxWidth().aspectRatio(1f),
        ) { page ->
            val (cid, alt) = images[page]
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(page) {
                        detectTapGestures(onTap = { onZoom(page) })
                    }
                    .semantics {
                        contentDescription =
                            "${alt ?: productName}, image ${page + 1} of ${images.size}. " +
                                "Double tap to enlarge."
                    },
            ) {
                UkAsyncImage(
                    cid = cid,
                    contentDescription = null,
                    targetWidth = screenWidth,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }

        if (images.size > 1) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics {
                        contentDescription = "Image ${pager.currentPage + 1} of ${images.size}"
                    },
                horizontalArrangement = Arrangement.Center,
            ) {
                repeat(images.size) { index ->
                    Box(
                        modifier = Modifier
                            .padding(horizontal = 3.dp)
                            .size(if (index == pager.currentPage) 8.dp else 6.dp)
                            .background(
                                color = if (index == pager.currentPage) {
                                    // The active dot is the brand yellow, as
                                    // the demo video draws the gallery dots.
                                    UkTheme.colors.brandYellow
                                } else {
                                    UkTheme.colors.lineStrong
                                },
                                shape = RoundedCornerShape(UkTheme.radii.pill),
                            ),
                    )
                }
            }
        }
    }
}

/**
 * Full-screen zoom.
 *
 * Pinch to scale between 1× and 4×, drag to pan while zoomed, tap to close.
 * The pan offset is clamped so a zoomed image cannot be dragged off screen and
 * leave the customer looking at nothing — the single most common defect in a
 * hand-rolled zoom.
 */
@Composable
internal fun ImageZoom(
    images: List<Pair<String?, String?>>,
    startIndex: Int,
    onDismiss: () -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        val pager = rememberPagerState(
            initialPage = startIndex.coerceIn(0, (images.size - 1).coerceAtLeast(0)),
            pageCount = { images.size },
        )
        val screenWidth = LocalConfiguration.current.screenWidthDp.dp

        Box(
            modifier = Modifier
                .fillMaxSize()
                // Near-black rather than the theme's ground: a photo is being
                // examined, and a warm chalk surround casts a tint over it.
                .background(Color(0xFF0C0A08)),
        ) {
            HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
                var scale by remember(page) { mutableFloatStateOf(1f) }
                var offsetX by remember(page) { mutableFloatStateOf(0f) }
                var offsetY by remember(page) { mutableFloatStateOf(0f) }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(page) {
                            detectTransformGestures { _, pan, zoom, _ ->
                                scale = (scale * zoom).coerceIn(1f, 4f)
                                if (scale > 1f) {
                                    // The furthest the image may travel is half
                                    // the overflow in each axis, so an edge can
                                    // always be brought back into view.
                                    val maxX = size.width * (scale - 1f) / 2f
                                    val maxY = size.height * (scale - 1f) / 2f
                                    offsetX = (offsetX + pan.x).coerceIn(-maxX, maxX)
                                    offsetY = (offsetY + pan.y).coerceIn(-maxY, maxY)
                                } else {
                                    offsetX = 0f
                                    offsetY = 0f
                                }
                            }
                        }
                        .pointerInput(page) {
                            detectTapGestures(
                                onTap = { if (abs(scale - 1f) < 0.01f) onDismiss() },
                                // Double tap toggles, which is what everybody
                                // expects from a photo viewer.
                                onDoubleTap = {
                                    scale = if (scale > 1f) 1f else 2.5f
                                    offsetX = 0f
                                    offsetY = 0f
                                },
                            )
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    UkAsyncImage(
                        cid = images[page].first,
                        contentDescription = images[page].second,
                        targetWidth = screenWidth * 2,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer(
                                scaleX = scale,
                                scaleY = scale,
                                translationX = offsetX,
                                translationY = offsetY,
                            ),
                    )
                }
            }

            IconButton(
                onClick = onDismiss,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(UkTheme.space.step4)
                    .size(UkTheme.space.minTouchTarget)
                    .semantics { contentDescription = "Close image" },
            ) {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = null,
                    tint = UkTheme.colors.onDark,
                )
            }
        }
    }
}

/**
 * Variant tiles directly on the product page. Each tile uses the same
 * server-provided availability and price as the sheet below; unavailable
 * variants remain visible but cannot be selected.
 *
 * The demo video draws these as plain text chips; the tiles keep their
 * thumbnail and per-variant price because variants here are priced
 * independently and that figure is real data the video's simplification
 * drops. What the video does decide is the selected paint: the deep
 * green fill with cream text, which the tiles now wear.
 */
@Composable
internal fun VariantChoices(
    variants: List<ProductVariant>,
    selectedId: String?,
    onPick: (ProductVariant) -> Unit,
    modifier: Modifier = Modifier,
) {
    androidx.compose.foundation.layout.FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        variants.forEach { variant ->
            val available = variant.availability.canAddToCart
            Column(
                modifier = Modifier
                    .selectable(
                        selected = variant.id == selectedId,
                        enabled = available,
                        role = Role.RadioButton,
                        onClick = { onPick(variant) },
                    )
                    .background(
                        if (variant.id == selectedId) UkTheme.colors.primaryInk else UkTheme.colors.surface,
                        RoundedCornerShape(UkTheme.radii.md),
                    )
                    .then(
                        if (variant.id == selectedId) {
                            Modifier.border(
                                width = 2.dp,
                                color = UkTheme.colors.primaryInk,
                                shape = RoundedCornerShape(UkTheme.radii.md),
                            )
                        } else {
                            Modifier.border(
                                width = 1.dp,
                                color = UkTheme.colors.lineControl,
                                shape = RoundedCornerShape(UkTheme.radii.md),
                            )
                        },
                    )
                    .padding(UkTheme.space.step2),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                if (variant.image.isPresent) {
                    UkAsyncImage(
                        cid = variant.image.cid,
                        contentDescription = variant.image.alt ?: variant.name,
                        modifier = Modifier.size(72.dp),
                    )
                }
                Text(
                    text = variant.name,
                    style = UkTheme.type.bodySmall,
                    color = when {
                        variant.id == selectedId && available -> UkTheme.colors.onDark
                        available -> UkTheme.colors.ink
                        else -> UkTheme.colors.inkSubtle
                    },
                )
                Text(
                    text = Money.formatNaira(variant.priceKobo),
                    style = UkTheme.type.labelSmall,
                    color = when {
                        variant.id == selectedId && available -> UkTheme.colors.onDark
                        available -> UkTheme.colors.inkStrong
                        else -> UkTheme.colors.inkSubtle
                    },
                )
                if (!available) {
                    UkBadge(text = "Out of stock", tone = UkBadgeTone.Neutral)
                }
            }
        }
    }
}

/**
 * The variant sheet.
 *
 * A sold-out variant is listed and **disabled**, not hidden. Hiding it means a
 * customer who came for the 2400mm walnut concludes the shop never had it;
 * showing it greyed out with "Out of stock" answers the question they actually
 * had. Each row carries its own price, because variants are priced
 * independently.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun VariantSheet(
    variants: List<ProductVariant>,
    selectedId: String?,
    onPick: (ProductVariant) -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState()
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = UkTheme.colors.surface,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
        ) {
            Text(
                text = "Choose an option",
                style = UkTheme.type.titleLarge,
                color = UkTheme.colors.ink,
                modifier = Modifier.padding(bottom = UkTheme.space.step3),
            )

            variants.forEach { variant ->
                val available = variant.availability.canAddToCart
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .selectable(
                            selected = variant.id == selectedId,
                            enabled = available,
                            role = Role.RadioButton,
                            onClick = { onPick(variant) },
                        )
                        .then(
                            if (variant.id == selectedId) {
                                Modifier
                                    .background(
                                        UkTheme.colors.surfaceSunken,
                                        RoundedCornerShape(UkTheme.radii.md),
                                    )
                                    .border(
                                        width = 2.dp,
                                        color = UkTheme.colors.brassInk,
                                        shape = RoundedCornerShape(UkTheme.radii.md),
                                    )
                            } else {
                                Modifier
                            },
                        )
                        .padding(vertical = UkTheme.space.step3),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    if (variant.image.isPresent) {
                        UkAsyncImage(
                            cid = variant.image.cid,
                            contentDescription = variant.image.alt ?: variant.name,
                            modifier = Modifier.size(56.dp),
                        )
                    }
                    RadioButton(
                        selected = variant.id == selectedId,
                        enabled = available,
                        onClick = null,
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = variant.name,
                            style = UkTheme.type.body,
                            color = if (available) UkTheme.colors.ink else UkTheme.colors.inkSubtle,
                        )
                        Text(
                            text = Money.formatNaira(variant.priceKobo),
                            style = UkTheme.type.price,
                            color = if (available) {
                                UkTheme.colors.inkStrong
                            } else {
                                UkTheme.colors.inkSubtle
                            },
                        )
                    }
                    when (val availability = variant.availability) {
                        is Availability.InStock -> availability.remaining?.let {
                            UkBadge(
                                text = if (it == 1) "1 left" else "$it left",
                                tone = UkBadgeTone.Neutral,
                            )
                        }
                        Availability.OutOfStock ->
                            UkBadge(text = "Out of stock", tone = UkBadgeTone.Neutral)
                        Availability.QuoteOnly ->
                            UkBadge(text = "Made to order", tone = UkBadgeTone.Info)
                    }
                }
                UkDivider()
            }
        }
    }
}

/**
 * The delivery panel.
 *
 * Three honest answers, and the third is the one most apps get wrong:
 *
 *  - a quote, with the fee and the window the server computed;
 *  - free, where the zone says so;
 *  - **"Delivery confirmed at checkout"** when no zone covers that state.
 *
 * That last case is `configured = false`, and it is the default on this
 * deployment because no delivery zones are configured at all. It is deliberately
 * not rendered as "₦0" or "Free": a storefront that quotes nothing and then
 * charges at the door is the most expensive honesty failure available to it.
 */
@Composable
internal fun DeliveryPanel(
    states: List<String>,
    chosen: String?,
    state: DeliveryUiState,
    onPick: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    // No state list means `/config` has not answered. A picker with nothing in
    // it is worse than no picker.
    if (states.isEmpty()) return

    var expanded by remember { mutableStateOf(false) }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        Text(text = "Delivery", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            Text(
                text = chosen ?: "Choose your state",
                style = UkTheme.type.body,
                color = if (chosen == null) UkTheme.colors.inkMuted else UkTheme.colors.ink,
                modifier = Modifier.weight(1f),
            )
            UkButton(
                text = if (chosen == null) "Select" else "Change",
                onClick = { expanded = !expanded },
                tone = UkButtonTone.Secondary,
            )
        }

        if (expanded) {
            androidx.compose.foundation.layout.FlowRow(
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                states.forEach { candidate ->
                    UkChip(
                        text = candidate,
                        selected = candidate == chosen,
                        onClick = {
                            expanded = false
                            onPick(candidate)
                        },
                    )
                }
            }
        }

        when (state) {
            DeliveryUiState.Idle -> Unit

            DeliveryUiState.Loading -> Text(
                text = "Checking…",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )

            is DeliveryUiState.Failed -> Text(
                text = state.message,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.danger,
            )

            is DeliveryUiState.Quoted -> DeliveryAnswer(state)
        }
    }
}

@Composable
private fun DeliveryAnswer(quoted: DeliveryUiState.Quoted) {
    val quote = quoted.quote
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surfaceSunken, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        if (!quote.configured) {
            Text(
                text = "Delivery to ${quote.state} is confirmed at checkout.",
                style = UkTheme.type.body,
                color = UkTheme.colors.ink,
            )
            Text(
                text = "We have not published a standing rate for this state, so our " +
                    "team confirms it with you before you pay.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
            return@Column
        }

        Text(
            text = if (quote.isFree) {
                "Free delivery to ${quote.state}"
            } else {
                "${Money.formatNaira(quote.feeKobo ?: 0)} to ${quote.state}"
            },
            style = UkTheme.type.titleSmall,
            color = UkTheme.colors.ink,
        )

        // The server's own phrasing where it produced one, otherwise the day
        // range it gave. Never an invented "arrives tomorrow".
        val window = quote.window ?: daysRange(quote.minDays, quote.maxDays)
        if (window != null) {
            Text(text = window, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
        }
        quote.zoneName?.let {
            Text(text = it, style = UkTheme.type.labelSmall, color = UkTheme.colors.inkSubtle)
        }
    }
}

private fun daysRange(minDays: Int?, maxDays: Int?): String? = when {
    minDays == null && maxDays == null -> null
    minDays != null && maxDays != null && minDays == maxDays ->
        if (minDays == 1) "Within 1 day" else "Within $minDays days"
    minDays != null && maxDays != null -> "$minDays–$maxDays days"
    else -> (minDays ?: maxDays)?.let { "Around $it days" }
}

/**
 * The sticky add-to-cart bar.
 *
 * On a sold-out product the primary action is **disabled and labelled "Out of
 * stock"**, with "See similar" beside it as the one way on. There is no
 * "Notify me", because `capabilities.stockNotifications` is false on this
 * backend: no table, no endpoint, no sender. A notify button that accepted a
 * tap and discarded it would make the customer stop watching the product in the
 * belief that they would be told.
 *
 * A quote-only product gets "Request a quote" wording rather than a cart
 * action: it is priced but not sold this way, and `addToCart` would refuse it.
 */
@Composable
internal fun AddToCartBar(
    detail: ProductDetail,
    selectedVariantName: String?,
    quantity: Int,
    ceiling: Int?,
    adding: Boolean,
    needsVariantChoice: Boolean,
    onQuantityChange: (Int) -> Unit,
    onChooseVariant: () -> Unit,
    onAdd: () -> Unit,
    onSeeSimilar: () -> Unit,
) {
    val availability = detail.product.availability

    Column(
        modifier = Modifier
            .fillMaxWidth()
            // The page ground, not a white slab: in the demo video the
            // yellow add-to-cart pill sits directly on the cream page.
            .background(UkTheme.colors.chalk)
            .navigationBarsPadding()
            .padding(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        UkDivider()

        when (availability) {
            Availability.OutOfStock -> Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                UkButton(
                    text = "Out of stock",
                    onClick = {},
                    enabled = false,
                    modifier = Modifier.weight(1f),
                )
                UkButton(
                    text = "See similar",
                    onClick = onSeeSimilar,
                    tone = UkButtonTone.Secondary,
                )
            }

            Availability.QuoteOnly -> Column(
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Text(
                    text = "This piece is made to order, so we price it with you.",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                UkButton(
                    text = "Request a quote",
                    onClick = onSeeSimilar,
                    tone = UkButtonTone.Secondary,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            is Availability.InStock -> Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                UkQuantityStepper(
                    quantity = quantity,
                    onChange = onQuantityChange,
                    // The server's ceiling for this line. A stepper that can
                    // reach five when stock is two is a refusal waiting to
                    // happen.
                    max = ceiling,
                    min = 1,
                    busy = adding,
                    itemLabel = detail.product.name,
                )
                if (needsVariantChoice) {
                    UkButton(
                        text = "Choose option",
                        onClick = onChooseVariant,
                        // The one yellow call to action in the app: the
                        // demo video paints this bar's button brand yellow.
                        tone = UkButtonTone.BrandYellow,
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    UkButton(
                        text = "Add to cart",
                        onClick = onAdd,
                        tone = UkButtonTone.BrandYellow,
                        loading = adding,
                        spokenLabel = buildString {
                            append("Add ")
                            if (quantity > 1) append("$quantity ")
                            append(detail.product.name)
                            selectedVariantName?.let { append(", $it") }
                            append(" to cart")
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}
