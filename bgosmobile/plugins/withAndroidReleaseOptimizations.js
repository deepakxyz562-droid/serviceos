const fs = require('node:fs');
const path = require('node:path');
const {
  withProjectBuildGradle,
  withAppBuildGradle,
  withGradleProperties,
  withDangerousMod,
  withAndroidManifest,
} = require('expo/config-plugins');

function withAndroidReleaseOptimizations(config) {
  // 0. Ensure non-essential hardware features are marked optional to allow all device form factors (tablets, desktop, XR)
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest['uses-feature']) {
      manifest['uses-feature'] = [];
    }
    const features = [
      'android.hardware.screen.portrait',
      'android.hardware.screen.landscape',
      'android.hardware.touchscreen',
      'android.hardware.camera',
      'android.hardware.camera.autofocus',
    ];
    for (const f of features) {
      if (!manifest['uses-feature'].some((item) => item.$?.['android:name'] === f)) {
        manifest['uses-feature'].push({
          $: {
            'android:name': f,
            'android:required': 'false',
          },
        });
      }
    }
    return modConfig;
  });
  // 1. Ensure compileSdkVersion 37 (required by Expo SDK 58 AARs), targetSdkVersion 36, buildTools 37.0.0, and stable androidx.core 1.17.0
  config = withProjectBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    contents = contents
      .replace(/buildToolsVersion = "3[56]\.0\.0"/, 'buildToolsVersion = "37.0.0"')
      .replace(/compileSdkVersion = 3[56]/, 'compileSdkVersion = 37')
      .replace('targetSdkVersion = 35', 'targetSdkVersion = 36')
      .replace('26.1.10909125', '27.1.12297006');
    if (!contents.includes('compileSdkVersion = 37')) {
      contents = contents.replace(
        /buildscript\s*\{/,
        `buildscript {\n  ext {\n    buildToolsVersion = "37.0.0"\n    minSdkVersion = 24\n    compileSdkVersion = 37\n    targetSdkVersion = 36\n    ndkVersion = "27.1.12297006"\n  }`
      );
    }
    // Force stable androidx.core 1.17.0 to match Expo SDK 58 modules and avoid bleeding-edge 1.18.0 alpha mismatches
    if (!contents.includes("force 'androidx.core:core:")) {
      const forceResolution = `
  configurations.all {
    resolutionStrategy {
      force 'androidx.core:core:1.17.0'
      force 'androidx.core:core-ktx:1.17.0'
    }
  }`;
      contents = contents.replace(
        /allprojects\s*\{[\s\S]*?repositories\s*\{[\s\S]*?\}/,
        (match) => `${match}\n${forceResolution}`
      );
    } else {
      contents = contents
        .replace("force 'androidx.core:core:1.15.0'", "force 'androidx.core:core:1.17.0'")
        .replace("force 'androidx.core:core-ktx:1.15.0'", "force 'androidx.core:core-ktx:1.17.0'");
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  // 2. Ensure release minification and shrinking in gradle.properties
  config = withGradleProperties(config, (modConfig) => {
    const props = modConfig.modResults;
    const addOrUpdate = (key, value) => {
      const existing = props.find((p) => p.type === 'property' && p.key === key);
      if (existing) {
        existing.value = value;
      } else {
        props.push({ type: 'property', key, value });
      }
    };
    addOrUpdate('android.enableMinifyInReleaseBuilds', 'true');
    addOrUpdate('android.enableShrinkResourcesInReleaseBuilds', 'true');
    addOrUpdate('android.enablePngCrunchInReleaseBuilds', 'true');
    // Match Expo SDK 58 template for AGP 9.2.1 until third-party RN modules migrate off kotlin-android / old DSL.
    addOrUpdate('android.builtInKotlin', 'false');
    addOrUpdate('android.newDsl', 'false');
    return modConfig;
  });

  // 2b. AGP 9 removed getDefaultProguardFile('proguard-android.txt')
  config = withAppBuildGradle(config, (modConfig) => {
    modConfig.modResults.contents = modConfig.modResults.contents.replace(
      /getDefaultProguardFile\((['"])proguard-android\.txt\1\)/g,
      'getDefaultProguardFile("proguard-android-optimize.txt")',
    );
    return modConfig;
  });

  // 3. Keep Gradle wrapper compatible with React Native 0.88 / AGP 9.2.1 (requires >= 9.4.1)
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const wrapperPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'gradle',
        'wrapper',
        'gradle-wrapper.properties',
      );
      if (fs.existsSync(wrapperPath)) {
        const current = await fs.promises.readFile(wrapperPath, 'utf8');
        const next = current.replace(
          /distributionUrl=.*/,
          'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip',
        );
        if (next !== current) {
          await fs.promises.writeFile(wrapperPath, next, 'utf8');
        }
      }

      // 4. Keep light-mode #F7FAF8 SplashScreen theme enforced across v31 and night variants
      const resRoot = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      const splashStyleXml = [
        '  <style name="Theme.App.SplashScreen" parent="Theme.SplashScreen">',
        '    <item name="windowSplashScreenBackground">@color/splashscreen_background</item>',
        '    <item name="windowSplashScreenAnimatedIcon">@drawable/splashscreen_logo</item>',
        '    <item name="postSplashScreenTheme">@style/AppTheme</item>',
        '    <item name="android:windowSplashScreenBehavior">icon_preferred</item>',
        '    <item name="android:forceDarkAllowed">false</item>',
        '  </style>',
      ].join('\n');

      for (const variant of ['values-v31', 'values-night', 'values-night-v31']) {
        const stylePath = path.join(resRoot, variant, 'styles.xml');
        if (!fs.existsSync(stylePath)) continue;
        const xml = await fs.promises.readFile(stylePath, 'utf8');
        if (!xml.includes('name="Theme.App.SplashScreen"')) {
          const updated = xml.includes('</resources>')
            ? xml.replace('</resources>', `${splashStyleXml}\n</resources>`)
            : xml;
          if (updated !== xml) {
            await fs.promises.writeFile(stylePath, updated, 'utf8');
          }
        }
      }

      // 5. Ensure Firebase Messaging & Expo Notifications classes survive R8 release minification
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const currentPro = await fs.promises.readFile(proguardPath, 'utf8');
        if (!currentPro.includes('expo.modules.notifications.**')) {
          const pushRules = [
            '',
            '# Remote Push Receivers (FCM / Expo Notifications)',
            '-keep class com.google.firebase.messaging.** { *; }',
            '-keep class com.google.firebase.iid.** { *; }',
            '-keep class expo.modules.notifications.** { *; }',
            '',
          ].join('\n');
          await fs.promises.writeFile(proguardPath, `${currentPro.trimEnd()}${pushRules}`, 'utf8');
        }
      }

      return modConfig;
    },
  ]);

  return config;
}

module.exports = withAndroidReleaseOptimizations;
