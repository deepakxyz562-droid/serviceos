import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { resolveSafeBottomInset, resolveSafeTopInset } from '../lib/safe-area';

export const colors = {
  background: '#F7FAF9',
  surface: '#FFFFFF',
  ink: '#070B2D',
  muted: '#60758A',
  line: '#E2E8F0',
  brand: '#009F50',
  brandDark: '#008A45',
  brandSoft: '#E8F8EF',
  accent: '#34D399',
  hero: '#043B26',
  soft: '#E8F8EF',
  softHover: '#D1F0DE',
  success: '#168557',
  successSoft: '#E6F9EF',
  danger: '#BA3547',
  dangerSoft: '#FFF1F0',
  note: '#FFFBEB',
  noteBorder: '#FDE68A',
  noteText: '#B45309',
  // AI accent (✨ "AI Suggested", AI Actions, planned items) — design spec §Brand
  aiPurple: '#A855F7',
  aiPurpleSoft: '#F3E8FF',
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const iconSquircle = require('../../assets/icon-squircle.png');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const primaryLogo = require('../../assets/primary-logo.png');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const primaryLogoLight = require('../../assets/primary-logo-light.png');

export function Brand({ large = false, light = false }: { large?: boolean; light?: boolean }) {
  if (large) {
    return (
      <Image
        source={light ? primaryLogoLight : primaryLogo}
        style={{ width: 210, height: 102, resizeMode: 'contain' }}
        accessibilityIgnoresInvertColors
        alt="BGOS — Grow your local business"
      />
    );
  }

  return (
    <View style={[ui.row, { gap: 8 }]}>
      <Image
        source={iconSquircle}
        style={{ width: 32, height: 32, borderRadius: 8, resizeMode: 'contain' }}
        accessibilityIgnoresInvertColors
        alt="BGOS icon"
      />
      <Text
        style={{
          fontSize: 19,
          fontWeight: '900',
          color: light ? '#FFFFFF' : '#132238',
          letterSpacing: -0.4,
        }}
      >
        BGOS
      </Text>
    </View>
  );
}

import { useCanGoBack, useRouter, useSegments } from 'expo-router';

export function Screen({
  title = '',
  subtitle,
  children,
  refreshing = false,
  onRefresh,
  rightAction,
  headerIcon,
  showBack,
  onBack,
  showClose,
  onClose,
  customHeader,
  stickyHeader,
  extraTopPadding = 0,
  extraBottomPadding = 0,
  floatingAction,
  scrollable = true,
  scrollViewRef,
  hideNavBar = false,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void | Promise<unknown>;
  rightAction?: React.ReactNode;
  headerIcon?: React.ComponentProps<typeof MaterialIcons>['name'];
  showBack?: boolean;
  onBack?: () => void;
  showClose?: boolean;
  onClose?: () => void;
  customHeader?: React.ReactNode;
  stickyHeader?: React.ReactNode;
  extraTopPadding?: number;
  extraBottomPadding?: number;
  floatingAction?: React.ReactNode;
  scrollable?: boolean;
  scrollViewRef?: React.RefObject<ScrollView | null>;
  hideNavBar?: boolean;
}) {
  const router = useRouter();
  const routerCanGoBack = useCanGoBack();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const canBack = showBack !== undefined ? showBack : (onBack !== undefined || routerCanGoBack);
  const isInsideTabs = segments[0] === '(tabs)';

  function handleBack() {
    if (onBack) {
      try {
        if (router.canGoBack?.()) {
          onBack();
        } else {
          router.replace('/(tabs)');
        }
      } catch {
        router.replace('/(tabs)');
      }
    } else if (router.canGoBack?.()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }

  // Reliable top inset across iOS notch, Android display cutouts, and Modals
  const effectiveTopPadding = hideNavBar ? 0 : resolveSafeTopInset(insets.top, extraTopPadding);

  // Inside (tabs), TabLayout reserves system bottom inset; non-tab Stack screens must clear insets.bottom
  const floatingBottomOffset = isInsideTabs ? 12 : resolveSafeBottomInset(insets.bottom, 12) + 8;
  const floatingClearance = floatingAction ? 68 + (isInsideTabs ? 0 : floatingBottomOffset - 12) : 0;
  const bottomInset =
    (isInsideTabs ? 24 : resolveSafeBottomInset(insets.bottom, 16) + 24) +
    extraBottomPadding +
    floatingClearance;

  const hasPinnedNav = hideNavBar ? false : Boolean(stickyHeader || !customHeader);

  const pinnedNavBar = hideNavBar ? null : stickyHeader ? (
    stickyHeader
  ) : !customHeader ? (
    <View style={ui.navBar}>
      <View style={ui.navBarLeft}>
        {canBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            onPress={handleBack}
            style={({ pressed }) => [ui.navBackBtn, { opacity: pressed ? 0.65 : 1 }]}
          >
            <MaterialIcons name="chevron-left" size={24} color={colors.ink} />
          </Pressable>
        ) : headerIcon ? (
          <View style={ui.navIconTile}>
            <MaterialIcons name={headerIcon} size={18} color="#0B9042" />
          </View>
        ) : null}

        {title ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Text accessibilityRole="header" numberOfLines={1} style={ui.navTitle}>
              {title}
            </Text>
            {subtitle ? (
              <Text numberOfLines={1} style={{ fontSize: 11, color: '#64748B', fontWeight: '500', marginTop: -1 }}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : (
          <Brand />
        )}
      </View>

      <View style={ui.navBarRight}>
        {rightAction ? rightAction : null}
        {showClose ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            onPress={onClose || handleBack}
            style={({ pressed }) => [ui.navBackBtn, { opacity: pressed ? 0.65 : 1 }]}
          >
            <MaterialIcons name="close" size={20} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <SafeAreaView
      style={[
        ui.screen,
        {
          backgroundColor: hasPinnedNav ? '#FFFFFF' : colors.background,
          paddingTop: effectiveTopPadding,
        },
      ]}
      edges={['left', 'right']}
    >
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {pinnedNavBar}
        <View style={{ flex: 1, position: 'relative' }}>
          {scrollable ? (
            <ScrollView
              ref={scrollViewRef as any}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[ui.content, { paddingBottom: bottomInset }]}
              refreshControl={
                onRefresh ? (
                  <RefreshControl
                    refreshing={refreshing || pulling}
                    onRefresh={async () => {
                      setPulling(true);
                      try {
                        await onRefresh();
                      } finally {
                        setPulling(false);
                      }
                    }}
                    tintColor={colors.brand}
                  />
                ) : undefined
              }
            >
              {customHeader ? customHeader : null}
              {!hasPinnedNav && subtitle ? <Text style={ui.subtitle}>{subtitle}</Text> : null}
              <View style={ui.stack}>{children}</View>
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>
              {customHeader ? customHeader : null}
              {!hasPinnedNav && subtitle ? (
                <View style={{ paddingHorizontal: 16 }}>
                  <Text style={ui.subtitle}>{subtitle}</Text>
                </View>
              ) : null}
              <View style={{ flex: 1 }}>{children}</View>
            </View>
          )}

          {floatingAction ? (
            <View
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                left: 16,
                right: 16,
                bottom: floatingBottomOffset,
                zIndex: 40,
              }}
            >
              {floatingAction}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[ui.card, style]}>{children}</View>;
}

/**
 * Keyboard-safe bottom-sheet modal with backdrop keyboard dismiss, explicit
 * Done button for iOS numeric/phone pads, scrollable body, and pinned footer.
 */
export function BottomSheetModal({
  visible,
  onClose,
  title,
  titleIcon,
  headerExtra,
  footer,
  children,
  maxHeight = '88%',
  disableClose = false,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  titleIcon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  maxHeight?: `${number}%` | number;
  disableClose?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (!visible) {
      setKeyboardVisible(false);
      return;
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const subHide = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [visible]);

  const handleBackdropPress = () => {
    if (keyboardVisible) {
      Keyboard.dismiss();
      return;
    }
    if (!disableClose) onClose();
  };

  const handleClosePress = () => {
    Keyboard.dismiss();
    if (!disableClose) onClose();
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleBackdropPress}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, justifyContent: 'flex-end' }}
      >
        <Pressable
          accessibilityLabel={keyboardVisible ? 'Dismiss keyboard' : 'Close dialog'}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.5)' }]}
          onPress={handleBackdropPress}
        />
        <View
          style={[
            ui.sheetCard,
            {
              maxHeight,
              paddingBottom: keyboardVisible ? 12 : Math.max(insets.bottom, 16) + 4,
            },
          ]}
        >
          <View style={ui.sheetHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, paddingRight: 8 }}>
              {titleIcon}
              <Text style={ui.sheetTitle} numberOfLines={2}>
                {title}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {keyboardVisible ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss keyboard"
                  onPress={() => Keyboard.dismiss()}
                  style={ui.sheetDoneBtn}
                >
                  <Text style={ui.sheetDoneText}>Done</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
                disabled={disableClose}
                onPress={handleClosePress}
                style={{ opacity: disableClose ? 0.4 : 1, padding: 2 }}
              >
                <MaterialIcons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
          </View>

          {headerExtra}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={{ gap: 12, paddingBottom: 6 }}
          >
            {children}
          </ScrollView>

          {footer ? <View style={ui.sheetFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Action({
  label,
  onPress,
  disabled,
  secondary = false,
  danger = false,
  compact = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  danger?: boolean;
  compact?: boolean;
  icon?: React.ComponentProps<typeof MaterialIcons>['name'];
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.button,
        compact && { minHeight: 34, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
        secondary && ui.secondary,
        danger && { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: '#FFCCD0' },
        { opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: compact ? 4 : 6 }}>
        {icon ? (
          <MaterialIcons
            name={icon}
            size={compact ? 16 : 18}
            color={danger ? colors.danger : secondary ? colors.brand : '#FFFFFF'}
          />
        ) : null}
        <Text
          style={[
            ui.buttonText,
            compact && { fontSize: 12, fontWeight: '700' },
            secondary && { color: colors.brand },
            danger && { color: colors.danger },
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function Chip({
  label,
  count,
  selected,
  onPress,
}: {
  label: string;
  count?: number | string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        ui.chip,
        selected && { backgroundColor: colors.brand, borderColor: colors.brand },
      ]}
    >
      <Text style={{ color: selected ? '#FFFFFF' : colors.muted, fontSize: 13, fontWeight: '600' }}>
        {label}
        {count !== undefined ? ` (${count})` : ''}
      </Text>
    </Pressable>
  );
}

export function Avatar({ name, size = 42 }: { name: string; size?: number }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase() || '?';
  return (
    <View style={[ui.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={{ color: colors.brand, fontWeight: '700', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function Badge({
  label,
  success = false,
  danger = false,
  accent = false,
}: {
  label: string;
  success?: boolean;
  danger?: boolean;
  accent?: boolean;
}) {
  const bg = danger
    ? colors.dangerSoft
    : success
    ? colors.successSoft
    : accent
    ? colors.brandSoft
    : colors.soft;
  const textColor = danger
    ? colors.danger
    : success
    ? colors.success
    : accent
    ? colors.brandDark
    : colors.brand;

  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
      <Text style={{ color: textColor, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function MetricCard({
  value,
  label,
  trend,
  trendPositive,
  icon,
}: {
  value: string | number;
  label: string;
  trend?: string;
  trendPositive?: boolean;
  icon?: React.ComponentProps<typeof MaterialIcons>['name'];
}) {
  return (
    <View style={[ui.card, { flex: 1, minWidth: '46%', padding: 16 }]}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Text style={ui.metric}>{value}</Text>
        {icon ? (
          <View style={[ui.iconTile, { width: 34, height: 34 }]}>
            <MaterialIcons name={icon} size={18} color={colors.brand} />
          </View>
        ) : null}
      </View>
      <View style={[ui.row, { justifyContent: 'space-between', marginTop: 4 }]}>
        <Text style={ui.caption}>{label}</Text>
        {trend ? (
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              color: trendPositive ? colors.success : colors.danger,
            }}
          >
            {trend}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function MeterBar({
  label,
  current,
  max,
  unit = '',
}: {
  label: string;
  current: number;
  max: number;
  unit?: string;
}) {
  const pct = Math.min(100, Math.max(0, Math.round((current / (max || 1)) * 100)));
  return (
    <View style={{ gap: 6 }}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Text style={ui.label}>{label}</Text>
        <Text style={ui.caption}>
          {current.toLocaleString()} / {max.toLocaleString()} {unit} ({pct}%)
        </Text>
      </View>
      <View style={ui.meterTrack}>
        <View style={[ui.meterFill, { width: `${pct}%`, backgroundColor: pct > 90 ? colors.danger : colors.brand }]} />
      </View>
    </View>
  );
}

export function MenuRow({
  title,
  detail,
  icon = 'chevron-right',
  badge,
  onPress,
}: {
  title: string;
  detail?: string;
  icon?: React.ComponentProps<typeof MaterialIcons>['name'];
  badge?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [ui.menuRow, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={ui.iconTile}>
        <MaterialIcons name={icon} size={22} color={colors.brand} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={ui.heading}>{title}</Text>
        {detail ? <Text style={ui.caption}>{detail}</Text> : null}
      </View>
      {badge ? <Badge label={badge} /> : null}
      <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

export function Field({
  label,
  rightElement,
  ...props
}: TextInputProps & { label: string; rightElement?: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>{label}</Text>
      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.muted}
          {...props}
          style={[
            ui.input,
            rightElement ? { paddingRight: 44 } : null,
            props.multiline && { minHeight: 96, textAlignVertical: 'top' },
            props.style,
          ]}
        />
        {rightElement ? (
          <View
            style={{
              position: 'absolute',
              right: 12,
              top: 0,
              bottom: 0,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            {rightElement}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function Empty({
  title,
  detail,
  actionLabel,
  onAction,
}: {
  title: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card style={{ alignItems: 'center', textAlign: 'center', paddingVertical: 28 }}>
      <View style={[ui.iconTile, { width: 56, height: 56, borderRadius: 28, marginBottom: 12 }]}>
        <MaterialIcons name="inbox" size={30} color={colors.brand} />
      </View>
      <Text style={[ui.heading, { fontSize: 17 }]}>{title}</Text>
      <Text style={[ui.body, { textAlign: 'center', maxWidth: 300, marginTop: 4 }]}>{detail}</Text>
      {actionLabel && onAction ? (
        <View style={{ marginTop: 14, width: '100%' }}>
          <Action label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </Card>
  );
}

export function Loading() {
  return <ActivityIndicator accessibilityLabel="Loading" color={colors.brand} style={{ padding: 30 }} />;
}

export function ErrorNotice({ message, retry }: { message: string | null; retry?: () => void }) {
  return message ? (
    <View accessibilityRole="alert" style={ui.error}>
      <View style={[ui.row, { gap: 8 }]}>
        <MaterialIcons name="error-outline" size={20} color={colors.danger} />
        <Text style={{ color: colors.danger, flex: 1, lineHeight: 20, fontSize: 13, fontWeight: '500' }}>
          {message}
        </Text>
      </View>
      {retry ? <Action label="Try again" secondary onPress={retry} /> : null}
    </View>
  ) : null;
}

export function AudioScrubber({ durationSec, onPlay }: { durationSec?: number; onPlay?: () => void }) {
  return (
    <Card>
      <Text style={ui.caption}>{durationSec == null ? 'Duration unavailable' : `${Math.max(0, Math.round(durationSec))} seconds`}</Text>
      {onPlay ? <Action label="Open recording" icon="play-arrow" onPress={onPlay} /> : <Text style={ui.body}>Recording playback is unavailable here.</Text>}
    </Card>
  );
}

export function DialpadGrid({
  onDigit,
  onDelete,
  onCall,
}: {
  onDigit: (digit: string) => void;
  onDelete: () => void;
  onCall: () => void;
}) {
  const keys = [
    { num: '1', sub: '' },
    { num: '2', sub: 'ABC' },
    { num: '3', sub: 'DEF' },
    { num: '4', sub: 'GHI' },
    { num: '5', sub: 'JKL' },
    { num: '6', sub: 'MNO' },
    { num: '7', sub: 'PQRS' },
    { num: '8', sub: 'TUV' },
    { num: '9', sub: 'WXYZ' },
    { num: '*', sub: '' },
    { num: '0', sub: '+' },
    { num: '#', sub: '' },
  ];

  return (
    <View style={{ width: '100%', maxWidth: 320, alignSelf: 'center', gap: 14 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14 }}>
        {keys.map((k) => (
          <Pressable
            key={k.num}
            accessibilityRole="button"
            onPress={() => onDigit(k.num)}
            style={({ pressed }) => [
              ui.dialKey,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={{ fontSize: 24, fontWeight: '700', color: colors.ink }}>{k.num}</Text>
            {k.sub ? <Text style={{ fontSize: 9, fontWeight: '700', color: colors.muted }}>{k.sub}</Text> : null}
          </Pressable>
        ))}
      </View>
      <View style={[ui.row, { justifyContent: 'space-around', marginTop: 10 }]}>
        <View style={{ width: 62 }} />
        <Pressable
          accessibilityRole="button"
          onPress={onCall}
          style={({ pressed }) => [
            ui.dialCallButton,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <MaterialIcons name="call" size={28} color="#FFFFFF" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onDelete}
          style={({ pressed }) => [
            { width: 62, height: 62, alignItems: 'center', justifyContent: 'center' },
            { opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <MaterialIcons name="backspace" size={24} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
}

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 16, paddingTop: 12, maxWidth: 760, width: '100%', alignSelf: 'center' },
  navBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navBarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  navBarRight: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 0,
  },
  navIconTile: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  topbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand },
  title: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  subtitle: { fontSize: 12.5, lineHeight: 18, color: colors.muted, marginBottom: 12 },
  stack: { gap: 14 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  heading: { fontSize: 15, fontWeight: '700', color: colors.ink },
  body: { fontSize: 14, lineHeight: 21, color: colors.muted },
  caption: { fontSize: 12, lineHeight: 17, color: colors.muted },
  metric: { fontSize: 28, fontWeight: '800', color: colors.ink, letterSpacing: -0.8 },
  label: { fontSize: 12, fontWeight: '600', color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    padding: 12,
    minHeight: 48,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 15,
  },
  button: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  secondary: { backgroundColor: colors.soft, borderWidth: 1, borderColor: colors.softHover },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  error: { padding: 14, backgroundColor: colors.dangerSoft, borderRadius: 12, gap: 10 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  avatar: {
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.softHover,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  iconTile: {
    width: 42,
    height: 42,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  meterTrack: {
    height: 8,
    backgroundColor: colors.line,
    borderRadius: 4,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 4,
  },
  dialKey: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialCallButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.success,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
    flexShrink: 1,
  },
  sheetDoneBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.softHover,
  },
  sheetDoneText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.brandDark,
  },
  sheetFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentedPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 9,
  },
  segmentedPillActive: {
    backgroundColor: '#E8F8EF',
  },
  segmentedLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748B',
  },
  segmentedLabelActive: {
    color: '#009F50',
    fontWeight: '800',
  },
  searchPillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
  },
  searchPillInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#0F172A',
    paddingVertical: 0,
  },
  cleanListGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  cleanListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  cleanRowIconTile: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});

export function SegmentedBar<T extends string>({
  items,
  value,
  onChange,
  style,
}: {
  items: ReadonlyArray<{
    key: T;
    label: string;
    icon?: React.ComponentProps<typeof MaterialIcons>['name'];
  }>;
  value: T;
  onChange: (key: T) => void;
  style?: object;
}) {
  return (
    <View style={[ui.segmentedTrack, style]}>
      {items.map((item) => {
        const active = value === item.key;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(item.key)}
            style={[ui.segmentedPill, active && ui.segmentedPillActive]}
          >
            {item.icon ? (
              <MaterialIcons
                name={item.icon}
                size={15}
                color={active ? colors.brand : '#64748B'}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={[ui.segmentedLabel, active && ui.segmentedLabelActive]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SearchPill({
  value,
  onChangeText,
  placeholder = 'Search…',
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
}) {
  return (
    <View style={ui.searchPillWrap}>
      <MaterialIcons name="search" size={18} color="#94A3B8" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94A3B8"
        style={ui.searchPillInput}
        returnKeyType="search"
      />
      {value.length > 0 ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={8}>
          <MaterialIcons name="close" size={17} color="#94A3B8" />
        </Pressable>
      ) : null}
    </View>
  );
}

export function CleanListGroup({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  return <View style={[ui.cleanListGroup, style]}>{children}</View>;
}

export function CleanListRow({
  icon,
  iconColor = colors.brand,
  iconBg = colors.brandSoft,
  title,
  subtitle,
  right,
  isLast = false,
  onPress,
}: {
  icon?: React.ComponentProps<typeof MaterialIcons>['name'];
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  isLast?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        ui.cleanListRow,
        isLast && { borderBottomWidth: 0 },
        pressed && onPress && { backgroundColor: '#F8FAFC' },
      ]}
    >
      {icon ? (
        <View style={[ui.cleanRowIconTile, { backgroundColor: iconBg }]}>
          <MaterialIcons name={icon} size={20} color={iconColor} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={{ fontSize: 12, color: '#64748B' }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? <MaterialIcons name="chevron-right" size={19} color="#94A3B8" />}
    </Pressable>
  );
}
