const {
  createRunOncePlugin,
  withPodfile,
  withPodfileProperties,
} = require('expo/config-plugins');

const POST_INSTALL_MARKER = '# [bgos-ios-firebase-static-link-fix]';

const POST_INSTALL_SNIPPET = `
    ${POST_INSTALL_MARKER}
    explicit_modules_settings = %w[CLANG_ENABLE_EXPLICIT_MODULES SWIFT_ENABLE_EXPLICIT_MODULES]

    installer.pods_project.build_configurations.each do |config|
      explicit_modules_settings.each do |setting|
        config.build_settings[setting] = 'NO'
      end
    end

    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |config|
        explicit_modules_settings.each do |setting|
          config.build_settings[setting] = 'NO'
        end
        config.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'

        if target.name == 'RNFBAuth'
          # Expo downgrades React-Core-dependent pods (including RNFBAuth) to static_library
          # when ios.useFrameworks is "static", so CocoaPods omits FirebaseAuth.framework/Headers
          # from RNFBAuth's HEADER_SEARCH_PATHS. Firebase.h guards <FirebaseAuth/FirebaseAuth-Swift.h>
          # behind __has_include("FirebaseAuth-umbrella.h"), which needs the framework Headers dir.
          header_paths = config.build_settings['HEADER_SEARCH_PATHS']
          header_list = case header_paths
                        when Array then header_paths.dup
                        when String then header_paths.split
                        else ['$(inherited)']
                        end
          header_list.unshift('$(inherited)') unless header_list.include?('$(inherited)')
          firebase_auth_headers = '"\${PODS_CONFIGURATION_BUILD_DIR}/FirebaseAuth/FirebaseAuth.framework/Headers"'
          header_list << firebase_auth_headers unless header_list.include?(firebase_auth_headers)
          config.build_settings['HEADER_SEARCH_PATHS'] = header_list
        end
      end
    end

    installer.aggregate_targets.each do |aggregate_target|
      user_project = aggregate_target.user_project
      next unless user_project

      user_modified = false
      user_project.build_configurations.each do |config|
        explicit_modules_settings.each do |setting|
          unless config.build_settings[setting] == 'NO'
            config.build_settings[setting] = 'NO'
            user_modified = true
          end
        end
      end
      user_project.native_targets.each do |native_target|
        native_target.build_configurations.each do |config|
          explicit_modules_settings.each do |setting|
            unless config.build_settings[setting] == 'NO'
              config.build_settings[setting] = 'NO'
              user_modified = true
            end
          end
        end
      end
      user_project.save if user_modified
    end`;

/**
 * Configures React Native Firebase 26.x for clean iOS static-framework builds during Expo Prebuild:
 *   1. Sets `ios.useFrameworks` => `"static"` in `Podfile.properties.json` so Swift pods like
 *      `FirebaseAuth` build as static `.framework` bundles containing `FirebaseAuth-Swift.h`.
 *   2. Opts out of Firebase SPM (`$RNFirebaseDisableSPM = true`) and marks RNFB pods for static
 *      framework compatibility (`$RNFirebaseAsStaticFramework = true`).
 *   3. Disables Xcode 26/27 explicit modules in `post_install` and exposes
 *      `FirebaseAuth.framework/Headers` to `RNFBAuth` so `<Firebase/Firebase.h>` resolves
 *      `"FirebaseAuth-umbrella.h"` and `<FirebaseAuth/FirebaseAuth-Swift.h>`.
 * Leaves Android and non-Firebase runtime code untouched.
 */
function withIosFirebaseStaticLinkFix(config) {
  config = withPodfileProperties(config, (modConfig) => {
    modConfig.modResults['ios.useFrameworks'] = 'static';
    return modConfig;
  });

  return withPodfile(config, (modConfig) => {
    let src = modConfig.modResults.contents;

    const topFlags = [
      !src.includes('$RNFirebaseDisableSPM') ? '$RNFirebaseDisableSPM = true' : null,
      !src.includes('$RNFirebaseAsStaticFramework')
        ? '$RNFirebaseAsStaticFramework = true'
        : null,
    ].filter(Boolean);

    if (topFlags.length > 0) {
      src = `${topFlags.join('\n')}\n\n${src}`;
    }

    if (!src.includes(POST_INSTALL_MARKER)) {
      const postInstallMatch = src.match(/(\n\s*post_install do \|installer\|[\s\S]*?\n)(\s*end\s*\nend\s*)$/);
      if (postInstallMatch) {
        src = src.replace(
          /(\n\s*post_install do \|installer\|[\s\S]*?\n)(\s*end\s*\nend\s*)$/,
          `$1${POST_INSTALL_SNIPPET}\n$2`,
        );
      } else if (/post_install do \|installer\|/.test(src)) {
        src = src.replace(
          /(post_install do \|installer\|)/,
          `$1\n${POST_INSTALL_SNIPPET}`,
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
  '2.0.0',
);
