package com.uniquekitchen.app.feature.shop

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkEmptyState
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The search screen.
 *
 * Its own destination rather than a field in the top bar, for one reason: the
 * keyboard. A field on the home screen opens the keyboard over the content and
 * then navigates away from under it, which on Android means the keyboard
 * flickers and the back button does something different from what the customer
 * expects. A dedicated screen makes back mean "close search".
 *
 * Suggestions come from `GET /search/suggestions`, which returns real terms
 * other customers have searched. Nothing is invented, and under two characters
 * nothing is requested.
 */
@Composable
fun SearchScreen(
    onBack: () -> Unit,
    onSubmit: (term: String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ShopViewModel = hiltViewModel(),
) {
    val search by viewModel.search.collectAsStateWithLifecycle()
    val focus = remember { FocusRequester() }

    // The keyboard opens with the screen: arriving at a search screen and
    // having to tap the field is a wasted step.
    LaunchedEffect(Unit) { focus.requestFocus() }

    Scaffold(
        topBar = { UkTopBar(title = "Search", onBack = onBack) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            UkTextField(
                value = search.term,
                onValueChange = viewModel::onSearchTermChanged,
                label = "What are you looking for?",
                placeholder = "Oak island, brass tap, wall cabinet",
                imeAction = ImeAction.Search,
                modifier = Modifier
                    .padding(top = UkTheme.space.step3)
                    .focusRequester(focus),
            )

            when {
                search.suggestions.isNotEmpty() -> LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(items = search.suggestions, key = { it }) { suggestion ->
                        SuggestionRow(
                            text = suggestion,
                            onClick = {
                                viewModel.submitSearch(suggestion)
                                onSubmit(suggestion)
                            },
                        )
                        UkDivider()
                    }
                }

                // Only once the term is long enough to have been asked about,
                // and only once the request has come back. Otherwise the screen
                // says "nothing found" about a word half typed.
                search.term.trim().length >= 2 && !search.loading -> UkEmptyState(
                    title = "No suggestions",
                    body = "Press search to look for \"${search.term.trim()}\" anyway.",
                    actionLabel = "Search",
                    onAction = {
                        viewModel.submitSearch(search.term)
                        onSubmit(search.term.trim())
                    },
                )

                else -> Text(
                    text = "Type at least two letters to see suggestions.",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
        }
    }
}

@Composable
private fun SuggestionRow(text: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(UkTheme.space.minTouchTarget)
            .clickable(onClick = onClick)
            .padding(horizontal = UkTheme.space.step1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Icon(
            imageVector = Icons.Rounded.Search,
            contentDescription = null,
            tint = UkTheme.colors.inkSubtle,
        )
        Text(text = text, style = UkTheme.type.body, color = UkTheme.colors.ink)
    }
}
