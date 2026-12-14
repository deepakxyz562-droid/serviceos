import React, { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
  Screen,
  Card,
  Action,
  Field,
  Empty,
  Loading,
  ErrorNotice,
  ui,
  colors,
  Avatar,
  Badge,
  Chip,
} from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { WEB_URL } from '../src/lib/constants';
import { getBgosWebUrl } from '../src/lib/bgos-urls';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import type { BgosConversation, BgosMessage, BgosWorkspace } from '../src/types/bgos-contracts';

export function InboxView({ embedded = false }: { embedded?: boolean }) {
  const inbox = useResource<BgosConversation[]>('/api/omnichannel/conversations', 25000);
  const workspace = useResource<BgosWorkspace>('/api/bgos/workspace');
  const tickets = useResource<{ tickets: any[] }>('/api/support/tickets?limit=20');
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
    paramChannel ? paramChannel.toLowerCase() : 'all',
  );
  const [search, setSearch] = useState('');
  const handledDeepLinkRef = useRef<string>('');
  const handledChannelRef = useRef<string>('');

  useEffect(() => {
    if (paramChannel && handledChannelRef.current !== paramChannel) {
      handledChannelRef.current = paramChannel;
      setActiveTab('inbox');
      setChannelFilter(paramChannel.toLowerCase());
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
      const cPhone = String((c as { customerPhone?: string }).customerPhone || c.customerName || '').replace(/\D/g, '');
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

  // Dynamic live channel counts
  const channelCounts = rawList.reduce((acc, c) => {
    const ch = (c.channel || 'web').toLowerCase();
    acc[ch] = (acc[ch] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const items = rawList.filter((c) => {
    const matchesSearch = `${c.customerName || ''} ${c.lastMessage || ''}`
      .toLowerCase()
      .includes(search.toLowerCase());
    if (!matchesSearch) return false;

    if (activeTab === 'inbox') {
      if (channelFilter === 'all') return true;
      if (channelFilter === 'team') return c.aiPaused;
      return (c.channel || '').toLowerCase() === channelFilter.toLowerCase();
    }


    return true;
  });

  const unreadTotal = rawList.reduce((s, c) => s + (c.unreadCount || 0), 0);
  const agent = agents.data?.agents?.[0];
  const chatLink = agent ? `${WEB_URL}/chat/${encodeURIComponent(agent.slug || agent.id)}` : null;

  async function shareChatLink() {
    if (!chatLink) { Alert.alert('Chat not configured', 'Configure an assistant in BGOS web before sharing its chat link.'); return; }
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

  return (
    <Screen
      title="Unified Inbox"
      subtitle="Omnichannel conversations, visitor radar & support tickets."
      onRefresh={activeTab !== 'inbox' ? inbox.refresh : undefined}
      scrollable={activeTab !== 'inbox'}
      showBack={!embedded}
      hideNavBar={embedded}
      rightAction={
        <Pressable accessibilityRole="button" onPress={shareChatLink} style={styles.shareHeaderBtn}>
          <MaterialIcons name="share" size={18} color={colors.brand} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>Share Link</Text>
        </Pressable>
      }
    >
      {/* 3 Equal-Width Top Segment Switchers: Conversations, Engage, Tickets */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: activeTab === 'inbox' ? 16 : 0,
          paddingTop: activeTab === 'inbox' ? 10 : 0,
          paddingBottom: 6,
        }}
      >
        {(
          [
            { key: 'inbox', label: `Conversations (${rawList.length})` },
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
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 8,
                paddingHorizontal: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? colors.brand : colors.line,
                backgroundColor: active ? colors.brand : colors.surface,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: active ? '#FFFFFF' : colors.muted,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeTab !== 'inbox' ? <ErrorNotice message={inbox.error} retry={inbox.refresh} /> : null}

      {/* CONVERSATIONS INBOX TAB (Virtualized FlatList) */}
      {activeTab === 'inbox' && (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 64 }}
          refreshControl={
            <RefreshControl
              refreshing={inbox.loading}
              onRefresh={() => void inbox.refresh()}
              tintColor={colors.brand}
            />
          }
          ListHeaderComponent={
            <View style={{ gap: 10, marginBottom: 4 }}>
              <ErrorNotice message={inbox.error} retry={inbox.refresh} />
              {embedded ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.muted }}>
                    Recent customer threads
                  </Text>
                  <Pressable accessibilityRole="button" onPress={shareChatLink} style={styles.shareHeaderBtn}>
                    <MaterialIcons name="share" size={15} color={colors.brand} />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.brand }}>Share Chat Link</Text>
                  </Pressable>
                </View>
              ) : null}
              <Field
                label="Search conversations"
                value={search}
                onChangeText={setSearch}
                placeholder="Search by customer name or message…"
              />

              {/* Dynamic Channel Filter Pills */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={ui.row}>
                  {[
                    { key: 'all', label: 'All', count: rawList.length },
                    { key: 'whatsapp', label: 'WhatsApp', count: channelCounts['whatsapp'] || 0 },
                    { key: 'instagram', label: 'Instagram', count: channelCounts['instagram'] || 0 },
                    { key: 'messenger', label: 'Messenger', count: channelCounts['messenger'] || 0 },
                    { key: 'calls', label: 'Calls', count: channelCounts['calls'] || 0 },
                    { key: 'sms', label: 'SMS', count: channelCounts['sms'] || 0 },
                    { key: 'team', label: 'Needs Human', count: rawList.filter((c) => c.aiPaused).length },
                  ].map((ch) => (
                    <Chip
                      key={ch.key}
                      label={ch.label}
                      count={ch.count}
                      selected={channelFilter === ch.key}
                      onPress={() => setChannelFilter(ch.key)}
                    />
                  ))}
                </View>
              </ScrollView>
            </View>
          }
          ListEmptyComponent={
            inbox.loading ? (
              <Loading />
            ) : (
              <Empty
                title="You're all caught up"
                detail="No customer conversations matching this filter. New inquiries from connected channels will appear here automatically."
                actionLabel="Share Direct Chat Link"
                onAction={shareChatLink}
              />
            )
          }
          renderItem={({ item: c }) => (
            <Card style={{ padding: 0, marginBottom: 6 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open conversation with ${c.customerName}`}
                onPress={() => setSelected(c)}
                style={[
                  ui.menuRow,
                  {
                    paddingHorizontal: 16,
                    borderBottomWidth: 0,
                    backgroundColor: c.unreadCount > 0 ? '#F0FDF4' : 'transparent',
                  },
                ]}
              >
                <View style={{ position: 'relative' }}>
                  <Avatar name={c.customerName || 'Customer'} size={46} />
                  <View
                    style={[
                      styles.channelBadgeSmall,
                      {
                        backgroundColor:
                          (c.channel || '').toLowerCase() === 'whatsapp'
                            ? '#25D366'
                            : (c.channel || '').toLowerCase() === 'instagram'
                            ? '#E1306C'
                            : colors.brand,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={
                        (c.channel || '').toLowerCase() === 'whatsapp'
                          ? 'chat'
                          : (c.channel || '').toLowerCase() === 'instagram'
                          ? 'camera-alt'
                          : 'language'
                      }
                      size={11}
                      color="#FFFFFF"
                    />
                  </View>
                </View>

                <View style={{ flex: 1 }}>
                  <View style={[ui.row, { justifyContent: 'space-between' }]}>
                    <Text style={ui.heading}>{c.customerName || 'Customer'}</Text>
                    <Text style={ui.caption}>
                      {c.lastMessageTime
                        ? new Date(c.lastMessageTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'Recent'}
                    </Text>
                  </View>

                  <Text
                    numberOfLines={1}
                    style={[
                      ui.caption,
                      {
                        color: c.unreadCount > 0 ? colors.ink : colors.muted,
                        fontWeight: c.unreadCount > 0 ? '700' : '400',
                      },
                    ]}
                  >
                    {c.lastMessage || 'New inquiry received'}
                  </Text>

                  <View style={[ui.row, { marginTop: 4, gap: 6 }]}>
                    <Badge label={c.channel || 'Web'} accent={(c.channel || '').toLowerCase() === 'whatsapp'} />
                    {c.aiPaused ? <Badge label="With Team" danger /> : <Badge label="AI Active" success />}
                  </View>
                </View>

                {c.unreadCount > 0 ? (
                  <View style={styles.unreadCircle}>
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{c.unreadCount}</Text>
                  </View>
                ) : (
                  <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
                )}
              </Pressable>
            </Card>
          )}
        />
      )}

      {activeTab === 'engage' && (
        <Card>
          <Text style={ui.heading}>Customer chat & live visitors</Text>
          <Text style={ui.body}>Share your configured assistant chat. Live visitor monitoring is available in the web inbox.</Text>
          <Action label="Share Chat Link" disabled={!chatLink} onPress={shareChatLink} />
          <Action secondary label="Open Live Engage · Web" onPress={() => Linking.openURL(getBgosWebUrl('liveChat')).catch(() => Alert.alert('Unable to open browser'))} />
        </Card>
      )}
      {activeTab === 'tickets' && (
        <Card>
          <View style={[ui.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
            <Text style={ui.heading}>Tickets & Support</Text>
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

      {/* Chat Thread Modal with Back Button & Real AI Suggestions */}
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
  const thread = useResource<BgosMessage[]>(`/api/omnichannel/conversations/${conversation.id}/messages`, 15000);
  const [paused, setPaused] = useState(conversation.aiPaused);
  const [mode, setMode] = useState<'reply' | 'ai_reply'>('reply');
  const [text, setText] = useState('');
  const [attachedMediaUrl, setAttachedMediaUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function takeover() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest<{ aiPaused: boolean }>(
        `/api/omnichannel/conversations/${conversation.id}/takeover`,
        { method: 'PATCH', body: { aiPaused: !paused } }
      );
      setPaused(result.aiPaused);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function generateAiReply() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ reply: string }>('/api/forms/agents/preview/chat', {
        method: 'POST',
        body: {
          message: `Suggest a helpful professional customer reply for ${conversation.customerName} on ${conversation.channel}. Context: ${conversation.lastMessage || 'General inquiry'}`,
        },
      });
      if (!res.reply?.trim()) throw new Error('No AI suggestion returned. Please write your reply or try again.');
      setText(res.reply);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setMode('reply');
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
        }
      );
      setText('');
      setAttachedMediaUrl(null);
      if (mode === 'reply') setPaused(true);
      if (result.delivery && !['delivered', 'in_app'].includes(result.delivery.status)) {
        setError(result.delivery.error || result.delivery.reason || 'Saved, delivery confirmation pending.');
      }
      await thread.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title={conversation.customerName || 'Customer'}
      subtitle={`${conversation.channel} · ${paused ? 'AI Paused (You are in control)' : 'AI Active'}`}
      onRefresh={thread.refresh}
      showBack={true}
      onBack={close}

    >
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <Action label="← Back to Inbox" secondary onPress={close} />
        <Action
          label={paused ? 'Resume AI' : 'Take Over · Pause AI'}
          disabled={busy}
          secondary={!paused}
          onPress={takeover}
        />
      </View>

      <ErrorNotice message={error || thread.error} retry={thread.refresh} />

      {/* Message Stream */}
      <ScrollView style={{ minHeight: 280, maxHeight: 420 }} showsVerticalScrollIndicator={false}>
        <View style={{ gap: 10, paddingVertical: 8 }}>
          {thread.loading ? (
            <Loading />
          ) : !thread.data?.length ? (
            <Empty title="No messages yet" detail="Start the conversation below." />
          ) : (
            thread.data.map((m) => {
              const isCustomer = m.sender === 'customer';

              return (
                <View
                  key={m.id}
                  style={[
                    styles.chatBubble,
                    isCustomer ? styles.customerBubble : styles.teamBubble,
                  ]}
                >
                  <View style={[ui.row, { justifyContent: 'space-between', marginBottom: 4 }]}>
                    <Text style={[styles.bubbleAuthor, { color: isCustomer ? colors.brand : colors.brandSoft }]}>
                      {isCustomer ? conversation.customerName : m.sender === 'system' ? '🤖 AI Assistant' : 'Your Team'}
                    </Text>
                  </View>
                  <Text style={[styles.bubbleText, { color: isCustomer ? colors.ink : '#FFFFFF' }]}>
                    {m.content}
                  </Text>
                  <Text style={[styles.bubbleTime, { color: isCustomer ? colors.muted : '#D1EAE5' }]}>
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
      {/* Quick Action Chips (including Brochure & Booking Links) */}
      <View style={[ui.row, { flexWrap: 'wrap', gap: 6, marginVertical: 6 }]}>
        {(['Get Quote', 'Book Appointment', 'Ask a Question', 'Send Brochure', 'Booking Link'] as const).map((chip) => (
          <Pressable
            key={chip}
            onPress={() => {
              const name = conversation.customerName || 'there';
              const biz = businessName || 'our team';
              if (chip === 'Send Brochure') {
                const brochurePdf = resolveWorkspaceLink(links?.brochure);
                const profileUrl = resolveWorkspaceLink(links?.profile) || resolveWorkspaceLink(links?.booking);
                const targetUrl = brochurePdf || profileUrl;
                if (!targetUrl) {
                  Alert.alert('Brochure Link Not Ready', 'Upload a Brochure PDF in Setup or publish your Digital Business Page first.');
                  return;
                }
                if (brochurePdf) {
                  setAttachedMediaUrl(brochurePdf);
                  setText(`Hi ${name}! Please find ${biz}'s service brochure attached.`);
                } else {
                  setAttachedMediaUrl(null);
                  setText(`Hi ${name}! Here is ${biz}'s service brochure, pricing & details: ${targetUrl}`);
                }
                return;
              }
              if (chip === 'Booking Link') {
                setAttachedMediaUrl(null);
                const bookingUrl = resolveWorkspaceLink(links?.booking) || resolveWorkspaceLink(links?.profile);
                if (!bookingUrl) {
                  Alert.alert('Booking Link Not Ready', 'Set up your Online Booking Page in Tools first.');
                  return;
                }
                setText(`Hi ${name}! You can view available time slots & book instantly here: ${bookingUrl}`);
                return;
              }
              setAttachedMediaUrl(null);
              setText(
                chip === 'Get Quote'
                  ? 'Could you share the service you need so we can prepare a quote?'
                  : chip === 'Book Appointment'
                    ? 'What date and time would you prefer for your appointment?'
                    : 'How can we help you today?',
              );
            }}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 14,
              backgroundColor: chip === 'Send Brochure' || chip === 'Booking Link' ? '#ECFDF5' : colors.soft,
              borderWidth: 1,
              borderColor: chip === 'Send Brochure' || chip === 'Booking Link' ? '#86EFAC' : colors.line,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: chip === 'Send Brochure' || chip === 'Booking Link' ? '#047857' : colors.brand }}>
              {chip}
            </Text>
          </Pressable>
        ))}
      </View>

      {attachedMediaUrl ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            backgroundColor: '#EFF6FF',
            borderWidth: 1,
            borderColor: '#BFDBFE',
            marginBottom: 6,
          }}
        >
          <MaterialIcons name="picture-as-pdf" size={16} color="#DC2626" />
          <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: '#1E3A8A' }} numberOfLines={1}>
            PDF Brochure attached for WhatsApp delivery
          </Text>
          <Pressable onPress={() => setAttachedMediaUrl(null)} hitSlop={8}>
            <MaterialIcons name="close" size={16} color="#64748B" />
          </Pressable>
        </View>
      ) : null}

      {/* 3-Mode Action Pill Bar: Reply, AI Reply, Note */}
      <View style={[ui.row, { justifyContent: 'space-between', backgroundColor: colors.surface, padding: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.line }]}>
        <Chip label="✍️ Reply" selected={mode === 'reply'} onPress={() => setMode('reply')} />
        <Chip label="✨ AI Suggestion" selected={mode === 'ai_reply'} onPress={generateAiReply} />
      </View>

      {/* Composer */}
      <Field
        label="Message Composer"
        multiline
        value={text}
        onChangeText={setText}
        maxLength={5000}
        placeholder="Type your message…"
      />

      <Action
        label={busy ? 'Sending…' : attachedMediaUrl ? 'Send Message + Brochure PDF' : 'Send Message'}
        icon="send"
        disabled={busy || (!text.trim() && !attachedMediaUrl)}
        onPress={send}
      />
    </Screen>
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
  unreadCircle: {
    backgroundColor: colors.danger,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  radarContainer: {
    width: 160,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 12,
  },
  radarRing: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 2,
    opacity: 0.35,
  },
  radarCenter: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  radarBlip: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  callIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBubble: {
    maxWidth: '82%',
    padding: 12,
    borderRadius: 16,
  },
  customerBubble: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  teamBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.brand,
  },
  bubbleAuthor: {
    fontSize: 11,
    fontWeight: '700',
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  bubbleTime: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  noteBubble: {
    alignSelf: 'center',
    width: '95%',
    backgroundColor: colors.note,
    borderColor: colors.noteBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginVertical: 4,
  },
});

function InboxScreenRoute() {
  return <InboxView />;
}

export default withProtectedRoute(InboxScreenRoute);
