import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
import { markSplashOverlayActive, markSplashOverlaySettled } from '../../lib/startup-gate';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const brandMarkImg = require('../../../assets/brand-mark.png');

interface AnimatedSplashOverlayProps {
  /** True once fonts, auth state, and root layout have finished initializing. */
  ready: boolean;
  /** Optional display font family name once loaded (falls back gracefully). */
  displayFontFamily?: string;
  /** Invoked after the fade-out animation finishes so the overlay can unmount. */
  onHidden: () => void;
}

const MIN_SPLASH_SHOWCASE_MS = 1150;
const MAX_SPLASH_WAIT_MS = 3500;
const FADE_OUT_MS = 280;

/**
 * Branded animated launch overlay that takes over smoothly from the native
 * Android/iOS splash screen (matching #F7FAF8 + centered mascot) and runs a
 * polished entrance before fading cleanly into the active screen.
 */
export function AnimatedSplashOverlay({
  ready,
  displayFontFamily,
  onHidden,
}: AnimatedSplashOverlayProps) {
  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;

  const mascotScale = useRef(new Animated.Value(0.92)).current;
  const mascotFloatY = useRef(new Animated.Value(0)).current;
  const haloScale = useRef(new Animated.Value(0.85)).current;
  const haloOpacity = useRef(new Animated.Value(0.35)).current;

  const wordmarkOpacity = useRef(new Animated.Value(0)).current;
  const wordmarkTranslateY = useRef(new Animated.Value(14)).current;
  const pillOpacity = useRef(new Animated.Value(0)).current;
  const pillTranslateY = useRef(new Animated.Value(10)).current;

  const shimmerX = useRef(new Animated.Value(-56)).current;

  const [dismissing, setDismissing] = useState(false);

  const minElapsedRef = useRef(false);
  const readyRef = useRef(ready);
  const dismissedRef = useRef(false);
  const hiddenNotifiedRef = useRef(false);
  const dismissFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onHiddenRef = useRef(onHidden);

  readyRef.current = ready;
  onHiddenRef.current = onHidden;

  const notifyHidden = useRef(() => {
    if (hiddenNotifiedRef.current) return;
    hiddenNotifiedRef.current = true;
    if (dismissFallbackTimerRef.current) {
      clearTimeout(dismissFallbackTimerRef.current);
      dismissFallbackTimerRef.current = null;
    }
    markSplashOverlaySettled();
    onHiddenRef.current();
  }).current;

  const triggerDismiss = useRef(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setDismissing(true);
    dismissFallbackTimerRef.current = setTimeout(() => {
      notifyHidden();
    }, FADE_OUT_MS + 180);
    Animated.parallel([
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: FADE_OUT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(containerScale, {
        toValue: 1.03,
        duration: FADE_OUT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      notifyHidden();
    });
  }).current;

  useEffect(() => {
    // 1. Entrance choreography: crisp mascot spring + staggered typography fade-in
    const entrance = Animated.parallel([
      Animated.spring(mascotScale, {
        toValue: 1,
        tension: 65,
        friction: 8,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(90),
        Animated.parallel([
          Animated.timing(wordmarkOpacity, {
            toValue: 1,
            duration: 380,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(wordmarkTranslateY, {
            toValue: 0,
            duration: 380,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
      Animated.sequence([
        Animated.delay(210),
        Animated.parallel([
          Animated.timing(pillOpacity, {
            toValue: 1,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(pillTranslateY, {
            toValue: 0,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
    ]);

    // 2. Gentle ambient loops while initializing
    const mascotFloatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(mascotFloatY, {
          toValue: -6,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(mascotFloatY, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const haloPulseLoop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(haloScale, {
            toValue: 1.14,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(haloOpacity, {
            toValue: 0.72,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(haloScale, {
            toValue: 0.9,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(haloOpacity, {
            toValue: 0.32,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ]),
    );

    const shimmerLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerX, {
          toValue: 132,
          duration: 900,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(shimmerX, {
          toValue: -56,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );

    markSplashOverlayActive();
    entrance.start();
    mascotFloatLoop.start();
    haloPulseLoop.start();
    shimmerLoop.start();

    const minTimer = setTimeout(() => {
      minElapsedRef.current = true;
      if (readyRef.current) {
        triggerDismiss();
      }
    }, MIN_SPLASH_SHOWCASE_MS);

    const safetyTimer = setTimeout(() => {
      triggerDismiss();
    }, MAX_SPLASH_WAIT_MS);

    return () => {
      clearTimeout(minTimer);
      clearTimeout(safetyTimer);
      if (dismissFallbackTimerRef.current) {
        clearTimeout(dismissFallbackTimerRef.current);
        dismissFallbackTimerRef.current = null;
      }
      markSplashOverlaySettled();
      entrance.stop();
      mascotFloatLoop.stop();
      haloPulseLoop.stop();
      shimmerLoop.stop();
    };
  }, [
    haloOpacity,
    haloScale,
    mascotFloatY,
    mascotScale,
    pillOpacity,
    pillTranslateY,
    shimmerX,
    triggerDismiss,
    wordmarkOpacity,
    wordmarkTranslateY,
  ]);

  useEffect(() => {
    if (ready && minElapsedRef.current) {
      triggerDismiss();
    }
  }, [ready, triggerDismiss]);

  return (
    <Animated.View
      pointerEvents={ready || dismissing ? 'none' : 'auto'}
      accessibilityLabel="Loading BGOS"
      style={[
        styles.overlay,
        {
          opacity: containerOpacity,
          transform: [{ scale: containerScale }],
        },
      ]}
    >
      {/* Subtle decorative corner glow */}
      <View style={styles.topGlow} />
      <View style={styles.bottomGlow} />

      <View style={styles.centerContent}>
        {/* Animated Halo + Mascot */}
        <View style={styles.logoStage}>
          <Animated.View
            style={[
              styles.outerHalo,
              {
                opacity: haloOpacity,
                transform: [{ scale: haloScale }],
              },
            ]}
          />
          <View style={styles.innerHalo} />
          <Animated.View
            style={{
              transform: [{ scale: mascotScale }, { translateY: mascotFloatY }],
            }}
          >
            <Image
              source={brandMarkImg}
              style={styles.brandMark}
              resizeMode="contain"
              alt="BGOS mascot"
              accessibilityLabel="BGOS mascot"
            />
          </Animated.View>
        </View>

        {/* Wordmark & Tagline */}
        <Animated.View
          style={[
            styles.titleBlock,
            {
              opacity: wordmarkOpacity,
              transform: [{ translateY: wordmarkTranslateY }],
            },
          ]}
        >
          <View style={styles.wordmarkRow}>
            <Text
              style={[
                styles.wordmark,
                displayFontFamily ? { fontFamily: displayFontFamily } : null,
              ]}
            >
              BGOS
            </Text>
            <View style={styles.wordmarkPulseDot} />
          </View>
          <Text style={styles.subtitle}>Grow Your Local Business.</Text>
        </Animated.View>

        {/* Category Pill & Progress Track */}
        <Animated.View
          style={[
            styles.footerBlock,
            {
              opacity: pillOpacity,
              transform: [{ translateY: pillTranslateY }],
            },
          ]}
        >
          <View style={styles.osPill}>
            <Text style={styles.osPillText}>BUSINESS GROWTH OS</Text>
          </View>

          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressThumb,
                { transform: [{ translateX: shimmerX }] },
              ]}
            />
          </View>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9999,
    backgroundColor: '#F7FAF8',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  topGlow: {
    position: 'absolute',
    top: -120,
    right: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  bottomGlow: {
    position: 'absolute',
    bottom: -140,
    left: -100,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(0, 159, 80, 0.06)',
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  logoStage: {
    width: 196,
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  outerHalo: {
    position: 'absolute',
    width: 184,
    height: 184,
    borderRadius: 92,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
  },
  innerHalo: {
    position: 'absolute',
    width: 152,
    height: 152,
    borderRadius: 76,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.18)',
  },
  brandMark: {
    width: 148,
    height: 148,
  },
  titleBlock: {
    alignItems: 'center',
    marginBottom: 14,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  wordmark: {
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: -1,
    color: '#0F172A',
  },
  wordmarkPulseDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#009F50',
    marginTop: 10,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
    letterSpacing: 0.1,
  },
  footerBlock: {
    alignItems: 'center',
    gap: 24,
  },
  osPill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  osPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.2,
    color: '#047857',
  },
  progressTrack: {
    width: 128,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressThumb: {
    width: 56,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#009F50',
  },
});
