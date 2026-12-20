import '../src/lib/runtime-polyfills';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform, View } from 'react-native';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import type { NotificationResponse } from 'expo-notifications';
import { getNotificationsModule, isExpoGoRuntime } from '../src/lib/notifications-runtime';
import {
  isBgosOpenRouteUrl,
  notificationDestination,
  resolveBgosDeepLink,
} from '../src/lib/notification-routing';
import { apiRequest } from '../src/lib/api';
import { autoSyncPushToken, enablePush, isPushPermissionGranted, registerPushTokenListener } from '../src/lib/push';
import { useAuthStore } from '../src/stores/auth-store';
import { RootErrorBoundary } from '../src/components/navigation/error-boundary';
import { AnimatedSplashOverlay } from '../src/components/navigation/animated-splash-overlay';
import { markSplashOverlaySettled } from '../src/lib/startup-gate';
import BgosDesignFont from '../assets/fonts/BgosDesign-Regular.ttf';
import BgosDesignBoldFont from '../assets/fonts/BgosDesign-Bold.ttf';
import BgosEditorialFont from '../assets/fonts/BgosEditorial.ttf';
import BgosDisplayFont from '../assets/fonts/BgosDisplay.ttf';

void SplashScreen.preventAutoHideAsync().catch(() => {});
try {
  SplashScreen.setOptions({ duration: 280, fade: true });
} catch {
  // Ignore on runtimes that do not implement SplashScreen.setOptions
}

try {
  const Notifications = getNotificationsModule();
  if (Notifications) {
    Notifications.setNotificationHandler({
      handleNotification: async () => {
        const isAuth = useAuthStore.getState().isAuthenticated;
        return {
          shouldShowBanner: isAuth,
          shouldShowList: isAuth,
          shouldPlaySound: isAuth,
          shouldSetBadge: false,
        };
      },
    });
  }
} catch {
  // Silent fallback for headless or background environments
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...MaterialIcons.font,
    ...MaterialCommunityIcons.font,
    BgosDesign: BgosDesignFont,
    BgosDesignBold: BgosDesignBoldFont,
    BgosEditorial: BgosEditorialFont,
    BgosDisplay: BgosDisplayFont,
  });
  const { isAuthenticated, isLoading, onboardingRequired, checkAuth } = useAuthStore();
  const router = useRouter();
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifPollerReadyRef = useRef(false);
  const pushSyncedRef = useRef(false);
  const pendingDeepLinkRef = useRef<string | null>(null);
  const lastHandledUrlRef = useRef<string | null>(null);
  const splashHiddenRef = useRef(false);
  const [rootLaidOut, setRootLaidOut] = useState(false);
  const [splashOverlayDone, setSplashOverlayDone] = useState(false);

  const appReady = (fontsLoaded || !!fontError) && !isLoading && rootLaidOut;

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Hand off from the static native splash to the React animated BGOS splash as soon as
  // the root layout paints its first frame (with a 1.2s safety ceiling).
  useEffect(() => {
    const hideNativeSplash = () => {
      if (splashHiddenRef.current) return;
      splashHiddenRef.current = true;
      try {
        SplashScreen.hide();
      } catch {
        void SplashScreen.hideAsync().catch(() => {});
      }
    };

    if (rootLaidOut) {
      let cancelled = false;
      const frame = requestAnimationFrame(() => {
        if (!cancelled) hideNativeSplash();
      });
      return () => {
        cancelled = true;
        cancelAnimationFrame(frame);
      };
    }

    const fallbackTimer = setTimeout(hideNativeSplash, 1200);
    return () => clearTimeout(fallbackTimer);
  }, [rootLaidOut]);

  // Listen for non-`/open` Universal / App Links (e.g. `bgos://reviews`).
  // Links targeting `bgos://open` or `https://bgos.site/open` mount `app/open.tsx` directly.
  useEffect(() => {
    const handleIncomingUrl = (rawUrl?: string | null) => {
      if (!rawUrl || rawUrl === lastHandledUrlRef.current || isBgosOpenRouteUrl(rawUrl)) return;
      const target = resolveBgosDeepLink(rawUrl);
      if (!target) return;
      lastHandledUrlRef.current = rawUrl;
      if (!isLoading && isAuthenticated && !onboardingRequired) {
        router.push(target as any);
      } else {
        pendingDeepLinkRef.current = target;
      }
    };

    void Linking.getInitialURL()
      .then((initial) => handleIncomingUrl(initial))
      .catch(() => {});

    const sub = Linking.addEventListener('url', (event) => {
      handleIncomingUrl(event?.url);
    });
    return () => {
      sub.remove();
    };
  }, [isLoading, isAuthenticated, onboardingRequired, router]);

  useEffect(() => {
    if (isLoading || !isAuthenticated || onboardingRequired) return;
    if (pendingDeepLinkRef.current) {
      const target = pendingDeepLinkRef.current;
      pendingDeepLinkRef.current = null;
      router.push(target as any);
    }
  }, [isLoading, isAuthenticated, onboardingRequired, router]);

  // Ensure default Android notification channel exists early on app startup
  useEffect(() => {
    if (Platform.OS === 'android' && !isExpoGoRuntime) {
      const Notifications = getNotificationsModule();
      if (!Notifications) return;
      void Notifications.setNotificationChannelAsync('default', {
        name: 'Customer & Lead Updates',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#009F50',
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (isLoading || !isAuthenticated || onboardingRequired || isExpoGoRuntime) return;
    const Notifications = getNotificationsModule();
    if (!Notifications) return;
    let active = true;
    let listener: { remove: () => void } | null = null;
    try {
      const receive = (response: NotificationResponse) => {
        if (!active) return;
        try {
          const destination = notificationDestination(response.notification.request.content.data || {});
          if (destination) router.push(destination);
        } catch {}
        void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      };
      listener = Notifications.addNotificationResponseReceivedListener(receive);
      void Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (response && active) receive(response);
        })
        .catch(() => {});
    } catch {}

    return () => {
      active = false;
      try {
        listener?.remove();
      } catch {}
    };
  }, [isLoading, isAuthenticated, onboardingRequired, router]);

  useEffect(() => {
    if (isLoading || !isAuthenticated || onboardingRequired) {
      pushSyncedRef.current = false;
      seenNotifIdsRef.current.clear();
      notifPollerReadyRef.current = false;
      return;
    }

    const syncPushIfNeeded = () => {
      if (!pushSyncedRef.current && Platform.OS !== 'web' && !isExpoGoRuntime) {
        void autoSyncPushToken(2)
          .then((ok) => {
            if (ok) pushSyncedRef.current = true;
          })
          .catch(() => {});
      }
    };
    syncPushIfNeeded();
    const removeTokenListener = registerPushTokenListener();

    let cancelled = false;
    const pollUnreadEscalations = async () => {
      if (cancelled || AppState.currentState === 'background') return;
      try {
        const res = await apiRequest<{
          notifications?: Array<{
            id: string;
            title?: string;
            message?: string;
            priority?: string;
            category?: string;
            createdAt?: string;
            metadataJson?: string | null;
          }>;
        }>('/api/notifications?filter=unread&limit=10');

        const rows = Array.isArray(res?.notifications) ? res.notifications : [];
        const isFirstRun = !notifPollerReadyRef.current;
        notifPollerReadyRef.current = true;

        const nowMs = Date.now();
        const freshEscalations: Array<{
          id: string;
          title: string;
          message: string;
          targetRoute: string;
          actionButtonLabel: string;
          meta: Record<string, unknown>;
          conversationId?: string;
          sessionId?: string;
        }> = [];

        for (const item of rows) {
          if (!item?.id || seenNotifIdsRef.current.has(item.id)) continue;
          seenNotifIdsRef.current.add(item.id);

          let meta: Record<string, unknown> = {};
          if (item.metadataJson) {
            try {
              meta = JSON.parse(item.metadataJson) as Record<string, unknown>;
            } catch {}
          }
          const isLiveChat =
            meta.source === 'live_chat_escalation' ||
            meta.source === 'live_chat_message' ||
            meta.source === 'public_chat_message' ||
            meta.source === 'public_chat' ||
            meta.sessionId ||
            meta.conversationId ||
            (item.category === 'customer' && (item.priority === 'urgent' || item.priority === 'high'));

          const isPostOrChecklistOrGrowth =
            (item as any).type === 'social_post' ||
            (item as any).type === 'daily_growth_tips' ||
            (typeof (item as any).type === 'string' && (item as any).type.startsWith('checklist_')) ||
            item.category === 'workflow' ||
            item.category === 'job';

          if (!isLiveChat && !isPostOrChecklistOrGrowth && item.priority !== 'high' && item.priority !== 'urgent') {
            continue;
          }

          const isChecklistOrGrowth =
            (item as any).type === 'social_post' ||
            (item as any).type === 'daily_growth_tips' ||
            (typeof (item as any).type === 'string' && (item as any).type.startsWith('checklist_'));

          const createdMs = item.createdAt ? new Date(item.createdAt).getTime() : nowMs;
          if (isFirstRun) {
            if (isChecklistOrGrowth) {
              // Surface unread daily checklist / growth advice from today (past 24h)
              if (Number.isFinite(createdMs) && nowMs - createdMs > 86_400_000) {
                continue;
              }
            } else if (Number.isFinite(createdMs) && nowMs - createdMs > 120_000) {
              continue;
            }
          }

          let targetRoute = '/inbox';
          let actionButtonLabel = 'Open Inbox';
          if ((item as any).type === 'social_post' || meta.route === '/(tabs)/marketing') {
            targetRoute = '/(tabs)/marketing';
            actionButtonLabel = 'View Posts';
          } else if ((item as any).type === 'daily_growth_tips') {
            targetRoute = typeof meta.route === 'string' ? meta.route : '/(tabs)/marketing';
            actionButtonLabel = typeof meta.actionLabel === 'string' ? (meta.actionLabel as string) : 'Open Studio';
          } else if (typeof (item as any).type === 'string' && (item as any).type.startsWith('checklist_')) {
            targetRoute = typeof meta.route === 'string' ? meta.route : '/(tabs)/tools';
            actionButtonLabel = typeof meta.actionLabel === 'string' ? (meta.actionLabel as string) : 'View Checklist';
          }

          freshEscalations.push({
            id: item.id,
            title: item.title || 'Notification',
            message: item.message || '',
            targetRoute,
            actionButtonLabel,
            meta,
            conversationId: typeof meta.conversationId === 'string' ? meta.conversationId : undefined,
            sessionId: typeof meta.sessionId === 'string' ? meta.sessionId : undefined,
          });
        }

        if (freshEscalations.length === 0 || cancelled) return;
        const latest = freshEscalations[0];
        const Notifications = getNotificationsModule();

        if (!isExpoGoRuntime && Notifications && Platform.OS !== 'web') {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: latest.title,
              body: latest.message,
              sound: 'default',
              data: {
                route: latest.targetRoute,
                conversationId: latest.conversationId,
                sessionId: latest.sessionId,
                ...latest.meta,
              },
            },
            trigger: null,
          }).catch(() => {});
        } else {
          Alert.alert(latest.title, latest.message, [
            { text: 'Later', style: 'cancel' },
            {
              text: latest.actionButtonLabel,
              onPress: () => {
                void apiRequest('/api/notifications', {
                  method: 'PATCH',
                  body: { id: latest.id, isRead: true },
                }).catch(() => {});
                router.push({
                  pathname: latest.targetRoute as any,
                  params: latest.conversationId
                    ? {
                        conversationId: latest.conversationId,
                        ...(latest.sessionId ? { sessionId: latest.sessionId } : {}),
                      }
                    : {},
                });
              },
            },
          ]);
        }
      } catch {}
    };

    void pollUnreadEscalations();
    const timer = setInterval(() => {
      void pollUnreadEscalations();
    }, 15_000);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncPushIfNeeded();
        void pollUnreadEscalations();
      }
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      removeTokenListener();
      sub.remove();
    };
  }, [isLoading, isAuthenticated, onboardingRequired, router]);

  return (
    <View
      style={{ flex: 1, backgroundColor: '#F7FAF8' }}
      onLayout={() => {
        if (!rootLaidOut) setRootLaidOut(true);
      }}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <RootErrorBoundary>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: '#F7FAF8' },
            }}
          >
          <Stack.Screen name="index" />
          <Stack.Screen name="login" />
          <Stack.Screen name="recover" />
          <Stack.Screen name="auth-callback" />
          <Stack.Screen name="setup" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="open" />
          <Stack.Screen name="gbp-callback" />
          <Stack.Screen name="inbox" />
          <Stack.Screen name="leads" />
          <Stack.Screen name="appointments" />
          <Stack.Screen name="submissions" />
          <Stack.Screen name="automations" />
          <Stack.Screen name="agents" />
          <Stack.Screen name="agent-studio" />
          <Stack.Screen name="virtual-cmo" />
          <Stack.Screen name="integrations" />
          <Stack.Screen name="growth" />
          <Stack.Screen name="qr-standee" />
          <Stack.Screen name="short-urls" />
          <Stack.Screen name="booking-page" />
          <Stack.Screen name="services-management" />
          <Stack.Screen name="food-menu-management" />
          <Stack.Screen name="products-management" />
          <Stack.Screen name="orders" />
          <Stack.Screen name="manage-profile" />
          <Stack.Screen name="my-plan" />
          <Stack.Screen name="keyword-planner" />
          <Stack.Screen name="seo-growth" />
          <Stack.Screen name="reply-settings" />
          <Stack.Screen name="growth-report" />
          <Stack.Screen name="campaign-planner" />
          <Stack.Screen name="whatsapp-campaigns" />
          <Stack.Screen name="whatsapp-playbook" />
          <Stack.Screen name="connectors" />
          <Stack.Screen name="citations" />
          <Stack.Screen name="select-profile" />
          <Stack.Screen name="team-management" />
          <Stack.Screen name="logo-management" />
          <Stack.Screen name="preferences" />
          <Stack.Screen name="help" />
          <Stack.Screen name="settings" />
        </Stack>
      </RootErrorBoundary>
    </SafeAreaProvider>
    {!splashOverlayDone && (
      <AnimatedSplashOverlay
        ready={appReady}
        displayFontFamily={fontsLoaded ? 'BgosDisplay' : undefined}
        onHidden={() => {
          setSplashOverlayDone(true);
          markSplashOverlaySettled();
        }}
      />
    )}
    </View>
  );
}
