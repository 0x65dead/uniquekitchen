package com.uniquekitchen.app.feature.home

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.font.FontWeight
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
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
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductRail
import com.uniquekitchen.app.core.model.RecentlyViewedProduct
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/** The width of a rail card. Shared with its skeleton so neither shifts. */
private val RailCardWidth = 156.dp

/**
 * The home screen.
 *
 * Deliberately not a hero carousel. A storefront with six products does not
 * have enough to rotate, and an auto-advancing banner is a control that moves
 * out from under a thumb. What it has instead (the Home/Discovery flow): a
 * yellow header with the logo and the "Deliver to · Kano" pill, the search
 * entry under it, big white circle category tiles, the Collections shortcuts,
 * then the rails the server decided on — Customer picks first, each titled
 * with what it actually is ("New in", a department name), never with invented
 * ranking language — and the on-device Recently viewed trail last.
 */
@Composable
fun HomeScreen(
    onSearch: () -> Unit,
    onOpenCategory: (slug: String) -> Unit,
    onOpenCollection: (kind: String) -> Unit,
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
    val recentlyViewed by viewModel.recentlyViewed.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    // Returning home after opening a product should show that product in the
    // trail without waiting for the next full refresh.
    LaunchedEffect(Unit) {
        viewModel.refreshRecentlyViewed()
    }

    LaunchedEffect(message?.id) {
        val current = message ?: return@LaunchedEffect
        snackbar.showSnackbar(current.text)
        viewModel.consumeMessage(current.id)
    }

    // No top bar: like Glovo, home opens straight into the yellow header
    // (logo, address pill, search, circle category tiles). The cart stays
    // reachable from the header's cart action.
    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.surface,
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
                    cartItemCount = cartCount,
                    recentlyViewed = recentlyViewed,
                    onSearch = onSearch,
                    onOpenCategory = onOpenCategory,
                    onOpenCollection = onOpenCollection,
                    onOpenProduct = onOpenProduct,
                    onOpenCart = onOpenCart,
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
    cartItemCount: Int,
    recentlyViewed: List<RecentlyViewedProduct>,
    onSearch: () -> Unit,
    onOpenCategory: (String) -> Unit,
    onOpenCollection: (String) -> Unit,
    onOpenProduct: (String) -> Unit,
    onOpenCart: () -> Unit,
    onQuickAdd: (String, String?, String) -> Unit,
) {
    LazyColumn(
        modifier = Modifier.background(UkTheme.colors.surface),
        contentPadding = PaddingValues(bottom = UkTheme.space.sectionY),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step6),
    ) {
        // Top section: the yellow header (logo, "Deliver to" pill), then
        // the search bar — which STAYS PINNED while the rest scrolls, as
        // the owner's demo video has it — over the white circle category
        // tiles and the Collections cards.
        item(key = "band") {
            BrandBand(
                freeDeliveryThresholdKobo = state.feed.freeDeliveryThresholdKobo,
            )
        }

        stickyHeader(key = "search") {
            HomeSearchBar(
                cartItemCount = cartItemCount,
                onSearch = onSearch,
                onOpenCart = onOpenCart,
            )
        }

        item(key = "sections") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.surface),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step5),
            ) {
                if (state.feed.departments.isNotEmpty()) {
                    DepartmentRow(
                        departments = state.feed.departments,
                        onOpenCategory = onOpenCategory,
                    )
                }
                CollectionsSection(onOpenCollection = onOpenCollection)
                // Curved white sheet edge where the rails begin.
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(28.dp)
                        .clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                        .background(UkTheme.colors.surface),
                )
            }
        }

        if (state.stale) {
            item(key = "stale") {
                StaleNotice(modifier = Modifier.padding(horizontal = UkTheme.space.gutter))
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

        if (recentlyViewed.isNotEmpty()) {
            item(key = "recently-viewed") {
                RecentlyViewedRail(
                    entries = recentlyViewed,
                    onOpenProduct = onOpenProduct,
                )
            }
        }
    }
}

/**
 * The yellow header, as the owner's demo video frames home: the logo at
 * the left, the white "Deliver to" pill with its red pin at the right.
 * The search bar is NOT in the band — the video sets it below the yellow,
 * pinned while the page scrolls (see HomeSearchBar).
 *
 * The pill says "Deliver to · Kano" — the area the shop serves from —
 * rather than an invented street address for the customer. The yellow is
 * `brandYellow`, with `onBrandYellow` foregrounds — the same pairing the
 * bottom bar's pill uses, so the header and the bar stay one yellow.
 */
@Composable
private fun BrandBand(
    freeDeliveryThresholdKobo: Long?,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.brandYellow)
            .padding(
                start = UkTheme.space.gutter,
                end = UkTheme.space.gutter,
                top = UkTheme.space.step10,
                bottom = UkTheme.space.step5,
            ),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // The owner's exact logo at the left of the yellow header —
            // the raster from his brand video, as the demo video opens
            // on it (drawable-nodpi/logo_lockup).
            Image(
                painter = painterResource(id = R.drawable.logo_lockup),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.height(34.dp),
            )

            Spacer(modifier = Modifier.weight(1f))

            // Address/location pill, at the right as the video has it.
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(UkTheme.radii.pill))
                    .background(UkTheme.colors.surface)
                    .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step2)
                    .semantics { contentDescription = "Deliver to Kano" },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Icon(
                    imageVector = Icons.Filled.LocationOn,
                    contentDescription = null,
                    // The red pin the demo video gives the pill.
                    tint = UkTheme.colors.danger,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    text = "Deliver to · Kano",
                    style = UkTheme.type.titleSmall,
                    color = UkTheme.colors.ink,
                )
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowDown,
                    contentDescription = null,
                    tint = UkTheme.colors.inkMuted,
                    modifier = Modifier.size(18.dp),
                )
            }
        }

        if (freeDeliveryThresholdKobo != null) {
            Text(
                text = "Free delivery on orders over ${Money.formatNaira(freeDeliveryThresholdKobo)}",
                style = UkTheme.type.label,
                color = UkTheme.colors.onBrandYellow,
            )
        }
    }
}

/**
 * The search bar under the yellow band, pinned while the page scrolls
 * (a `stickyHeader` in the home list) — as the owner's demo video has it,
 * with the cart at the bar's right end and the count in a red badge.
 *
 * The bar itself is not one button: the search area opens the search
 * screen, the cart opens the cart, and each keeps its own spoken label.
 * The badge is the server's count, as everywhere else.
 */
@Composable
private fun HomeSearchBar(
    cartItemCount: Int,
    onSearch: () -> Unit,
    onOpenCart: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface)
            .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step2),
    ) {
        UkCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(UkTheme.space.minTouchTarget)
                    .padding(start = UkTheme.space.step4, end = UkTheme.space.step2),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clickable(onClick = onSearch)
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
                Box(
                    modifier = Modifier
                        .size(UkTheme.space.minTouchTarget)
                        .clickable(onClick = onOpenCart)
                        .semantics {
                            contentDescription = when {
                                cartItemCount <= 0 -> "Cart, empty"
                                cartItemCount == 1 -> "Cart, 1 item"
                                else -> "Cart, $cartItemCount items"
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ShoppingBag,
                        contentDescription = null,
                        tint = UkTheme.colors.ink,
                    )
                    if (cartItemCount > 0) {
                        Text(
                            text = if (cartItemCount > 99) "99+" else cartItemCount.toString(),
                            style = UkTheme.type.labelSmall,
                            color = UkTheme.colors.onDark,
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .background(UkTheme.colors.danger, RoundedCornerShape(UkTheme.radii.pill))
                                .padding(horizontal = 5.dp, vertical = 1.dp)
                                .semantics { contentDescription = "" },
                        )
                    }
                }
            }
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
        // "Categories" heads the tiles, as the demo video labels them.
        UkSectionHeader(
            title = "Categories",
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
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

/**
 * A big white circle tile with the category's picture inside and its label
 * in a white pill underneath — the Glovo home category treatment. The
 * picture is the department's uploaded image when it has one, and its
 * [departmentIcon] otherwise: never a bare initial letter (owner's ruling,
 * 2026-12-05). A deep-green ring circles the tile either way, as on the
 * owner's reference tiles.
 */
@Composable
private fun DepartmentTile(department: Category, onClick: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        modifier = Modifier
            .width(96.dp)
            .clip(RoundedCornerShape(UkTheme.radii.lg))
            .clickable(onClick = onClick)
            .padding(vertical = UkTheme.space.step1)
            .semantics { contentDescription = department.name },
    ) {
        Box(
            modifier = Modifier
                .size(84.dp)
                .shadow(6.dp, CircleShape)
                .background(UkTheme.colors.surface, CircleShape)
                .clip(CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            UkAsyncImage(
                cid = department.image.cid,
                contentDescription = null,
                targetWidth = 84.dp,
                card = true,
                shape = CircleShape,
                modifier = Modifier.fillMaxSize(),
                fallback = { fallbackModifier, _ ->
                    Box(
                        modifier = fallbackModifier
                            .background(UkTheme.colors.surface)
                            .clearAndSetSemantics {},
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = departmentIcon(department.slug),
                            contentDescription = null,
                            tint = UkTheme.colors.primaryInk,
                            modifier = Modifier.size(38.dp),
                        )
                    }
                },
            )
            // The deep-green ring from the owner's reference tiles, drawn
            // last so it circles the department icon and a future uploaded
            // category photo alike.
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .border(2.5.dp, UkTheme.colors.primaryInk, CircleShape),
            )
        }
        // Label pill underneath the circle.
        Box(
            modifier = Modifier
                .shadow(3.dp, RoundedCornerShape(UkTheme.radii.pill))
                .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.pill))
                .padding(horizontal = UkTheme.space.step3, vertical = UkTheme.space.step1),
        ) {
            Text(
                text = department.name,
                style = UkTheme.type.label,
                color = UkTheme.colors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (department.productCount > 0) {
            Text(
                text = if (department.productCount == 1) "1 product" else "${department.productCount} products",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.onBrandYellow,
            )
        }
    }
}

/** The route keys the Collections cards open. The nav graph maps each one
 *  to a real, pre-filtered shop listing — the same filters the shop's own
 *  filter sheet offers — so a card never lands on an unfiltered grid. */
internal const val COLLECTION_UNDER_100K = "under-100k"
internal const val COLLECTION_READY_TO_DELIVER = "ready-to-deliver"
internal const val COLLECTION_CUSTOMER_PICKS = "customer-picks"

/**
 * "Collections": the three shortcuts from the Home/Discovery flow, under
 * the category tiles and above the rails.
 *
 * Each card is a doorway, not a claim. "Customer picks" can say "Most
 * loved by buyers" because its listing is the best-sellers ordering — the
 * same ordering the website's Customer picks uses — and that is all it
 * says. No discounts, no ratings, no savings figures: the catalogue does
 * not send any, so the cards do not invent any.
 */
@Composable
private fun CollectionsSection(onOpenCollection: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        UkSectionHeader(
            title = "Collections",
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
        )
        Column(
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            CollectionCard(
                title = "Under ₦100,000",
                subtitle = "Affordable deals for your kitchen",
                icon = Icons.Filled.LocalOffer,
                stripColor = UkTheme.colors.brandYellow,
                stripContentColor = UkTheme.colors.onBrandYellow,
                onClick = { onOpenCollection(COLLECTION_UNDER_100K) },
            )
            CollectionCard(
                title = "Ready to deliver",
                subtitle = "In stock right now and ready to roll to your door",
                icon = Icons.Filled.LocalShipping,
                stripColor = UkTheme.colors.primarySoft,
                stripContentColor = UkTheme.colors.primaryInk,
                onClick = { onOpenCollection(COLLECTION_READY_TO_DELIVER) },
            )
            CollectionCard(
                title = "Customer picks",
                subtitle = "Most loved by buyers",
                icon = Icons.Filled.Favorite,
                stripColor = UkTheme.colors.brassSoft,
                stripContentColor = UkTheme.colors.brassInk,
                onClick = { onOpenCollection(COLLECTION_CUSTOMER_PICKS) },
            )
        }
    }
}

/**
 * A collection card: a coloured banner strip carrying the icon and the
 * title, the subtitle on the white below — the demo video's card shape.
 * The strip tints are the palette's own (brand yellow, the primary's soft
 * green, the brass's soft gold); the video's orange/teal/pink gradients
 * are the generator's, not the brand's, and are not copied.
 */
@Composable
private fun CollectionCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    stripColor: Color,
    stripContentColor: Color,
    onClick: () -> Unit,
) {
    UkCard(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(UkTheme.radii.md)),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(stripColor)
                    .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step3),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = stripContentColor,
                    modifier = Modifier.size(22.dp),
                )
                Text(
                    text = title,
                    style = UkTheme.type.titleSmall.copy(fontWeight = FontWeight.Black),
                    color = stripContentColor,
                )
            }
            Text(
                text = subtitle,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
                modifier = Modifier.padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step3),
            )
        }
    }
}

/**
 * The "Recently viewed" rail: the on-device trail of product pages opened,
 * newest first, as snapshot cards — image, name, category, the price as it
 * was when viewed, and how long ago.
 *
 * A tap reopens the product page, which re-reads the live price and stock.
 * There is no quick-add here: a snapshot carries no variant choice, and an
 * unresolved choice belongs on the product page — the same reason the
 * website's trail cards are links, not buy buttons.
 */
@Composable
private fun RecentlyViewedRail(
    entries: List<RecentlyViewedProduct>,
    onOpenProduct: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        UkSectionHeader(
            title = "Recently viewed",
            subtitle = "Your trail, saved on this device",
            modifier = Modifier.padding(horizontal = UkTheme.space.gutter),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            items(items = entries, key = { it.slug }) { entry ->
                RecentlyViewedCard(
                    entry = entry,
                    onClick = { onOpenProduct(entry.slug) },
                )
            }
        }
    }
}

@Composable
private fun RecentlyViewedCard(entry: RecentlyViewedProduct, onClick: () -> Unit) {
    UkCard(onClick = onClick, modifier = Modifier.width(RailCardWidth)) {
        Column(
            modifier = Modifier.padding(UkTheme.space.step3),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            UkAsyncImage(
                cid = entry.imageCid,
                contentDescription = null,
                targetWidth = RailCardWidth,
                card = true,
                shape = RoundedCornerShape(UkTheme.radii.md),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(96.dp),
                fallback = { fallbackModifier, _ ->
                    Box(
                        modifier = fallbackModifier
                            .background(UkTheme.colors.surface)
                            .clearAndSetSemantics {},
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = entry.name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "?",
                            style = UkTheme.type.displayMedium.copy(fontWeight = FontWeight.Black),
                            color = UkTheme.colors.primaryInk,
                        )
                    }
                },
            )
            Text(
                text = entry.name,
                style = UkTheme.type.label,
                color = UkTheme.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = entry.categoryName,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = Money.formatNaira(entry.priceKobo),
                style = UkTheme.type.label,
                color = UkTheme.colors.primaryInk,
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Icon(
                    imageVector = Icons.Rounded.History,
                    contentDescription = null,
                    tint = UkTheme.colors.inkMuted,
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    text = viewedAgo(entry.viewedAtMs, System.currentTimeMillis()),
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
        }
    }
}

/**
 * "2 mins ago", in the flow video's words.
 *
 * Coarse on purpose: the trail answers "did I look at this recently", not
 * "at what second", and a label that ticks every second would redraw the
 * rail for nothing.
 */
private fun viewedAgo(viewedAtMs: Long, nowMs: Long): String {
    val minutes = (nowMs - viewedAtMs) / 60_000
    return when {
        minutes < 1 -> "Just now"
        minutes == 1L -> "1 min ago"
        minutes < 60 -> "$minutes mins ago"
        minutes < 60 * 24 -> {
            val hours = minutes / 60
            if (hours == 1L) "1 hr ago" else "$hours hrs ago"
        }

        else -> {
            val days = minutes / (60 * 24)
            if (days == 1L) "1 day ago" else "$days days ago"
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
                .background(UkTheme.colors.brandYellow)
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
