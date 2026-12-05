package com.uniquekitchen.app.feature.product

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkPrice
import com.uniquekitchen.app.core.designsystem.component.UkProductCard
import com.uniquekitchen.app.core.designsystem.component.UkRating
import com.uniquekitchen.app.core.designsystem.component.UkSectionHeader
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.component.UkStockLabel
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.Review
import com.uniquekitchen.app.core.model.UkImage

/**
 * The product page.
 *
 * Everything below the fold arrives with the product in one request —
 * description, specification, gallery, variants, reviews, related — because
 * four lazy requests behind four spinners is how a native page ends up feeling
 * slower than the website it replaced.
 *
 * The add-to-cart control is a sticky bar rather than an inline button, so it
 * is reachable without scrolling back up from the specification table. On a
 * sold-out product the bar is still there, disabled, reading "Out of stock" —
 * the page reads as unavailable rather than as broken, and `See similar` is the
 * one way on. There is no "Notify me": `capabilities.stockNotifications` is
 * false and the control is absent rather than inert.
 */
@Composable
fun ProductScreen(
    slug: String,
    onBack: () -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onOpenCategory: (slug: String) -> Unit,
    onOpenCart: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ProductViewModel = hiltViewModel(),
) {
    LaunchedEffect(slug) { viewModel.load(slug) }

    val state by viewModel.state.collectAsStateWithLifecycle()
    val cartCount by viewModel.cartItemCount.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val adding by viewModel.adding.collectAsStateWithLifecycle()
    val quantity by viewModel.quantity.collectAsStateWithLifecycle()
    val variant by viewModel.selectedVariant.collectAsStateWithLifecycle()
    val readyDetail = (state as? ProductUiState.Ready)?.detail
    val selectedVariantImage = variant?.image?.takeIf { it.isPresent }
    val galleryImages = remember(readyDetail?.images, selectedVariantImage?.cid) {
        val productImages = readyDetail?.images.orEmpty()
        val selectedImage = selectedVariantImage
        if (selectedImage == null) {
            productImages
        } else {
            listOf(selectedImage) + productImages.filterNot { it.cid == selectedImage.cid }
        }
    }
    val deliveryStates by viewModel.deliveryStates.collectAsStateWithLifecycle()
    val deliveryState by viewModel.deliveryState.collectAsStateWithLifecycle()
    val chosenDeliveryState by viewModel.selectedDeliveryState.collectAsStateWithLifecycle()

    val snackbar = remember { SnackbarHostState() }
    var showVariants by remember { mutableStateOf(false) }
    var zoomedIndex by remember { mutableStateOf<Int?>(null) }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    Scaffold(
        topBar = {
            UkTopBar(
                title = (state as? ProductUiState.Ready)?.detail?.product?.name ?: "Product",
                onBack = onBack,
                cartItemCount = cartCount,
                onCart = onOpenCart,
            )
        },
        bottomBar = {
            val ready = state as? ProductUiState.Ready
            if (ready != null) {
                AddToCartBar(
                    detail = ready.detail,
                    selectedVariantName = variant?.name,
                    quantity = quantity,
                    ceiling = viewModel.ceilingFor(ready.detail),
                    adding = adding,
                    needsVariantChoice = ready.detail.needsVariantChoice(variant != null),
                    onQuantityChange = viewModel::setQuantity,
                    onChooseVariant = { showVariants = true },
                    onAdd = viewModel::addToCart,
                    onSeeSimilar = { onOpenCategory(ready.detail.product.categorySlug) },
                )
            }
        },
        // The confirmation wears the deep green pill the demo video
        // gives its "added to cart" toast; the words stay the ViewModel's.
        snackbarHost = {
            SnackbarHost(snackbar) { data ->
                Snackbar(
                    snackbarData = data,
                    containerColor = UkTheme.colors.primaryInk,
                    contentColor = UkTheme.colors.onDark,
                    actionColor = UkTheme.colors.brandYellow,
                    shape = RoundedCornerShape(UkTheme.radii.pill),
                    modifier = Modifier.padding(UkTheme.space.step4),
                )
            }
        },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (val current = state) {
                ProductUiState.Loading -> ProductSkeleton()

                is ProductUiState.Failed -> UkErrorState(
                    error = current.error,
                    onRetry = viewModel::retry,
                )

                is ProductUiState.Offline -> OfflineProduct(
                    card = current.card,
                    onRetry = viewModel::retry,
                )

                is ProductUiState.Ready -> ProductBody(
                    detail = current.detail,
                    galleryImages = galleryImages,
                    selectedVariant = variant,
                    onSelectVariant = viewModel::selectVariant,
                    deliveryStates = deliveryStates,
                    chosenDeliveryState = chosenDeliveryState,
                    deliveryState = deliveryState,
                    reviewsEnabled = viewModel.reviewsEnabled,
                    onQuoteDelivery = viewModel::quoteDelivery,
                    onOpenProduct = onOpenProduct,
                    onZoom = { zoomedIndex = it },
                )
            }
        }
    }

    val ready = state as? ProductUiState.Ready
    if (showVariants && ready != null) {
        VariantSheet(
            variants = ready.detail.variants,
            selectedId = variant?.id,
            onPick = {
                viewModel.selectVariant(it)
                showVariants = false
            },
            onDismiss = { showVariants = false },
        )
    }

    val zoomTarget = zoomedIndex
    if (zoomTarget != null && ready != null) {
        ImageZoom(
            images = galleryImages.map { it.cid to it.alt },
            startIndex = zoomTarget,
            onDismiss = { zoomedIndex = null },
        )
    }
}

/**
 * True when the customer still has a choice to make.
 *
 * The server decides this by sending no `quickAddVariantId`. A page with
 * variants and nothing resolved must not offer a plain "Add to cart": the
 * request would be refused, and a refusal the UI could have prevented is a
 * worse experience than a sheet.
 */
private fun ProductDetail.needsVariantChoice(hasSelection: Boolean): Boolean =
    variants.size > 1 && !hasSelection && product.quickAddVariantId == null

@Composable
private fun ProductBody(
    detail: ProductDetail,
    galleryImages: List<UkImage>,
    selectedVariant: com.uniquekitchen.app.core.model.ProductVariant?,
    onSelectVariant: (com.uniquekitchen.app.core.model.ProductVariant) -> Unit,
    deliveryStates: List<String>,
    chosenDeliveryState: String?,
    deliveryState: DeliveryUiState,
    reviewsEnabled: Boolean,
    onQuoteDelivery: (String) -> Unit,
    onOpenProduct: (String) -> Unit,
    onZoom: (Int) -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(bottom = UkTheme.space.sectionY),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step5),
    ) {
        item(key = "gallery") {
            Gallery(
                images = galleryImages.map { it.cid to it.alt },
                productName = detail.product.name,
                onZoom = onZoom,
            )
        }

        item(key = "headline") {
            Column(
                modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                Text(
                    text = detail.product.categoryName,
                    style = UkTheme.type.eyebrow,
                    color = UkTheme.colors.brassInk,
                )
                Text(
                    text = detail.product.name,
                    style = UkTheme.type.displaySmall,
                    color = UkTheme.colors.ink,
                )
                UkPrice(
                    priceKobo = selectedVariant?.priceKobo ?: detail.product.priceKobo,
                    compareAtKobo = if (selectedVariant != null) selectedVariant.compareAtKobo else detail.product.compareAtKobo,
                    large = true,
                )
                // Renders nothing at all when there are no reviews, rather
                // than five hollow stars that read as a bad rating.
                UkRating(
                    average = detail.product.ratingAverage,
                    count = detail.product.ratingCount,
                )
                StockLine(detail = detail)
            }
        }

        if (detail.variants.isNotEmpty()) {
            item(key = "variants") {
                Column(
                    modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    // "Options" / "Choose an option", as the demo video
                    // heads the variant chips.
                    Text(
                        text = "Options",
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = "Choose an option",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    VariantChoices(
                        variants = detail.variants,
                        selectedId = selectedVariant?.id,
                        onPick = onSelectVariant,
                    )
                }
            }
        }

        // "About this piece" comes before Delivery, as the demo video
        // orders the page; the delivery panel below it stays the working
        // quote tool it has always been.
        if (!detail.description.isNullOrBlank()) {
            item(key = "description") {
                Column(
                    modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    Text(
                        text = "About this piece",
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = requireNotNull(detail.description),
                        style = UkTheme.type.body,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }
        }

        item(key = "delivery") {
            DeliveryPanel(
                states = deliveryStates,
                chosen = chosenDeliveryState,
                state = deliveryState,
                onPick = onQuoteDelivery,
                modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
            )
        }

        if (detail.specifications.isNotEmpty()) {
            item(key = "specifications") {
                SpecificationTable(
                    specifications = detail.specifications,
                    modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                )
            }
        }

        if (!detail.shippingInfo.isNullOrBlank() || !detail.returnInfo.isNullOrBlank()) {
            item(key = "policies") {
                Column(
                    modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    detail.shippingInfo?.takeIf { it.isNotBlank() }?.let {
                        PolicyBlock(title = "Delivery", body = it)
                    }
                    detail.returnInfo?.takeIf { it.isNotBlank() }?.let {
                        PolicyBlock(title = "Returns", body = it)
                    }
                }
            }
        }

        item(key = "reviews") {
            ReviewsBlock(
                reviews = detail.reviews,
                ratingCount = detail.product.ratingCount,
                enabled = reviewsEnabled,
                modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
            )
        }

        if (detail.related.isNotEmpty()) {
            item(key = "related") {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
                    UkSectionHeader(
                        title = "Goes well with",
                        modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        items(items = detail.related, key = { it.id }) { related ->
                            UkProductCard(
                                name = related.name,
                                priceKobo = related.priceKobo,
                                compareAtKobo = related.compareAtKobo,
                                imageCid = related.image.cid,
                                imageAlt = related.image.alt,
                                stock = related.availability.toStockLabel(),
                                isNewArrival = related.isNewArrival,
                                isBestseller = related.isBestseller,
                                onClick = { onOpenProduct(related.slug) },
                                // No quick add on a related card: the customer
                                // is still choosing, and a one-tap add here
                                // adds the wrong thing surprisingly often.
                                onQuickAdd = null,
                                modifier = Modifier.width(156.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * The stock line.
 *
 * `lowStock` from the server is only shown when it comes with a real tracked
 * figure. "Low stock" with no number is a nudge rather than a fact, and this
 * app does not make nudges.
 */
@Composable
private fun StockLine(detail: ProductDetail) {
    when (val availability = detail.product.availability) {
        is Availability.InStock -> {
            val remaining = availability.remaining
            when {
                remaining != null -> UkBadge(
                    text = if (remaining == 1) "1 left" else "$remaining left",
                    tone = UkBadgeTone.Neutral,
                )
                detail.lowStock -> UkBadge(text = "Low stock", tone = UkBadgeTone.Neutral)
                else -> UkBadge(text = "In stock", tone = UkBadgeTone.Positive)
            }
        }

        Availability.OutOfStock -> UkBadge(text = "Out of stock", tone = UkBadgeTone.Neutral)

        Availability.QuoteOnly -> UkBadge(text = "Made to order", tone = UkBadgeTone.Info)
    }
}

@Composable
private fun VariantRow(
    count: Int,
    selectedName: String?,
    onChoose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = "Options", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
            Text(
                text = selectedName ?: "$count to choose from",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        UkButton(
            text = if (selectedName == null) "Choose" else "Change",
            onClick = onChoose,
            tone = UkButtonTone.Secondary,
        )
    }
}

@Composable
private fun SpecificationTable(specifications: Map<String, String>, modifier: Modifier = Modifier) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        Text(
            text = "Specification",
            style = UkTheme.type.titleMedium,
            color = UkTheme.colors.ink,
        )
        specifications.forEach { (key, value) ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    // One node per row: "Width, 1800 mm" rather than a label
                    // and a value a screen-reader user has to pair up.
                    .semantics { contentDescription = "$key, $value" },
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Text(
                    text = key,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                    modifier = Modifier.weight(0.4f),
                )
                Text(
                    text = value,
                    style = UkTheme.type.body,
                    color = UkTheme.colors.ink,
                    modifier = Modifier.weight(0.6f),
                )
            }
            UkDivider()
        }
    }
}

@Composable
private fun PolicyBlock(title: String, body: String) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
        Text(text = title, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
        Text(text = body, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
    }
}

/**
 * Reviews, or an honest empty state.
 *
 * "No approved reviews yet" is the default on this deployment — one review
 * exists across the whole catalogue — and it is stated rather than hidden. A
 * PDP that silently omits the reviews section leaves the customer wondering
 * whether it failed to load.
 */
@Composable
private fun ReviewsBlock(
    reviews: List<Review>,
    ratingCount: Int,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    if (!enabled) return

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        Text(
            text = if (ratingCount > 0) "Reviews ($ratingCount)" else "Reviews",
            style = UkTheme.type.titleMedium,
            color = UkTheme.colors.ink,
        )

        if (reviews.isEmpty()) {
            Text(
                text = "No approved reviews yet. We publish reviews once we have " +
                    "checked the purchase.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
            return@Column
        }

        reviews.forEach { review ->
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    UkRating(
                        average = review.rating.toDouble(),
                        count = 1,
                        showCount = false,
                    )
                    if (review.verifiedPurchase) {
                        UkBadge(text = "Verified purchase", tone = UkBadgeTone.Positive)
                    }
                }
                review.title?.takeIf { it.isNotBlank() }?.let {
                    Text(text = it, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                }
                review.body?.takeIf { it.isNotBlank() }?.let {
                    Text(text = it, style = UkTheme.type.body, color = UkTheme.colors.inkMuted)
                }
                review.authorName?.takeIf { it.isNotBlank() }?.let {
                    Text(text = it, style = UkTheme.type.labelSmall, color = UkTheme.colors.inkSubtle)
                }
            }
            UkDivider()
        }
    }
}

/**
 * Offline, with the card we had.
 *
 * The name, photo and last-known price with an explicit banner. No add-to-cart
 * control: the figure on screen may have moved, and the one thing worse than a
 * missing button is a button that puts a stale price in a cart.
 */
@Composable
private fun OfflineProduct(card: Product, onRetry: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        Text(
            text = "You are offline. This is what we last loaded, and the price " +
                "or availability may have changed.",
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.warning,
            modifier = Modifier
                .fillMaxWidth()
                .background(UkTheme.colors.warningSoft, RoundedCornerShape(UkTheme.radii.md))
                .padding(UkTheme.space.step3),
        )
        UkAsyncImage(
            cid = card.image.cid,
            contentDescription = card.image.alt,
            targetWidth = LocalConfiguration.current.screenWidthDp.dp,
            shape = RoundedCornerShape(UkTheme.radii.md),
            modifier = Modifier.fillMaxWidth().aspectRatio(1f),
        )
        Text(text = card.name, style = UkTheme.type.titleLarge, color = UkTheme.colors.ink)
        UkPrice(priceKobo = card.priceKobo, compareAtKobo = card.compareAtKobo, large = true)
        UkButton(text = "Try again", onClick = onRetry, tone = UkButtonTone.Secondary)
    }
}

@Composable
private fun ProductSkeleton() {
    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        UkSkeletonLine(
            height = LocalConfiguration.current.screenWidthDp.dp,
            widthFraction = 1f,
        )
        Column(
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            UkSkeletonLine(height = 12.dp, widthFraction = 0.3f)
            UkSkeletonLine(height = 26.dp, widthFraction = 0.85f)
            UkSkeletonLine(height = 26.dp, widthFraction = 0.4f)
            UkSkeletonLine(height = 16.dp, widthFraction = 0.5f)
            UkDivider()
            repeat(4) { UkSkeletonLine(height = 14.dp) }
        }
    }
}

internal fun Availability.toStockLabel(): UkStockLabel = when (this) {
    is Availability.InStock ->
        remaining?.let { UkStockLabel.Remaining(it) } ?: UkStockLabel.Available
    Availability.OutOfStock -> UkStockLabel.OutOfStock
    Availability.QuoteOnly -> UkStockLabel.QuoteOnly
}
