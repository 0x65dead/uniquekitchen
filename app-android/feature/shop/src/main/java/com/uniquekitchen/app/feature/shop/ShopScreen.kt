package com.uniquekitchen.app.feature.shop

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.automirrored.rounded.Sort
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
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.data.ProductQuery
import com.uniquekitchen.app.core.designsystem.component.UkBarIcon
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkChip
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkProductCard
import com.uniquekitchen.app.core.designsystem.component.UkProductCardSkeleton
import com.uniquekitchen.app.core.designsystem.component.UkStockLabel
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.LocalUkReducedMotion
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.Product

/**
 * The product grid.
 *
 * Two columns at phone width, three from 600dp. Not a `BoxWithConstraints`
 * guess: `GridCells.Adaptive` would give four narrow columns on a tablet and a
 * card too small to read its own title, so the breakpoint is stated.
 */
@Composable
fun ShopScreen(
    categorySlug: String?,
    initialTerm: String?,
    title: String,
    onBack: () -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenCart: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ShopViewModel = hiltViewModel(),
    /** A starting filter chosen by the navigation (a home Collections
     *  shortcut). Null for a plain category or search listing. */
    initialQuery: ProductQuery? = null,
) {
    LaunchedEffect(categorySlug, initialTerm, initialQuery) {
        viewModel.start(categorySlug, initialTerm, initialQuery)
    }

    val state by viewModel.state.collectAsStateWithLifecycle()
    val cartCount by viewModel.cartItemCount.collectAsStateWithLifecycle()
    val addingId by viewModel.addingProductId.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    var showSort by remember { mutableStateOf(false) }
    var showFilters by remember { mutableStateOf(false) }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    /*
     * The category dressing: where this listing sits in the catalogue,
     * derived from the query's category and the flat category tree. The
     * current category may be a department or one of its children; the chip
     * row always shows the department's children, with the child selected
     * when there is one.
     */
    val currentCategory = state.categories.firstOrNull { it.slug == state.query.categorySlug }
    val parentCategory = currentCategory?.parentId?.let { parentId ->
        state.categories.firstOrNull { it.id == parentId }
    }
    val department = parentCategory ?: currentCategory
    val childCategories = department?.let { dept ->
        state.categories.filter { it.parentId == dept.id }
    } ?: emptyList()
    val selectedChildSlug = if (parentCategory != null) currentCategory?.slug else null

    /*
     * The category splash covers only the FIRST load of a screen opened as
     * a category — the video's beat between tapping a department and landing
     * on its page. Once anything has loaded here it never comes back: a
     * filter change reloading behind a full-screen splash would take the
     * customer's place away. It is shown only while genuinely loading;
     * there is no timer and no minimum duration.
     */
    var hasLoadedOnce by remember { mutableStateOf(false) }
    LaunchedEffect(state.loading) {
        if (!state.loading) hasLoadedOnce = true
    }
    val showCategorySplash = categorySlug != null && state.loading && !hasLoadedOnce

    Scaffold(
        topBar = {
            UkTopBar(
                title = state.query.term?.let { "\"$it\"" } ?: title,
                onBack = onBack,
                cartItemCount = cartCount,
                onCart = onOpenCart,
                actions = {
                    UkBarIcon(
                        icon = Icons.Rounded.Search,
                        label = "Search",
                        onClick = onOpenSearch,
                    )
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (currentCategory != null && !showCategorySplash) {
                CategoryHeader(
                    category = currentCategory,
                    parent = parentCategory,
                    childCategories = childCategories,
                    selectedChildSlug = selectedChildSlug,
                    onOpenDepartment = { slug -> viewModel.setCategory(slug) },
                    onSelectChild = { slug ->
                        viewModel.setCategory(slug ?: department?.slug)
                    },
                )
            }

            SortAndFilterRow(
                sortLabel = state.query.sort.label,
                filterCount = state.query.activeFilterCount(),
                total = if (state.loading) null else state.total,
                onSort = { showSort = true },
                onFilter = { showFilters = true },
            )

            Box(modifier = Modifier.fillMaxSize()) {
                when {
                    showCategorySplash -> CategorySplash(
                        name = currentCategory?.name ?: title,
                    )

                    state.loading -> GridSkeleton()

                    state.error != null -> UkErrorState(
                        error = requireNotNull(state.error),
                        onRetry = viewModel::retry,
                    )

                    state.isEmpty -> UkEmptyState(
                        title = "Nothing matched",
                        body = if (state.query.hasFilters) {
                            "No products match those filters. Clearing them will show the rest of this range."
                        } else {
                            "We could not find anything for that. Try a shorter search."
                        },
                        actionLabel = if (state.query.hasFilters) "Clear filters" else "Search again",
                        onAction = if (state.query.hasFilters) {
                            { viewModel.clearFilters() }
                        } else {
                            onOpenSearch
                        },
                    )

                    else -> ProductGrid(
                        state = state,
                        addingProductId = addingId,
                        onOpenProduct = onOpenProduct,
                        onQuickAdd = viewModel::quickAdd,
                        onLoadMore = viewModel::loadMore,
                    )
                }
            }
        }
    }

    if (showSort) {
        SortSheet(
            current = state.query.sort,
            canSortByRating = state.canSortByRating,
            onPick = {
                viewModel.setSort(it)
                showSort = false
            },
            onDismiss = { showSort = false },
        )
    }

    if (showFilters) {
        FilterSheet(
            facets = state.facets,
            query = state.query,
            onApply = { min, max, tags, inStock, category ->
                viewModel.applyFilters(min, max, tags, inStock, category)
                showFilters = false
            },
            onClear = {
                // The sheet's Clear also resets its Department section to
                // all departments (see ShopViewModel.clearFilters).
                viewModel.clearFilters(clearCategory = true)
                showFilters = false
            },
            onDismiss = { showFilters = false },
        )
    }
}

/**
 * The category header: breadcrumb, name, description and child chips.
 *
 * Everything here comes from the categories payload — the name and
 * description are the server's own words for the category (the same text
 * the website's category page renders), and the chips are its real
 * children. "Shop" in the breadcrumb is a label, not a link: this screen
 * has no route to a shop root distinct from its own back stack, and a
 * crumb that goes nowhere is worse than a crumb that is plain text. The
 * department crumb IS tappable when a child is showing — it goes back up
 * one level, which is a real place.
 */
@Composable
private fun CategoryHeader(
    category: Category,
    parent: Category?,
    childCategories: List<Category>,
    selectedChildSlug: String?,
    onOpenDepartment: (String) -> Unit,
    onSelectChild: (String?) -> Unit,
) {
    val reducedMotion = LocalUkReducedMotion.current
    AnimatedVisibility(
        visible = true,
        enter = if (reducedMotion) {
            fadeIn()
        } else {
            fadeIn() + slideInVertically { height -> height / 3 } + expandVertically()
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step2),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            // Breadcrumb: Shop › Department [› Child]
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Text(
                    text = "Shop",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
                Text(
                    text = "›",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkSubtle,
                )
                if (parent != null) {
                    Text(
                        text = parent.name,
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                        modifier = Modifier.clickable { onOpenDepartment(parent.slug) },
                    )
                    Text(
                        text = "›",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkSubtle,
                    )
                    Text(
                        text = category.name,
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.ink,
                    )
                } else {
                    Text(
                        text = category.name,
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.ink,
                    )
                }
            }

            Text(
                text = category.name,
                style = UkTheme.type.displayMedium,
                color = UkTheme.colors.ink,
            )

            category.description?.takeIf { it.isNotBlank() }?.let { description ->
                Text(
                    text = description,
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkMuted,
                )
            }
        }
    }

    if (childCategories.isNotEmpty()) {
        CategoryChipRow(
            categories = childCategories.map { it.slug to it.name },
            selectedSlug = selectedChildSlug,
            onSelect = onSelectChild,
            modifier = Modifier.padding(bottom = UkTheme.space.step2),
        )
    }
}

/**
 * The video's category splash: a deep-green panel with the category name,
 * shown only while the first load of a category-opened screen is genuinely
 * in flight. No delay is added — when the products arrive, it goes.
 */
@Composable
private fun CategorySplash(name: String) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(UkTheme.colors.primaryInk)
            .padding(UkTheme.space.gutter),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = name,
            style = UkTheme.type.displayMedium,
            color = UkTheme.colors.onDark,
            textAlign = TextAlign.Center,
        )
        Box(modifier = Modifier.size(UkTheme.space.step4))
        CircularProgressIndicator(color = UkTheme.colors.brandYellow)
    }
}

/**
 * The sort and filter controls, with the real result count beside them.
 *
 * The count is the server's `total`, and it is omitted while loading rather
 * than shown as 0 — "0 results" that becomes "24 results" half a second later
 * is the screen telling the customer something false first.
 */
@Composable
private fun SortAndFilterRow(
    sortLabel: String,
    filterCount: Int,
    total: Int?,
    onSort: () -> Unit,
    onFilter: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        if (total != null) {
            // The count as an outlined pill, as in the Shop flow video — the
            // figure is still the server's real total for this query.
            Box(modifier = Modifier.weight(1f)) {
                Box(
                    modifier = Modifier
                        .border(
                            width = 1.dp,
                            color = UkTheme.colors.lineControl,
                            shape = RoundedCornerShape(UkTheme.radii.pill),
                        )
                        .background(
                            color = UkTheme.colors.surface,
                            shape = RoundedCornerShape(UkTheme.radii.pill),
                        )
                        .padding(
                            horizontal = UkTheme.space.step3,
                            vertical = UkTheme.space.step1,
                        ),
                ) {
                    Text(
                        text = if (total == 1) "1 product" else "$total products",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }
        } else {
            Box(modifier = Modifier.weight(1f))
        }

        UkButton(
            text = if (filterCount > 0) "Filters ($filterCount)" else "Filters",
            onClick = onFilter,
            tone = UkButtonTone.Secondary,
            leading = {
                Icon(
                    imageVector = Icons.Rounded.FilterList,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
            },
        )
        UkButton(
            text = sortLabel,
            onClick = onSort,
            tone = UkButtonTone.Secondary,
            leading = {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.Sort,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
            },
        )
    }
}

@Composable
private fun ProductGrid(
    state: ShopUiState,
    addingProductId: String?,
    onOpenProduct: (String) -> Unit,
    onQuickAdd: (Product) -> Unit,
    onLoadMore: () -> Unit,
) {
    val widthDp = LocalConfiguration.current.screenWidthDp
    val columns = if (widthDp >= 600) 3 else 2
    val gridState = rememberLazyGridState()

    // Prefetch when four cards from the end, so the next page is usually
    // already there by the time the customer reaches it.
    LaunchedEffect(gridState, state.items.size, state.hasMore) {
        snapshotFlow { gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
            .collect { lastVisible ->
                if (state.hasMore && lastVisible >= state.items.size - 4) onLoadMore()
            }
    }

    LazyVerticalGrid(
        columns = GridCells.Fixed(columns),
        state = gridState,
        contentPadding = PaddingValues(
            start = UkTheme.space.gutter,
            end = UkTheme.space.gutter,
            bottom = UkTheme.space.sectionY,
        ),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        modifier = Modifier.fillMaxSize(),
    ) {
        items(items = state.items, key = { it.id }) { product ->
            UkProductCard(
                name = product.name,
                priceKobo = product.priceKobo,
                compareAtKobo = product.compareAtKobo,
                imageCid = product.image.cid,
                imageAlt = product.image.alt,
                stock = product.availability.toStockLabel(),
                isNewArrival = product.isNewArrival,
                isBestseller = product.isBestseller,
                onClick = { onOpenProduct(product.slug) },
                onQuickAdd = if (product.canQuickAdd) {
                    { onQuickAdd(product) }
                } else {
                    null
                },
                quickAddLoading = addingProductId == product.id,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (state.loadingMore) {
            items(count = columns, key = { "more-$it" }) {
                UkProductCardSkeleton(modifier = Modifier.fillMaxWidth())
            }
        }

        // A failed further page keeps the results above it and offers a retry
        // in place, rather than replacing the list with an error.
        if (state.loadMoreError != null) {
            item(span = { GridItemSpan(columns) }, key = "more-error") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = UkTheme.space.step4),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    Text(
                        text = "We could not load any more just now.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    UkButton(
                        text = "Try again",
                        onClick = onLoadMore,
                        tone = UkButtonTone.Secondary,
                    )
                }
            }
        }
    }
}

@Composable
private fun GridSkeleton() {
    val widthDp = LocalConfiguration.current.screenWidthDp
    val columns = if (widthDp >= 600) 3 else 2
    LazyVerticalGrid(
        columns = GridCells.Fixed(columns),
        contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        modifier = Modifier.fillMaxSize(),
    ) {
        items(count = columns * 3, key = { "skeleton-$it" }) {
            UkProductCardSkeleton(modifier = Modifier.fillMaxWidth())
        }
    }
}

/** Shared with `:feature:home` by duplication — see the note there on why. */
internal fun Availability.toStockLabel(): UkStockLabel = when (this) {
    is Availability.InStock ->
        remaining?.let { UkStockLabel.Remaining(it) } ?: UkStockLabel.Available
    Availability.OutOfStock -> UkStockLabel.OutOfStock
    Availability.QuoteOnly -> UkStockLabel.QuoteOnly
}

internal fun ProductQuery.activeFilterCount(): Int {
    var count = 0
    if (minPriceKobo != null || maxPriceKobo != null) count++
    count += tags.size
    if (inStockOnly) count++
    return count
}

/** Category chips, for a department page that has children. */
@Composable
fun CategoryChipRow(
    categories: List<Pair<String, String>>,
    selectedSlug: String?,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (categories.isEmpty()) return
    LazyRow(
        modifier = modifier,
        contentPadding = PaddingValues(horizontal = UkTheme.space.gutter),
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        item(key = "all") {
            PopChip(
                text = "All",
                selected = selectedSlug == null,
                onClick = { onSelect(null) },
            )
        }
        items(items = categories, key = { it.first }) { (slug, name) ->
            PopChip(
                text = name,
                selected = selectedSlug == slug,
                onClick = { onSelect(slug) },
            )
        }
    }
}

/**
 * A chip with the videos' small reward for tapping: the selected chip pops
 * a touch larger with a spring. Subtle on purpose — it marks the choice, it
 * does not perform — and with reduced motion on, the chip simply changes
 * state with no scale at all.
 */
@Composable
private fun PopChip(text: String, selected: Boolean, onClick: () -> Unit) {
    val reducedMotion = LocalUkReducedMotion.current
    val scale by animateFloatAsState(
        targetValue = if (selected) 1.06f else 1f,
        animationSpec = if (reducedMotion) {
            spring(stiffness = Spring.StiffnessHigh)
        } else {
            spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessLow,
            )
        },
        label = "categoryChipPop",
    )
    UkChip(
        text = text,
        selected = selected,
        onClick = onClick,
        modifier = if (reducedMotion) {
            Modifier
        } else {
            Modifier.graphicsLayer { scaleX = scale; scaleY = scale }
        },
    )
}
