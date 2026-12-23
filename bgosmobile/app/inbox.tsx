import React, { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Screen,
  Card,
  Action,
  Empty,
  Loading,
  ErrorNotice,
  ui,
  colors,
  Avatar,
  Badge,
} from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { WEB_URL } from '../src/lib/constants';
import { getBgosWebUrl } from '../src/lib/bgos-urls';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import type { BgosConversation, BgosMessage, BgosWorkspace } from '../src/types/bgos-contracts';

function normalizeInboxChannel(raw?: string | null): string {
  const ch = (raw || 'web').toLowerCase().trim();
  if (ch.includes('whatsapp')) {
    return 'whatsapp';
  }
  if (ch === 'website' || ch === 'live_chat' || ch === 'livechat' || ch === 'chatbot') {
    return 'web';
  }
  if (ch === 'call' || ch === 'voice' || ch === 'phone') {
    return 'calls';
  }
  return ch || 'web';
}

function formatInboxTimestamp(raw?: string | null): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffCalendarDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffCalendarDays === 1) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getChannelMeta(raw?: string | null): {
  label: string;
  color: string;
  soft: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
} {
  const ch = normalizeInboxChannel(raw);
  if (ch === 'whatsapp') {
    return { label: 'WhatsApp', color: '#16A34A', soft: '#DCFCE7', icon: 'chat' };
  }
  if (ch === 'instagram') {
    return { label: 'Instagram', color: '#DB2777', soft: '#FCE7F3', icon: 'camera-alt' };
  }
  if (ch === 'messenger') {
    return { label: 'Messenger', color: '#2563EB', soft: '#DBEAFE', icon: 'chat-bubble' };
  }
  if (ch === 'sms') {
    return { label: 'SMS', color: '#7C3AED', soft: '#EDE9FE', icon: 'sms' };
  }
  if (ch === 'calls') {
    return { label: 'Calls', color: '#D97706', soft: '#FEF3C7', icon: 'call' };
  }
  return { label: 'Web Chat', color: colors.brand, soft: colors.brandSoft, icon: 'language' };
}

export function InboxView({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const inbox = useResource<BgosConversation[]>('/api/omnichannel/conversations', 25000);
  const metaComments = useResource<{
    comments: Array<{
      id: string;
      source: string;
      metaKind: string;
      accountId?: string | null;
      accountName?: string | null;
      metaError?: string | null;
      authorName: string;
      rating: number;
      comment: string;
      status: string;
      responseText: string | null;
      permalink: string | null;
      createdAt: string;
    }>;
    accounts?: Array<{
      id: string;
      platform: string;
      accountId: string;
      accountName: string;
    }>;
    autoReplyEnabled?: boolean;
  }>('/api/omnichannel/meta-comments', 30000);
  const workspace = useResource<BgosWorkspace>('/api/bgos/workspace');
  const tickets = useResource<{ tickets: any[] }>('/api/support/tickets?limit=20');
  const [syncingMeta, setSyncingMeta] = useState(false);
  const autoSyncedMetaRef = useRef(false);
  const [commentReplyDrafts, setCommentReplyDrafts] = useState<Record<string, string>>({});
  const [sendingCommentId, setSendingCommentId] = useState<string | null>(null);
  const [commentAccountFilter, setCommentAccountFilter] = useState<string>('all');
  const [autoReplyingComments, setAutoReplyingComments] = useState(false);
  const [togglingAutoReply, setTogglingAutoReply] = useState(false);
  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [savingFlow, setSavingFlow] = useState(false);
  const [flowCommentMode, setFlowCommentMode] = useState<'ai_only' | 'comment_to_dm' | 'ai_and_dm' | 'manual'>('ai_and_dm');
  const [flowTriggerType, setFlowTriggerType] = useState<'keywords' | 'all'>('keywords');
  const [flowKeywordsText, setFlowKeywordsText] = useState('price, cost, quote, book, link, info, details, dm');
  const [flowPublicReply, setFlowPublicReply] = useState('Thanks {{name}}! We just sent you a private message with details.');
  const [flowDmTemplate, setFlowDmTemplate] = useState('Hi {{name}}! Thanks for commenting on {{business}}. Here are our details & booking link: {{link}}');
  const [flowDmLink, setFlowDmLink] = useState('');
  const [flowDmMode, setFlowDmMode] = useState<'ai_24x7' | 'welcome_flow' | 'human_only'>('ai_24x7');

  const openFlowSettingsModal = async () => {
    setFlowModalOpen(true);
    try {
      const cfg = await apiRequest<{
        comment?: {
          mode?: 'ai_only' | 'comment_to_dm' | 'ai_and_dm' | 'manual';
          triggerType?: 'keywords' | 'all';
          keywords?: string[];
          publicReplyTemplate?: string;
          dmTemplate?: string;
          dmLink?: string;
        };
        dm?: { mode?: 'ai_24x7' | 'welcome_flow' | 'human_only' };
      }>('/api/omnichannel/reply-flows');
      if (cfg?.comment) {
        setFlowCommentMode(cfg.comment.mode || 'ai_and_dm');
        setFlowTriggerType(cfg.comment.triggerType || 'keywords');
        setFlowKeywordsText((cfg.comment.keywords || []).join(', '));
        setFlowPublicReply(cfg.comment.publicReplyTemplate || '');
        setFlowDmTemplate(cfg.comment.dmTemplate || '');
        setFlowDmLink(cfg.comment.dmLink || '');
      }
      if (cfg?.dm) {
        setFlowDmMode(cfg.dm.mode || 'ai_24x7');
      }
    } catch {
      // keep defaults
    }
  };

  useEffect(() => {
    if (autoSyncedMetaRef.current) return;
    autoSyncedMetaRef.current = true;
    const timer = setTimeout(() => {
      apiRequest<{ syncedConversations?: number; syncedComments?: number }>(
        '/api/omnichannel/sync-meta',
        { method: 'POST' },
      )
        .then((res) => {
          if ((res?.syncedConversations ?? 0) > 0) void inbox.refresh();
          if ((res?.syncedComments ?? 0) > 0) void metaComments.refresh();
        })
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, []);
  const [activeTab, setActiveTab] = useState<'inbox' | 'engage' | 'tickets'>('inbox');
  const [selected, setSelected] = useState<BgosConversation | null>(null);
  const {
    conversationId: paramConvId,
    sessionId: paramSessionId,
    phone: paramPhone,
    customerName: paramCustomerName,
    channel: paramChannel,
  } = useLocalSearchParams<{
    conversationId?: string;
    sessionId?: string;
    phone?: string;
    customerName?: string;
    channel?: string;
  }>();
  const [channelFilter, setChannelFilter] = useState(
    paramChannel ? normalizeInboxChannel(paramChannel) : 'all',
  );
  const [search, setSearch] = useState('');
  const handledDeepLinkRef = useRef<string>('');
  const handledChannelRef = useRef<string>('');

  useEffect(() => {
    if (paramChannel && handledChannelRef.current !== paramChannel) {
      handledChannelRef.current = paramChannel;
      setActiveTab('inbox');
      setChannelFilter(normalizeInboxChannel(paramChannel));
    }
  }, [paramChannel]);

  useEffect(() => {
    const cleanPhoneDigits = (paramPhone || '').replace(/\D/g, '');
    const phoneTail = cleanPhoneDigits.length >= 10 ? cleanPhoneDigits.slice(-10) : cleanPhoneDigits;
    const targetKey =
      paramConvId ||
      (paramSessionId ? `live_chat_${paramSessionId}` : '') ||
      (phoneTail ? `phone_${phoneTail}` : '') ||
      (paramCustomerName ? `name_${paramCustomerName}` : '');
    if (!targetKey || handledDeepLinkRef.current === targetKey || !Array.isArray(inbox.data)) return;

    const match = inbox.data.find((c) => {
      if (
        paramConvId &&
        (c.id === paramConvId || c.externalConversationId === paramConvId)
      ) {
        return true;
      }
      if (
        paramSessionId &&
        (c.externalConversationId === `live_chat_${paramSessionId}` ||
          c.id === `live_chat_${paramSessionId}`)
      ) {
        return true;
      }
      const cPhone = String(c.customerPhone || c.customerName || '').replace(/\D/g, '');
      if (phoneTail && cPhone && cPhone.slice(-10) === phoneTail) {
        return true;
      }
      if (
        paramCustomerName &&
        c.customerName &&
        c.customerName.trim().toLowerCase() === paramCustomerName.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    if (match) {
      handledDeepLinkRef.current = targetKey;
      setActiveTab('inbox');
      setChannelFilter('all');
      setSelected(match);
    } else if (paramPhone || paramCustomerName) {
      handledDeepLinkRef.current = targetKey;
      setActiveTab('inbox');
      setChannelFilter('all');
      setSearch((paramCustomerName || paramPhone || '').trim());
    }
  }, [inbox.data, paramConvId, paramSessionId, paramPhone, paramCustomerName]);

  const agents = useResource<{ agents: { id: string; slug?: string }[] }>('/api/forms/agents');
  const rawList = inbox.data || [];

  const channelCounts = rawList.reduce((acc, c) => {
    const ch = normalizeInboxChannel(c.channel);
    acc[ch] = (acc[ch] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const items = rawList.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      `${c.customerName || ''} ${c.customerPhone || ''} ${c.lastMessage || ''}`
        .toLowerCase()
        .includes(q);
    if (!matchesSearch) return false;

    if (activeTab === 'inbox') {
      if (channelFilter === 'all') return true;
      if (channelFilter === 'team') return c.aiPaused;
      return normalizeInboxChannel(c.channel) === channelFilter;
    }

    return true;
  });

  const agent = agents.data?.agents?.[0];
  const chatLink = agent ? `${WEB_URL}/chat/${encodeURIComponent(agent.slug || agent.id)}` : null;

  async function shareChatLink() {
    if (!chatLink) {
      Alert.alert('Chat not configured', 'Configure your AI Chatbot first before sharing its chat link.');
      return;
    }
    try {
      await Share.share({
        title: `Chat with ${workspace.data?.name || 'our team'}`,
        message: `Hello! You can chat with ${workspace.data?.name || 'our team'} directly here: ${chatLink}`,
        url: chatLink,
      });
    } catch {
      Alert.alert('Share Link', chatLink);
    }
  }

  async function syncMetaInbox() {
    setSyncingMeta(true);
    try {
      const res = await apiRequest<{
        ok?: boolean;
        dmMessagesSynced?: number;
        backfilledUnified?: number;
        commentsSynced?: number;
        warnings?: string[];
        missingPermissions?: string[];
      }>('/api/omnichannel/sync-meta', { method: 'POST' });
      await Promise.all([inbox.refresh(), metaComments.refresh()]);
      const warnSuffix =
        Array.isArray(res.missingPermissions) && res.missingPermissions.length > 0
          ? `\n\nMissing Meta permissions (reconnect Facebook/Instagram): ${res.missingPermissions.join(', ')}`
          : Array.isArray(res.warnings) && res.warnings.length > 0
            ? `\n\nNote: ${res.warnings[0]}`
            : '';
      Alert.alert(
        'Meta Sync Complete',
        `Synced ${(res.dmMessagesSynced || 0) + (res.backfilledUnified || 0)} DM message(s) and ${res.commentsSynced || 0} comment(s).${warnSuffix}`,
      );
    } catch (err) {
      Alert.alert(
        'Sync Failed',
        err instanceof Error ? err.message : 'Could not sync Facebook & Instagram messages.',
      );
    } finally {
      setSyncingMeta(false);
    }
  }

  async function sendMetaCommentReply(commentId: string) {
    const text = (commentReplyDrafts[commentId] || '').trim();
    if (!text) return;
    setSendingCommentId(commentId);
    try {
      await apiRequest(`/api/omnichannel/meta-comments/${commentId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: text }),
      });
      setCommentReplyDrafts((prev) => ({ ...prev, [commentId]: '' }));
      await metaComments.refresh();
    } catch (err) {
      Alert.alert('Reply Failed', err instanceof Error ? err.message : 'Could not post reply.');
    } finally {
      setSendingCommentId(null);
    }
  }

  const metaCommentsList = metaComments.data?.comments || [];

  const filterChips = [
    { key: 'all', label: 'All', count: rawList.length },
    { key: 'whatsapp', label: 'WhatsApp', count: channelCounts['whatsapp'] || 0 },
    { key: 'instagram', label: 'Instagram', count: channelCounts['instagram'] || 0 },
    { key: 'messenger', label: 'Messenger', count: channelCounts['messenger'] || 0 },
    { key: 'comments', label: 'IG & FB Comments', count: metaCommentsList.length },
    { key: 'web', label: 'Web', count: channelCounts['web'] || 0 },
    { key: 'sms', label: 'SMS', count: channelCounts['sms'] || 0 },
    { key: 'team', label: 'Needs Human', count: rawList.filter((c) => c.aiPaused).length },
  ].filter(
    (ch) =>
      ch.key === 'all' ||
      ch.key === 'whatsapp' ||
      ch.key === 'instagram' ||
      ch.key === 'messenger' ||
      ch.key === 'comments' ||
      ch.key === 'web' ||
      ch.count > 0,
  );

  return (
    <Screen
      title="Conversations"
      subtitle="WhatsApp, Website AI & Customer Replies"
      onRefresh={activeTab !== 'inbox' ? inbox.refresh : undefined}
      scrollable={activeTab !== 'inbox'}
      showBack={!embedded}
      hideNavBar={embedded}
      rightAction={
        <Pressable accessibilityRole="button" onPress={shareChatLink} style={styles.shareHeaderBtn}>
          <MaterialIcons name="ios-share" size={16} color={colors.brand} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>Share</Text>
        </Pressable>
      }
    >
      {/* Clean Light Jotform-Style Top Segment Bar (hidden when embedded inside Customers tabs) */}
      {!embedded ? (
        <View
          style={{
            paddingHorizontal: activeTab === 'inbox' ? 16 : 0,
            paddingTop: activeTab === 'inbox' ? 8 : 0,
            paddingBottom: 6,
          }}
        >
          <View style={styles.segmentTrack}>
            {(
              [
                { key: 'inbox', label: `Chats (${rawList.length})` },
                { key: 'engage', label: 'Engage' },
                { key: 'tickets', label: 'Tickets' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(tab.key)}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.segmentText, active && styles.segmentTextActive]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {activeTab !== 'inbox' ? <ErrorNotice message={inbox.error} retry={inbox.refresh} /> : null}

      {/* CONVERSATIONS INBOX TAB (Jotform Clean Flat Thread List) */}
      {activeTab === 'inbox' && (
        <FlatList
          data={channelFilter === 'comments' ? [] : items}
          keyExtractor={(c) => c.id}
          initialNumToRender={14}
          maxToRenderPerBatch={12}
          windowSize={6}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 72, gap: 10 }}
          refreshControl={
            <RefreshControl
              refreshing={inbox.loading}
              onRefresh={() => void inbox.refresh()}
              tintColor={colors.brand}
            />
          }
          ListHeaderComponent={
            <View style={{ gap: 10, paddingTop: 4, paddingBottom: 4 }}>
              <ErrorNotice message={inbox.error} retry={inbox.refresh} />

              {/* Compact Search Bar + Reply Flow Settings */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.searchPill, { flex: 1 }]}>
                  <MaterialIcons name="search" size={18} color="#94A3B8" />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search customer, phone or message…"
                    placeholderTextColor="#94A3B8"
                    style={styles.searchInput}
                    returnKeyType="search"
                  />
                  {search.length > 0 ? (
                    <Pressable onPress={() => setSearch('')} hitSlop={8}>
                      <MaterialIcons name="close" size={17} color="#94A3B8" />
                    </Pressable>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reply Flow Settings"
                  onPress={() => void openFlowSettingsModal()}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: '#F0FDF4',
                    borderWidth: 1,
                    borderColor: '#BBF7D0',
                  }}
                >
                  <MaterialIcons name="tune" size={17} color="#15803D" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#15803D' }}>
                    Flows
                  </Text>
                </Pressable>
              </View>

              {/* Channel Filter Chips */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {filterChips.map((ch) => {
                    const selectedChip = channelFilter === ch.key;
                    return (
                      <Pressable
                        key={ch.key}
                        accessibilityRole="button"
                        onPress={() => setChannelFilter(ch.key)}
                        style={[
                          styles.filterPill,
                          selectedChip && styles.filterPillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            selectedChip && styles.filterPillTextActive,
                          ]}
                        >
                          {ch.label}
                        </Text>
                        <View
                          style={[
                            styles.filterCountBadge,
                            selectedChip && { backgroundColor: 'rgba(255,255,255,0.22)' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterCountText,
                              selectedChip && { color: '#FFFFFF' },
                            ]}
                          >
                            {ch.count}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    accessibilityRole="button"
                    onPress={syncMetaInbox}
                    disabled={syncingMeta}
                    style={[styles.filterPill, { borderColor: '#C7D2FE', backgroundColor: '#EEF2FF' }]}
                  >
                    {syncingMeta ? (
                      <ActivityIndicator size="small" color="#4F46E5" />
                    ) : (
                      <MaterialIcons name="sync" size={14} color="#4F46E5" />
                    )}
                    <Text style={[styles.filterPillText, { color: '#4F46E5' }]}>
                      {syncingMeta ? 'Syncing…' : 'Sync FB/IG'}
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          }
          ListEmptyComponent={
            channelFilter === 'comments' ? (
              <View style={{ gap: 10 }}>
                {/* Auto-Reply Controls + Account Filter */}
                <Card>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                        Auto-Reply Comments
                      </Text>
                      <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 1 }}>
                        {metaComments.data?.autoReplyEnabled
                          ? 'Always auto-replies to new IG & FB comments'
                          : 'Reply manually or 1-tap AI below'}
                      </Text>
                    </View>
                    <Switch
                      value={Boolean(metaComments.data?.autoReplyEnabled)}
                      disabled={togglingAutoReply}
                      onValueChange={async (next: boolean) => {
                        setTogglingAutoReply(true);
                        try {
                          await apiRequest('/api/omnichannel/meta-comments/auto-reply', {
                            method: 'POST',
                            body: { action: 'toggle', enabled: next },
                          });
                          await metaComments.refresh();
                        } finally {
                          setTogglingAutoReply(false);
                        }
                      }}
                      trackColor={{ false: '#CBD5E1', true: colors.brand }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <Pressable
                      onPress={async () => {
                        setAutoReplyingComments(true);
                        try {
                          const res = await apiRequest<{ repliedCount?: number }>(
                            '/api/omnichannel/meta-comments/auto-reply',
                            { method: 'POST', body: { action: 'reply_all' } },
                          );
                          await metaComments.refresh();
                          Alert.alert('AI Reply Complete', `Replied to ${res.repliedCount || 0} comment(s).`);
                        } catch (err) {
                          Alert.alert('Error', err instanceof Error ? err.message : 'Auto-reply failed.');
                        } finally {
                          setAutoReplyingComments(false);
                        }
                      }}
                      disabled={autoReplyingComments || metaCommentsList.every((c) => Boolean(c.responseText))}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        paddingVertical: 9,
                        borderRadius: 10,
                        backgroundColor:
                          metaCommentsList.every((c) => Boolean(c.responseText)) ? '#CBD5E1' : colors.brand,
                      }}
                    >
                      <MaterialIcons name="auto-awesome" size={16} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                        {autoReplyingComments ? 'Replying All…' : 'Auto-Reply All Pending'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void openFlowSettingsModal()}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        borderRadius: 10,
                        backgroundColor: '#F1F5F9',
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                      }}
                    >
                      <MaterialIcons name="tune" size={16} color="#0F172A" />
                      <Text style={{ color: '#0F172A', fontSize: 12.5, fontWeight: '700' }}>
                        Flow
                      </Text>
                    </Pressable>
                  </View>

                  {(metaComments.data?.accounts?.length || 0) > 1 ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Pressable
                          onPress={() => setCommentAccountFilter('all')}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 999,
                            backgroundColor: commentAccountFilter === 'all' ? '#0F172A' : '#F1F5F9',
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: commentAccountFilter === 'all' ? '#FFFFFF' : '#475569' }}>
                            All ({metaCommentsList.length})
                          </Text>
                        </Pressable>
                        {(metaComments.data?.accounts || []).map((acc) => {
                          const cnt = metaCommentsList.filter((c) => c.accountId === acc.accountId).length;
                          const active = commentAccountFilter === acc.accountId;
                          return (
                            <Pressable
                              key={acc.id}
                              onPress={() => setCommentAccountFilter(acc.accountId)}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 999,
                                backgroundColor: active ? colors.brand : '#F1F5F9',
                              }}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#FFFFFF' : '#475569' }}>
                                {acc.platform === 'instagram' ? '@' : ''}
                                {acc.accountName} ({cnt})
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </ScrollView>
                  ) : null}
                </Card>

                {metaCommentsList.filter(
                  (c) => commentAccountFilter === 'all' || c.accountId === commentAccountFilter,
                ).length === 0 ? (
                  <Empty
                    title="No Instagram or Facebook comments yet"
                    detail="Tap Sync FB/IG above to pull recent comments from your connected Instagram Business or Facebook Page."
                    actionLabel="Sync FB/IG Now"
                    onAction={syncMetaInbox}
                  />
                ) : (
                  metaCommentsList
                    .filter((c) => commentAccountFilter === 'all' || c.accountId === commentAccountFilter)
                    .map((cm) => {
                    const isIg = cm.source === 'instagram';
                    const draft = commentReplyDrafts[cm.id] || '';
                    return (
                      <Card key={cm.id}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1 }}>
                            <Badge
                              label={isIg ? 'Instagram' : 'Facebook'}
                              accent={isIg}
                            />
                            {cm.accountName ? (
                              <Badge label={isIg ? `@${cm.accountName}` : cm.accountName} />
                            ) : null}
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                              {cm.authorName}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 11, color: '#64748B' }}>
                            {formatInboxTimestamp(cm.createdAt)}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 13.5, color: '#1E293B', lineHeight: 19 }}>
                          {cm.comment}
                        </Text>
                        {cm.permalink ? (
                          <Pressable onPress={() => void Linking.openURL(cm.permalink!)} style={{ marginTop: 6 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
                              View Post / Reel ↗
                            </Text>
                          </Pressable>
                        ) : null}
                        {cm.responseText ? (
                          <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#F0FDF4' }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#15803D', marginBottom: 2 }}>
                              Replied
                            </Text>
                            <Text style={{ fontSize: 12.5, color: '#166534' }}>{cm.responseText}</Text>
                            {cm.metaError ? (
                              <Text style={{ fontSize: 11, color: '#B45309', marginTop: 4 }}>
                                Meta notice: {cm.metaError}
                              </Text>
                            ) : null}
                          </View>
                        ) : (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
                            <TextInput
                              value={draft}
                              onChangeText={(val) =>
                                setCommentReplyDrafts((prev) => ({ ...prev, [cm.id]: val }))
                              }
                              placeholder="Write a public reply…"
                              placeholderTextColor="#94A3B8"
                              style={[styles.searchPill, { flex: 1, paddingVertical: 8 }]}
                            />
                            <Pressable
                              accessibilityRole="button"
                              onPress={async () => {
                                setSendingCommentId(cm.id);
                                try {
                                  await apiRequest('/api/omnichannel/meta-comments/auto-reply', {
                                    method: 'POST',
                                    body: { action: 'reply_one', commentId: cm.id },
                                  });
                                  await metaComments.refresh();
                                } finally {
                                  setSendingCommentId(null);
                                }
                              }}
                              disabled={sendingCommentId === cm.id}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 9,
                                borderRadius: 10,
                                backgroundColor: '#F0FDF4',
                                borderWidth: 1,
                                borderColor: '#BBF7D0',
                              }}
                            >
                              <Text style={{ color: '#15803D', fontSize: 12, fontWeight: '700' }}>
                                AI
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void sendMetaCommentReply(cm.id)}
                              disabled={sendingCommentId === cm.id || !draft.trim()}
                              style={{
                                paddingHorizontal: 14,
                                paddingVertical: 9,
                                borderRadius: 10,
                                backgroundColor: draft.trim() ? colors.brand : '#CBD5E1',
                              }}
                            >
                              <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                                {sendingCommentId === cm.id ? '…' : 'Reply'}
                              </Text>
                            </Pressable>
                          </View>
                        )}
                      </Card>
                    );
                  })
                )}
              </View>
            ) : inbox.loading ? (
              <Loading />
            ) : (
              <Empty
                title={
                  channelFilter === 'whatsapp'
                    ? 'No WhatsApp conversations yet'
                    : channelFilter === 'instagram' || channelFilter === 'messenger'
                      ? `No ${channelFilter === 'instagram' ? 'Instagram' : 'Messenger'} chats yet`
                      : "You're all caught up"
                }
                detail={
                  channelFilter === 'whatsapp'
                    ? 'Once customers message your connected WhatsApp number, every chat and AI reply will appear right here.'
                    : channelFilter === 'instagram' || channelFilter === 'messenger'
                      ? 'Tap Sync FB/IG to pull existing messages from your connected Meta account, or new DMs will appear here automatically.'
                      : 'No customer conversations match this filter. Messages from WhatsApp, Instagram, Messenger, and Web Chat appear here automatically.'
                }
                actionLabel={
                  channelFilter === 'whatsapp'
                    ? 'Open WhatsApp Settings'
                    : channelFilter === 'instagram' || channelFilter === 'messenger'
                      ? 'Sync FB/IG Now'
                      : 'Share Direct Chat Link'
                }
                onAction={
                  channelFilter === 'whatsapp'
                    ? () => router.push('/whatsapp-agent')
                    : channelFilter === 'instagram' || channelFilter === 'messenger'
                      ? syncMetaInbox
                      : shareChatLink
                }
              />
            )
          }
          renderItem={({ item: c }) => {
            const meta = getChannelMeta(c.channel);
            const hasUnread = (c.unreadCount || 0) > 0;
            const timeLabel = formatInboxTimestamp(c.lastMessageTime) || 'Recent';

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open conversation with ${c.customerName}`}
                onPress={() => setSelected(c)}
                style={({ pressed }) => [
                  styles.convRowCard,
                  hasUnread && styles.convRowUnread,
                  pressed && { backgroundColor: '#F8FAFC' },
                ]}
              >
                <View style={{ position: 'relative' }}>
                  <Avatar name={c.customerName || 'Customer'} size={46} />
                  <View style={[styles.channelBadgeSmall, { backgroundColor: meta.color }]}>
                    <MaterialIcons name={meta.icon} size={11} color="#FFFFFF" />
                  </View>
                </View>

                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        fontSize: 14.5,
                        fontWeight: hasUnread ? '800' : '700',
                        color: '#0F172A',
                      }}
                    >
                      {c.customerName || c.customerPhone || 'Customer'}
                    </Text>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: hasUnread ? '700' : '500',
                        color: hasUnread ? colors.brand : '#64748B',
                      }}
                    >
                      {timeLabel}
                    </Text>
                  </View>

                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13,
                      color: hasUnread ? '#0F172A' : '#64748B',
                      fontWeight: hasUnread ? '600' : '400',
                    }}
                  >
                    {c.lastMessage || c.messages?.[c.messages.length - 1]?.content || 'No messages yet'}
                  </Text>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={[styles.channelTag, { backgroundColor: meta.soft }]}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: meta.color }}>
                          {meta.label}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusTag,
                          { backgroundColor: c.aiPaused ? '#FEF2F2' : '#ECFDF5' },
                        ]}
                      >
                        <View
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: c.aiPaused ? '#DC2626' : '#10B981',
                          }}
                        />
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '700',
                            color: c.aiPaused ? '#B91C1C' : '#047857',
                          }}
                        >
                          {c.aiPaused ? 'With Team' : 'AI Active'}
                        </Text>
                      </View>
                    </View>

                    {hasUnread ? (
                      <View style={styles.unreadCircle}>
                        <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>
                          {c.unreadCount}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {activeTab === 'engage' && (
        <Card>
          <Text style={ui.heading}>Customer Chat &amp; Live Visitors</Text>
          <Text style={ui.body}>
            Share your AI assistant link directly with customers or monitor live website visitors on web.
          </Text>
          <Action label="Share Chat Link" disabled={!chatLink} onPress={shareChatLink} />
          <Action
            secondary
            label="Open Live Engage · Web"
            onPress={() =>
              Linking.openURL(getBgosWebUrl('liveChat')).catch(() =>
                Alert.alert('Unable to open browser')
              )
            }
          />
        </Card>
      )}

      {activeTab === 'tickets' && (
        <Card>
          <View style={[ui.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
            <Text style={ui.heading}>Tickets &amp; Support</Text>
            <Badge label={`${tickets.data?.tickets?.length || 0} tickets`} accent />
          </View>
          {tickets.loading ? (
            <Loading />
          ) : tickets.data?.tickets?.length ? (
            tickets.data.tickets.map((t: any) => (
              <View
                key={t.id}
                style={[
                  ui.row,
                  {
                    justifyContent: 'space-between',
                    paddingVertical: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.line,
                  },
                ]}
              >
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={ui.heading} numberOfLines={1}>
                    {t.subject || 'Support Ticket'}
                  </Text>
                  <Text style={ui.caption}>
                    {t.ticketNumber ? `#${t.ticketNumber} · ` : ''}
                    {t.customer?.name || 'Customer'} ·{' '}
                    {t.createdAt ? new Date(t.createdAt).toLocaleDateString() : 'Recent'}
                  </Text>
                </View>
                <Badge
                  label={t.status || 'open'}
                  success={t.status === 'resolved' || t.status === 'closed'}
                  danger={t.priority === 'urgent' || t.priority === 'high'}
                />
              </View>
            ))
          ) : (
            <Empty
              title="No open support tickets"
              detail="Customer support tickets and resolution history will appear here."
            />
          )}
          <Action
            secondary
            label="Open Helpdesk · Web"
            onPress={() =>
              Linking.openURL(getBgosWebUrl('helpCenter')).catch(() =>
                Alert.alert('Unable to open browser')
              )
            }
          />
        </Card>
      )}

      {/* Full-Screen Jotform/WhatsApp-Style Thread Modal */}
      <Modal visible={!!selected} animationType="slide" onRequestClose={() => setSelected(null)}>
        {selected && (
          <Thread
            conversation={selected}
            links={workspace.data?.links}
            businessName={workspace.data?.name}
            close={() => {
              setSelected(null);
              inbox.refresh();
            }}
          />
        )}
      </Modal>

      <Modal
        visible={flowModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setFlowModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 28, maxHeight: '88%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <View>
                <Text style={{ fontSize: 16.5, fontWeight: '800', color: '#0F172A' }}>
                  Comment &amp; DM Reply Flow
                </Text>
                <Text style={{ fontSize: 12, color: '#64748B' }}>
                  Set automatic IG/FB comment-to-DM &amp; chat reply flow
                </Text>
              </View>
              <Pressable onPress={() => setFlowModalOpen(false)} style={{ padding: 6 }}>
                <MaterialIcons name="close" size={22} color="#64748B" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 }}>
                  Comment Reply Flow Mode
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {([
                    { key: 'ai_and_dm', label: 'AI + Send DM' },
                    { key: 'comment_to_dm', label: 'Comment-to-DM' },
                    { key: 'ai_only', label: 'AI Public Only' },
                    { key: 'manual', label: 'Manual Only' },
                  ] as const).map((opt) => {
                    const active = flowCommentMode === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setFlowCommentMode(opt.key)}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: active ? colors.brand : '#E2E8F0',
                          backgroundColor: active ? '#F0FDF4' : '#F8FAFC',
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#15803D' : '#475569' }}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 }}>
                  Trigger Comments
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([
                    { key: 'keywords', label: 'Matching Keywords' },
                    { key: 'all', label: 'Every Comment' },
                  ] as const).map((opt) => {
                    const active = flowTriggerType === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setFlowTriggerType(opt.key)}
                        style={{
                          flex: 1,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: active ? colors.brand : '#E2E8F0',
                          backgroundColor: active ? '#F0FDF4' : '#F8FAFC',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#15803D' : '#475569' }}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {flowTriggerType === 'keywords' ? (
                <View>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                    Trigger Keywords (comma-separated)
                  </Text>
                  <TextInput
                    value={flowKeywordsText}
                    onChangeText={setFlowKeywordsText}
                    placeholder="price, link, dm, demo, book"
                    style={{ borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13, color: '#0F172A' }}
                  />
                </View>
              ) : null}

              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                  Public Comment Reply Template
                </Text>
                <TextInput
                  value={flowPublicReply}
                  onChangeText={setFlowPublicReply}
                  placeholder="Thanks {{name}}! Sent to your DM."
                  style={{ borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13, color: '#0F172A' }}
                />
              </View>

              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                  Private DM Message Template
                </Text>
                <TextInput
                  value={flowDmTemplate}
                  onChangeText={setFlowDmTemplate}
                  multiline
                  style={{ borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13, color: '#0F172A', minHeight: 68, textAlignVertical: 'top' }}
                />
              </View>

              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                  DM Link / Short URL (optional)
                </Text>
                <TextInput
                  value={flowDmLink}
                  onChangeText={setFlowDmLink}
                  placeholder="https://bgos.site/offer"
                  autoCapitalize="none"
                  style={{ borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13, color: '#0F172A' }}
                />
              </View>

              <View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 }}>
                  DM Auto-Reply Mode
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([
                    { key: 'ai_24x7', label: '24×7 AI' },
                    { key: 'welcome_flow', label: 'Welcome Flow' },
                    { key: 'human_only', label: 'Human Only' },
                  ] as const).map((opt) => {
                    const active = flowDmMode === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setFlowDmMode(opt.key)}
                        style={{
                          flex: 1,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: active ? colors.brand : '#E2E8F0',
                          backgroundColor: active ? '#F0FDF4' : '#F8FAFC',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#15803D' : '#475569' }}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Pressable
                disabled={savingFlow}
                onPress={async () => {
                  setSavingFlow(true);
                  try {
                    await apiRequest('/api/omnichannel/reply-flows', {
                      method: 'PATCH',
                      body: {
                        comment: {
                          mode: flowCommentMode,
                          triggerType: flowTriggerType,
                          keywords: flowKeywordsText.split(',').map((s) => s.trim()).filter(Boolean),
                          publicReplyTemplate: flowPublicReply,
                          dmTemplate: flowDmTemplate,
                          dmLink: flowDmLink,
                        },
                        dm: { mode: flowDmMode },
                      },
                    });
                    await metaComments.refresh();
                    setFlowModalOpen(false);
                    Alert.alert('Saved', 'Comment & DM reply flow updated.');
                  } catch (err) {
                    Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save flow.');
                  } finally {
                    setSavingFlow(false);
                  }
                }}
                style={{
                  marginTop: 4,
                  backgroundColor: colors.brand,
                  borderRadius: 12,
                  minHeight: 46,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: savingFlow ? 0.6 : 1,
                }}
              >
                {savingFlow ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' }}>
                    Save Reply Flow
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function resolveWorkspaceLink(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${WEB_URL.replace(/\/$/, '')}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function Thread({
  conversation,
  links,
  businessName,
  close,
}: {
  conversation: BgosConversation;
  links?: BgosWorkspace['links'];
  businessName?: string;
  close: () => void;
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const thread = useResource<BgosMessage[]>(
    `/api/omnichannel/conversations/${conversation.id}/messages`,
    15000,
  );
  const [paused, setPaused] = useState(conversation.aiPaused);
  const [text, setText] = useState('');
  const [attachedMediaUrl, setAttachedMediaUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meta = getChannelMeta(conversation.channel);

  useEffect(() => {
    if (thread.data?.length) {
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: false });
      }, 60);
    }
  }, [thread.data?.length]);

  async function takeover() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest<{ aiPaused: boolean }>(
        `/api/omnichannel/conversations/${conversation.id}/takeover`,
        { method: 'PATCH', body: { aiPaused: !paused } },
      );
      setPaused(result.aiPaused);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function generateAiReply() {
    setSuggesting(true);
    setError(null);
    try {
      const res = await apiRequest<{ reply: string }>('/api/forms/agents/preview/chat', {
        method: 'POST',
        body: {
          skipPersist: true,
          message: `Suggest a concise, friendly WhatsApp/customer reply for ${conversation.customerName || 'customer'} on ${conversation.channel}. Last message: ${conversation.lastMessage || 'General inquiry'}`,
        },
      });
      if (!res.reply?.trim()) {
        throw new Error('No AI suggestion returned. Please type your reply.');
      }
      setText(res.reply);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSuggesting(false);
    }
  }

  async function send() {
    if (!text.trim() && !attachedMediaUrl) return;
    setBusy(true);
    setError(null);
    try {
      const content = text.trim() || 'Sent attachment';
      const result = await apiRequest<BgosMessage>(
        `/api/omnichannel/conversations/${conversation.id}/messages`,
        {
          method: 'POST',
          body: {
            content,
            ...(attachedMediaUrl ? { mediaUrl: attachedMediaUrl } : {}),
          },
        },
      );
      setText('');
      setAttachedMediaUrl(null);
      setPaused(true);
      if (result.delivery && !['delivered', 'in_app'].includes(result.delivery.status)) {
        setError(result.delivery.error || result.delivery.reason || 'Saved, delivery pending.');
      }
      await thread.refresh();
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function applyQuickChip(chip: 'AI Suggest' | 'Booking Link' | 'Send Brochure' | 'Ask Date' | 'Send Quote') {
    const name = conversation.customerName || 'there';
    const biz = businessName || 'our team';

    if (chip === 'AI Suggest') {
      void generateAiReply();
      return;
    }
    if (chip === 'Send Brochure') {
      const brochurePdf = resolveWorkspaceLink(links?.brochure);
      const profileUrl = resolveWorkspaceLink(links?.profile) || resolveWorkspaceLink(links?.booking);
      const targetUrl = brochurePdf || profileUrl;
      if (!targetUrl) {
        Alert.alert('Brochure Link Not Ready', 'Upload a Brochure PDF or publish your Business Page first.');
        return;
      }
      if (brochurePdf) {
        setAttachedMediaUrl(brochurePdf);
        setText(`Hi ${name}! Please find ${biz}'s service brochure attached.`);
      } else {
        setAttachedMediaUrl(null);
        setText(`Hi ${name}! Here is ${biz}'s brochure & pricing details: ${targetUrl}`);
      }
      return;
    }
    if (chip === 'Booking Link') {
      setAttachedMediaUrl(null);
      const bookingUrl = resolveWorkspaceLink(links?.booking) || resolveWorkspaceLink(links?.profile);
      if (!bookingUrl) {
        Alert.alert('Booking Link Not Ready', 'Set up your Website & Booking page first.');
        return;
      }
      setText(`Hi ${name}! You can pick an available slot and book here: ${bookingUrl}`);
      return;
    }
    setAttachedMediaUrl(null);
    setText(
      chip === 'Send Quote'
        ? `Hi ${name}, could you share the service details so we can prepare a quick quote?`
        : `Hi ${name}, what date and time would you prefer for your appointment?`,
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
      {/* Clean Sticky Chat Header */}
      <View
        style={[
          styles.threadHeader,
          { paddingTop: Math.max(insets.top, 12) + 4 },
        ]}
      >
        <Pressable accessibilityRole="button" onPress={close} style={styles.threadBackBtn} hitSlop={8}>
          <MaterialIcons name="arrow-back" size={22} color="#0F172A" />
        </Pressable>

        <View style={{ position: 'relative' }}>
          <Avatar name={conversation.customerName || 'Customer'} size={38} />
          <View style={[styles.channelBadgeSmall, { backgroundColor: meta.color, width: 15, height: 15, borderRadius: 8 }]}>
            <MaterialIcons name={meta.icon} size={9} color="#FFFFFF" />
          </View>
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>
            {conversation.customerName || conversation.customerPhone || 'Customer'}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B', fontWeight: '500' }}>
            {meta.label}
            {conversation.customerPhone ? ` · ${conversation.customerPhone}` : ''}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={takeover}
          style={[
            styles.aiControlPill,
            { backgroundColor: paused ? '#FEF2F2' : '#ECFDF5', borderColor: paused ? '#FECACA' : '#A7F3D0' },
          ]}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: paused ? '#DC2626' : '#10B981',
            }}
          />
          <Text style={{ fontSize: 11, fontWeight: '800', color: paused ? '#B91C1C' : '#047857' }}>
            {paused ? 'Resume AI' : 'AI Active'}
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
      >
        {error || thread.error ? (
          <View style={{ paddingHorizontal: 14, paddingTop: 8 }}>
            <ErrorNotice message={error || thread.error} retry={thread.refresh} />
          </View>
        ) : null}

        {/* Full-Height Message Stream */}
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 18, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={thread.loading}
              onRefresh={() => void thread.refresh()}
              tintColor={colors.brand}
            />
          }
        >
          {thread.loading && !(thread.data?.length || conversation.messages?.length) ? (
            <Loading />
          ) : !(thread.data?.length || conversation.messages?.length) ? (
            <View style={{ flex: 1, justifyContent: 'center', paddingVertical: 40 }}>
              <Empty title="No messages yet" detail="Reply below to message this customer." />
            </View>
          ) : (
            (thread.data?.length ? thread.data : conversation.messages || []).map((m) => {
              const isCustomer = m.sender === 'customer';
              return (
                <View
                  key={m.id}
                  style={[
                    styles.chatBubble,
                    isCustomer ? styles.customerBubble : styles.teamBubble,
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '700',
                      color: isCustomer ? meta.color : 'rgba(255,255,255,0.85)',
                      marginBottom: 3,
                    }}
                  >
                    {isCustomer
                      ? conversation.customerName || 'Customer'
                      : m.sender === 'system'
                        ? 'AI Assistant'
                        : 'Your Team'}
                  </Text>
                  <Text style={[styles.bubbleText, { color: isCustomer ? '#0F172A' : '#FFFFFF' }]}>
                    {m.content}
                  </Text>
                  <Text
                    style={[
                      styles.bubbleTime,
                      { color: isCustomer ? '#94A3B8' : 'rgba(255,255,255,0.78)' },
                    ]}
                  >
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* Bottom Docked Quick Actions & Composer */}
        <View style={[styles.composerDock, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 6, paddingBottom: 8 }}
          >
            {(
              [
                { key: 'AI Suggest', icon: 'auto-awesome', accent: true },
                { key: 'Booking Link', icon: 'event', accent: false },
                { key: 'Send Brochure', icon: 'picture-as-pdf', accent: false },
                { key: 'Ask Date', icon: 'schedule', accent: false },
                { key: 'Send Quote', icon: 'receipt-long', accent: false },
              ] as const
            ).map((chip) => (
              <Pressable
                key={chip.key}
                disabled={suggesting && chip.key === 'AI Suggest'}
                onPress={() => applyQuickChip(chip.key)}
                style={[
                  styles.quickActionPill,
                  chip.accent && { backgroundColor: '#F3E8FF', borderColor: '#E9D5FF' },
                ]}
              >
                {suggesting && chip.key === 'AI Suggest' ? (
                  <ActivityIndicator size="small" color="#9333EA" />
                ) : (
                  <MaterialIcons
                    name={chip.icon}
                    size={13}
                    color={chip.accent ? '#9333EA' : colors.brand}
                  />
                )}
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '700',
                    color: chip.accent ? '#7E22CE' : '#0F172A',
                  }}
                >
                  {chip.key}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {attachedMediaUrl ? (
            <View style={styles.attachedBanner}>
              <MaterialIcons name="picture-as-pdf" size={16} color="#DC2626" />
              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: '#1E3A8A' }} numberOfLines={1}>
                PDF Brochure attached for delivery
              </Text>
              <Pressable onPress={() => setAttachedMediaUrl(null)} hitSlop={8}>
                <MaterialIcons name="close" size={16} color="#64748B" />
              </Pressable>
            </View>
          ) : null}

          <View style={styles.composerRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Write a reply…"
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={5000}
              style={styles.composerInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send Message"
              disabled={busy || (!text.trim() && !attachedMediaUrl)}
              onPress={send}
              style={[
                styles.sendCircleBtn,
                (!text.trim() && !attachedMediaUrl) || busy
                  ? { backgroundColor: '#CBD5E1' }
                  : { backgroundColor: colors.brand },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <MaterialIcons name="send" size={18} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  shareHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.soft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.softHover,
  },
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 3,
    gap: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 9,
  },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748B',
  },
  segmentTextActive: {
    color: colors.brand,
  },
  searchPill: {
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
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#0F172A',
    paddingVertical: 0,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  filterPillActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  filterCountBadge: {
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  filterCountText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  convRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  convRowUnread: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  channelBadgeSmall: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  channelTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  unreadCircle: {
    backgroundColor: colors.brand,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  threadBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
  },
  aiControlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chatBubble: {
    maxWidth: '82%',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
  },
  customerBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderTopLeftRadius: 4,
  },
  teamBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.brand,
    borderTopRightRadius: 4,
  },
  bubbleText: {
    fontSize: 14.5,
    lineHeight: 20,
  },
  bubbleTime: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  composerDock: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 8,
  },
  quickActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  attachedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0F172A',
  },
  sendCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

function InboxScreenRoute() {
  return <InboxView />;
}

export default withProtectedRoute(InboxScreenRoute);
