# ProGuard / R8 rules for Google Play Store release builds (minifyEnabled true, shrinkResources true)

# Preserve line numbers for Google Play Console crash/ANR deobfuscation via mapping.txt
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile

# Preserve Capacitor WebView JavaScript bridge entrypoints
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep public class com.graven.apexsovereign.MainActivity { *; }
-keep public class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * {
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.Permission <methods>;
    @com.getcapacitor.PluginMethod public <methods>;
}
-keep public class * extends com.getcapacitor.Plugin { *; }
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }
