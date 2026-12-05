package com.uniquekitchen.app

import com.uniquekitchen.app.navigation.UkDestination
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The brand-assets guard.
 *
 * On 2026-12-04 a CI-built APK reached the owner with the wrong launcher
 * icon and no brand film, and nothing failed: the assets were simply not
 * referenced by the code on that branch, so the build was green and the
 * branding was silently absent. These tests exist so that can never be
 * silent again. They run in the ordinary `:app` unit-test task, which both
 * Android CI jobs already execute — no workflow change needed.
 *
 * The canonical asset list lives in `app-android/BRAND-ASSETS.md`. If a
 * test here fails, an asset on that list is missing, renamed or unwired —
 * fix the asset, do not delete the test.
 */
class BrandAssetsTest {

    /** The `app-android/` directory, found by walking up from the test's working dir. */
    private fun appAndroidRoot(): File {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        repeat(9) {
            val here = dir
                ?: throw AssertionError("could not locate the app-android directory")
            if (File(here, "settings.gradle.kts").isFile && File(here, "app").isDirectory) {
                return here
            }
            if (File(here, "app-android/settings.gradle.kts").isFile) {
                return File(here, "app-android")
            }
            dir = here.parentFile
        }
        throw AssertionError(
            "could not locate the app-android directory from ${System.getProperty("user.dir")}",
        )
    }

    private fun asset(relativePath: String): File = File(appAndroidRoot(), relativePath)

    @Test
    fun `the brand intro film is bundled`() {
        val film = asset("app/src/main/res/raw/brand_intro.mp4")
        assertTrue(
            "brand_intro.mp4 is missing — the app would open without the brand film. See BRAND-ASSETS.md.",
            film.isFile,
        )
        assertTrue(
            "brand_intro.mp4 is only ${film.length()} bytes — that is not the 10-second brand film.",
            film.length() > 1_000_000,
        )
    }

    @Test
    fun `the intro is the graph's start destination and plays the bundled film`() {
        assertEquals("intro", UkDestination.Intro.route)

        val navGraph = asset(
            "app/src/main/java/com/uniquekitchen/app/navigation/UkNavGraph.kt",
        ).readText()
        assertTrue(
            "UkNavGraph no longer starts at the Intro destination — the brand film would not play.",
            navGraph.contains("startDestination = UkDestination.Intro.PATTERN"),
        )
        assertTrue(
            "UkNavGraph no longer declares the Intro composable.",
            navGraph.contains("composable(UkDestination.Intro.PATTERN)"),
        )

        val introScreen = asset(
            "app/src/main/java/com/uniquekitchen/app/BrandIntroScreen.kt",
        ).readText()
        assertTrue(
            "BrandIntroScreen no longer plays R.raw.brand_intro.",
            introScreen.contains("R.raw.brand_intro"),
        )
    }

    @Test
    fun `the logo lockup is bundled for both headers that use it`() {
        listOf(
            "feature/home/src/main/res/drawable-nodpi/logo_lockup.webp",
            "feature/account/src/main/res/drawable-nodpi/logo_lockup.webp",
        ).forEach { path ->
            val logo = asset(path)
            assertTrue(
                "$path is missing — a header would lose the brand wordmark. See BRAND-ASSETS.md.",
                logo.isFile && logo.length() > 0,
            )
        }
    }

    @Test
    fun `the launcher art is the transparent fitted logo, not the old full-bleed mark`() {
        val art = asset("app/src/main/res/drawable-nodpi/ic_launcher_art.png")
        assertTrue(
            "ic_launcher_art.png is missing — the launcher icon would lose the brand logo.",
            art.isFile,
        )
        // Read the PNG header directly (unit tests compile against the
        // Android stub jar, so no desktop image APIs). Byte 25 of a PNG is
        // the IHDR colour type: 6 = RGBA with an alpha channel, 2 = plain
        // RGB. The old mark was an opaque full-bleed RGB square; the fitted
        // brand art is RGBA on transparency — a colour type of 2 means the
        // old art has come back.
        val bytes = art.readBytes()
        assertTrue("ic_launcher_art.png is too small to be a PNG.", bytes.size > 33)
        assertEquals(
            "ic_launcher_art.png does not start with the PNG signature.",
            0x89,
            bytes[0].toInt() and 0xFF,
        )
        assertEquals(
            "ic_launcher_art.png has no alpha channel — this looks like the old full-bleed " +
                "mark, not the fitted brand logo. See BRAND-ASSETS.md.",
            6,
            bytes[25].toInt(),
        )
    }
}
