/*
 * Unique — the native Android app.
 *
 * `ukGoogleMirror` exists for build environments that cannot reach Google's
 * Maven repository (see docs/native-android/BUILDING.md). It is absent from an
 * ordinary build, which resolves against google() directly. When it is set the
 * mirror REPLACES google() rather than preceding it, because falling through
 * to a host that will not answer costs a socket timeout per artifact.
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

/*
 * The dependency rule, which the module graph enforces rather than documents:
 *
 *   feature:*  →  core:data  →  core:network, core:database  →  core:model
 *   core:designsystem → core:common          (and nothing else)
 *
 * No feature depends on another feature. Shared navigation targets are
 * declared in :app, which is the only module that knows the whole graph.
 */
include(":app")

include(":core:common")
include(":core:model")
include(":core:designsystem")
include(":core:network")
include(":core:database")
include(":core:data")
include(":core:testing")

/*
 * A feature module per customer journey, as `docs/native-android/IMPLEMENTATION_PLAN.md`
 * lays them out. They are flat on purpose: `:feature:product` must not be able
 * to reach into `:feature:shop` to borrow a card, because the moment it can,
 * the two screens share state and neither can be reasoned about alone.
 */
include(":feature:home")
include(":feature:shop")
include(":feature:product")
include(":feature:cart")
include(":feature:checkout")
include(":feature:orders")
include(":feature:account")
include(":feature:design")
