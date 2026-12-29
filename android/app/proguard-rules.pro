# PageForge R8 rules.
# The Capacitor bridge reaches Java from JavaScript by reflection and through the
# @JavascriptInterface annotation, and plugins are discovered from annotations and
# a generated registry. Anything reachable only through those paths must be kept.

-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin { public *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Capacitor reflection + WebView interfaces rely on annotated members surviving.
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations

-dontwarn com.getcapacitor.**
-dontwarn com.capacitorjs.**
