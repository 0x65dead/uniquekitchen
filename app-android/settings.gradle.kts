/*
 * Unique — the native Android app.
 *
 * `ukGoogleMirror` exists for build environments that cannot reach Google's
 * Maven repository over HTTP/1.1 (see tools/google-maven-mirror.mjs). It is
 * absent from an ordinary build, which resolves against google() directly.
 * When it is set the mirror REPLACES google() rather than preceding it, so a
 * missing artifact fails fast instead of falling through to a host that will
 * not answer.
 *
 * The condition is repeated in both blocks on purpose: `pluginManagement` is
 * evaluated before anything else in a settings script, so it cannot call a
 * function declared below it.
 */
pluginManagement {
    val mirror = providers.gradleProperty("ukGoogleMirror").orNull
        ?: providers.environmentVariable("UK_GOOGLE_MIRROR").orNull
    repositories {
        if (mirror != null) {
            maven { url = uri(mirror); isAllowInsecureProtocol = true }
        } else {
            google()
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    val mirror = providers.gradleProperty("ukGoogleMirror").orNull
        ?: providers.environmentVariable("UK_GOOGLE_MIRROR").orNull
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        if (mirror != null) {
            maven { url = uri(mirror); isAllowInsecureProtocol = true }
        } else {
            google()
        }
        mavenCentral()
    }
}

rootProject.name = "unique"

include(":app")
