import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, Card, Badge, colors } from '../src/components/ui';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import { apiRequest } from '../src/lib/api';

type ActionKey =
  | 'open_geo_grid'
  | 'open_reviews'
  | 'open_protection'
  | 'open_food_menu'
  | 'open_posts'
  | 'open_settings';

interface CmoContext {
  business: {
    name: string;
    category: string;
    replyLanguage: string;
    protectionDriftCount: number;
  };
  audit: { score: number; grade: string };
  rankings: { trackedKeywordsCount: number };
  reviews: { avgRating: number | null; unrepliedCount: number };
  performance30d: { totalViews: number; callClicks: number } | null;
  suggestedPrompts: string[];
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: Array<{ key: ActionKey; label: string }>;
}

function VirtualCmoScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [context, setContext] = useState<CmoContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState<'English' | 'Hindi'>('English');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ context: CmoContext }>('/api/bgos/virtual-cmo');
      const ctx = res.context;
      setContext(ctx);
      if (String(ctx?.business?.replyLanguage || '').toLowerCase() === 'hindi') {
        setLanguage('Hindi');
      }
      setMessages((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                id: 'welcome',
                role: 'assistant',
                content: `Hi! I am your Virtual CMO for ${ctx.business.name}. Your GBP health is ${ctx.audit.score}/100 (${ctx.audit.grade}), with ${ctx.rankings.trackedKeywordsCount} tracked keywords and ${ctx.reviews.unrepliedCount} unreplied reviews. Ask me how to rank higher or convert more calls.`,
                actions: [
                  { key: 'open_geo_grid', label: 'Inspect Geo-Grid & Keywords' },
                  { key: 'open_reviews', label: 'Reply to Customer Reviews' },
                ],
              },
            ],
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Virtual CMO');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const handleAction = (key: ActionKey) => {
    if (key === 'open_geo_grid') router.push('/keyword-planner');
    else if (key === 'open_reviews') router.push('/(tabs)/reviews');
    else if (key === 'open_protection' || key === 'open_settings') router.push('/manage-profile');
    else if (key === 'open_food_menu') router.push('/food-menu-management');
    else if (key === 'open_posts') router.push('/(tabs)/marketing');
  };

  const sendQuestion = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;
    setError(null);
    setInput('');
    const userMsg: ChatItem = { id: `u-${Date.now()}`, role: 'user', content: clean };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);
    try {
      const res = await apiRequest<{
        reply: string;
        actions?: Array<{ key: ActionKey; label: string }>;
        context?: CmoContext;
      }>('/api/bgos/virtual-cmo', {
        method: 'POST',
        body: {
          message: clean,
          language,
          history: messages
            .filter((m) => m.id !== 'welcome')
            .slice(-6)
            .map((m) => ({ role: m.role, content: m.content })),
        },
      });
      if (res.context) setContext(res.context);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          actions: res.actions || [],
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Virtual CMO failed to respond');
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen
      title="AI Growth Coach"
      subtitle="Google Rankings & Marketing Coach"
      showBack
      onBack={() => router.back()}
      onRefresh={loadContext}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={80}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Context Strip */}
          {context ? (
            <Card style={styles.metricsCard}>
              <View style={styles.metricsHeader}>
                <Badge label="Live Grounded" success />
                <Pressable
                  onPress={() => setLanguage((l) => (l === 'English' ? 'Hindi' : 'English'))}
                  style={styles.langPill}
                >
                  <MaterialIcons name="translate" size={14} color="#0F172A" />
                  <Text style={styles.langText}>{language === 'Hindi' ? 'हिंदी' : 'English'}</Text>
                </Pressable>
              </View>
              <View style={styles.kpiGrid}>
                <View style={styles.kpiCell}>
                  <Text style={styles.kpiLabel}>GBP HEALTH</Text>
                  <Text style={styles.kpiVal}>
                    {context.audit.score}/100 ({context.audit.grade})
                  </Text>
                </View>
                <View style={styles.kpiCell}>
                  <Text style={styles.kpiLabel}>REVIEWS</Text>
                  <Text style={styles.kpiVal}>
                    {context.reviews.avgRating !== null ? `${context.reviews.avgRating}★` : '—'} ·{' '}
                    {context.reviews.unrepliedCount} open
                  </Text>
                </View>
                <View style={styles.kpiCell}>
                  <Text style={styles.kpiLabel}>KEYWORDS</Text>
                  <Text style={styles.kpiVal}>{context.rankings.trackedKeywordsCount} tracked</Text>
                </View>
                <View style={styles.kpiCell}>
                  <Text style={styles.kpiLabel}>30D CALLS</Text>
                  <Text style={styles.kpiVal}>
                    {context.performance30d ? `${context.performance30d.callClicks} calls` : 'Connect GBP'}
                  </Text>
                </View>
              </View>
            </Card>
          ) : loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.loadingText}>Loading business metrics...</Text>
            </View>
          ) : null}

          {/* Quick-ask Chips */}
          {context?.suggestedPrompts?.length ? (
            <View style={styles.promptsWrap}>
              {context.suggestedPrompts.map((prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => void sendQuestion(prompt)}
                  disabled={sending}
                  style={styles.promptChip}
                >
                  <MaterialIcons name="auto-awesome" size={13} color="#0B9042" />
                  <Text style={styles.promptText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Messages */}
          {messages.map((msg) => (
            <View
              key={msg.id}
              style={[styles.bubble, msg.role === 'user' ? styles.userBubble : styles.aiBubble]}
            >
              <Text style={[styles.msgText, msg.role === 'user' ? styles.userMsgText : undefined]}>
                {msg.content}
              </Text>
              {msg.role === 'assistant' && msg.actions?.length ? (
                <View style={styles.actionsWrap}>
                  {msg.actions.map((act) => (
                    <Pressable
                      key={act.key}
                      onPress={() => handleAction(act.key)}
                      style={styles.actionChip}
                    >
                      <Text style={styles.actionChipText}>{act.label}</Text>
                      <MaterialIcons name="arrow-outward" size={13} color="#0B9042" />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ))}

          {sending ? (
            <View style={[styles.bubble, styles.aiBubble]}>
              <Text style={styles.loadingText}>Analyzing rankings, reviews & profile gaps...</Text>
            </View>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>

        <View style={[styles.composerBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={
              language === 'Hindi'
                ? 'रैंकिंग या कॉल्स बढ़ाने के लिए पूछें...'
                : 'Ask how to boost Maps rank or calls...'
            }
            placeholderTextColor="#94A3B8"
            style={styles.input}
            editable={!sending}
          />
          <Pressable
            onPress={() => void sendQuestion(input)}
            disabled={sending || !input.trim()}
            style={[styles.sendBtn, (sending || !input.trim()) && styles.disabledBtn]}
          >
            <MaterialIcons name="send" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default withProtectedRoute(VirtualCmoScreen);

const styles = StyleSheet.create({
  metricsCard: { padding: 12, gap: 10 },
  metricsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  langText: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCell: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#64748B' },
  kpiVal: { fontSize: 12.5, fontWeight: '800', color: '#0F172A', marginTop: 2 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 },
  loadingText: { fontSize: 12.5, color: '#64748B' },
  promptsWrap: { gap: 6 },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  promptText: { fontSize: 12, fontWeight: '600', color: '#065F46', flex: 1 },
  bubble: { borderRadius: 16, padding: 12, gap: 8 },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '88%',
    backgroundColor: '#009F50',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    maxWidth: '94%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  msgText: { fontSize: 13.5, lineHeight: 20, color: '#0F172A' },
  userMsgText: { color: '#FFFFFF' },
  actionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  actionChipText: { fontSize: 11.5, fontWeight: '700', color: '#0B9042' },
  errorText: { fontSize: 12.5, color: '#DC2626' },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0B9042',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: { opacity: 0.5 },
});
