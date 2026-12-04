package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * A selectable chip, for category rows and filter sheets.
 *
 * Selected is a neutral dark surface with a checkmark rather than a tint, because a tinted "selected"
 * at this size is indistinguishable from "hovered" on a touch screen — and
 * there is no hover on a touch screen, so the only two states have to be
 * unmistakable. The 40dp minimum keeps a dense chip row thumb-reachable while
 * the paint stays compact; horizontal padding does the rest.
 */
@Composable
fun UkChip(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        enabled = enabled,
        label = {
            Text(
                text = if (selected) "✓ $text" else text,
                style = if (selected) UkTheme.type.titleSmall else UkTheme.type.label,
            )
        },
        shape = RoundedCornerShape(UkTheme.radii.pill),
        border = BorderStroke(
            width = 1.dp,
            color = if (selected) UkTheme.colors.primaryInk else UkTheme.colors.line,
        ),
        colors = FilterChipDefaults.filterChipColors(
            containerColor = UkTheme.colors.surface,
            labelColor = UkTheme.colors.ink,
            // Selected is the deep green with cream text — the paint the
            // owner's demo video gives a chosen option chip.
            selectedContainerColor = UkTheme.colors.primaryInk,
            selectedLabelColor = UkTheme.colors.onDark,
            disabledContainerColor = UkTheme.colors.surfaceSunken,
            disabledLabelColor = UkTheme.colors.inkSubtle,
        ),
        modifier = modifier.defaultMinSize(minHeight = 40.dp),
    )
}
