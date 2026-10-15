# R8 rules for the release build.
#
# The file app/build.gradle.kts has always named this file; it did not exist,
# so `assembleRelease` failed before R8 ran. Everything below is a rule the
# build actually needs, with the reason it needs it — a ProGuard file of
# copy-pasted `-keep class **` lines is how an app ends up shipping its whole
# dependency graph unshrunk.

# ---------------------------------------------------------------- reflection

# kotlinx.serialization generates a `$$serializer` per @Serializable class and
# finds it reflectively from the companion. Without these the DTOs still
# compile, still pass unit tests (which are not minified), and then fail at
# runtime on the first API response — the worst possible place for this to go
# wrong, and the reason these come first.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Our own serializable types: keep the generated serializer and the companion
# that hands it over. Scoped to this app's packages rather than `**`, so a
# dependency's serializable classes are still shrunk.
-keepclassmembers, allowobfuscation class com.uniquekitchen.app.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep, includedescriptorclasses class com.uniquekitchen.app.core.network.dto.**$$serializer { *; }
-keepclassmembers class com.uniquekitchen.app.core.network.dto.** {
    <init>(...);
}

# ------------------------------------------------------------------ retrofit

# Retrofit reads the generic return type of each interface method at runtime to
# pick a converter. Signatures are erased by default, which turns
# `Response<CartResponse>` into `Response` and leaves Retrofit unable to parse
# anything.
-keepattributes Signature, Exceptions
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation

# The API interface itself: Retrofit creates a dynamic proxy over it, so the
# methods and their annotations have to survive.
-keep,allowobfuscation interface com.uniquekitchen.app.core.network.UkApi { *; }

# R8 warns about these; they are compile-time only.
-dontwarn org.codehaus.mojo.animal_sniffer.IgnoreJRERequirement
-dontwarn javax.annotation.**
-dontwarn kotlin.Unit

# -------------------------------------------------------------------- okhttp

# OkHttp references Conscrypt, BouncyCastle and OpenJSSE to use them when
# present. None is bundled here, so the references are unresolved and warned
# about rather than being a problem.
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# ---------------------------------------------------------------------- room

# Room's generated implementation is found by name from the @Database class.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep @androidx.room.Entity class * { *; }
-dontwarn androidx.room.paging.**

# ---------------------------------------------------------------------- hilt

# Hilt's generated components and modules are resolved reflectively at startup.
# Dagger ships its own rules for most of this; these cover the entry points
# that are only named from generated code.
-keep class dagger.hilt.internal.aggregatedroot.codegen.** { *; }
-keep class com.uniquekitchen.app.Hilt_UniqueApplication { *; }
-keep class * extends dagger.hilt.android.internal.lifecycle.HiltViewModelFactory { *; }

# ----------------------------------------------------------------- compose

# Compose does not need keep rules — the compiler plugin emits what it needs
# and R8 understands it. Deliberately no `-keep class androidx.compose.**`
# here: that one line would add several megabytes of unreachable code back to
# the APK, which is the single most common cause of a "minified" Compose app
# that is no smaller than the debug build.

# ------------------------------------------------------------------- logging

# Strip Log.v and Log.d from the release build.
#
# Not a size optimisation. The app logs no credentials by design — there is no
# logging interceptor wired into OkHttp, and nothing logs a cookie, a password
# or a NIN — but removing the two chattiest levels at the bytecode level means
# a debug statement added carelessly in future cannot reach a shipped build.
# `-assumenosideeffects` is safe for these: both return an int nobody reads.
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
}

# ---------------------------------------------------------------- crash sanity

# Keep line numbers, and map the source file name to a constant so a stack
# trace is useful without disclosing the file layout. Without
# `SourceFile,LineNumberTable` a release crash report is a list of
# `a.a.a(Unknown Source)`.
-keepattributes SourceFile, LineNumberTable
-renamesourcefileattribute SourceFile
