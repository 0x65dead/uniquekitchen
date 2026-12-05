package com.uniquekitchen.app.feature.shop

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.data.ProductQuery
import com.uniquekitchen.app.core.data.ProductSort
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkChip
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.CatalogueFacets

/**
 * The sort sheet.
 *
 * "Top rated" is offered only when something actually has a review
 * (`facets.ratedProducts > 0`). A sort control that ranks nothing is worse
 * than a missing one: the customer taps it, the order does not change, and
 * they conclude the app is broken rather than that the data is thin.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SortSheet(
    current: ProductSort,
    canSortByRating: Boolean,
    onPick: (ProductSort) -> Unit,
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
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = UkTheme.space.step2),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Sort by",
                    style = UkTheme.type.titleLarge,
                    color = UkTheme.colors.ink,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = onDismiss) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "Close",
                        tint = UkTheme.colors.ink,
                    )
                }
            }

            ProductSort.entries
                .filter { it != ProductSort.Rating || canSortByRating }
                .forEach { option ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            // `selectable` rather than `clickable` so TalkBack
                            // announces "selected" and the whole row is one
                            // 48dp target instead of a 20dp radio button.
                            .selectable(
                                selected = option == current,
                                role = Role.RadioButton,
                                onClick = { onPick(option) },
                            )
                            .padding(vertical = UkTheme.space.step3),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        RadioButton(
                            selected = option == current,
                            // The row owns the click and the semantics.
                            onClick = null,
                        )
                        Text(
                            text = option.label,
                            style = UkTheme.type.body,
                            color = UkTheme.colors.ink,
                        )
                    }
                }
        }
    }
}

/**
 * The filter sheet, built from the server's own facets.
 *
 * Every control here is backed by a real figure: the price bounds are the
 * catalogue's actual min and max, and each tag carries its real count. A range
 * slider with invented bounds, or a tag list of things nothing is tagged with,
 * produces empty results and looks like a bug.
 *
 * The Department section at the top is built from the same facet categories:
 * choosing one and tapping "Show results" restarts the listing on that
 * category (the query's `categorySlug`), and "Clear" returns it to all
 * departments along with the other filters.
 *
 * Prices are typed in **naira** and converted to kobo on the way out, because
 * nobody filters a kitchen by kobo.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun FilterSheet(
    facets: CatalogueFacets?,
    query: ProductQuery,
    onApply: (minKobo: Long?, maxKobo: Long?, tags: List<String>, inStockOnly: Boolean, categorySlug: String?) -> Unit,
    onClear: () -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState()

    var minNaira by remember {
        mutableStateOf(query.minPriceKobo?.let { (it / 100).toString() } ?: "")
    }
    var maxNaira by remember {
        mutableStateOf(query.maxPriceKobo?.let { (it / 100).toString() } ?: "")
    }
    var selectedTags by remember { mutableStateOf(query.tags.toSet()) }
    var inStockOnly by remember { mutableStateOf(query.inStockOnly) }
    // The department the listing is currently on: null is "All departments".
    // On a category page this starts as that page's category, so the section
    // opens with the current department selected rather than "All".
    var selectedCategorySlug by remember { mutableStateOf(query.categorySlug) }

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
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
        ) {
            // Centred title with the close at the right edge, as the
            // demo video's filter sheet is headed.
            Box(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Filters",
                    style = UkTheme.type.titleLarge,
                    color = UkTheme.colors.ink,
                    modifier = Modifier.align(Alignment.Center),
                )
                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.CenterEnd),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "Close",
                        tint = UkTheme.colors.ink,
                    )
                }
            }

            // Department first, as in the Shop flow video: the widest cut a
            // customer can make, before price narrows it further. The list is
            // the facets' own categories — the same figures the web shop's
            // Department filter is built from, counts included.
            val categories = facets?.categories.orEmpty()
            if (categories.isNotEmpty() || selectedCategorySlug != null) {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    Text(
                        text = "Department",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        UkChip(
                            text = "All departments",
                            selected = selectedCategorySlug == null,
                            onClick = { selectedCategorySlug = null },
                        )
                        // The current category may not be one of the facet
                        // rows (a department page's slug is a parent of the
                        // leaf categories products attach to). It still has
                        // to render as the selected one, so it gets its own
                        // chip rather than leaving "All departments" lit.
                        val current = selectedCategorySlug
                        if (current != null && categories.none { it.slug == current }) {
                            UkChip(
                                text = current.replace('-', ' ')
                                    .replaceFirstChar { it.uppercase() },
                                selected = true,
                                onClick = { },
                            )
                        }
                        categories.forEach { category ->
                            UkChip(
                                text = "${category.name} (${category.count})",
                                selected = category.slug == selectedCategorySlug,
                                onClick = { selectedCategorySlug = category.slug },
                            )
                        }
                    }
                }
                UkDivider()
            }

            if (facets != null && facets.maxPriceKobo > 0) {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    Text(
                        text = "Price",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = "This range runs from ${Money.formatNaira(facets.minPriceKobo)} " +
                            "to ${Money.formatNaira(facets.maxPriceKobo)}.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
                        UkTextField(
                            value = minNaira,
                            onValueChange = { minNaira = it.filter(Char::isDigit) },
                            label = "From (₦)",
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f),
                        )
                        UkTextField(
                            value = maxNaira,
                            onValueChange = { maxNaira = it.filter(Char::isDigit) },
                            label = "To (₦)",
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                UkDivider()
            }

            if (!facets?.tags.isNullOrEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    Text(text = "Features", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        requireNotNull(facets).tags.forEach { tag ->
                            UkChip(
                                // The count is the server's. A tag with no
                                // products would be a control that empties the
                                // grid, so the number is shown rather than
                                // hidden.
                                text = "${tag.tag} (${tag.count})",
                                selected = tag.tag in selectedTags,
                                onClick = {
                                    selectedTags = if (tag.tag in selectedTags) {
                                        selectedTags - tag.tag
                                    } else {
                                        selectedTags + tag.tag
                                    }
                                },
                            )
                        }
                    }
                }
                UkDivider()
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "In stock only",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = "Hide anything we cannot ship today.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
                Switch(
                    checked = inStockOnly,
                    onCheckedChange = { inStockOnly = it },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = UkTheme.colors.onDark,
                        checkedTrackColor = UkTheme.colors.inkMuted,
                    ),
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
                UkButton(
                    text = "Clear",
                    onClick = onClear,
                    tone = UkButtonTone.Secondary,
                    modifier = Modifier.weight(1f),
                )
                UkButton(
                    text = "Show results",
                    onClick = {
                        onApply(
                            minNaira.toLongOrNull()?.times(100),
                            maxNaira.toLongOrNull()?.times(100),
                            selectedTags.toList(),
                            inStockOnly,
                            selectedCategorySlug,
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}
