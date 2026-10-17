package com.uniquekitchen.app.core.designsystem.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * The palette, transcribed from `src/styles/tokens.css`.
 *
 * That file is the design source of truth — the rules of engagement say so —
 * and it carries measured WCAG figures this file must not quietly diverge
 * from. `UkContrastTest` asserts the pairs below against those figures, so a
 * token edited here without re-measuring fails the build rather than shipping.
 *
 * Three things about this palette are easy to get wrong, and the token names
 * are chosen to make each one visible at the call site:
 *
 *  - **[brass] is decorative only.** It measures ~3.1:1 on chalk, which passes
 *    for a rule or a mark and fails for text. Text takes [brassInk], which is
 *    the same hue darkened until it passes AA. The same split exists for
 *    [clay]/[clayInk] and [forest]/[forestInk].
 *
 *  - **The `onDark` trio does not change between themes, and that is the
 *    point.** Most tokens flip: [chalk] is the page ground, so in dark mode it
 *    becomes near-black — correct for a background, wrong for anything painted
 *    on a surface that stays dark in *both* themes. The forest header is such a
 *    surface. Writing `color = chalk` on it reads as 12.9:1 in light mode and
 *    2.9:1 in dark: legible while you are testing, unreadable for half your
 *    customers. So any ground that is dark in both themes takes its foreground
 *    from [onDark], [onDarkMuted] or [onDarkAccent], never from [chalk].
 *
 *  - **[inkSubtle] was tuned against the darkest ground it lands on**
 *    ([surfaceSunken]), not against white. Tuning it to [surface] alone left it
 *    at 4.07:1 on sunken, which is a fail.
 *
 * Material 3's own `ColorScheme` is derived from these in `UkTheme` so that
 * stock M3 components inherit the brand, but app code should read `UkTheme.colors`
 * — the M3 scheme cannot express the distinctions above.
 */
@Immutable
data class UkColors(
    // Brand
    val primary: Color,
    val primaryHover: Color,
    val primaryInk: Color,
    val onPrimary: Color,
    val primaryHover: Color,
    val primarySoft: Color,
    val forest: Color,
    val forestInk: Color,
    val forest600: Color,
    val forest700: Color,
    val forest800: Color,
    val forestSpatial: Color,
    val forestSoft: Color,
    val brass: Color,
    val brassInk: Color,
    val brassSoft: Color,
    val clay: Color,
    val clayInk: Color,
    val claySoft: Color,
    // Neutrals
    val chalk: Color,
    val surface: Color,
    val surfaceSunken: Color,
    val surfaceRaised: Color,
    val ink: Color,
    val inkStrong: Color,
    val inkMuted: Color,
    val inkSubtle: Color,
    val inkInverse: Color,
    // Foregrounds for grounds that are dark in BOTH themes. Never redefined.
    val onDark: Color,
    val onDarkMuted: Color,
    val onDarkAccent: Color,
    val onBrass: Color,
    val claySolid: Color,
    // Lines
    val line: Color,
    val lineStrong: Color,
    val lineControl: Color,
    // Status
    val success: Color,
    val successSoft: Color,
    val warning: Color,
    val warningSoft: Color,
    val danger: Color,
    val dangerSoft: Color,
    val info: Color,
    val infoSoft: Color,
    val isDark: Boolean,
)

/** Pinned across both themes — see the note on the `onDark` trio above. */
private val OnDark = Color(0xFFFAF7F2)
private val OnDarkMuted = Color(0xFFE6DFD3)
private val OnDarkAccent = Color(0xFFF0D9B4)
private val OnBrass = Color(0xFF171310)
private val ClaySolid = Color(0xFFB8492B)

val ukLightColors: UkColors = UkColors(
    primary = Color(0xFFFB9600),
    primaryHover = Color(0xFFE68700),
    primaryInk = Color(0xFF7A4300),
    onPrimary = Color(0xFF171310),
    primarySoft = Color(0xFFFFF0D9),
    forest = Color(0xFF16362C),
    forestInk = Color(0xFF16362C),
    forest600 = Color(0xFF1D4538),
    forest700 = Color(0xFF112B23),
    forest800 = Color(0xFF0C1F19),
    forestSpatial = Color(0xFF132E22),
    forestSoft = Color(0xFFE0EBE5),
    brass = Color(0xFFB08240),
    brassInk = Color(0xFF855F26),
    brassSoft = Color(0xFFE8D5B4),
    clay = Color(0xFFB8492B),
    clayInk = Color(0xFF9C3C22),
    claySoft = Color(0xFFF6E2DB),
    chalk = Color(0xFFFAF7F2),
    surface = Color(0xFFFFFFFF),
    surfaceSunken = Color(0xFFF2EDE5),
    surfaceRaised = Color(0xFFFFFFFF),
    ink = Color(0xFF171310),
    inkStrong = Color(0xFF0C0A08),
    inkMuted = Color(0xFF6B615A),
    inkSubtle = Color(0xFF746962),
    inkInverse = Color(0xFFFAF7F2),
    onDark = OnDark,
    onDarkMuted = OnDarkMuted,
    onDarkAccent = OnDarkAccent,
    onBrass = OnBrass,
    claySolid = ClaySolid,
    line = Color(0xFFE5DDD1),
    lineStrong = Color(0xFFD3C8B8),
    lineControl = Color(0xFFA38C6B),
    success = Color(0xFF1F6B43),
    successSoft = Color(0xFFE0F0E6),
    warning = Color(0xFF8A5E0D),
    warningSoft = Color(0xFFFBEED3),
    danger = Color(0xFFA92F26),
    dangerSoft = Color(0xFFF8E3E1),
    info = Color(0xFF1D4F7A),
    infoSoft = Color(0xFFE0EDF7),
    isDark = false,
)

/**
 * Dark mode keeps the brand warm: surfaces are dark espresso rather than
 * neutral black, and brass lifts to carry the accent forest green cannot hold
 * against a dark ground.
 */
val ukDarkColors: UkColors = UkColors(
    primary = Color(0xFFFB9600),
    primaryHover = Color(0xFFFFAB2E),
    primaryInk = Color(0xFFFFB84D),
    onPrimary = Color(0xFF171310),
    primarySoft = Color(0xFF3D2A13),
    forest = Color(0xFF2C6A56),
    forestInk = Color(0xFF3E9579),
    forest600 = Color(0xFF358067),
    forest700 = Color(0xFF235849),
    forest800 = Color(0xFF1A4237),
    forestSpatial = Color(0xFF132E22),
    forestSoft = Color(0xFF203B32),
    brass = Color(0xFFD6A765),
    brassInk = Color(0xFFE2BB86),
    brassSoft = Color(0xFF3D3020),
    clay = Color(0xFFD76A4A),
    clayInk = Color(0xFFE08869),
    claySoft = Color(0xFF3A211A),
    chalk = Color(0xFF15120F),
    surface = Color(0xFF1D1916),
    surfaceSunken = Color(0xFF110E0C),
    surfaceRaised = Color(0xFF262019),
    ink = Color(0xFFF2EBE1),
    inkStrong = Color(0xFFFDF9F3),
    inkMuted = Color(0xFFA89C90),
    inkSubtle = Color(0xFF8F8377),
    inkInverse = Color(0xFF15120F),
    onDark = OnDark,
    onDarkMuted = OnDarkMuted,
    onDarkAccent = OnDarkAccent,
    onBrass = OnBrass,
    claySolid = ClaySolid,
    line = Color(0xFF302921),
    lineStrong = Color(0xFF453A2E),
    lineControl = Color(0xFF7A6751),
    success = Color(0xFF4FBB85),
    successSoft = Color(0xFF18301F),
    warning = Color(0xFFD9A53F),
    warningSoft = Color(0xFF33280F),
    danger = Color(0xFFE07168),
    dangerSoft = Color(0xFF361C1A),
    info = Color(0xFF6AA9D8),
    infoSoft = Color(0xFF16252F),
    isDark = true,
)

internal val LocalUkColors = staticCompositionLocalOf { ukLightColors }
