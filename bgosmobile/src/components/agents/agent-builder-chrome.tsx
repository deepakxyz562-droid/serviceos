import React from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../ui';
import type { AgentStudioTab } from './agent-templates';

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=200&auto=format&fit=crop&q=80';

/**
 * Jotform-style 3-tab Agent Builder navigation bar (`BUILD | TRAIN | PUBLISH`)
 * with quick live-preview eye toggle.
 */
export function AgentBuilderBar({
  activeTab,
  onSelectTab,
  isTestActive,
  onToggleTestEye,
}: {
  activeTab: AgentStudioTab;
  onSelectTab: (tab: AgentStudioTab) => void;
  isTestActive: boolean;
  onToggleTestEye: () => void;
}) {
  const tabs: Array<{ key: AgentStudioTab; label: string }> = [
    { key: 'build', label: 'BUILD' },
    { key: 'train', label: 'TRAIN' },
    { key: 'publish', label: 'PUBLISH' },
  ];

  return (
    <View style={styles.builderBar}>
      <View style={styles.builderTabsWrap}>
        {tabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => onSelectTab(t.key)}
              style={[styles.builderTabBtn, active ? styles.builderTabBtnActive : null]}
            >
              <Text style={[styles.builderTabLabel, active ? styles.builderTabLabelActive : null]}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Toggle Test Chat Preview"
        onPress={onToggleTestEye}
        style={[styles.eyeSwitchPill, isTestActive ? styles.eyeSwitchPillActive : null]}
      >
        <MaterialIcons
          name={isTestActive ? 'visibility' : 'visibility-off'}
          size={15}
          color={isTestActive ? '#FFFFFF' : '#64748B'}
        />
        <View style={[styles.eyeKnob, isTestActive ? styles.eyeKnobActive : null]} />
      </Pressable>
    </View>
  );
}

/**
 * Reusable dark list row matching Jotform's `TRAIN` & `PUBLISH` menus.
 */
export function AgentDarkMenuRow({
  icon,
  title,
  subtitle,
  badge,
  badgeTone = 'neutral',
  isLast = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  subtitle: string;
  badge?: string | null;
  badgeTone?: 'success' | 'neutral' | 'info';
  isLast?: boolean;
  onPress: () => void;
}) {
  const pillStyle =
    badgeTone === 'success'
      ? { bg: '#ECFDF5', text: '#047857' }
      : badgeTone === 'info'
        ? { bg: '#EFF6FF', text: '#1D4ED8' }
        : { bg: '#F1F5F9', text: '#475569' };

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.darkRow,
        isLast ? { borderBottomWidth: 0 } : null,
        pressed ? { backgroundColor: '#F8FAFC' } : null,
      ]}
    >
      <View style={styles.darkRowIcon}>
        <MaterialIcons name={icon} size={20} color="#0F172A" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={styles.darkRowTitle}>{title}</Text>
          {badge ? (
            <View style={[styles.darkRowBadge, { backgroundColor: pillStyle.bg }]}>
              <Text style={[styles.darkRowBadgeText, { color: pillStyle.text }]}>{badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.darkRowSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <MaterialIcons name="chevron-right" size={18} color="#94A3B8" />
    </Pressable>
  );
}

/**
 * Sub-view back bar inside `TRAIN` or `PUBLISH` drilldowns.
 */
export function AgentSubViewHeader({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onBack} style={styles.subViewBar}>
      <MaterialIcons name="chevron-left" size={22} color="#0F172A" />
      <Text style={styles.subViewTitle}>{title}</Text>
    </Pressable>
  );
}

/**
 * Jotform-style My Agents / Quick Action bottom sheet (`Conversations`, `View`, `Edit`, `Share`, `Toggle Live`).
 */
export function AgentQuickSheetModal({
  visible,
  agentName,
  avatarUrl,
  isLive,
  onClose,
  onOpenConversations,
  onViewLive,
  onOpenBuild,
  onOpenShare,
  onToggleLive,
  onResetChatbot,
}: {
  visible: boolean;
  agentName: string;
  avatarUrl?: string | null;
  isLive: boolean;
  onClose: () => void;
  onOpenConversations: () => void;
  onViewLive: () => void;
  onOpenBuild: () => void;
  onOpenShare: () => void;
  onToggleLive: () => void;
  onResetChatbot?: () => void;
}) {
  const actions: Array<{
    icon: React.ComponentProps<typeof MaterialIcons>['name'];
    label: string;
    onPress: () => void;
    tone?: 'danger' | 'default';
  }> = [
    { icon: 'forum', label: 'Conversations', onPress: onOpenConversations },
    { icon: 'visibility', label: 'View Live Agent', onPress: onViewLive },
    { icon: 'edit', label: 'Edit Persona & Greeting', onPress: onOpenBuild },
    { icon: 'share', label: 'Share Link & QR Code', onPress: onOpenShare },
    ...(onResetChatbot
      ? [
          {
            icon: 'restart-alt' as const,
            label: 'Reset Chatbot (GBP & Website)',
            onPress: onResetChatbot,
            tone: 'danger' as const,
          },
        ]
      : []),
    {
      icon: isLive ? 'pause-circle-outline' : 'play-circle-outline',
      label: isLive ? 'Pause Live Chat' : 'Enable Live Chat',
      onPress: onToggleLive,
      tone: isLive ? 'danger' : 'default',
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable style={styles.sheetContainer} onPress={() => {}}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Image
              source={{ uri: avatarUrl || DEFAULT_AVATAR }}
              style={styles.sheetAvatar}
            />
            <Text style={styles.sheetAgentTitle} numberOfLines={1}>
              {agentName}
            </Text>
          </View>
          {actions.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                item.onPress();
              }}
              style={({ pressed }) => [styles.sheetRow, pressed ? { backgroundColor: '#F8FAFC' } : null]}
            >
              <MaterialIcons
                name={item.icon}
                size={21}
                color={item.tone === 'danger' ? '#DC2626' : '#334155'}
              />
              <Text
                style={[
                  styles.sheetRowLabel,
                  item.tone === 'danger' ? { color: '#DC2626' } : null,
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Centered realistic WhatsApp / Website preview phone frame with floating
 * `Edit Mode | Test Mode` pill toggle matching Jotform's BUILD screen.
 */
export function AgentBuildPreview({
  agentName,
  roleTitle,
  avatarUrl,
  welcomeGreeting,
  previewChannel,
  onChangeChannel,
  buildMode,
  onChangeBuildMode,
  messages,
  testing,
  testInput,
  onChangeTestInput,
  testChips,
  onSendTest,
  onClearTest,
  onOpenAvatarModal,
  onEditName,
  onEditRole,
  onEditGreeting,
  onOpenTrainPersona,
  chatScrollRef,
}: {
  agentName: string;
  roleTitle?: string | null;
  avatarUrl?: string | null;
  welcomeGreeting?: string | null;
  previewChannel: 'whatsapp' | 'web';
  onChangeChannel: (ch: 'whatsapp' | 'web') => void;
  buildMode: 'edit' | 'test';
  onChangeBuildMode: (m: 'edit' | 'test') => void;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  testing: boolean;
  testInput: string;
  onChangeTestInput: (text: string) => void;
  testChips: string[];
  onSendTest: (override?: string) => void;
  onClearTest: () => void;
  onOpenAvatarModal: () => void;
  onEditName: (name: string) => void;
  onEditRole: (role: string) => void;
  onEditGreeting: (greeting: string) => void;
  onOpenTrainPersona: () => void;
  chatScrollRef: React.RefObject<ScrollViewInstance | null>;
}) {
  const isWa = previewChannel === 'whatsapp';

  return (
    <View style={{ gap: 12 }}>
      {/* Channel Selector Strip */}
      <View style={styles.channelPickerRow}>
        {(['whatsapp', 'web'] as const).map((ch) => {
          const active = previewChannel === ch;
          return (
            <Pressable
              key={ch}
              accessibilityRole="button"
              onPress={() => onChangeChannel(ch)}
              style={[styles.channelChip, active ? styles.channelChipActive : null]}
            >
              <MaterialIcons
                name={ch === 'whatsapp' ? 'chat' : 'language'}
                size={15}
                color={active ? (ch === 'whatsapp' ? '#16A34A' : colors.brand) : '#64748B'}
              />
              <Text style={[styles.channelChipText, active ? { color: '#0F172A' } : null]}>
                {ch === 'whatsapp' ? 'WhatsApp Preview' : 'Website Chat Preview'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Phone Mockup Preview Frame */}
      <View style={[styles.phoneFrame, isWa ? { backgroundColor: '#EFEAE2' } : { backgroundColor: '#FFFFFF' }]}>
        {/* Chat Frame Header */}
        <View style={[styles.phoneHeader, isWa ? { backgroundColor: '#FFFFFF' } : { backgroundColor: '#0F172A' }]}>
          <Pressable onPress={onOpenAvatarModal}>
            <Image source={{ uri: avatarUrl || DEFAULT_AVATAR }} style={styles.phoneAvatar} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[styles.phoneName, !isWa ? { color: '#FFFFFF' } : null]} numberOfLines={1}>
              {agentName}
            </Text>
            <Text style={[styles.phoneStatus, !isWa ? { color: '#94A3B8' } : null]} numberOfLines={1}>
              {isWa ? 'online · WhatsApp AI' : roleTitle || 'AI Business Assistant'}
            </Text>
          </View>
          {buildMode === 'test' && messages.length > 0 ? (
            <Pressable onPress={onClearTest} hitSlop={8}>
              <MaterialIcons name="refresh" size={18} color={isWa ? '#475569' : '#E2E8F0'} />
            </Pressable>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <MaterialIcons name="call" size={18} color={isWa ? '#007AFF' : '#94A3B8'} />
            </View>
          )}
        </View>

        {/* Preview Messages Area */}
        <ScrollView
          ref={chatScrollRef}
          nestedScrollEnabled
          style={{ maxHeight: buildMode === 'test' ? 270 : 210 }}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.dayBadge}>
            <Text style={styles.dayBadgeText}>Today</Text>
          </View>

          <View style={[styles.incomingBubble, !isWa ? { backgroundColor: '#F1F5F9' } : null]}>
            <Text style={styles.bubbleText}>
              {welcomeGreeting || 'Hello! How can I assist you with our services today?'}
            </Text>
          </View>

          {buildMode === 'edit' && messages.length === 0 ? (
            <View style={styles.sampleUserBubble}>
              <Text style={styles.bubbleText}>I would like to learn more.</Text>
            </View>
          ) : null}

          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <View
                key={idx}
                style={[
                  isUser
                    ? [
                        styles.sampleUserBubble,
                        !isWa ? { backgroundColor: colors.brand } : null,
                      ]
                    : [
                        styles.incomingBubble,
                        !isWa ? { backgroundColor: '#F1F5F9' } : null,
                      ],
                ]}
              >
                <Text style={[styles.bubbleText, isUser && !isWa ? { color: '#FFFFFF' } : null]}>
                  {m.content}
                </Text>
              </View>
            );
          })}

          {testing ? (
            <View style={[styles.incomingBubble, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
              <ActivityIndicator size="small" color={colors.brand} />
              <Text style={{ fontSize: 12, color: colors.muted }}>{agentName} is typing…</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Interactive Test Input or Passive Preview Input */}
        {buildMode === 'test' ? (
          <View style={{ borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#FFFFFF' }}>
            {testChips.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 8, gap: 6 }}
              >
                {testChips.map((chip, idx) => (
                  <Pressable
                    key={idx}
                    disabled={testing}
                    onPress={() => onSendTest(chip)}
                    style={styles.quickChip}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#0F172A' }}>{chip}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <View style={styles.inputBar}>
              <TextInput
                value={testInput}
                onChangeText={onChangeTestInput}
                placeholder="Type a message to test AI reply…"
                placeholderTextColor="#94A3B8"
                editable={!testing}
                onSubmitEditing={() => onSendTest()}
                style={styles.chatInput}
              />
              <Pressable
                disabled={testing || !testInput.trim()}
                onPress={() => onSendTest()}
                style={[
                  styles.sendBtn,
                  { backgroundColor: testInput.trim() ? (isWa ? '#009F50' : colors.brand) : '#CBD5E1' },
                ]}
              >
                <MaterialIcons name="arrow-upward" size={18} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => onChangeBuildMode('test')} style={styles.passiveInputBar}>
            <MaterialIcons name="add" size={20} color="#007AFF" />
            <View style={styles.passiveInputField}>
              <Text style={{ fontSize: 12, color: '#94A3B8' }}>Tap Test Mode to chat live…</Text>
            </View>
            <MaterialIcons name="mic" size={18} color="#007AFF" />
          </Pressable>
        )}
      </View>

      {/* Bottom Mode Switcher (`Edit Mode | Test Mode`) */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.muted }}>
          {buildMode === 'edit' ? 'Tap below to customize bot' : 'Live sandbox replies from your Knowledge Base'}
        </Text>
        <View style={styles.modeToggleGroup}>
          {(['edit', 'test'] as const).map((m) => {
            const active = buildMode === m;
            return (
              <Pressable
                key={m}
                accessibilityRole="button"
                onPress={() => onChangeBuildMode(m)}
                style={[styles.modeToggleBtn, active ? styles.modeToggleBtnActive : null]}
              >
                <Text style={[styles.modeToggleText, active ? { color: '#FFFFFF' } : null]}>
                  {m === 'edit' ? 'Edit Mode' : 'Test Mode'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Compact Inline Quick-Edit Controls in Edit Mode */}
      {buildMode === 'edit' ? (
        <View style={styles.quickEditCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
              Quick Customize
            </Text>
            <Pressable onPress={onOpenTrainPersona}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>
                More in Train →
              </Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Pressable onPress={onOpenAvatarModal} style={styles.avatarEditBox}>
              <Image source={{ uri: avatarUrl || DEFAULT_AVATAR }} style={{ width: 44, height: 44, borderRadius: 22 }} />
              <Text style={{ fontSize: 10, fontWeight: '700', color: colors.brand, marginTop: 2 }}>Avatar</Text>
            </Pressable>
            <View style={{ flex: 1, gap: 6 }}>
              <TextInput
                value={agentName}
                onChangeText={onEditName}
                placeholder="Agent Name"
                style={styles.compactInput}
              />
              <TextInput
                value={roleTitle || ''}
                onChangeText={onEditRole}
                placeholder="Role (e.g. Concierge & Booking)"
                style={styles.compactInput}
              />
            </View>
          </View>
          <TextInput
            value={welcomeGreeting || ''}
            onChangeText={onEditGreeting}
            multiline
            numberOfLines={2}
            placeholder="Welcome greeting shown on WhatsApp & Web…"
            style={[styles.compactInput, { minHeight: 54, textAlignVertical: 'top' }]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  builderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 8,
  },
  builderTabsWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  builderTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  builderTabBtnActive: {
    backgroundColor: colors.brandSoft,
  },
  builderTabLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  builderTabLabelActive: {
    color: colors.brand,
  },
  eyeSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  eyeSwitchPillActive: {
    backgroundColor: colors.brand,
  },
  eyeKnob: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#CBD5E1',
  },
  eyeKnobActive: {
    backgroundColor: '#FFFFFF',
  },
  darkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  darkRowIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  darkRowTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 0.3,
  },
  darkRowSub: {
    fontSize: 11.5,
    color: '#64748B',
  },
  darkRowBadge: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  darkRowBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  subViewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  subViewTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 0.3,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 4,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetAvatar: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  sheetAgentTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1E293B',
    flex: 1,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  sheetRowLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
  },
  channelPickerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  channelChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  channelChipActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
  },
  channelChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  phoneFrame: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
  },
  phoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(15, 23, 42, 0.08)',
  },
  phoneAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#CBD5E1',
  },
  phoneName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  phoneStatus: {
    fontSize: 11,
    color: '#475569',
  },
  dayBadge: {
    alignSelf: 'center',
    backgroundColor: 'rgba(226, 232, 240, 0.9)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 4,
  },
  dayBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  incomingBubble: {
    alignSelf: 'flex-start',
    maxWidth: '84%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderTopLeftRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  sampleUserBubble: {
    alignSelf: 'flex-end',
    maxWidth: '84%',
    backgroundColor: '#D9FDD3',
    borderRadius: 14,
    borderTopRightRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleText: {
    fontSize: 13,
    color: '#0F172A',
    lineHeight: 18,
  },
  quickChip: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 13,
    color: '#0F172A',
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passiveInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  passiveInputField: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  modeToggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    padding: 3,
  },
  modeToggleBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modeToggleBtnActive: {
    backgroundColor: '#0066CC',
  },
  modeToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  quickEditCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
  },
  avatarEditBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
});
