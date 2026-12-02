package com.uniquekitchen.app.core.designsystem.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Space, on the 4dp step from `tokens.css`, named by step and never by pixel.
 *
 * `gutter` and `sectionY` are the mobile ends of the web's `clamp()`s, for the
 * same reason the type scale is: a phone sits at the small end of both.
 */
@Immutable
data class UkSpacing(
    val step1: Dp = 4.dp,
    val step2: Dp = 8.dp,
    val step3: Dp = 12.dp,
    val step4: Dp = 16.dp,
    val step5: Dp = 20.dp,
    val step6: Dp = 24.dp,
    val step8: Dp = 32.dp,
    val step10: Dp = 40.dp,
    val step12: Dp = 48.dp,
    val step16: Dp = 64.dp,
    /** The screen's side margin. 16dp holds at 320dp width without clipping. */
    val gutter: Dp = 16.dp,
    /** Vertical rhythm between sections. */
    val sectionY: Dp = 40.dp,
    /**
     * The floor for anything tappable.
     *
     * 48dp, not 44: Android's own guidance is 48dp, and the brief's 44dp is the
     * iOS figure. Taking the larger of the two satisfies both. A visually
     * smaller control keeps its paint and grows its touch target.
     */
    val minTouchTarget: Dp = 48.dp,
)

@Immutable
data class UkRadii(
    val sm: Dp = 4.dp,
    val md: Dp = 16.dp,
    val lg: Dp = 24.dp,
    val xl: Dp = 32.dp,
    val pill: Dp = 999.dp,
)

/**
 * Motion, from the `--uk-ease-*` and `--uk-duration-*` tokens.
 *
 * The durations are short on purpose — the token file's note is that anything
 * over 300ms on a phone reads as lag — and the brief's ranges agree: press
 * feedback 100–160ms, toasts 160–220ms, sheets 180–240ms.
 *
 * Two curves exist beyond the obvious pair because a panel travelling most of
 * the screen height needs different physics from a control changing state in
 * place:
 *
 *  - [emphasised] decelerates hard: fast for the first two thirds, then
 *    settles. It is how a thrown thing stops, and it is what sheets use.
 *  - [spring] overshoots a few percent and comes back. Reserved for things
 *    that should feel picked up, and **never used on anything carrying text**,
 *    where the overshoot reads as a wobble.
 *
 * Every duration here is multiplied by the system's animator duration scale
 * before use — see `rememberMotionScale` — so a customer who has turned
 * animations off gets no animation rather than a faster one.
 */
@Immutable
data class UkMotion(
    val fast: Int = 120,
    val base: Int = 200,
    val slow: Int = 320,
    val sheet: Int = 240,
    val toast: Int = 200,
    val press: Int = 120,
    val easeOut: Easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f),
    val easeInOut: Easing = CubicBezierEasing(0.65f, 0f, 0.35f, 1f),
    val emphasised: Easing = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f),
    val spring: Easing = CubicBezierEasing(0.34f, 1.56f, 0.64f, 1f),
    /** How far a tappable surface sinks under a thumb. Feedback, not animation. */
    val pressScale: Float = 0.97f,
)

internal val LocalUkSpacing = staticCompositionLocalOf { UkSpacing() }
internal val LocalUkRadii = staticCompositionLocalOf { UkRadii() }
internal val LocalUkMotion = staticCompositionLocalOf { UkMotion() }
