# Add project specific ProGuard rules here.
# Consumer rules in react-native, expo, expo-modules-core, react-native-reanimated,
# react-native-worklets, react-native-screens, and Firebase AARs are merged automatically.
# Keep only reflection/JNI/bridge entry points here so R8 shrinks & obfuscates >25% of DEX cleanly.

# App Entry Points & Autolinked PackageList
-keep class com.fieseros.bgos.MainActivity { *; }
-keep class com.fieseros.bgos.MainApplication { *; }
-keep class com.fieseros.bgos.BuildConfig { *; }
-keep class com.facebook.react.PackageList { *; }

# React Native Bridge, ReactMethod, ViewManagers & Annotations
-keep,allowoptimization,allowobfuscation class * implements com.facebook.react.ReactPackage {
    public <init>();
    public java.util.List createNativeModules(com.facebook.react.bridge.ReactApplicationContext);
    public java.util.List createViewManagers(com.facebook.react.bridge.ReactApplicationContext);
}
-keep,allowoptimization,allowobfuscation class * implements com.facebook.react.uimanager.ViewManager {
    public <init>();
    public <init>(com.facebook.react.bridge.ReactApplicationContext);
}
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod <methods>;
    @com.facebook.react.uimanager.annotations.ReactProp <methods>;
    @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-dontwarn com.facebook.react.**

# WebView JavascriptInterface bridge (react-native-webview)
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Expo Modules Reflection (preserves Expo v1/v2 modules while allowing R8 obfuscation)
-keep,allowoptimization,allowobfuscation class * extends expo.modules.kotlin.modules.Module {
    public <init>();
    public expo.modules.kotlin.modules.ModuleDefinitionData definition();
}
-keep,allowoptimization,allowobfuscation class * implements expo.modules.core.interfaces.Package {
    public <init>();
}
-dontwarn expo.modules.**
-dontwarn expo.modules.core.errors.**
-dontwarn expo.modules.kotlin.types.**

# React Native Firebase JS Bridge & Remote Push Receivers (FCM / Expo Notifications)
-keep class io.invertase.firebase.** { *; }
-keep class com.google.firebase.messaging.** { *; }
-keep class com.google.firebase.iid.** { *; }
-keep class expo.modules.notifications.** { *; }
-dontwarn io.invertase.firebase.**
-dontwarn com.google.firebase.**

# React Native Worklets & Reanimated safety warnings
-dontwarn com.swmansion.worklets.**
-dontwarn com.swmansion.reanimated.**
