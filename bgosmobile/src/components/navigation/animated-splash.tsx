import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mascotMark = require('../../../assets/brand-mark.png');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const primaryLogo = require('../../../assets/primary-logo.png');

interface AnimatedSplashProps {
  ready: boolean;
}

/**
 * Animated Launch Splash matching the official BGOS brand kit:
 * - Robot mascot with energetic peek & subtle floating breathing animation
 * - Bold BGOS growth lockup & "Grow Your Local Business." tagline
 * - "BUSINESS GROWTH OS" tracking subtitle
 * - Smooth rotating green circular progress spinner
 * - Fluid entrance and seamless exit fade-out once session settles
 */
export function AnimatedSplash({ ready }: AnimatedSplashProps) {
  const [dismissed, setDismissed] = useState(false);
  const [minHoldDone, setMinHoldDone] = useState(false);

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;
  const mascotScale = useRef(new Animated.Value(0.72)).current;
  const mascotOpacity = useRef(new Animated.Value(0)).current;
  const mascotTranslateY = useRef(new Animated.Value(24)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(16)).current;
  const spinnerOpacity = useRef(new Animated.Value(0)).current;
  const spinValue = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(0.92)).current;
  const pulseOpacity = useRef(new Animated.Value(0.24)).current;
  const exitStarted = useRef(false);

  // Entry choreography + spinner rotation + minimum brand hold timer
  useEffect(() => {
    let mounted = true;
    let pulseLoop: Animated.CompositeAnimation | null = null;
    let spinLoop: Animated.CompositeAnimation | null = null;
    let floatLoop: Animated.CompositeAnimation | null = null;

    const holdTimer = setTimeout(() => {
      if (mounted) setMinHoldDone(true);
    }, 950);

    // Safety fail-safe so launch screen can never stall even if offline/slow
    const maxTimer = setTimeout(() => {
      if (mounted) setMinHoldDone(true);
    }, 2500);

    // Spinner continuous 360-degree rotation
    spinLoop = Animated.loop(
      Animated.timing(spinValue, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spinLoop.start();

    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!mounted) return;
        if (reduced) {
          mascotScale.setValue(1);
          mascotOpacity.setValue(1);
          mascotTranslateY.setValue(0);
          textOpacity.setValue(1);
          textTranslateY.setValue(0);
          spinnerOpacity.setValue(1);
          return;
        }

        // 1. Mascot spring entry
        Animated.parallel([
          Animated.spring(mascotScale, {
            toValue: 1,
            tension: 60,
            friction: 7,
            useNativeDriver: true,
          }),
          Animated.timing(mascotOpacity, {
            toValue: 1,
            duration: 420,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(mascotTranslateY, {
            toValue: 0,
            duration: 450,
            easing: Easing.out(Easing.back(1.5)),
            useNativeDriver: true,
          }),
        ]).start(() => {
          if (!mounted) return;
          // Idle floating peek animation on mascot
          floatLoop = Animated.loop(
            Animated.sequence([
              Animated.timing(mascotTranslateY, {
                toValue: -5,
                duration: 1200,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
              Animated.timing(mascotTranslateY, {
                toValue: 0,
                duration: 1200,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
            ]),
          );
          floatLoop.start();
        });

        // 2. Brand lockup and tagline entrance
        Animated.parallel([
          Animated.timing(textOpacity, {
            toValue: 1,
            duration: 420,
            delay: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(textTranslateY, {
            toValue: 0,
            duration: 420,
            delay: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start();

        // 3. Spinner and footer entrance
        Animated.timing(spinnerOpacity, {
          toValue: 1,
          duration: 380,
          delay: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();

        // Subtle background halo pulse
        pulseLoop = Animated.loop(
          Animated.sequence([
            Animated.parallel([
              Animated.timing(pulseScale, {
                toValue: 1.22,
                duration: 1200,
                easing: Easing.out(Easing.sin),
                useNativeDriver: true,
              }),
              Animated.timing(pulseOpacity, {
                toValue: 0.05,
                duration: 1200,
                easing: Easing.out(Easing.sin),
                useNativeDriver: true,
              }),
            ]),
            Animated.parallel([
              Animated.timing(pulseScale, {
                toValue: 0.94,
                duration: 1000,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
              Animated.timing(pulseOpacity, {
                toValue: 0.24,
                duration: 1000,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
            ]),
          ]),
        );
        pulseLoop.start();
      })
      .catch(() => {
        mascotScale.setValue(1);
        mascotOpacity.setValue(1);
        mascotTranslateY.setValue(0);
        textOpacity.setValue(1);
        textTranslateY.setValue(0);
        spinnerOpacity.setValue(1);
      });

    return () => {
      mounted = false;
      clearTimeout(holdTimer);
      clearTimeout(maxTimer);
      pulseLoop?.stop();
      spinLoop?.stop();
      floatLoop?.stop();
    };
  }, [mascotOpacity, mascotScale, mascotTranslateY, pulseOpacity, pulseScale, spinValue, spinnerOpacity, textOpacity, textTranslateY]);

  // Exit fade-out once both minHoldDone & ready are met
  useEffect(() => {
    if (!ready || !minHoldDone || exitStarted.current) return;
    exitStarted.current = true;

    Animated.parallel([
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(containerScale, {
        toValue: 1.03,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setDismissed(true);
      else setDismissed(true);
    });
  }, [ready, minHoldDone, containerOpacity, containerScale]);

  if (dismissed) return null;

  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View
      pointerEvents="auto"
      accessibilityElementsHidden={false}
      style={[
        styles.overlay,
        {
          opacity: containerOpacity,
          transform: [{ scale: containerScale }],
        },
      ]}
    >
      {/* Mint & Emerald Ambient Glows */}
      <View style={styles.topGlow} />
      <View style={styles.bottomGlow} />

      <View style={styles.centerBlock}>
        {/* Animated Mascot with Glowing Halo Ring */}
        <View style={styles.mascotWrap}>
          <Animated.View
            style={[
              styles.haloRing,
              {
                opacity: pulseOpacity,
                transform: [{ scale: pulseScale }],
              },
            ]}
          />
          <Animated.View
            style={{
              opacity: mascotOpacity,
              transform: [
                { scale: mascotScale },
                { translateY: mascotTranslateY },
              ],
            }}
          >
            <Image
              source={mascotMark}
              style={styles.mascotImage}
              accessibilityIgnoresInvertColors
              alt="BGOS Mascot"
            />
          </Animated.View>
        </View>

        {/* Wordmark & Tagline */}
        <Animated.View
          style={{
            alignItems: 'center',
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
        >
          <View style={styles.brandRow}>
            <Text style={styles.wordmark}>BG</Text>
            <View style={styles.arrowCircle}>
              <Text style={styles.arrowIcon}>↗</Text>
            </View>
            <Text style={styles.wordmark}>S</Text>
          </View>
          <Text style={styles.tagline}>Grow Your Local Business.</Text>
        </Animated.View>
      </View>

      {/* Footer: BUSINESS GROWTH OS + Animated Circular Spinner */}
      <Animated.View style={[styles.footer, { opacity: spinnerOpacity }]}>
        <Text style={styles.footerText}>BUSINESS GROWTH OS</Text>
        <Animated.View
          style={[
            styles.spinnerArc,
            {
              transform: [{ rotate: spin }],
            },
          ]}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    backgroundColor: '#F8FAF9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  topGlow: {
    position: 'absolute',
    top: -100,
    right: -60,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(0, 159, 80, 0.08)',
  },
  bottomGlow: {
    position: 'absolute',
    bottom: -120,
    left: -70,
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: 'rgba(52, 211, 153, 0.09)',
  },
  centerBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 40,
  },
  mascotWrap: {
    width: 170,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  haloRing: {
    position: 'absolute',
    width: 154,
    height: 154,
    borderRadius: 50,
    backgroundColor: 'rgba(0, 159, 80, 0.18)',
  },
  mascotImage: {
    width: 148,
    height: 148,
    resizeMode: 'contain',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  wordmark: {
    fontSize: 42,
    fontWeight: '900',
    color: '#1E293B',
    letterSpacing: -1,
  },
  arrowCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#009F50',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 3,
  },
  arrowIcon: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 25,
    textAlign: 'center',
  },
  tagline: {
    fontSize: 15,
    fontWeight: '600',
    color: '#475569',
    letterSpacing: -0.2,
  },
  footer: {
    position: 'absolute',
    bottom: 54,
    alignItems: 'center',
    gap: 16,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  spinnerArc: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2.8,
    borderColor: '#009F50',
    borderTopColor: 'transparent',
    borderRightColor: 'rgba(0, 159, 80, 0.3)',
  },
});
