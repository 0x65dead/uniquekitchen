package com.uniquekitchen.app.core.designsystem.theme

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contrast assertions for the shipped neutral and orange design tokens. */
class UkContrastTest {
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
        return (maxOf(a, b) + 0.05) / (minOf(a, b) + 0.05)
    }

    private fun assertAA(name: String, foreground: Color, background: Color, minimum: Double = 4.5) {
        val measured = ratio(foreground, background)
        assertTrue("$name measured %.2f:1, needs %.1f:1".format(measured, minimum), measured >= minimum)
    }

    @Test
    fun `orange primary foreground hover active and disabled states are accessible in both themes`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label foreground on primary", colors.onPrimary, colors.primary)
            assertAA("$label foreground on primary hover", colors.onPrimary, colors.primaryHover)
            assertAA("$label foreground on primary active", colors.onPrimary, colors.primaryActive)
            // Disabled controls use the existing neutral scale, not a new hue.
            assertAA("$label disabled foreground on disabled surface", colors.inkSubtle, colors.surfaceSunken)
            assertAA("$label primaryInk on page", colors.primaryInk, colors.chalk)
            assertAA("$label primaryInk on surface", colors.primaryInk, colors.surface)
        }
        assertTrue("primary token must stay at #FB9600", ukLightColors.primary == Color(0xFFFB9600))
        assertTrue("primary token must stay at #FB9600 in dark theme", ukDarkColors.primary == Color(0xFFFB9600))
    }

    @Test
    fun `body and secondary text pass AA in both themes`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label ink on page", colors.ink, colors.chalk)
            assertAA("$label ink on surface", colors.ink, colors.surface)
            assertAA("$label inkMuted on page", colors.inkMuted, colors.chalk)
            assertAA("$label inkMuted on surface", colors.inkMuted, colors.surface)
            assertAA("$label inkSubtle on sunken surface", colors.inkSubtle, colors.surfaceSunken)
            assertAA("$label inkSubtle on surface", colors.inkSubtle, colors.surface)
        }
    }

    @Test
    fun `accent text uses the ink variants which pass AA`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label brassInk on page", colors.brassInk, colors.chalk)
            assertAA("$label brassInk on surface", colors.brassInk, colors.surface)
            assertAA("$label clayInk on surface", colors.clayInk, colors.surface)
        }
    }

    @Test
    fun `brass remains decorative only on chalk`() {
        val measured = ratio(ukLightColors.brass, ukLightColors.chalk)
        assertTrue("brass on chalk measured %.2f:1; decorative-only contract changed".format(measured), measured < 4.5)
        assertTrue("brass on chalk is too faint for a rule", measured >= 3.0)
    }

    @Test
    fun `control boundaries clear the three to one non-text minimum`() {
        assertAA("light lineControl on surface", ukLightColors.lineControl, ukLightColors.surface, 3.0)
        assertAA("dark lineControl on surface", ukDarkColors.lineControl, ukDarkColors.surface, 3.0)
    }

    @Test
    fun `neutral positive status foreground passes AA on neutral ground`() {
        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label neutral status on neutral surface", colors.inkMuted, colors.surfaceSunken)
            assertAA("$label warning on warningSoft", colors.warning, colors.warningSoft)
            assertAA("$label danger on dangerSoft", colors.danger, colors.dangerSoft)
            assertAA("$label info on infoSoft", colors.info, colors.infoSoft)
        }
    }

    @Test
    fun `brand tinted page backgrounds preserve contrast and surface separation`() {
        assertTrue("light page background must be #FFF8EE", ukLightColors.chalk == Color(0xFFFFF8EE))
        assertTrue("dark page background must be #1A1208", ukDarkColors.chalk == Color(0xFF1A1208))
        assertTrue("light primary must remain #FB9600", ukLightColors.primary == Color(0xFFFB9600))
        assertTrue("dark primary must remain #FB9600", ukDarkColors.primary == Color(0xFFFB9600))
        assertTrue("light card surface must differ from page background", ukLightColors.surface != ukLightColors.chalk)
        assertTrue("dark card surface must differ from page background", ukDarkColors.surface != ukDarkColors.chalk)
        assertTrue("dark raised surface must differ from regular surface", ukDarkColors.surfaceRaised != ukDarkColors.surface)

        for ((label, colors) in listOf("light" to ukLightColors, "dark" to ukDarkColors)) {
            assertAA("$label body text on tinted page", colors.ink, colors.chalk)
            assertAA("$label secondary text on tinted page", colors.inkMuted, colors.chalk)
            assertAA("$label control boundary on tinted page", colors.lineControl, colors.chalk, 3.0)
            assertAA("$label control boundary on card surface", colors.lineControl, colors.surface, 3.0)
        }
        assertAA("dark control boundary on raised surface", ukDarkColors.lineControl, ukDarkColors.surfaceRaised, 3.0)
    }

}
