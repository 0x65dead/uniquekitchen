package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.LocalUkReducedMotion
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * A placeholder block.
 *
 * The brief's requirement is a skeleton with *reserved space* and no layout
 * shift when the content lands, which is why every skeleton in this file takes
 * the real component's dimensions rather than a generic grey box: a card
 * skeleton is an image at the card's aspect ratio, two text lines at the card's
 * line height, and a price line at the price's. If the skeleton and the content
 * disagree about size, the list jumps — the "content just pops in" defect, with
 * extra steps.
 *
 * The pulse honours the system animator scale: with animations off the block is
 * a flat tint rather than a faster flash. And every skeleton is invisible to
 * TalkBack — `clearAndSetSemantics {}` with nothing in it — because announcing
 * "image, text, text" for furniture that has not arrived is worse than silence.
 */
@Composable
fun UkSkeleton(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(UkTheme.radii.sm),
) {
    val reduced = LocalUkReducedMotion.current
    val alpha = if (reduced) {
        0.6f
    } else {
        val transition = rememberInfiniteTransition(label = "skeleton")
        val animated by transition.animateFloat(
            initialValue = 0.45f,
            targetValue = 0.85f,
            animationSpec = infiniteRepeatable(
                animation = tween(900, easing = UkTheme.motion.easeInOut),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "skeletonAlpha",
        )
        animated
    }

    Box(
        modifier = modifier
            .clearAndSetSemantics {}
            .alpha(alpha)
            .background(UkTheme.colors.surfaceSunken, shape),
    )
}

/** `Box` without importing the layout package into every call site. */
@Composable
private fun Box(modifier: Modifier) {
    androidx.compose.foundation.layout.Box(modifier = modifier) {}
}

/** One line of placeholder text, at a real line's height. */
@Composable
fun UkSkeletonLine(
    modifier: Modifier = Modifier,
    height: Dp = 14.dp,
    widthFraction: Float = 1f,
) {
    UkSkeleton(
        modifier = modifier
            .fillMaxWidth(widthFraction)
            .height(height),
        shape = RoundedCornerShape(UkTheme.radii.sm),
    )
}

/**
 * A product card's skeleton, at the card's own proportions.
 *
 * 1:1 for the image because that is the ratio every product image is requested
 * and displayed at — a consistent ratio across the grid is what stops a mixed
 * catalogue from looking like a ransom note, and it is what lets this skeleton
 * reserve exactly the right height.
 */
@Composable
fun UkProductCardSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md)),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        UkSkeleton(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f),
            shape = RoundedCornerShape(
                topStart = UkTheme.radii.md,
                topEnd = UkTheme.radii.md,
                bottomStart = 0.dp,
                bottomEnd = 0.dp,
            ),
        )
        Column(
            modifier = Modifier.padding(
                start = UkTheme.space.step3,
                end = UkTheme.space.step3,
                bottom = UkTheme.space.step3,
            ),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            // Two lines, because the title clamps at two and a one-line
            // skeleton would make every two-line title shift the price down.
            UkSkeletonLine(height = 13.dp)
            UkSkeletonLine(height = 13.dp, widthFraction = 0.7f)
            UkSkeletonLine(height = 17.dp, widthFraction = 0.45f)
        }
    }
}

/** A horizontal rail of card skeletons, matching the real rail's spacing. */
@Composable
fun UkRailSkeleton(
    modifier: Modifier = Modifier,
    cardWidth: Dp = 156.dp,
    count: Int = 3,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        repeat(count) {
            UkProductCardSkeleton(modifier = Modifier.width(cardWidth))
        }
    }
}
