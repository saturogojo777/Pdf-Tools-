# PageForge R8 rules.
# The Capacitor bridge reaches Java from JavaScript by reflection and through the
# @JavascriptInterface annotation, so those members must survive shrinking.

-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.getcapacitor.** {
    public *;
}
-keep class com.getcapacitor.plugin.** { *; }

# Keep annotations used by the plugin registry.
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
