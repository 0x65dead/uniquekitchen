package com.uniquekitchen.app.core.designsystem.theme

import android.provider.Settings
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle

/**
 * Whether the system wants motion reduced.
 *
 * Android has no `prefers-reduced-motion`; what it has is
 * `Settings.Global.ANIMATOR_DURATION_SCALE`, which a customer sets to 0 in
 * Developer options or — the case that actually matters — which accessibility
 * services and battery savers set on their behalf. A scale of 0 means "no
 * animation", and the honest reading of that is to skip the animation, not to
 * run it faster.
 *
 * Read once per composition rather than observed: the setting changes about as
 * often as a device is reconfigured, and a listener on a global setting is a
 * leak waiting to happen in every screen that forgets to remove it.
 */
val LocalUkMotionScale: ProvidableCompositionLocal<Float> = compositionLocalOf { 1f }

/** True when the system has asked for no animation at all. */
val LocalUkReducedMotion: ProvidableCompositionLocal<Boolean> = staticCompositionLocalOf { false }

/** Persisted appearance preference exposed to screens without depending on the app module. */
data class ThemePreferenceState(
    val darkTheme: Boolean,
    val isExplicit: Boolean,
    val toggle: () -> Unit,
    val followSystem: () -> Unit,
    /**
     * The stored preference itself: "light", "dark", or null for System.
     *
     * The Appearance screen needs the value, not just its effect — with only
     * [darkTheme] and [isExplicit] it could not tell "System, currently dark"
     * from "Dark, chosen", and its radio cards would lie about which one is
     * selected. Defaults keep older constructions (previews, tests) compiling.
     */
    val mode: String? = null,
    /**
     * Write the preference: "light", "dark", or null to follow the system.
     *
     * UkThemedRoot supplies the real writer. This default exists only so
     * previews and tests that construct the state by hand still behave: it
     * expresses an explicit choice through [toggle] (twice, when the system
     * already shows the wanted theme, because one toggle from System lands
     * on the opposite explicit value first).
     */
    val setMode: (String?) -> Unit = { value ->
        when {
            value == null -> followSystem()
            (value == "dark") != darkTheme -> toggle()
            !isExplicit -> {
                toggle()
                toggle()
            }
            else -> Unit
        }
    },
)

val LocalUkThemePreference = staticCompositionLocalOf<ThemePreferenceState> {
    error("Theme preference is only available inside UkThemedRoot")
}

/**
 * The theme.
 *
 * `UkTheme.colors` carries the brand tokens; `MaterialTheme` is populated from
 * them underneath so that stock Material 3 components — a `ModalBottomSheet`, a
 * `Snackbar`, a `TextField` — inherit the palette instead of arriving in
 * Material purple. App code should read `UkTheme.*`, because the M3
 * `ColorScheme` cannot express the decorative-versus-text distinction that
 * `UkColors` documents.
 *
 * Dynamic colour is deliberately **not** supported. A customer's wallpaper is
 * not Unique Kitchen's brand, and a storefront whose green becomes somebody's
 * lilac has lost the one thing the design system is for.
 */
@Composable
fun UkTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) ukDarkColors else ukLightColors
    val context = LocalContext.current

    val animatorScale = remember(context) {
        runCatching {
            Settings.Global.getFloat(
                context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,
                1f,
            )
        }.getOrDefault(1f)
    }

    CompositionLocalProvider(
        LocalUkColors provides colors,
        LocalUkTypography provides ukTypography,
        LocalUkSpacing provides UkSpacing(),
        LocalUkRadii provides UkRadii(),
        LocalUkMotion provides UkMotion(),
        LocalUkMotionScale provides animatorScale,
        LocalUkReducedMotion provides (animatorScale == 0f),
    ) {
        MaterialTheme(
            colorScheme = colors.toMaterialScheme(darkTheme),
            typography = materialTypography(ukTypography),
            content = content,
        )
    }
}

/**
 * Accessors, so a call site reads `UkTheme.colors.dark surface` rather than digging
 * a CompositionLocal out of scope.
 */
object UkTheme {
    val colors: UkColors
        @Composable @ReadOnlyComposable get() = LocalUkColors.current

    val type: UkTypography
        @Composable @ReadOnlyComposable get() = LocalUkTypography.current

    val space: UkSpacing
        @Composable @ReadOnlyComposable get() = LocalUkSpacing.current

    val radii: UkRadii
        @Composable @ReadOnlyComposable get() = LocalUkRadii.current

    val motion: UkMotion
        @Composable @ReadOnlyComposable get() = LocalUkMotion.current

    /** Duration in ms, scaled by the system animator setting. 0 means "no animation". */
    @Composable
    @ReadOnlyComposable
    fun duration(ms: Int): Int = (ms * LocalUkMotionScale.current).toInt()
}

/**
 * The Material mapping.
 *
 * `primary` is dark surface and `onPrimary` comes from the pinned `onDark` set, not
 * from `chalk` — dark surface is a surface that stays dark in both themes, which is
 * the whole reason that set exists.
 *
 * `secondary` is brass, and `onSecondary` is `onBrass`: brass is a *light*
 * ground in both themes, so its foreground is the dark one. Getting this pair
 * backwards is the single easiest way to ship unreadable text here.
 */
private fun UkColors.toMaterialScheme(dark: Boolean) = if (dark) {
    darkColorScheme(
        primary = primary,
        onPrimary = onPrimary,
        primaryContainer = primarySoft,
        onPrimaryContainer = onPrimary,
        secondary = brass,
        onSecondary = onBrass,
        secondaryContainer = brassSoft,
        onSecondaryContainer = brassInk,
        tertiary = clayInk,
        onTertiary = onDark,
        background = chalk,
        onBackground = ink,
        surface = surface,
        onSurface = ink,
        surfaceVariant = surfaceSunken,
        onSurfaceVariant = inkMuted,
        surfaceContainerHigh = surfaceRaised,
        outline = lineControl,
        outlineVariant = line,
        error = danger,
        onError = onDark,
        errorContainer = dangerSoft,
        onErrorContainer = danger,
        scrim = onPrimary,
    )
} else {
    lightColorScheme(
        primary = primary,
        onPrimary = onPrimary,
        primaryContainer = primarySoft,
        onPrimaryContainer = primaryInk,
        secondary = brass,
        onSecondary = onBrass,
        secondaryContainer = brassSoft,
        onSecondaryContainer = brassInk,
        tertiary = clay,
        onTertiary = onDark,
        background = chalk,
        onBackground = ink,
        surface = surface,
        onSurface = ink,
        surfaceVariant = surfaceSunken,
        onSurfaceVariant = inkMuted,
        surfaceContainerHigh = surfaceRaised,
        outline = lineControl,
        outlineVariant = line,
        error = danger,
        onError = onDark,
        errorContainer = dangerSoft,
        onErrorContainer = danger,
        scrim = onPrimary,
    )
}

/** Enough of the M3 scale that a stock component picks up the brand faces. */
private fun materialTypography(type: UkTypography) = androidx.compose.material3.Typography(
    displayLarge = type.displayLarge,
    displayMedium = type.displayMedium,
    displaySmall = type.displaySmall,
    headlineMedium = type.displaySmall,
    headlineSmall = type.titleLarge,
    titleLarge = type.titleLarge,
    titleMedium = type.titleMedium,
    titleSmall = type.titleSmall,
    bodyLarge = type.bodyLarge,
    bodyMedium = type.body,
    bodySmall = type.bodySmall,
    labelLarge = type.label,
    labelMedium = type.label,
    labelSmall = type.labelSmall,
)

/** Body text with the theme's ink already applied, for the common case. */
@Composable
fun UkText(
    text: String,
    style: TextStyle = UkTheme.type.body,
    color: androidx.compose.ui.graphics.Color = UkTheme.colors.ink,
    maxLines: Int = Int.MAX_VALUE,
    overflow: androidx.compose.ui.text.style.TextOverflow =
        androidx.compose.ui.text.style.TextOverflow.Clip,
    modifier: androidx.compose.ui.Modifier = androidx.compose.ui.Modifier,
) {
    Text(
        text = text,
        style = style,
        color = color,
        maxLines = maxLines,
        overflow = overflow,
        modifier = modifier,
    )
}
