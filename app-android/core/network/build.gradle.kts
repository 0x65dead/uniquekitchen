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
        val origin = (System.getenv("MOBILE_APP_ORIGIN") ?: "https://vmi3483659.contaboserver.net")
            .trim()
            .trimEnd('/')
        require(origin.startsWith("https://")) {
            "MOBILE_APP_ORIGIN must be an https:// origin, got: $origin"
        }
        buildConfigField("String", "STOREFRONT_ORIGIN", "\"$origin\"")
    }
    buildFeatures { buildConfig = true }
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
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.retrofit)
    implementation(libs.retrofit.serialization)
    implementation(libs.datastore.preferences)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.turbine)
}
