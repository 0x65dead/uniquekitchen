package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.StarHalf
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import kotlin.math.roundToInt

/**
 * A star rating, or nothing at all.
 *
 * **A product with no reviews renders nothing**, not five empty stars and not
 * "0.0". Five hollow stars read as a bad rating rather than as an absent one,
 * and this catalogue has one review across six products, so the no-reviews case
 * is the common case here rather than the edge.
 *
 * The whole row is one semantics node: five separate star nodes make a
 * screen-reader user count them.
 */
@Composable
fun UkRating(
    average: Double,
    count: Int,
    modifier: Modifier = Modifier,
    showCount: Boolean = true,
) {
    if (count <= 0 || average <= 0.0) return

    // Halves, because a 4.3 drawn as 4 whole stars overstates and as 4.5
    // understates by less than the eye can tell.
    val halves = (average * 2).roundToInt().coerceIn(0, 10)
    val spoken = buildString {
        append("Rated ")
        append(String.format(java.util.Locale.UK, "%.1f", average))
        append(" out of 5")
        append(if (count == 1) ", 1 review" else ", $count reviews")
    }

    Row(
        modifier = modifier.clearAndSetSemantics { contentDescription = spoken },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        for (position in 1..5) {
            val filledHalves = halves - (position - 1) * 2
            Icon(
                imageVector = when {
                    filledHalves >= 2 -> Icons.Rounded.Star
                    filledHalves == 1 -> Icons.Rounded.StarHalf
                    else -> Icons.Rounded.StarBorder
                },
                contentDescription = null,
                tint = UkTheme.colors.brass,
                modifier = Modifier.size(14.dp),
            )
        }
        if (showCount) {
            Text(
                text = if (count == 1) " 1 review" else " $count reviews",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
        }
    }
}
