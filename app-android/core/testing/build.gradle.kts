plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.uniquekitchen.app.core.testing"
    compileSdk = libs.versions.compileSdk.get().toInt()
    defaultConfig { minSdk = libs.versions.minSdk.get().toInt() }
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
    /*
     * `:core:network` so this module can supply `FakeUkApi`. A test fake for
     * the API belongs with the other fixtures rather than being re-written in
     * each module that needs one — `UkApi` has thirty-one methods and a
     * hand-rolled stub per test class is thirty-one chances to diverge.
     */
    api(project(":core:network"))
    /* `:core:database` for `FakeCatalogueDao`, the other half of a repository. */
    api(project(":core:database"))
    api(libs.junit)
    api(libs.kotlinx.coroutines.test)
    api(libs.turbine)
    /* `viewModelScope`, so a ViewModel can be constructed in a JVM test. */
    api(libs.lifecycle.viewmodel.compose)
}
