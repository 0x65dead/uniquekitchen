# R8 configuration for the release build.

# The JavaScript bridge.
#
# R8 has no way to see that these methods are called — the only caller is a
# string of JavaScript evaluated at runtime — so without this they are removed
# and `navigator.share` silently stops working in release builds only. That is
# the classic shape of a bug that passes every debug test.
-keepclassmembers class com.uniquekitchen.app.MainActivity$NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Capacitor resolves plugins and their methods reflectively by name.
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * {
    @com.getcapacitor.PluginMethod public <methods>;
}

# Firebase Messaging instantiates the service by name from the manifest.
-keep class com.uniquekitchen.app.UniqueMessagingService { *; }
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# WebView JS interfaces and the Application subclass are both manifest-named.
-keep public class com.uniquekitchen.app.UniqueApplication
-keepattributes JavascriptInterface
-keepattributes *Annotation*

# Line numbers in a crash report are worth the few kilobytes; the source file
# name is renamed so the stack trace cannot be read as a map of the project.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
