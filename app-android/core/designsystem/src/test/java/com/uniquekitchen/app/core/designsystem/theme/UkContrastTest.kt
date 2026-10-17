package com.uniquekitchen.app.core.designsystem.theme

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The palette's contrast claims, asserted.
 *
 * `src/styles/tokens.css` carries measured WCAG figures in a comment. A comment
 * cannot fail, so the figures that matter are re-derived here from the colour
 * values themselves. If somebody adjusts a token for aesthetic reasons and
 * takes body text below 4.5:1, this test says so before a customer does.
 *
 * Two of these pairs exist to catch a specific, easy mistake:
 *
 *  - `brass` as **text** on chalk is a fail (~3.1:1) and is asserted to be one,
 *    so the decorative-only note cannot quietly stop being true.
 *  - `chalk` on `forest` is fine in light mode and a fail in dark, which is
 *    exactly why the pinned `onDark` set exists. Both directions are asserted.
 */
class UkContrastTest {

    /**
     * WCAG 2.x relative luminance and contrast ratio.
     *
     * Written out rather than taken from a library: it is eight lines, and a
     * contrast assertion that depends on a transitive dependency's rounding is
     * not an assertion about this palette.
     */
    private fun luminance(color: Color): Double {
        fun channel(value: Float): Double {
            val c = value.toDouble()
            return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(color.red) +
            0.7152 * channel(color.green) +
            0.0722 * channel(color.blue)
    }

    private fun ratio(foreground: Color, background: Color): Double {
        val a = luminance(foreground)
        val b = luminance(background)
        val lighter = maxOf(a, b)
        val darker = minOf(a, b)
        return (lighter + 0.05) / (darker + 0.05)
    }

    private fun assertAA(name: String, foreground: Color, background: Color, minimum: Double = 4.5) {
        val measured = ratio(foreground, background)
        assertTrue(
            "$name measured %.2f:1, needs %.1f:1".format(measured, minimum),
            measured >= minimum,
        )
    }


    @Test
    fun `orange primary and foreground are accessible in both themes`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label onPrimary on primary", colors.onPrimary, colors.primary)
            assertAA("$label primaryInk on chalk", colors.primaryInk, colors.chalk)
            assertAA("$label primaryInk on surface", colors.primaryInk, colors.surface)
        }
        assertTrue("primary token must stay at #FB9600", ukLightColors.primary == Color(0xFFFB9600))
        assertTrue("primary token must stay at #FB9600 in dark theme", ukDarkColors.primary == Color(0xFFFB9600))
    }

    @Test
    fun `body text passes AA in both themes`() {
        assertAA("light ink on chalk", ukLightColors.ink, ukLightColors.chalk)
        assertAA("light ink on surface", ukLightColors.ink, ukLightColors.surface)
        assertAA("dark ink on chalk", ukDarkColors.ink, ukDarkColors.chalk)
        assertAA("dark ink on surface", ukDarkColors.ink, ukDarkColors.surface)
    }

    @Test
    fun `secondary and tertiary text pass AA on every ground they land on`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label inkMuted on chalk", colors.inkMuted, colors.chalk)
            assertAA("$label inkMuted on surface", colors.inkMuted, colors.surface)
            // inkSubtle is tuned against the DARKEST ground it appears on.
            assertAA("$label inkSubtle on surfaceSunken", colors.inkSubtle, colors.surfaceSunken)
            assertAA("$label inkSubtle on surface", colors.inkSubtle, colors.surface)
        }
    }

    @Test
    fun `accent text uses the ink variant, which passes AA`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label brassInk on chalk", colors.brassInk, colors.chalk)
            assertAA("$label brassInk on surface", colors.brassInk, colors.surface)
            assertAA("$label clayInk on surface", colors.clayInk, colors.surface)
            assertAA("$label forestInk on chalk", colors.forestInk, colors.chalk)
        }
    }

    @Test
    fun `brass itself is decorative only, and still fails as text`() {
        val measured = ratio(ukLightColors.brass, ukLightColors.chalk)
        assertTrue(
            "brass on chalk measured %.2f:1 — if this now passes AA, the ".format(measured) +
                "decorative-only note in UkColors and tokens.css is out of date",
            measured < 4.5,
        )
        // It must still clear 3:1, because it is used for rules and control
        // boundaries, which 1.4.11 holds to that bar.
        assertTrue("brass on chalk is too faint even for a rule", measured >= 3.0)
    }

    @Test
    fun `control boundaries clear the three to one non-text minimum`() {
        assertAA("light lineControl on surface", ukLightColors.lineControl, ukLightColors.surface, 3.0)
        assertAA("dark lineControl on surface", ukDarkColors.lineControl, ukDarkColors.surface, 3.0)
    }

    @Test
    fun `the pinned onDark set is what works on forest in both themes`() {
        assertAA("onDark on light forest", ukLightColors.onDark, ukLightColors.forest)
        assertAA("onDark on dark forest", ukDarkColors.onDark, ukDarkColors.forest)
        assertAA("onDarkMuted on dark forest", ukDarkColors.onDarkMuted, ukDarkColors.forest)
        assertAA("onDarkAccent on dark forest", ukDarkColors.onDarkAccent, ukDarkColors.forest)
        assertAA("onBrass on brass (light)", ukLightColors.onBrass, ukLightColors.brass)
        assertAA("onBrass on brass (dark)", ukDarkColors.onBrass, ukDarkColors.brass)
    }

    @Test
    fun `chalk on forest is the trap the onDark set exists to avoid`() {
        // Fine in light mode...
        assertAA("chalk on light forest", ukLightColors.chalk, ukLightColors.forest)
        // ...and a fail in dark, where forest lightens and chalk goes near-black.
        val dark = ratio(ukDarkColors.chalk, ukDarkColors.forest)
        assertTrue(
            "chalk on dark forest measured %.2f:1. If this passes, the ".format(dark) +
                "reason for the pinned onDark tokens has changed and UkColors should say so",
            dark < 4.5,
        )
    }

    @Test
    fun `status colours are readable on their own soft grounds`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label success on successSoft", colors.success, colors.successSoft)
            assertAA("$label warning on warningSoft", colors.warning, colors.warningSoft)
            assertAA("$label danger on dangerSoft", colors.danger, colors.dangerSoft)
            assertAA("$label info on infoSoft", colors.info, colors.infoSoft)
        }
    }
}
