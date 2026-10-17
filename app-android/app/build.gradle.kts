import java.net.URI

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

android {
    namespace = "com.uniquekitchen.app"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        /*
         * The same applicationId the Capacitor shell used. This app replaces
         * that one in place — a new id would appear on Play as a second,
         * unrelated listing and strand everybody who installed the first.
         */
        applicationId = "com.uniquekitchen.app"
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = (System.getenv("ANDROID_VERSION_CODE") ?: "2").toInt()
        versionName = "2.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // The App Links host, from the same variable :core:network validates.
        // `URI` is imported: bare `java` in a Kotlin DSL script resolves to the
        // Java plugin's extension, not the package.
        val origin = (
            System.getenv("MOBILE_APP_ORIGIN")
                ?: providers.gradleProperty("uk.storefrontOrigin").orNull
                ?: error("set MOBILE_APP_ORIGIN or uk.storefrontOrigin in gradle.properties")
            )
            .trim()
            .trimEnd('/')
        manifestPlaceholders["appLinkHost"] = URI(origin).host
    }

    /*
     * Release signing from the environment, and no fallback to the debug key.
     * A debug-signed release installs, looks finished, and can never be
     * updated on Play.
     */
    signingConfigs {
        create("release") {
            val storePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (storePath != null && file(storePath).exists()) {
                storeFile = file(storePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
                enableV1Signing = false
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (System.getenv("ANDROID_KEYSTORE_PATH") != null) {
                signingConfigs.getByName("release")
            } else {
                null
            }
            isDebuggable = false
        }
        debug {
            // A separate id, so a debug build can sit beside a Play install.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        disable += setOf("GradleDependency", "OldTargetApi")
    }

    testOptions { unitTests { isIncludeAndroidResources = true } }

    packaging {
        resources.excludes += setOf(
            "/META-INF/{AL2.0,LGPL2.1}",
            "/META-INF/DEPENDENCIES",
            "/META-INF/LICENSE*",
        )
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":core:model"))
    implementation(project(":core:designsystem"))
    implementation(project(":core:network"))
    implementation(project(":core:data"))

    /*
     * Every feature, because `:app` is the only module that knows the whole
     * graph. The features do not know about each other: each exposes
     * composables with callbacks, and `UkNavGraph` is where those callbacks are
     * given a destination.
     */
    implementation(project(":feature:home"))
    implementation(project(":feature:shop"))
    implementation(project(":feature:product"))
    implementation(project(":feature:cart"))
    implementation(project(":feature:checkout"))
    implementation(project(":feature:orders"))
    implementation(project(":feature:account"))
    implementation(project(":feature:design"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.splashscreen)
    implementation(libs.androidx.browser)
    implementation(libs.datastore.preferences)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.navigation.compose)

    // The image loader is configured in `UniqueApplication` so that Coil uses
    // the app's own OkHttp client rather than building a second one.
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)
    implementation(libs.okhttp)

    implementation(libs.hilt.android)
    implementation(libs.hilt.navigation.compose)
    ksp(libs.hilt.compiler)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.compose.ui.test.junit4)
    debugImplementation(libs.compose.ui.test.manifest)
}
