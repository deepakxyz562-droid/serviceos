import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';

type AgentTone = 'friendly' | 'professional' | 'casual' | 'concise';
type ResponseLength = 'minimal' | 'short' | 'long' | 'chatty';
type KnowledgeSourceType = 'text' | 'file' | 'link' | 'qa';

interface AgentPersona {
  name: string;
  role: string;
  language: string;
  tone: AgentTone;
  responseLength: ResponseLength;
  guidelines: string[];
}

interface KnowledgeItem {
  id: string;
  sourceType: KnowledgeSourceType;
  title: string;
  content: string;
  question?: string | null;
  url?: string | null;
  enabled: boolean;
}

interface AgentStudioResponse {
  persona: AgentPersona;
  knowledge: KnowledgeItem[];
  testMode: boolean;
}

const ROLE_PRESETS = [
  'Customer Support Agent',
  'Sales & Booking Assistant',
  'Clinic / Salon Receptionist',
];

const TONES: Array<{ key: AgentTone; label: string }> = [
  { key: 'friendly', label: 'Friendly' },
  { key: 'professional', label: 'Professional' },
  { key: 'casual', label: 'Casual' },
  { key: 'concise', label: 'Concise' },
];

const LENGTHS: Array<{ key: ResponseLength; label: string }> = [
  { key: 'minimal', label: 'Minimal' },
  { key: 'short', label: 'Short' },
  { key: 'long', label: 'Long' },
  { key: 'chatty', label: 'Chatty' },
];

const KB_SOURCES: Array<{
  key: KnowledgeSourceType;
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  color: string;
  bg: string;
  desc: string;
}> = [
  { key: 'text', label: 'Knowledge', icon: 'article', color: '#16A34A', bg: '#F0FDF4', desc: 'Add text info, policies & pricing' },
  { key: 'file', label: 'File / PDF', icon: 'upload-file', color: '#2563EB', bg: '#EFF6FF', desc: 'Link a PDF brochure or catalog' },
  { key: 'link', label: 'Website Link', icon: 'link', color: '#D97706', bg: '#FFFBEB', desc: 'Add website URL for AI context' },
  { key: 'qa', label: 'Q & A', icon: 'question-answer', color: '#7C3AED', bg: '#F5F3FF', desc: 'Add exact question & answer pairs' },
];

export default function AgentStudioScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data, loading, error, refresh } = useResource<AgentStudioResponse>('/api/bgos/agent-studio');

  const [tab, setTab] = useState<'persona' | 'knowledge'>('persona');
  const [name, setName] = useState('BGOS Assistant');
  const [role, setRole] = useState('Customer Support & Booking Agent');
  const [language, setLanguage] = useState('English');
  const [tone, setTone] = useState<AgentTone>('friendly');
  const [responseLength, setResponseLength] = useState<ResponseLength>('short');
  const [guidelines, setGuidelines] = useState<string[]>([]);
  const [newGuideline, setNewGuideline] = useState('');
  const [savingPersona, setSavingPersona] = useState(false);

  const [kbFilter, setKbFilter] = useState<'all' | KnowledgeSourceType>('all');
  const [kbModalOpen, setKbModalOpen] = useState(false);
  const [kbType, setKbType] = useState<KnowledgeSourceType>('text');
  const [kbTitle, setKbTitle] = useState('');
  const [kbQuestion, setKbQuestion] = useState('');
  const [kbUrl, setKbUrl] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [savingKb, setSavingKb] = useState(false);

  useEffect(() => {
    if (!data?.persona) return;
    setName(data.persona.name);
    setRole(data.persona.role);
    setLanguage(data.persona.language);
    setTone(data.persona.tone);
    setResponseLength(data.persona.responseLength);
    setGuidelines(data.persona.guidelines || []);
  }, [data]);

  const handleSavePersona = async () => {
    setSavingPersona(true);
    try {
      await apiRequest('/api/bgos/agent-studio', {
        method: 'PATCH',
        body: {
          persona: {
            name: name.trim(),
            role: role.trim(),
            language: language.trim() || 'English',
            tone,
            responseLength,
            guidelines,
          },
        },
      });
      await refresh();
      Alert.alert('Saved', 'AI Persona & guidelines updated.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save persona.');
    } finally {
      setSavingPersona(false);
    }
  };

  const handleAddGuideline = () => {
    const clean = newGuideline.trim();
    if (!clean) return;
    setGuidelines((prev) => [...prev, clean]);
    setNewGuideline('');
  };

  const openAddKbModal = (type: KnowledgeSourceType) => {
    setKbType(type);
    setKbTitle('');
    setKbQuestion('');
    setKbUrl('');
    setKbContent('');
    setKbModalOpen(true);
  };

  const handleSaveKb = async () => {
    setSavingKb(true);
    try {
      await apiRequest('/api/bgos/agent-studio', {
        method: 'POST',
        body: {
          sourceType: kbType,
          title: kbTitle.trim(),
          question: kbQuestion.trim() || undefined,
          url: kbUrl.trim() || undefined,
          content: kbContent.trim() || undefined,
        },
      });
      setKbModalOpen(false);
      await refresh();
    } catch (err) {
      Alert.alert('Unable to add', err instanceof Error ? err.message : 'Check required fields.');
    } finally {
      setSavingKb(false);
    }
  };

  const handleToggleKb = async (item: KnowledgeItem, enabled: boolean) => {
    try {
      await apiRequest('/api/bgos/agent-studio', {
        method: 'PATCH',
        body: { toggleKnowledgeId: item.id, enabled },
      });
      await refresh();
    } catch {
      // Ignore transient error
    }
  };

  const handleDeleteKb = (item: KnowledgeItem) => {
    Alert.alert('Remove Knowledge?', `Delete "${item.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await apiRequest(`/api/bgos/agent-studio?id=${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
          });
          await refresh();
        },
      },
    ]);
  };

  const kbItems = (data?.knowledge || []).filter(
    (k) => kbFilter === 'all' || k.sourceType === kbFilter,
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#F7FAF8' }}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color="#0F172A" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Train AI Agent</Text>
          <Text style={styles.headerSubtitle}>AI Persona, Tone, Guidelines &amp; Knowledge Base</Text>
        </View>
      </View>

      {/* Segmented Tabs */}
      <View style={styles.tabBar}>
        <Pressable
          onPress={() => setTab('persona')}
          style={[styles.tabPill, tab === 'persona' && styles.tabPillActive]}
        >
          <Text style={[styles.tabText, tab === 'persona' && styles.tabTextActive]}>
            AI Persona
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setTab('knowledge')}
          style={[styles.tabPill, tab === 'knowledge' && styles.tabPillActive]}
        >
          <Text style={[styles.tabText, tab === 'knowledge' && styles.tabTextActive]}>
            Knowledge Base ({data?.knowledge?.length || 0})
          </Text>
        </Pressable>
      </View>

      {loading && !data ? (
        <View style={{ padding: 40, alignItems: 'center' }}>
          <ActivityIndicator size="small" color={colors.accent} />
        </View>
      ) : error && !data ? (
        <View style={{ padding: 16 }}>
          <Card>
            <Text style={{ color: '#DC2626', marginBottom: 8 }}>{error}</Text>
            <Pressable onPress={() => void refresh()} style={styles.saveBtn}>
              <Text style={styles.saveBtnText}>Retry</Text>
            </Pressable>
          </Card>
        </View>
      ) : tab === 'persona' ? (
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 24) + 24,
            gap: 12,
          }}
        >
          <Card style={{ gap: 12 }}>
            <Text style={styles.sectionTitle}>Identity &amp; Voice</Text>

            <View>
              <Text style={styles.label}>Agent Name</Text>
              <TextInput value={name} onChangeText={setName} style={styles.input} />
            </View>

            <View>
              <Text style={styles.label}>Agent Role</Text>
              <TextInput value={role} onChangeText={setRole} style={styles.input} />
              <View style={styles.chipWrap}>
                {ROLE_PRESETS.map((preset) => (
                  <Pressable
                    key={preset}
                    onPress={() => setRole(preset)}
                    style={[styles.chip, role === preset && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, role === preset && styles.chipTextActive]}>
                      {preset}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View>
              <Text style={styles.label}>Default Language</Text>
              <TextInput value={language} onChangeText={setLanguage} style={styles.input} />
            </View>

            <View>
              <Text style={styles.label}>Tone of Voice</Text>
              <View style={styles.chipWrap}>
                {TONES.map((t) => (
                  <Pressable
                    key={t.key}
                    onPress={() => setTone(t.key)}
                    style={[styles.chip, tone === t.key && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, tone === t.key && styles.chipTextActive]}>
                      {t.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View>
              <Text style={styles.label}>Chat Response Length</Text>
              <View style={styles.chipWrap}>
                {LENGTHS.map((l) => (
                  <Pressable
                    key={l.key}
                    onPress={() => setResponseLength(l.key)}
                    style={[styles.chip, responseLength === l.key && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, responseLength === l.key && styles.chipTextActive]}>
                      {l.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={styles.sectionTitle}>Chat Guidelines</Text>
            {guidelines.map((g, idx) => (
              <View key={`${idx}_${g.slice(0, 12)}`} style={styles.guidelineRow}>
                <Text style={styles.guidelineText}>{g}</Text>
                <Pressable
                  onPress={() => setGuidelines((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <MaterialIcons name="delete-outline" size={18} color="#DC2626" />
                </Pressable>
              </View>
            ))}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={newGuideline}
                onChangeText={setNewGuideline}
                placeholder="Add rule (e.g. Always offer a demo slot)"
                style={[styles.input, { flex: 1 }]}
              />
              <Pressable onPress={handleAddGuideline} style={styles.addRuleBtn}>
                <MaterialIcons name="add" size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          </Card>

          <Pressable
            onPress={() => void handleSavePersona()}
            disabled={savingPersona}
            style={[styles.saveBtn, savingPersona && { opacity: 0.6 }]}
          >
            {savingPersona ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.saveBtnText}>Save AI Persona</Text>
            )}
          </Pressable>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 24) + 24,
            gap: 12,
          }}
        >
          <Card style={{ gap: 10 }}>
            <Text style={styles.sectionTitle}>Add Training Source</Text>
            <View style={styles.sourceGrid}>
              {KB_SOURCES.map((src) => (
                <Pressable
                  key={src.key}
                  onPress={() => openAddKbModal(src.key)}
                  style={styles.sourceCard}
                >
                  <View style={[styles.sourceIcon, { backgroundColor: src.bg }]}>
                    <MaterialIcons name={src.icon} size={18} color={src.color} />
                  </View>
                  <Text style={styles.sourceTitle}>{src.label}</Text>
                  <Text style={styles.sourceDesc}>{src.desc}</Text>
                </Pressable>
              ))}
            </View>
          </Card>

          <View style={styles.chipWrap}>
            {(['all', 'text', 'file', 'link', 'qa'] as const).map((f) => (
              <Pressable
                key={f}
                onPress={() => setKbFilter(f)}
                style={[styles.chip, kbFilter === f && styles.chipActive]}
              >
                <Text style={[styles.chipText, kbFilter === f && styles.chipTextActive]}>
                  {f === 'all' ? 'All' : f.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          {kbItems.length === 0 ? (
            <Card>
              <Text style={{ fontSize: 13, color: '#64748B', textAlign: 'center', paddingVertical: 14 }}>
                No knowledge sources yet. Tap any source above to train your AI.
              </Text>
            </Card>
          ) : (
            kbItems.map((item) => (
              <Card key={item.id} style={{ gap: 6 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: '#0F172A' }}>
                    {item.title}
                  </Text>
                  <Switch
                    value={item.enabled}
                    onValueChange={(val) => void handleToggleKb(item, val)}
                    trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                    thumbColor="#FFFFFF"
                  />
                </View>
                {item.question ? (
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#334155' }}>
                    Q: {item.question}
                  </Text>
                ) : null}
                {item.url ? (
                  <Text style={{ fontSize: 12, color: '#2563EB' }} numberOfLines={1}>
                    {item.url}
                  </Text>
                ) : null}
                {item.content ? (
                  <Text style={{ fontSize: 12.5, color: '#475569' }} numberOfLines={3}>
                    {item.content}
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 4 }}>
                  <Pressable onPress={() => handleDeleteKb(item)}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>Delete</Text>
                  </Pressable>
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      )}

      <Modal visible={kbModalOpen} transparent animationType="slide" onRequestClose={() => setKbModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                Add {KB_SOURCES.find((s) => s.key === kbType)?.label}
              </Text>
              <Pressable onPress={() => setKbModalOpen(false)}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <View style={{ gap: 10 }}>
              <TextInput
                value={kbTitle}
                onChangeText={setKbTitle}
                placeholder="Title (e.g. Refund Policy, Pricing Guide)"
                style={styles.input}
              />
              {kbType === 'qa' ? (
                <TextInput
                  value={kbQuestion}
                  onChangeText={setKbQuestion}
                  placeholder="Customer Question *"
                  style={styles.input}
                />
              ) : null}
              {kbType === 'file' || kbType === 'link' ? (
                <TextInput
                  value={kbUrl}
                  onChangeText={setKbUrl}
                  placeholder={kbType === 'file' ? 'https://.../brochure.pdf *' : 'https://yourwebsite.com/faq *'}
                  autoCapitalize="none"
                  style={styles.input}
                />
              ) : null}
              <TextInput
                value={kbContent}
                onChangeText={setKbContent}
                placeholder={kbType === 'qa' ? 'Answer *' : 'Details / summary for AI'}
                multiline
                style={[styles.input, { minHeight: 84, textAlignVertical: 'top' }]}
              />
              <Pressable
                onPress={() => void handleSaveKb()}
                disabled={savingKb}
                style={[styles.saveBtn, savingKb && { opacity: 0.6 }]}
              >
                {savingKb ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>Add to Knowledge Base</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  headerSubtitle: { fontSize: 12, color: '#64748B', marginTop: 1 },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  tabPillActive: { backgroundColor: '#16A34A' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#FFFFFF' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  label: { fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  chipActive: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  chipTextActive: { color: '#15803D' },
  guidelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  guidelineText: { flex: 1, fontSize: 12.5, color: '#334155' },
  addRuleBtn: {
    width: 42,
    borderRadius: 10,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    backgroundColor: '#16A34A',
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  sourceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  sourceCard: {
    width: '48%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 6,
  },
  sourceIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  sourceDesc: { fontSize: 11, color: '#64748B' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 12,
  },
});
