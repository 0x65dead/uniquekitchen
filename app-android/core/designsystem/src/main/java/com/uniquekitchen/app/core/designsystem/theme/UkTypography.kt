package com.uniquekitchen.app.core.designsystem.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.uniquekitchen.app.core.designsystem.R

/**
 * Type, from `src/styles/tokens.css` and `src/styles/fonts.css`.
 *
 * The web scale is fluid — `clamp()` between a 360px and a 1280px viewport.
 * A phone sits at the small end of every one of those clamps, so the sizes
 * below are the **mobile ends**, which is what the design actually specifies
 * for this screen width. Taking the desktop end would make a 320dp layout
 * overflow, which is one of the defects this app exists to fix.
 *
 * `rem` → `sp` rather than `dp`, so a customer who has scaled their system
 * font gets scaled text. Every container that holds text is therefore sized by
 * its content, not by a fixed height.
 *
 * **Prices are set in Figtree, not Fraunces.** That is not an aesthetic
 * choice: `₦` (U+20A6) is in neither shipped webfont subset, so it is drawn by
 * the system face either way, and it sits far better next to Figtree's digits
 * than next to Fraunces'. `Price.module.css` made the same call for the same
 * reason.
 */
@Immutable
data class UkTypography(
    val displayLarge: TextStyle,
    val displayMedium: TextStyle,
    val displaySmall: TextStyle,
    val titleLarge: TextStyle,
    val titleMedium: TextStyle,
    val titleSmall: TextStyle,
    val bodyLarge: TextStyle,
    val body: TextStyle,
    val bodySmall: TextStyle,
    val label: TextStyle,
    val labelSmall: TextStyle,
    /** Small caps-tracked kicker. The caller uppercases; the style only tracks. */
    val eyebrow: TextStyle,
    val price: TextStyle,
    val priceLarge: TextStyle,
    /** Order numbers, references, bank details: tabular and copyable. */
    val mono: TextStyle,
)

private val Figtree = FontFamily(
    Font(R.font.figtree_regular, FontWeight.Normal),
    Font(R.font.figtree_medium, FontWeight.Medium),
    Font(R.font.figtree_semibold, FontWeight.SemiBold),
    Font(R.font.figtree_bold, FontWeight.Bold),
)

// Fraunces is no longer loaded for display type: since the Chowdeck-style
// redesign, display styles are Figtree bold (a bold rounded sans), matching
// the web's --uk-font-display. The font resources stay bundled for now.

/**
 * Trim the first and last line's extra leading.
 *
 * Without it a 1.55 line height pads the top of a heading by a quarter of a
 * line, and every card in a grid is visibly misaligned with its neighbour's
 * image. This is the Compose equivalent of the web's `line-height` on a block
 * that starts at the cap height.
 */
private val TrimEdges = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.Both,
)

val ukTypography: UkTypography = UkTypography(
    displayLarge = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Bold,
        fontSize = 36.sp,
        lineHeight = 1.12.em,
        letterSpacing = (-0.02).em,
        lineHeightStyle = TrimEdges,
    ),
    displayMedium = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Bold,
        fontSize = 30.sp,
        lineHeight = 1.12.em,
        letterSpacing = (-0.02).em,
        lineHeightStyle = TrimEdges,
    ),
    displaySmall = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 1.3.em,
        letterSpacing = (-0.02).em,
        lineHeightStyle = TrimEdges,
    ),
    titleLarge = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.SemiBold,
        fontSize = 20.sp,
        lineHeight = 1.3.em,
        lineHeightStyle = TrimEdges,
    ),
    titleMedium = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.SemiBold,
        fontSize = 17.sp,
        lineHeight = 1.3.em,
        lineHeightStyle = TrimEdges,
    ),
    titleSmall = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        lineHeight = 1.3.em,
        lineHeightStyle = TrimEdges,
    ),
    bodyLarge = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Normal,
        fontSize = 17.sp,
        lineHeight = 1.55.em,
        lineHeightStyle = TrimEdges,
    ),
    body = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 1.55.em,
        lineHeightStyle = TrimEdges,
    ),
    bodySmall = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 1.55.em,
        lineHeightStyle = TrimEdges,
    ),
    label = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Medium,
        fontSize = 13.sp,
        lineHeight = 1.3.em,
        lineHeightStyle = TrimEdges,
    ),
    labelSmall = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 1.3.em,
        lineHeightStyle = TrimEdges,
    ),
    eyebrow = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.SemiBold,
        fontSize = 11.sp,
        lineHeight = 1.3.em,
        letterSpacing = 0.09.em,
        lineHeightStyle = TrimEdges,
    ),
    price = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.SemiBold,
        fontSize = 17.sp,
        lineHeight = 1.3.em,
        letterSpacing = (-0.01).em,
        lineHeightStyle = TrimEdges,
    ),
    priceLarge = TextStyle(
        fontFamily = Figtree,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 1.3.em,
        letterSpacing = (-0.02).em,
        lineHeightStyle = TrimEdges,
    ),
    mono = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 15.sp,
        lineHeight = 1.3.em,
        letterSpacing = 0.02.em,
        lineHeightStyle = TrimEdges,
    ),
)

internal val LocalUkTypography = staticCompositionLocalOf { ukTypography }
