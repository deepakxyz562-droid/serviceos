const { createRunOncePlugin, withPodfile } = require('expo/config-plugins');

const FIREBASE_MODULAR_HEADERS_BLOCK = [
  "  pod 'GoogleUtilities', :modular_headers => true",
  "  pod 'FirebaseCore', :modular_headers => true",
  "  pod 'FirebaseCoreExtension', :modular_headers => true",
  "  pod 'FirebaseAuthInterop', :modular_headers => true",
  "  pod 'FirebaseAppCheckInterop', :modular_headers => true",
  "  pod 'RecaptchaInterop', :modular_headers => true",
].join('\n');

/**
 * Configures React Native Firebase 26.x for static iOS builds during Expo Prebuild:
 *   1. Opts out of Firebase SPM (`$RNFirebaseDisableSPM = true`) before any target block.
 *   2. Enables `:modular_headers => true` on Firebase's Objective-C helper pods so
 *      Swift pods (`FirebaseAuth`, `FirebaseCoreInternal`) compile with static linkage.
 * Leaves Android and non-Firebase pods untouched.
 */
function withIosFirebaseStaticLinkFix(config) {
  return withPodfile(config, (modConfig) => {
    let src = modConfig.modResults.contents;

    if (!src.includes('$RNFirebaseDisableSPM')) {
      src = `$RNFirebaseDisableSPM = true\n\n${src}`;
    }

    if (!src.includes("pod 'GoogleUtilities', :modular_headers => true")) {
      if (src.includes('use_expo_modules!')) {
        src = src.replace(
          'use_expo_modules!',
          `use_expo_modules!\n\n${FIREBASE_MODULAR_HEADERS_BLOCK}`,
        );
      } else if (/target\s+['"][^'"]+['"]\s+do/.test(src)) {
        src = src.replace(
          /(target\s+['"][^'"]+['"]\s+do)/,
          `$1\n${FIREBASE_MODULAR_HEADERS_BLOCK}`,
        );
      }
    }

    modConfig.modResults.contents = src;
    return modConfig;
  });
}

module.exports = createRunOncePlugin(
  withIosFirebaseStaticLinkFix,
  'bgos-ios-firebase-static-link-fix',
  '1.0.0',
);
