package com.uniquekitchen.app.feature.shop

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.data.ProductQuery
import com.uniquekitchen.app.core.data.ProductSort
import com.uniquekitchen.app.core.model.CatalogueFacets
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.Product
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The product listing, with its query as the single source of truth.
 *
 * [ShopUiState.query] is the whole state of the screen: the term, the category,
 * the filters, the sort and the page. Everything the UI shows is derived from a
 * fetch for that query, which means restoring the screen is restoring one
 * object, and the filter sheet cannot drift out of step with the results.
 *
 * Paging appends. A page-2 failure leaves page 1 on screen and reports itself
 * in [loadMoreError] rather than replacing a working list with an error page —
 * losing twenty-four results because the twenty-fifth did not arrive is the
 * kind of thing that makes an app feel brittle.
 */
data class ShopUiState(
    val query: ProductQuery = ProductQuery(),
    val items: List<Product> = emptyList(),
    val facets: CatalogueFacets? = null,
    /**
     * The full category tree, flat, from the categories endpoint.
     *
     * The category header (breadcrumb, description, child chips) is built
     * from this — the same payload the home department tiles use, which
     * already carries each category's description and parent pointer. It is
     * separate from [facets]: facets describe the current listing's filter
     * options, while this describes where the listing sits in the catalogue.
     */
    val categories: List<Category> = emptyList(),
    val total: Int = 0,
    val pageCount: Int = 1,
    /** The first load, or a reload after a query change. Shows skeletons. */
    val loading: Boolean = true,
    /** Appending a further page. Shows a footer, keeps the list. */
    val loadingMore: Boolean = false,
    val error: UkError? = null,
    val loadMoreError: UkError? = null,
) {
    val hasMore: Boolean get() = query.page < pageCount
    val isEmpty: Boolean get() = !loading && error == null && items.isEmpty()

    /**
     * Whether a "Top rated" sort is worth offering.
     *
     * The web UI hides it when nothing has a review, and the app needs the same
     * fact: a sort that ranks nothing is a control that does nothing. This
     * catalogue has one review, so the answer here is usually no.
     */
    val canSortByRating: Boolean get() = (facets?.ratedProducts ?: 0) > 0
}

/** Search-as-you-type state, kept apart from the results it may produce. */
data class SearchUiState(
    val term: String = "",
    val suggestions: List<String> = emptyList(),
    val loading: Boolean = false,
)

@HiltViewModel
class ShopViewModel @Inject constructor(
    private val catalogue: CatalogueRepository,
    private val cart: CartRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(ShopUiState())
    val state: StateFlow<ShopUiState> = uiState.asStateFlow()

    private val searchState = MutableStateFlow(SearchUiState())
    val search: StateFlow<SearchUiState> = searchState.asStateFlow()

    val cartItemCount: StateFlow<Int> = cart.itemCount

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    private val adding = MutableStateFlow<String?>(null)
    val addingProductId: StateFlow<String?> = adding.asStateFlow()

    private var suggestionJob: Job? = null
    private var loadJob: Job? = null

    /**
     * Point the screen at a category or a term.
     *
     * Called once from the navigation argument. Idempotent, so a recomposition
     * or a configuration change does not refetch.
     *
     * [preset] is a starting filter the navigation chose — a home Collections
     * shortcut (a price ceiling, in-stock only, a sort) — expressed in the
     * same [ProductQuery] the filter sheet edits, so the customer lands on a
     * real filtered listing and can change or clear the filter like any
     * other. It is part of the idempotence check for the same reason the
     * category is: re-entering with a different preset is a different screen.
     */
    fun start(categorySlug: String?, term: String?, preset: ProductQuery? = null) {
        loadCategories()
        val base = preset ?: ProductQuery()
        val already = uiState.value.query
        if (already.categorySlug == categorySlug && already.term == term &&
            already.maxPriceKobo == base.maxPriceKobo &&
            already.inStockOnly == base.inStockOnly &&
            already.sort == base.sort &&
            !uiState.value.loading
        ) {
            return
        }
        searchState.update { it.copy(term = term.orEmpty()) }
        applyQuery(base.copy(term = term, categorySlug = categorySlug))
    }

    /* ------------------------------------------------------------- categories */

    private var categoriesRequested = false

    /**
     * Load the category tree once, alongside the products rather than ahead
     * of them: the grid does not wait for it, and the header simply appears
     * when it lands. A failure leaves the list empty — the screen then shows
     * the plain listing it showed before the header existed, and the next
     * [start] tries again.
     */
    private fun loadCategories() {
        if (categoriesRequested) return
        categoriesRequested = true
        viewModelScope.launch {
            when (val result = catalogue.categories()) {
                is UkResult.Success ->
                    uiState.update { it.copy(categories = result.value.value) }

                is UkResult.Failure -> categoriesRequested = false
            }
        }
    }

    /* ---------------------------------------------------------------- query */

    fun submitSearch(term: String) {
        searchState.update { it.copy(term = term, suggestions = emptyList()) }
        applyQuery(uiState.value.query.copy(term = term.trim().takeIf { it.isNotEmpty() }, page = 1))
    }

    fun setSort(sort: ProductSort) {
        applyQuery(uiState.value.query.copy(sort = sort, page = 1))
    }

    fun setCategory(slug: String?) {
        applyQuery(uiState.value.query.copy(categorySlug = slug, page = 1))
    }

    fun applyFilters(
        minPriceKobo: Long?,
        maxPriceKobo: Long?,
        tags: List<String>,
        inStockOnly: Boolean,
        categorySlug: String?,
    ) {
        applyQuery(
            uiState.value.query.copy(
                minPriceKobo = minPriceKobo,
                maxPriceKobo = maxPriceKobo,
                tags = tags,
                inStockOnly = inStockOnly,
                // A department picked in the filter sheet is a new listing,
                // not a narrowing of the old one: the query restarts on that
                // category (null is all departments), at page 1.
                categorySlug = categorySlug,
                page = 1,
            ),
        )
    }

    /**
     * Clear the sheet's filters, keeping the search term and the sort.
     *
     * The category survives by default — the empty state's "Clear filters"
     * sits on category pages, where dropping the category would strand the
     * customer on a different listing than the one they navigated to. The
     * filter sheet itself passes [clearCategory] = true: its Department
     * section is one of the filters it owns, so its Clear returns the
     * listing to all departments as well.
     */
    fun clearFilters(clearCategory: Boolean = false) {
        val current = uiState.value.query
        applyQuery(
            ProductQuery(
                term = current.term,
                categorySlug = if (clearCategory) null else current.categorySlug,
                sort = current.sort,
            ),
        )
    }

    fun retry() {
        applyQuery(uiState.value.query.copy(page = 1))
    }

    private fun applyQuery(query: ProductQuery) {
        loadJob?.cancel()
        uiState.update {
            it.copy(query = query, loading = true, error = null, loadMoreError = null)
        }
        loadJob = viewModelScope.launch {
            when (val result = catalogue.products(query)) {
                is UkResult.Success -> uiState.update {
                    it.copy(
                        items = result.value.items,
                        facets = result.value.facets,
                        total = result.value.total,
                        pageCount = result.value.pageCount,
                        loading = false,
                        error = null,
                    )
                }

                is UkResult.Failure -> uiState.update {
                    // The list is cleared: these are page-1 results for a query
                    // that failed, and leaving the previous query's products
                    // under the new query's heading would be worse than empty.
                    it.copy(items = emptyList(), loading = false, error = result.error)
                }
            }
        }
    }

    /** Append the next page. Safe to call repeatedly; only one is in flight. */
    fun loadMore() {
        val current = uiState.value
        if (current.loading || current.loadingMore || !current.hasMore) return

        val next = current.query.copy(page = current.query.page + 1)
        uiState.update { it.copy(loadingMore = true, loadMoreError = null) }

        viewModelScope.launch {
            when (val result = catalogue.products(next)) {
                is UkResult.Success -> uiState.update { state ->
                    // Deduplicated by id: a catalogue edit between two page
                    // requests can shift an item across the boundary, and a
                    // duplicate key would crash the lazy list.
                    val seen = state.items.mapTo(mutableSetOf()) { it.id }
                    state.copy(
                        items = state.items + result.value.items.filter { seen.add(it.id) },
                        query = next,
                        total = result.value.total,
                        pageCount = result.value.pageCount,
                        loadingMore = false,
                    )
                }

                is UkResult.Failure -> uiState.update {
                    it.copy(loadingMore = false, loadMoreError = result.error)
                }
            }
        }
    }

    /* ----------------------------------------------------------- suggestions */

    /**
     * Suggestions, debounced.
     *
     * 250ms, and nothing below two characters — the server answers an empty
     * list under two anyway, so asking is a round trip for a known answer. The
     * previous request is cancelled rather than raced, so the list cannot be
     * overwritten by a slower answer to an older prefix.
     */
    fun onSearchTermChanged(term: String) {
        searchState.update { it.copy(term = term) }
        suggestionJob?.cancel()

        if (term.trim().length < 2) {
            searchState.update { it.copy(suggestions = emptyList(), loading = false) }
            return
        }

        suggestionJob = viewModelScope.launch {
            delay(SUGGESTION_DEBOUNCE_MS)
            searchState.update { it.copy(loading = true) }
            val result = catalogue.suggestions(term.trim())
            searchState.update { state ->
                state.copy(
                    loading = false,
                    suggestions = (result as? UkResult.Success)?.value ?: emptyList(),
                )
            }
        }
    }

    /* ------------------------------------------------------------------ cart */

    fun quickAdd(product: Product) {
        if (adding.value != null) return
        adding.value = product.id

        viewModelScope.launch {
            val result = cart.add(product.id, product.quickAddVariantId, 1)
            messages.value = when (result) {
                is UkResult.Success -> "${product.name} added to your cart"
                is UkResult.Failure -> result.error.cartWording()
            }
            adding.value = null
        }
    }

    fun consumeMessage() {
        messages.value = null
    }

    private companion object {
        const val SUGGESTION_DEBOUNCE_MS = 250L
    }
}

/** A refusal is the server's sentence; everything else is ours. */
internal fun UkError.cartWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline, so we could not add that."
    is UkError.Timeout -> "That took too long. Nothing was added."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "That product is no longer available."
    is UkError.Unexpected -> "We could not add that just now."
}
