plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

android {
    namespace = "com.uniquekitchen.app.core.network"
    compileSdk = libs.versions.compileSdk.get().toInt()
    defaultConfig {
        minSdk = libs.versions.minSdk.get().toInt()
        /*
         * The storefront this build talks to.
         *
         * Required, and required to be https — the same rule, and the same
         * variable, the Capacitor build used. An APK carrying http:// or a
         * developer's laptop is a wiretap on every customer's session cookie
         * that happens to install cleanly, so the build refuses rather than
         * defaults.
         */
        val origin = (
            System.getenv("MOBILE_APP_ORIGIN")
                ?: providers.gradleProperty("uk.storefrontOrigin").orNull
                ?: error("set MOBILE_APP_ORIGIN or uk.storefrontOrigin in gradle.properties")
            )
            .trim()
            .trimEnd('/')
        require(origin.startsWith("https://")) {
            "MOBILE_APP_ORIGIN must be an https:// origin, got: $origin"
        }
        buildConfigField("String", "STOREFRONT_ORIGIN", "\"$origin\"")
    }
    buildFeatures { buildConfig = true }
    // Robolectric resolves Android resources during the cookie-jar tests.
    testOptions { unitTests { isIncludeAndroidResources = true } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    api(project(":core:model"))

    api(libs.kotlinx.serialization.json)

    /*
     * `api`, not `implementation`, because this module's public surface really
     * does name these types: `UkApi` returns `retrofit2.Response<T>` so that a
     * refusal stays a value rather than becoming an exception, and
     * `PersistentCookieJar` implements `okhttp3.CookieJar`. A caller in
     * `:core:data` cannot type-infer `ApiCall.execute { api.cart() }` without
     * them on its compile classpath, so declaring them `implementation` was a
     * claim this module does not keep.
     *
     * The alternative — wrapping every route so Retrofit never leaves here —
     * would mean a second interface mirroring 31 methods for no behavioural
     * gain. The boundary that matters is enforced by the module graph: only
     * `:core:data` depends on this module, and no feature does.
     */
    api(libs.retrofit)
    api(libs.okhttp)

    implementation(libs.okhttp.logging)
    implementation(libs.retrofit.serialization)
    implementation(libs.datastore.preferences)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.turbine)
    /*
     * The cookie jar is backed by DataStore, which needs a real `Context` and a
     * real file system. Robolectric gives both on the JVM, which matters here
     * more than anywhere else in the project: this class *is* the session
     * store, and "does a sign-out actually sign out" is not a question to
     * answer by reading the code.
     */
    testImplementation(libs.robolectric)
}
