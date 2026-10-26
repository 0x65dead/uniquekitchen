package com.uniquekitchen.app.feature.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkCard
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkProductCard
import com.uniquekitchen.app.core.designsystem.component.UkProductCardSkeleton
import com.uniquekitchen.app.core.designsystem.component.UkRailSkeleton
import com.uniquekitchen.app.core.designsystem.component.UkSectionHeader
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.component.UkStockLabel
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductRail
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/** The width of a rail card. Shared with its skeleton so neither shifts. */
private val RailCardWidth = 156.dp

/**
 * The home screen.
 *
 * Deliberately not a hero carousel. A storefront with six products does not
 * have enough to rotate, and an auto-advancing banner is a control that moves
 * out from under a thumb. What it has instead: a quiet brand band with the
 * search entry, department tiles, and the rails the server decided on — each
 * titled with what it actually is ("New in", a department name), never with
 * invented ranking language.
 */
@Composable
fun HomeScreen(
    onSearch: () -> Unit,
    onOpenCategory: (slug: String) -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onOpenCart: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: HomeViewModel = hiltViewModel(),
    onBrowseShop: (() -> Unit)? = null,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val cartCount by viewModel.cartItemCount.collectAsStateWithLifecycle()
    val addingId by viewModel.addingProductId.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(message?.id) {
        val current = message ?: return@LaunchedEffect
        snackbar.showSnackbar(current.text)
        viewModel.consumeMessage(current.id)
    }

    Scaffold(
        topBar = {
            UkTopBar(
                title = "Unique",
                cartItemCount = cartCount,
                onCart = onOpenCart,
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (val current = state) {
                HomeUiState.Loading -> HomeSkeleton()

                is HomeUiState.Failed -> UkErrorState(
                    error = current.error,
                    onRetry = viewModel::load,
                )

                HomeUiState.Empty -> UkEmptyState(
                    title = "Nothing here yet",
                    body = "Our showroom team is still adding the catalogue. " +
                        "Check back shortly.",
                    actionLabel = "Reload",
                    onAction = viewModel::load,
                    secondaryActionLabel = onBrowseShop?.let { "Browse the shop" },
                    onSecondaryAction = onBrowseShop,
                )

                is HomeUiState.Ready -> HomeContent(
                    state = current,
                    addingProductId = addingId,
                    onSearch = onSearch,
                    onOpenCategory = onOpenCategory,
                    onOpenProduct = onOpenProduct,
                    onQuickAdd = viewModel::quickAdd,
                )
            }
        }
    }
}

@Composable
private fun HomeContent(
    state: HomeUiState.Ready,
    addingProductId: String?,
    onSearch: () -> Unit,
    onOpenCategory: (String) -> Unit,
    onOpenProduct: (String) -> Unit,
    onQuickAdd: (String, String?, String) -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(bottom = UkTheme.space.sectionY),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step6),
    ) {
        item(key = "band") {
            BrandBand(
                freeDeliveryThresholdKobo = state.feed.freeDeliveryThresholdKobo,
                onSearch = onSearch,
            )
        }

        if (state.stale) {
            item(key = "stale") {
                StaleNotice(modifier = Modifier.padding(horizontal = UkTheme.space.gutter))
            }
        }

        if (state.feed.departments.isNotEmpty()) {
            item(key = "departments") {
                DepartmentRow(
                    departments = state.feed.departments,
                    onOpenCategory = onOpenCategory,
                )
            }
        }

        items(items = state.feed.rails, key = { it.key }) { rail ->
            Rail(
                rail = rail,
                addingProductId = addingProductId,
                onOpenCategory = onOpenCategory,
                onOpenProduct = onOpenProduct,
                onQuickAdd = onQuickAdd,
            )
        }
    }
}

/**
 * The brand band and the search entry.
 *
 * The band uses a stable dark neutral, so every foreground here is from the pinned `onDark`
 * set. The free-delivery line appears only when the server configured a
 * threshold — there is no "free delivery" claim without a figure behind it.
 */
@Composable
private fun BrandBand(
    freeDeliveryThresholdKobo: Long?,
    onSearch: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.onPrimary)
            .padding(
                start = UkTheme.space.gutter,
                end = UkTheme.space.gutter,
                top = UkTheme.space.step5,
                bottom = UkTheme.space.step6,
            ),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        Text(
            text = "Kitchens built to live in",
            style = UkTheme.type.displayMedium,
            color = UkTheme.colors.onDark,
        )
        Text(
            text = "Fitted kitchens, islands and cabinetry, made in Nigeria.",
            style = UkTheme.type.body,
            color = UkTheme.colors.onDarkMuted,
        )

        // A button that opens the search screen, not a text field. A field here
        // would open the keyboard over the home screen and then navigate away
        // from under it.
        SearchEntry(onSearch = onSearch)

        if (freeDeliveryThresholdKobo != null) {
            Text(
                text = "Free delivery on orders over ${Money.formatNaira(freeDeliveryThresholdKobo)}",
                style = UkTheme.type.label,
                color = UkTheme.colors.onDarkAccent,
            )
        }
    }
}

@Composable
private fun SearchEntry(onSearch: () -> Unit) {
    UkCard(onClick = onSearch, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(UkTheme.space.minTouchTarget)
                .padding(horizontal = UkTheme.space.step4)
                .semantics { contentDescription = "Search the catalogue" },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Icon(
                imageVector = Icons.Rounded.Search,
                contentDescription = null,
                tint = UkTheme.colors.inkMuted,
            )
            Text(
                text = "Search kitchens, islands, cabinets",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/**
 * "Showing what we last loaded."
 *
 * Stated plainly rather than hidden. The alternative — rendering a cached feed
 * as though it were current — is how an app shows somebody a price that has
 * since changed and then refuses it at the cart.
 */
@Composable
private fun StaleNotice(modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(UkTheme.colors.warningSoft, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step3),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        Text(
            text = "Showing what we last loaded. Prices and stock may have changed.",
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.warning,
        )
    }
}

@Composable
private fun DepartmentRow(
    departments: List<Category>,
    onOpenCategory: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        Text(
            text = "Shop by room",
            style = UkTheme.type.displaySmall,
            color = UkTheme.colors.ink,
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            items(items = departments, key = { it.id }) { department ->
                DepartmentTile(
                    department = department,
                    onClick = { onOpenCategory(department.slug) },
                )
            }
        }
    }
}

@Composable
private fun DepartmentTile(department: Category, onClick: () -> Unit) {
    val tileWidth = 124.dp
    UkCard(onClick = onClick, modifier = Modifier.width(tileWidth)) {
        Column {
            UkAsyncImage(
                cid = department.image.cid,
                contentDescription = null,
                targetWidth = tileWidth,
                card = true,
                shape = RoundedCornerShape(
                    topStart = UkTheme.radii.md,
                    topEnd = UkTheme.radii.md,
                    bottomStart = 0.dp,
                    bottomEnd = 0.dp,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1.2f),
                fallback = { fallbackModifier, _ ->
                    val initial = department.name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "?"
                    Box(
                        modifier = fallbackModifier
                            .background(UkTheme.colors.surface)
                            .clearAndSetSemantics {},
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = initial,
                            style = UkTheme.type.displayMedium,
                            color = UkTheme.colors.primaryInk,
                        )
                    }
                },
            )
            Column(
                modifier = Modifier.padding(UkTheme.space.step3),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Text(
                    text = department.name,
                    style = UkTheme.type.titleSmall,
                    color = UkTheme.colors.ink,
                    maxLines = 2,
                    minLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                // A real count from the server, or nothing. "Many products" is
                // not a fact.
                if (department.productCount > 0) {
                    Text(
                        text = if (department.productCount == 1) {
                            "1 product"
                        } else {
                            "${department.productCount} products"
                        },
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }
        }
    }
}

@Composable
private fun Rail(
    rail: ProductRail,
    addingProductId: String?,
    onOpenCategory: (String) -> Unit,
    onOpenProduct: (String) -> Unit,
    onQuickAdd: (String, String?, String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        UkSectionHeader(
            title = rail.title,
            subtitle = rail.subtitle,
            actionLabel = rail.categorySlug?.let { "See all" },
            onAction = rail.categorySlug?.let { slug -> { onOpenCategory(slug) } },
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            items(items = rail.products, key = { it.id }) { product ->
                ProductCard(
                    product = product,
                    adding = addingProductId == product.id,
                    onClick = { onOpenProduct(product.slug) },
                    onQuickAdd = { onQuickAdd(product.id, product.quickAddVariantId, product.name) },
                )
            }
        }
    }
}

/**
 * A `Product` rendered as a card.
 *
 * This adapter is deliberately local to the feature, and the same few lines
 * appear in `:feature:shop` and `:feature:product`. `:core:designsystem` may
 * not depend on `:core:model` — the module graph enforces it — so the mapping
 * from a domain `Availability` to a presentational label has to happen on this
 * side of the boundary. Copying twelve lines of argument passing is the price
 * of a design system that cannot grow a `soldCount` parameter.
 */
@Composable
private fun ProductCard(
    product: Product,
    adding: Boolean,
    onClick: () -> Unit,
    onQuickAdd: () -> Unit,
) {
    UkProductCard(
        name = product.name,
        priceKobo = product.priceKobo,
        compareAtKobo = product.compareAtKobo,
        imageCid = product.image.cid,
        imageAlt = product.image.alt,
        stock = product.availability.toStockLabel(),
        isNewArrival = product.isNewArrival,
        isBestseller = product.isBestseller,
        cardWidth = RailCardWidth,
        onClick = onClick,
        // Absent — not disabled — when the server gave no quick-add variant.
        // An unresolved choice belongs on the product page.
        onQuickAdd = if (product.canQuickAdd) onQuickAdd else null,
        quickAddLoading = adding,
        modifier = Modifier.width(RailCardWidth),
    )
}

internal fun Availability.toStockLabel(): UkStockLabel = when (this) {
    is Availability.InStock ->
        remaining?.let { UkStockLabel.Remaining(it) } ?: UkStockLabel.Available
    Availability.OutOfStock -> UkStockLabel.OutOfStock
    Availability.QuoteOnly -> UkStockLabel.QuoteOnly
}

/**
 * The loading state, at the real layout's dimensions.
 *
 * The band's height, a department row's height and two rails — so when the
 * feed lands nothing moves. A generic full-screen spinner would be less work
 * and would make every load look like a jump.
 */
@Composable
private fun HomeSkeleton() {
    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step6),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(UkTheme.colors.onPrimary)
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            UkSkeletonLine(height = 30.dp, widthFraction = 0.8f)
            UkSkeletonLine(height = 16.dp, widthFraction = 0.6f)
            UkSkeletonLine(height = UkTheme.space.minTouchTarget.value.dp)
        }
        Column(
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            UkSkeletonLine(height = 24.dp, widthFraction = 0.45f)
            Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
                repeat(3) {
                    UkProductCardSkeleton(modifier = Modifier.width(124.dp))
                }
            }
        }
        repeat(2) {
            Column(
                modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                UkSkeletonLine(height = 24.dp, widthFraction = 0.55f)
                UkRailSkeleton(cardWidth = RailCardWidth)
            }
        }
        Spacer(modifier = Modifier.height(UkTheme.space.step4))
    }
}
