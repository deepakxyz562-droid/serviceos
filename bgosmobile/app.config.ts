import type { ConfigContext } from 'expo/config';

const APP_NAME = 'BGOS';
const FULL_TITLE = 'BGOS — Business Growth Operating System';
const SCHEME = 'bgos';

export default ({ config, projectRoot }: ConfigContext): any => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as { existsSync: (targetPath: string) => boolean };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as { resolve: (...segments: string[]) => string };
  const hasIosGoogleServicesPlist = fs.existsSync(
    path.resolve(projectRoot || '.', 'GoogleService-Info.plist'),
  );

  return {
  ...config,
  name: APP_NAME,
  description: FULL_TITLE,
  slug: 'bgos',
  owner: process.env.EXPO_PUBLIC_EAS_OWNER || 'deepakchandra076',
  version: '1.0.0',
  icon: './assets/icon.png',
  splash: { image: './assets/splash-icon.png', resizeMode: 'contain', backgroundColor: '#F7FAF8' },
  orientation: 'portrait',
  scheme: SCHEME,
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.fieseros.bgos',
    buildNumber: '1',
    usesAppleSignIn: true,
    associatedDomains: ['applinks:bgos.site'],
    entitlements: {
      'aps-environment': 'production',
    },
    ...(hasIosGoogleServicesPlist ? { googleServicesFile: './GoogleService-Info.plist' } : {}),
    infoPlist: {
      CFBundleDisplayName: 'BGOS',
      UIBackgroundModes: ['remote-notification'],
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription:
        'BGOS uses your camera so you can capture storefront and service photos to publish to Google Business Profile and social channels.',
      NSPhotoLibraryUsageDescription:
        'BGOS accesses your photo library so you can select and upload business photos, logos, and marketing media.',
      NSPhotoLibraryAddUsageDescription:
        'BGOS saves generated QR standees, marketing posters, and reports to your photo library when exported.',
      NSNotificationsUsageDescription:
        'BGOS sends instant push notifications when new leads, messages, or appointment requests arrive.',
    },
  },
  android: {
    package: 'com.fieseros.bgos',
    versionCode: 72,
    googleServicesFile: './google-services.json',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#F7FAF8' },
    compileSdkVersion: 37,
    targetSdkVersion: 36,
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          {
            scheme: 'https',
            host: 'bgos.site',
            pathPrefix: '/open',
          },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
    permissions: ['POST_NOTIFICATIONS'],
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_PHONE_STATE',
      'android.permission.READ_CALL_LOG',
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#F7FAF8',
        image: './assets/splash-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
      },
    ],
    'expo-secure-store',
    'expo-notifications',
    'expo-web-browser',
    'expo-apple-authentication',
    'expo-asset',
    'expo-status-bar',
    './plugins/withAndroidReleaseOptimizations',
    './plugins/withIosFirebaseStaticLinkFix',
    ...(hasIosGoogleServicesPlist
      ? ['@react-native-firebase/app', '@react-native-firebase/auth']
      : ['./plugins/withAndroidFirebase']),
  ],
  extra: {
    eas: {
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '6671fda2-0cc6-41c5-be96-e3bef1b459f4',
    },
  },
  };
};
