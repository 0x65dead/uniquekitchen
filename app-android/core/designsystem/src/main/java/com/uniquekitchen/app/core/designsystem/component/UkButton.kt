package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/** Which role a button plays, which decides its paint and nothing else. */
enum class UkButtonTone { Primary, Secondary, Ghost, Danger, BrandYellow }

/**
 * The button.
 *
 * Three things it does that a stock `Button` does not:
 *
 *  - **Press feedback is a scale, not a layout change.** 120ms down to 0.97,
 *    the `--uk-press-scale` token. A button that changes its padding or border
 *    width on press nudges everything beside it, and on a dense product grid
 *    that reads as the page twitching under the thumb.
 *
 *  - **The touch target is 48dp even when the paint is smaller.**
 *    `defaultMinSize` grows the hit rectangle without growing the visible chip,
 *    so a compact control in a card is still reachable one-handed.
 *
 *  - **`loading` keeps the label.** Replacing "Place order" with a bare spinner
 *    loses the only context the screen had, so the spinner sits beside the
 *    text — and the control stops accepting taps while it spins, which is the
 *    actual job.
 *
 * A disabled primary keeps a button's shape and a readable label
 * (`inkSubtle` on `surfaceSunken`), because a sold-out product page should read
 * as unavailable, not as broken.
 */
@Composable
fun UkButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: UkButtonTone = UkButtonTone.Primary,
    enabled: Boolean = true,
    loading: Boolean = false,
    /**
     * Spoken instead of [text] where the label alone is not enough — "Add
     * Lagos Oak Island to cart" rather than "Add to cart". Null uses the label.
     */
    spokenLabel: String? = null,
    leading: (@Composable () -> Unit)? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val hovered by interaction.collectIsHoveredAsState()
    val motion = UkTheme.motion
    val clickable = enabled && !loading
    val scale by animateFloatAsState(
        targetValue = if (pressed && clickable) motion.pressScale else 1f,
        animationSpec = tween(UkTheme.duration(motion.press), easing = motion.easeOut),
        label = "pressScale",
    )

    val shape = RoundedCornerShape(UkTheme.radii.pill)
    val padding = PaddingValues(
        horizontal = UkTheme.space.step6,
        vertical = UkTheme.space.step3,
    )
    val base = modifier
        .scale(scale)
        .defaultMinSize(minHeight = UkTheme.space.minTouchTarget)
        .then(
            if (spokenLabel != null) {
                Modifier.semantics { contentDescription = spokenLabel }
            } else {
                Modifier
            },
        )

    val label: @Composable () -> Unit = {
        Row(
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (loading) {
                CircularProgressIndicator(
                    strokeWidth = 2.dp,
                    color = contentColourFor(tone),
                    modifier = Modifier.size(16.dp),
                )
            } else {
                leading?.invoke()
            }
            Text(text = text, style = UkTheme.type.titleSmall)
        }
    }

    when (tone) {
        UkButtonTone.Primary, UkButtonTone.Danger, UkButtonTone.BrandYellow -> Button(
            onClick = onClick,
            enabled = clickable,
            shape = shape,
            colors = ButtonDefaults.buttonColors(
                // Primary is the deep green with cream text — the paint
                // every full-width call to action in the owner's demo
                // video wears (Checkout, Place order, Show results).
                // BrandYellow is the one exception the video makes: the
                // product page's add-to-cart bar.
                containerColor = when (tone) {
                    UkButtonTone.Danger -> UkTheme.colors.danger
                    UkButtonTone.BrandYellow -> UkTheme.colors.brandYellow
                    else -> UkTheme.colors.primaryInk
                },
                contentColor = when (tone) {
                    UkButtonTone.BrandYellow -> UkTheme.colors.onBrandYellow
                    else -> UkTheme.colors.onDark
                },
                disabledContainerColor = UkTheme.colors.surfaceSunken,
                disabledContentColor = UkTheme.colors.inkSubtle,
            ),
            contentPadding = padding,
            interactionSource = interaction,
            modifier = base,
            content = { label() },
        )

        UkButtonTone.Secondary -> OutlinedButton(
            onClick = onClick,
            enabled = clickable,
            shape = shape,
            border = BorderStroke(1.dp, UkTheme.colors.lineControl),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = UkTheme.colors.ink,
                disabledContentColor = UkTheme.colors.inkSubtle,
            ),
            contentPadding = padding,
            interactionSource = interaction,
            modifier = base,
            content = { label() },
        )

        UkButtonTone.Ghost -> TextButton(
            onClick = onClick,
            enabled = clickable,
            shape = shape,
            colors = ButtonDefaults.textButtonColors(
                contentColor = UkTheme.colors.primaryInk,
                disabledContentColor = UkTheme.colors.inkSubtle,
            ),
            interactionSource = interaction,
            modifier = base,
            content = { label() },
        )
    }
}

@Composable
private fun contentColourFor(tone: UkButtonTone): Color = when (tone) {
    UkButtonTone.Primary -> UkTheme.colors.onDark
    UkButtonTone.Danger -> UkTheme.colors.onDark
    UkButtonTone.BrandYellow -> UkTheme.colors.onBrandYellow
    UkButtonTone.Secondary -> UkTheme.colors.ink
    UkButtonTone.Ghost -> UkTheme.colors.primaryInk
}

/**
 * A quiet surface with the brand's warm border radius.
 *
 * `onClick` is optional because most cards are not buttons. When one is, the
 * press scale comes with it and the ripple does not: a whole-card ripple on a
 * product grid flashes the image, and the scale already says "pressed".
 */
@Composable
fun UkCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val motion = UkTheme.motion
    val scale by animateFloatAsState(
        targetValue = if (pressed && onClick != null) motion.pressScale else 1f,
        animationSpec = tween(UkTheme.duration(motion.press), easing = motion.easeOut),
        label = "cardPress",
    )

    Box(
        modifier = modifier
            .scale(scale)
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
            .border(BorderStroke(1.dp, UkTheme.colors.lineControl), RoundedCornerShape(UkTheme.radii.md))
            .then(
                if (onClick == null) {
                    Modifier
                } else {
                    Modifier.clickable(
                        interactionSource = interaction,
                        indication = null,
                        onClick = onClick,
                    )
                },
            ),
        content = { content() },
    )
}
