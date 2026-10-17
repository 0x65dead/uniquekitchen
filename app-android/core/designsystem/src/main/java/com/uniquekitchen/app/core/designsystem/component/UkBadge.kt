package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * What a badge is allowed to say.
 *
 * There is no `Hype` tone, and that is a product decision rather than an
 * omission. The badges this app renders are facts: a real discount, a real
 * stock position, a real payment state, an admin's own "new in" flag. There is
 * no tone for "trending", "almost gone" or "x people viewing", because the
 * server cannot substantiate any of them and the app will not invent them.
 */
enum class UkBadgeTone { Neutral, Accent, Positive, Warning, Negative, Info }

/**
 * A small, quiet label.
 *
 * Every tone pairs a `*Soft` ground with its matching `*Ink`-grade foreground,
 * which is where the token file's contrast measurements live. In particular
 * [UkBadgeTone.Accent] uses `brassInk` on `brassSoft` — never `brass` on
 * `brassSoft`, which is the 3.1:1 pairing the tokens mark decorative-only.
 */
@Composable
fun UkBadge(
    text: String,
    modifier: Modifier = Modifier,
    tone: UkBadgeTone = UkBadgeTone.Neutral,
) {
    val colors = UkTheme.colors
    val (ground: Color, foreground: Color) = when (tone) {
        UkBadgeTone.Neutral -> colors.surfaceSunken to colors.inkMuted
        UkBadgeTone.Accent -> colors.brassSoft to colors.brassInk
        UkBadgeTone.Positive -> colors.surfaceSunken to colors.inkMuted
        UkBadgeTone.Warning -> colors.warningSoft to colors.warning
        UkBadgeTone.Negative -> colors.dangerSoft to colors.danger
        UkBadgeTone.Info -> colors.infoSoft to colors.info
    }

    Text(
        text = if (tone == UkBadgeTone.Positive) "✓ $text" else text,
        style = UkTheme.type.labelSmall,
        color = foreground,
        modifier = modifier
            .background(ground, RoundedCornerShape(UkTheme.radii.sm))
            .padding(horizontal = UkTheme.space.step2, vertical = UkTheme.space.step1),
    )
}
