import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Card, Action, Chip, Badge, SearchPill, ui, colors } from '../ui';
import { apiRequest } from '../../lib/api';
import {
  AGENT_DEFAULT_LANGUAGES,
  AGENT_FORM_PRESETS,
  AGENT_RESPONSE_LENGTHS,
  AGENT_ROLE_CHIPS,
  AGENT_TOOL_DEFINITIONS,
  AGENT_WORKFLOW_TEMPLATES,
  type AgentFormFieldDraft,
  type ConnectedFormRef,
  type FormAgentData,
} from '../../../../src/features/forms/types/agent-types';

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=200&auto=format&fit=crop&q=80';

/**
 * Shared AI Persona extensions matching Jotform's AI Persona screen:
 * Role quick-chips, Default Language, Chat/Voice/Email style tabs,
 * 4-step Response Length slider (Minimal -> Chatty), and Channel Guidelines.
 */
export function AgentPersonaExtrasCard({
  draft,
  onEdit,
}: {
  draft: FormAgentData;
  onEdit: (patch: Partial<FormAgentData>) => void;
}) {
  const persona = draft.settings?.persona || {};
  const activeChannel = persona.conversationStyleTab || 'chat';
  const responseLength = persona.responseLength || 'short';
  const defaultLanguage = persona.defaultLanguage || draft.settings?.language || 'English';

  const guidelinesKey =
    activeChannel === 'voice'
      ? 'voiceGuidelines'
      : activeChannel === 'email'
        ? 'emailGuidelines'
        : 'chatGuidelines';
  const guidelines: string[] = Array.isArray(persona[guidelinesKey])
    ? (persona[guidelinesKey] as string[])
    : [];

  const [newGuideline, setNewGuideline] = useState('');
  const [addingGuideline, setAddingGuideline] = useState(false);

  const patchPersona = (patch: Partial<NonNullable<NonNullable<FormAgentData['settings']>['persona']>>) => {
    const baseSettings = (draft.settings || {}) as NonNullable<FormAgentData['settings']>;
    onEdit({
      settings: {
        ...baseSettings,
        ...(patch.defaultLanguage ? { language: patch.defaultLanguage } : {}),
        persona: {
          ...persona,
          ...patch,
        },
      },
    });
  };

  const handleAddGuideline = () => {
    const clean = newGuideline.trim();
    if (!clean) return;
    patchPersona({ [guidelinesKey]: [...guidelines, clean] });
    setNewGuideline('');
    setAddingGuideline(false);
  };

  const handleDeleteGuideline = (index: number) => {
    patchPersona({ [guidelinesKey]: guidelines.filter((_, idx) => idx !== index) });
  };

  const lengthIdx = Math.max(
    0,
    AGENT_RESPONSE_LENGTHS.findIndex((item) => item.key === responseLength),
  );

  return (
    <View style={{ gap: 14 }}>
      {/* Role Quick Chips + Default Language */}
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 6 }}>
          <Text style={ui.heading}>Quick Agent Role Presets</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {AGENT_ROLE_CHIPS.map((role) => (
              <Chip
                key={role}
                label={role}
                selected={(draft.roleTitle || '').trim() === role}
                onPress={() => onEdit({ roleTitle: role })}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9' }}>
          <Text style={ui.heading}>Default Language</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {AGENT_DEFAULT_LANGUAGES.map((lang) => (
              <Chip
                key={lang}
                label={lang}
                selected={defaultLanguage === lang}
                onPress={() => patchPersona({ defaultLanguage: lang })}
              />
            ))}
          </ScrollView>
        </View>
      </Card>

      {/* Conversation Style: Chat | Voice | Email + Length Slider + Guidelines */}
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 4 }}>
          <Text style={ui.heading}>Conversation Style</Text>
          <Text style={ui.caption}>Tailor response length and behavioral rules per channel.</Text>
        </View>

        <View style={styles.channelTabsWrap}>
          {(['chat', 'voice', 'email'] as const).map((channel) => {
            const active = activeChannel === channel;
            return (
              <Pressable
                key={channel}
                accessibilityRole="button"
                onPress={() => patchPersona({ conversationStyleTab: channel })}
                style={[styles.channelTabBtn, active ? styles.channelTabBtnActive : null]}
              >
                <Text style={[styles.channelTabText, active ? styles.channelTabTextActive : null]}>
                  {channel.charAt(0).toUpperCase() + channel.slice(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* 4-Step Response Length Slider */}
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={styles.subLabel}>
              {activeChannel.charAt(0).toUpperCase() + activeChannel.slice(1)} Response Length
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.brand }}>
              {AGENT_RESPONSE_LENGTHS[lengthIdx]?.label || 'Short'}
            </Text>
          </View>

          <View style={styles.sliderTrackWrap}>
            <View style={styles.sliderTrackBg} />
            <View
              style={[
                styles.sliderTrackFill,
                { width: `${(lengthIdx / (AGENT_RESPONSE_LENGTHS.length - 1)) * 100}%` },
              ]}
            />
            {AGENT_RESPONSE_LENGTHS.map((step, idx) => {
              const selected = idx <= lengthIdx;
              const isCurrent = idx === lengthIdx;
              return (
                <Pressable
                  key={step.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Set response length ${step.label}`}
                  onPress={() => patchPersona({ responseLength: step.key })}
                  style={styles.sliderStopHit}
                >
                  <View
                    style={[
                      styles.sliderKnob,
                      selected ? { borderColor: colors.brand, backgroundColor: '#FFFFFF' } : null,
                      isCurrent ? { width: 18, height: 18, borderRadius: 9, borderWidth: 3 } : null,
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {AGENT_RESPONSE_LENGTHS.map((step) => (
              <Text
                key={step.key}
                style={{
                  fontSize: 11,
                  fontWeight: step.key === responseLength ? '800' : '500',
                  color: step.key === responseLength ? colors.ink : colors.muted,
                }}
              >
                {step.label}
              </Text>
            ))}
          </View>
        </View>

        {/* Editable Channel Guidelines */}
        <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9' }}>
          <Text style={styles.subLabel}>
            {activeChannel.charAt(0).toUpperCase() + activeChannel.slice(1)} Guidelines
          </Text>
          {guidelines.map((rule, idx) => (
            <View key={`${idx}-${rule.slice(0, 12)}`} style={styles.guidelineRow}>
              <Text style={styles.guidelineText}>{rule}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete guideline"
                onPress={() => handleDeleteGuideline(idx)}
                hitSlop={8}
                style={styles.guidelineTrash}
              >
                <MaterialIcons name="delete-outline" size={18} color="#DC2626" />
              </Pressable>
            </View>
          ))}

          {addingGuideline ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={newGuideline}
                onChangeText={setNewGuideline}
                placeholder="e.g. Always mention free estimates before quoting prices."
                placeholderTextColor={colors.muted}
                style={styles.inlineInput}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Action label="Save Rule" onPress={handleAddGuideline} disabled={!newGuideline.trim()} />
                </View>
                <View style={{ flex: 1 }}>
                  <Action secondary label="Cancel" onPress={() => setAddingGuideline(false)} />
                </View>
              </View>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAddingGuideline(true)}
              style={styles.addGuidelineBtn}
            >
              <MaterialIcons name="add" size={16} color={colors.brand} />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.brand }}>Add new</Text>
            </Pressable>
          )}
        </View>
      </Card>
    </View>
  );
}

/**
 * Jotform-style colored left-border action cards inside Knowledge Base
 * so owners can add text Knowledge, Files, Website Links, Q&A, or answer Unanswered Questions in 1 tap.
 */
export function AgentKnowledgeActionCards({
  unansweredCount,
  docsCount,
  websitesCount,
  faqsCount,
  onAnswerUnanswered,
  onAddFile,
  onAddLink,
  onAddQa,
  onKnowledgeAdded,
}: {
  unansweredCount: number;
  docsCount: number;
  websitesCount: number;
  faqsCount: number;
  onAnswerUnanswered: () => void;
  onAddFile: () => void;
  onAddLink: () => void;
  onAddQa: () => void;
  onKnowledgeAdded: () => void;
}) {
  const [search, setSearch] = useState('');
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const cards = [
    {
      key: 'unanswered',
      borderColor: '#F59E0B',
      iconBg: '#FEF3C7',
      iconColor: '#D97706',
      icon: 'help-outline' as const,
      title: 'UNANSWERED QUESTIONS',
      description: 'Review questions visitors asked that your bot could not answer yet.',
      badge: unansweredCount > 0 ? `${unansweredCount} unanswered` : 'All answered',
      cta: 'Answer',
      onPress: onAnswerUnanswered,
    },
    {
      key: 'knowledge',
      borderColor: '#0284C7',
      iconBg: '#E0F2FE',
      iconColor: '#0284C7',
      icon: 'menu-book' as const,
      title: 'KNOWLEDGE',
      description: 'Provide text-based policies, guarantees, or context about your business.',
      badge: null,
      cta: 'Add Text',
      onPress: () => setTextModalOpen((prev) => !prev),
    },
    {
      key: 'file',
      borderColor: '#7C3AED',
      iconBg: '#EDE9FE',
      iconColor: '#7C3AED',
      icon: 'upload-file' as const,
      title: 'FILE',
      description: 'Upload PDF brochures, price menus, or catalogs to train your Agent.',
      badge: docsCount > 0 ? `${docsCount} uploaded` : null,
      cta: 'Upload',
      onPress: onAddFile,
    },
    {
      key: 'link',
      borderColor: '#0D9488',
      iconBg: '#CCFBF1',
      iconColor: '#0F766E',
      icon: 'language' as const,
      title: 'LINK',
      description: 'Crawl website pages so your Agent uses verified live site content.',
      badge: websitesCount > 0 ? `${websitesCount} pages` : null,
      cta: 'Add URL',
      onPress: onAddLink,
    },
    {
      key: 'qa',
      borderColor: '#009F50',
      iconBg: '#DCFCE7',
      iconColor: '#009F50',
      icon: 'question-answer' as const,
      title: 'QUESTIONS & ANSWER',
      description: 'Provide direct Q&A pairs for instant accurate answers to visitors.',
      badge: faqsCount > 0 ? `${faqsCount} Q&As` : null,
      cta: 'Add Q&A',
      onPress: onAddQa,
    },
  ].filter(
    (c) =>
      !search.trim() ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.description.toLowerCase().includes(search.toLowerCase()),
  );

  const handleSaveTextNote = async () => {
    if (!noteText.trim() || savingNote) return;
    setSavingNote(true);
    try {
      await apiRequest('/api/ai/knowledge', {
        method: 'POST',
        body: {
          title: noteTitle.trim() || 'Business Policy Note',
          text: noteText.trim(),
          sourceType: 'manual',
        },
      });
      setNoteTitle('');
      setNoteText('');
      setTextModalOpen(false);
      onKnowledgeAdded();
      Alert.alert('Saved to Brain', 'Your knowledge note is now indexed for AI replies.');
    } catch (e) {
      Alert.alert('Save Failed', (e as Error).message || 'Could not save knowledge text.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <SearchPill value={search} onChangeText={setSearch} placeholder="Search knowledge sources…" />

      {textModalOpen && (
        <Card style={{ gap: 10, borderColor: '#BAE6FD', backgroundColor: '#F0F9FF' }}>
          <Text style={ui.heading}>Add Text Knowledge</Text>
          <TextInput
            value={noteTitle}
            onChangeText={setNoteTitle}
            placeholder="Title (e.g. Refund & Reschedule Policy)"
            placeholderTextColor={colors.muted}
            style={styles.inlineInput}
          />
          <TextInput
            value={noteText}
            onChangeText={setNoteText}
            multiline
            numberOfLines={4}
            placeholder="Write facts, policies, guarantees, or instructions your bot should cite…"
            placeholderTextColor={colors.muted}
            style={[styles.inlineInput, { minHeight: 84, textAlignVertical: 'top' }]}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Action
                label={savingNote ? 'Indexing…' : 'Save Knowledge'}
                onPress={() => void handleSaveTextNote()}
                disabled={!noteText.trim() || savingNote}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Action secondary label="Cancel" onPress={() => setTextModalOpen(false)} />
            </View>
          </View>
        </Card>
      )}

      {cards.map((c) => (
        <Pressable
          key={c.key}
          accessibilityRole="button"
          onPress={c.onPress}
          style={[styles.kbCard, { borderLeftColor: c.borderColor }]}
        >
          <View style={[styles.kbIconBox, { backgroundColor: c.iconBg }]}>
            <MaterialIcons name={c.icon} size={20} color={c.iconColor} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <Text style={styles.kbTitle}>{c.title}</Text>
              {c.badge ? (
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: c.borderColor }}>{c.badge}</Text>
              ) : null}
            </View>
            <Text style={styles.kbDesc}>{c.description}</Text>
          </View>
          <View style={styles.kbCtaBtn}>
            <Text style={styles.kbCtaText}>{c.cta}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Searchable, filterable 2-column Jotform-style Tool cards backed by agent.skillsConfig.
 */
export function AgentToolsGridSection({
  draft,
  onEdit,
  onResetChatbot,
  resettingChatbot,
}: {
  draft: FormAgentData;
  onEdit: (patch: Partial<FormAgentData>) => void;
  onResetChatbot: () => void;
  resettingChatbot: boolean;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const rawSkills = ((draft as unknown as Record<string, any>).skillsConfig || {}) as Record<string, any>;

  const categories = ['All', 'Core', 'Lead & CRM', 'Commerce', 'Booking', 'Knowledge'];

  const filteredTools = useMemo(
    () =>
      AGENT_TOOL_DEFINITIONS.filter((tool) => {
        if (category !== 'All' && tool.category !== category) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          return tool.name.toLowerCase().includes(q) || tool.description.toLowerCase().includes(q);
        }
        return true;
      }),
    [category, search],
  );

  const isToolEnabled = (skillKey?: string, defaultEnabled = false) => {
    if (!skillKey) return defaultEnabled;
    if (skillKey === 'shopify') return Boolean(draft.channels?.shopify?.enabled);
    if (skillKey === 'siteSearchAssist') return draft.settings?.siteSearchAssist !== false;
    return rawSkills[skillKey]?.enabled ?? defaultEnabled;
  };

  const toggleTool = (skillKey?: string, defaultEnabled = false) => {
    if (!skillKey) return;
    const nextEnabled = !isToolEnabled(skillKey, defaultEnabled);
    if (skillKey === 'shopify') {
      onEdit({
        channels: {
          ...draft.channels,
          shopify: {
            ...(draft.channels?.shopify || {}),
            enabled: nextEnabled,
          },
        },
      });
      return;
    }
    if (skillKey === 'siteSearchAssist') {
      onEdit({
        settings: {
          ...(draft.settings || ({} as NonNullable<FormAgentData['settings']>)),
          siteSearchAssist: nextEnabled,
        },
      });
      return;
    }
    onEdit({
      skillsConfig: {
        ...rawSkills,
        [skillKey]: {
          ...(rawSkills[skillKey] || {}),
          enabled: nextEnabled,
        },
      },
    } as Partial<FormAgentData>);
  };

  return (
    <View style={{ gap: 12 }}>
      <SearchPill value={search} onChangeText={setSearch} placeholder="Search in tools…" />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {categories.map((cat) => (
          <Chip key={cat} label={cat} selected={category === cat} onPress={() => setCategory(cat)} />
        ))}
      </ScrollView>

      <View style={styles.toolsGrid}>
        {filteredTools.map((tool) => {
          const enabled = isToolEnabled(tool.skillKey, tool.defaultEnabled);
          return (
            <Pressable
              key={tool.id}
              accessibilityRole="button"
              onPress={() => toggleTool(tool.skillKey, tool.defaultEnabled)}
              style={[
                styles.toolCard,
                enabled ? { borderColor: '#10B981', backgroundColor: '#F0FDF4' } : null,
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={styles.toolIconWrap}>
                  <MaterialIcons name={tool.icon as any} size={18} color={enabled ? colors.brand : '#475569'} />
                </View>
                <MaterialIcons
                  name={enabled ? 'check-circle' : 'radio-button-unchecked'}
                  size={18}
                  color={enabled ? '#10B981' : '#CBD5E1'}
                />
              </View>
              <Text style={styles.toolTitle}>{tool.name}</Text>
              <Text style={styles.toolDesc}>{tool.description}</Text>
              <Text style={styles.toolUsage}>{tool.usageLabel}</Text>
            </Pressable>
          );
        })}
      </View>

      <Action
        secondary
        label="Reset Skills to Default"
        icon="settings-backup-restore"
        onPress={() => {
          const resetSkills: Record<string, any> = {};
          for (const t of AGENT_TOOL_DEFINITIONS) {
            if (t.skillKey && t.skillKey !== 'shopify' && t.skillKey !== 'siteSearchAssist') {
              resetSkills[t.skillKey] = { enabled: t.defaultEnabled };
            }
          }
          onEdit({
            skillsConfig: resetSkills,
          } as Partial<FormAgentData>);
          Alert.alert('Skills Reset', 'Default skills restored. Tap Save at the top to persist.');
        }}
      />

      {/* Safe 1-Tap Reset Chatbot from Google Business Profile & Website Only */}
      <Card style={{ gap: 8, borderColor: '#FECACA', backgroundColor: '#FEF2F2' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <MaterialIcons name="restart-alt" size={20} color="#DC2626" />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#991B1B' }}>
              Reset Chatbot to Google Business & Website
            </Text>
            <Text style={{ fontSize: 11.5, color: '#7F1D1D', marginTop: 2 }}>
              Clears custom rules/Brand Brain and re-trains strictly from your live Google Business Profile and Website URL.
            </Text>
          </View>
        </View>
        <Action
          danger
          label={resettingChatbot ? 'Resetting & Crawling Website…' : 'Reset Chatbot'}
          icon="restart-alt"
          disabled={resettingChatbot}
          onPress={onResetChatbot}
        />
      </Card>
    </View>
  );
}

/**
 * Jotform-style FORMS connector inside AI Chatbot Train tab.
 * Fetches real forms from GET /api/forms and connects them to agent.connectedForms.
 */
export function AgentFormsSection({
  draft,
  onEdit,
  onOpenSubmissions,
}: {
  draft: FormAgentData;
  onEdit: (patch: Partial<FormAgentData>) => void;
  onOpenSubmissions: () => void;
}) {
  const [forms, setForms] = useState<Array<{ id: string; name: string; description?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newFormName, setNewFormName] = useState(AGENT_FORM_PRESETS[0].name);
  const [newFormDesc, setNewFormDesc] = useState(AGENT_FORM_PRESETS[0].description);
  const [newFormType, setNewFormType] = useState(AGENT_FORM_PRESETS[0].type);
  const [newFormPrompt, setNewFormPrompt] = useState('');
  const [newFields, setNewFields] = useState<AgentFormFieldDraft[]>(AGENT_FORM_PRESETS[0].fields);
  const [customFieldLabel, setCustomFieldLabel] = useState('');
  const [generatingAiFields, setGeneratingAiFields] = useState(false);
  const [creatingForm, setCreatingForm] = useState(false);

  const loadForms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ forms?: Array<{ id: string; name: string; description?: string | null }> }>(
        '/api/forms',
      );
      setForms(res.forms || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  const connectedForms = draft.connectedForms || [];
  const availableToConnect = forms.filter((f) => !connectedForms.some((cf) => cf.id === f.id));

  const handleAddForm = () => {
    const match = availableToConnect.find((f) => f.id === selectedFormId) || availableToConnect[0];
    if (!match) return;
    const nextRef: ConnectedFormRef = {
      id: match.id,
      name: match.name,
      description: match.description || null,
    };
    onEdit({ connectedForms: [...connectedForms, nextRef] });
    setSelectedFormId('');
  };

  const handleRemoveForm = (id: string) => {
    onEdit({ connectedForms: connectedForms.filter((f) => f.id !== id) });
  };

  const handleGenerateAiFields = async () => {
    if (!newFormPrompt.trim() || generatingAiFields) return;
    setGeneratingAiFields(true);
    try {
      const res = await apiRequest<{ fields?: Array<Record<string, any>> }>('/api/ai/form-generator', {
        method: 'POST',
        body: { prompt: newFormPrompt.trim(), formType: newFormType },
      });
      const generated = (res.fields || []).map((f, idx) => ({
        id: String(f.id || `f_ai_${idx}`),
        label: String(f.label || `Question ${idx + 1}`),
        type: (f.type || 'short_answer') as AgentFormFieldDraft['type'],
        required: Boolean(f.required),
        placeholder: typeof f.placeholder === 'string' ? f.placeholder : undefined,
        options: Array.isArray(f.options) ? f.options.map(String) : undefined,
      }));
      if (generated.length === 0) throw new Error('No fields generated. Add fields manually below.');
      setNewFields(generated);
      if (!newFormName.trim()) {
        setNewFormName(newFormPrompt.trim().slice(0, 48));
      }
      Alert.alert('Fields Ready', `Generated ${generated.length} form fields. Review & tap Create & Connect.`);
    } catch (e) {
      Alert.alert('AI Generate Note', (e as Error).message || 'Could not generate fields automatically.');
    } finally {
      setGeneratingAiFields(false);
    }
  };

  const handleCreateAndConnectForm = async () => {
    const cleanName = newFormName.trim();
    if (!cleanName || creatingForm) {
      Alert.alert('Form Name Required', 'Please enter a name for your new form.');
      return;
    }
    setCreatingForm(true);
    try {
      const payloadFields = newFields.map((f, idx) => ({
        id: f.id || `field_${idx + 1}`,
        label: f.label,
        type: f.type,
        required: Boolean(f.required),
        ...(f.placeholder ? { placeholder: f.placeholder } : {}),
        ...(f.options ? { options: f.options } : {}),
      }));
      const res = await apiRequest<{ form?: { id: string; name: string; description?: string | null } }>('/api/forms', {
        method: 'POST',
        body: {
          name: cleanName,
          description: newFormDesc.trim() || 'AI Chatbot Intake Form',
          type: newFormType || 'lead_capture',
          fieldsJson: JSON.stringify(payloadFields),
        },
      });
      const created = res?.form;
      if (!created?.id) throw new Error('Could not create form.');
      const nextRef: ConnectedFormRef = {
        id: created.id,
        name: created.name,
        description: created.description || null,
      };
      onEdit({ connectedForms: [...connectedForms, nextRef] });
      setForms((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setCreateOpen(false);
      setNewFormPrompt('');
      Alert.alert('Form Created & Connected', `"${created.name}" is ready for your AI Chatbot. Tap Save changes if prompted.`);
    } catch (e) {
      Alert.alert('Create Failed', (e as Error).message || 'Could not create form.');
    } finally {
      setCreatingForm(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Action
        label={createOpen ? 'Close New Form Builder' : '+ Add New Form'}
        icon={createOpen ? 'close' : 'add'}
        onPress={() => setCreateOpen((prev) => !prev)}
      />

      {createOpen && (
        <Card style={{ gap: 12, borderColor: '#BAE6FD', backgroundColor: '#F8FAFC' }}>
          <Text style={ui.heading}>Create & Connect New Form</Text>

          <View style={{ gap: 6 }}>
            <Text style={styles.subLabel}>Quick Starter Presets</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {AGENT_FORM_PRESETS.map((preset) => (
                <Chip
                  key={preset.id}
                  label={preset.name}
                  selected={newFormName === preset.name && newFormType === preset.type}
                  onPress={() => {
                    setNewFormName(preset.name);
                    setNewFormDesc(preset.description);
                    setNewFormType(preset.type);
                    setNewFields(preset.fields);
                  }}
                />
              ))}
            </ScrollView>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={styles.subLabel}>Form Name</Text>
            <TextInput
              value={newFormName}
              onChangeText={setNewFormName}
              placeholder="e.g. Free Estimate Request"
              placeholderTextColor={colors.muted}
              style={styles.inlineInput}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={styles.subLabel}>Or Describe Fields with AI (Optional)</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={newFormPrompt}
                onChangeText={setNewFormPrompt}
                placeholder="e.g. Ask name, phone, property size & date"
                placeholderTextColor={colors.muted}
                style={[styles.inlineInput, { flex: 1 }]}
              />
              <Pressable
                accessibilityRole="button"
                disabled={!newFormPrompt.trim() || generatingAiFields}
                onPress={() => void handleGenerateAiFields()}
                style={[
                  styles.sendTeachBtn,
                  (!newFormPrompt.trim() || generatingAiFields) ? { opacity: 0.45 } : null,
                ]}
              >
                {generatingAiFields ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <MaterialIcons name="auto-awesome" size={18} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={styles.subLabel}>Form Questions ({newFields.length})</Text>
            {newFields.map((field, idx) => (
              <View key={field.id} style={styles.guidelineRow}>
                <Text style={styles.guidelineText}>
                  {field.label} {field.required ? '*' : ''}
                </Text>
                {newFields.length > 1 && (
                  <Pressable
                    onPress={() => setNewFields((prev) => prev.filter((_, i) => i !== idx))}
                    hitSlop={8}
                  >
                    <MaterialIcons name="delete-outline" size={18} color="#DC2626" />
                  </Pressable>
                )}
              </View>
            ))}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={customFieldLabel}
                onChangeText={setCustomFieldLabel}
                placeholder="Add another question (e.g. City)"
                placeholderTextColor={colors.muted}
                style={[styles.inlineInput, { flex: 1 }]}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const lbl = customFieldLabel.trim();
                  if (!lbl) return;
                  setNewFields((prev) => [
                    ...prev,
                    { id: `f_${Date.now()}`, label: lbl, type: 'short_answer', required: false },
                  ]);
                  setCustomFieldLabel('');
                }}
                style={{
                  paddingHorizontal: 14,
                  borderRadius: 10,
                  backgroundColor: '#E2E8F0',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.ink }}>+ Field</Text>
              </Pressable>
            </View>
          </View>

          <Action
            label={creatingForm ? 'Creating Form…' : 'Create & Connect Form'}
            icon="check-circle"
            disabled={creatingForm || !newFormName.trim()}
            onPress={() => void handleCreateAndConnectForm()}
          />
        </Card>
      )}

      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={ui.heading}>Connect Forms to Your Agent</Text>
            <Text style={ui.caption}>Use intake form fields inside chat conversations</Text>
          </View>
          <Badge label={`${connectedForms.length} linked`} success={connectedForms.length > 0} />
        </View>

        {loading ? (
          <View style={{ paddingVertical: 14, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.brand} />
          </View>
        ) : availableToConnect.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={styles.subLabel}>Select Form</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {availableToConnect.map((f) => (
                <Chip
                  key={f.id}
                  label={f.name}
                  selected={(selectedFormId || availableToConnect[0]?.id) === f.id}
                  onPress={() => setSelectedFormId(f.id)}
                />
              ))}
            </ScrollView>
            <Action
              label="Add Selected Form"
              icon="add-circle-outline"
              onPress={handleAddForm}
            />
          </View>
        ) : (
          <Text style={ui.caption}>
            {forms.length === 0
              ? 'No forms created yet. Tap "+ Add New Form" above to create and link one right here.'
              : 'All workspace forms are already connected to this assistant.'}
          </Text>
        )}
      </Card>

      {connectedForms.length > 0 && (
        <Card style={{ gap: 8 }}>
          <Text style={ui.heading}>Connected Forms ({connectedForms.length})</Text>
          {connectedForms.map((cf) => (
            <View key={cf.id} style={styles.listRow}>
              <MaterialIcons name="assignment" size={18} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>{cf.name}</Text>
                {cf.description ? (
                  <Text style={{ fontSize: 11, color: colors.muted }} numberOfLines={1}>
                    {cf.description}
                  </Text>
                ) : null}
              </View>
              <Pressable onPress={() => handleRemoveForm(cf.id)} hitSlop={8}>
                <MaterialIcons name="close" size={18} color="#DC2626" />
              </Pressable>
            </View>
          ))}
        </Card>
      )}

      <Action
        secondary
        label="View Lead Form Submissions"
        icon="inbox"
        onPress={onOpenSubmissions}
      />
    </View>
  );
}

/**
 * Jotform-style Agent Workflows view powered by existing /api/workflows & /api/ai/generate-workflow.
 */
export function AgentWorkflowsSection() {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [workflows, setWorkflows] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [loading, setLoading] = useState(true);

  const loadWorkflows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ workflows?: Array<{ id: string; name: string; active: boolean }> }>(
        '/api/workflows?limit=20',
      );
      setWorkflows(res.workflows || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  const handleGenerate = async (overridePrompt?: string, fallbackName?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text || generating) return;
    setGenerating(true);
    try {
      let workflowPayload: Record<string, any> = {
        name: fallbackName || text.slice(0, 48),
        description: text,
        nodes: [],
        edges: [],
      };
      try {
        const gen = await apiRequest<Record<string, any>>('/api/ai/generate-workflow', {
          method: 'POST',
          body: { prompt: text },
        });
        if (gen?.name) workflowPayload = { ...gen, description: text };
      } catch {
        /* Fallback to creating clean template workflow record if LLM key isn't configured */
      }

      await apiRequest('/api/workflows', {
        method: 'POST',
        body: {
          name: workflowPayload.name || 'Agent Automation',
          description: text,
          definitionJson: JSON.stringify(workflowPayload),
          active: true,
        },
      });
      setPrompt('');
      await loadWorkflows();
      Alert.alert('Workflow Created', `"${workflowPayload.name}" is now active.`);
    } catch (e) {
      Alert.alert('Workflow Error', (e as Error).message || 'Could not create workflow.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 10 }}>
        <Text style={ui.heading}>Create Multi-Step Automations</Text>
        <Text style={ui.caption}>
          Automate escalation, alerts, and CRM updates based on customer chat intent.
        </Text>
        <TextInput
          value={prompt}
          onChangeText={setPrompt}
          multiline
          numberOfLines={3}
          placeholder="Describe your automation rule (e.g. Escalate to owner and tag lead when someone asks for bulk pricing)…"
          placeholderTextColor={colors.muted}
          style={[styles.inlineInput, { minHeight: 72, textAlignVertical: 'top' }]}
        />
        <Action
          label={generating ? 'Generating…' : 'Generate Workflow'}
          icon="auto-awesome"
          disabled={!prompt.trim() || generating}
          onPress={() => void handleGenerate()}
        />
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={ui.heading}>Quick Templates</Text>
        {AGENT_WORKFLOW_TEMPLATES.map((tpl) => (
          <Pressable
            key={tpl.id}
            accessibilityRole="button"
            disabled={generating}
            onPress={() => void handleGenerate(tpl.prompt, tpl.title)}
            style={styles.listRow}
          >
            <View style={styles.toolIconWrap}>
              <MaterialIcons name={tpl.icon as any} size={18} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>{tpl.title}</Text>
              <Text style={{ fontSize: 11, color: colors.muted }}>{tpl.description}</Text>
            </View>
            <MaterialIcons name="add-circle-outline" size={20} color={colors.brand} />
          </Pressable>
        ))}
      </Card>

      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={ui.heading}>Active Workflows ({workflows.length})</Text>
          {loading ? <ActivityIndicator size="small" color={colors.brand} /> : null}
        </View>
        {workflows.length === 0 && !loading ? (
          <Text style={ui.caption}>No workflows added yet. Generate one above or tap a quick template.</Text>
        ) : (
          workflows.map((wf) => (
            <View key={wf.id} style={styles.listRow}>
              <MaterialIcons name="bolt" size={18} color={wf.active ? '#10B981' : '#94A3B8'} />
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: colors.ink }}>
                {wf.name}
              </Text>
              <Badge label={wf.active ? 'Active' : 'Paused'} success={wf.active} />
            </View>
          ))
        )}
      </Card>
    </View>
  );
}

/**
 * Jotform-style "TEACH YOUR AGENT" screen ("Prepare your Agent by simply talking").
 * Saves conversational instructions straight into chatGuidelines + RAG Knowledge Base.
 */
export function AgentTeachView({
  draft,
  onEdit,
  onTrained,
}: {
  draft: FormAgentData;
  onEdit: (patch: Partial<FormAgentData>) => void;
  onTrained: () => void;
}) {
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<Array<{ role: 'bot' | 'owner'; text: string }>>([
    {
      role: 'bot',
      text: `Hi! Tell me any rule, pricing update, holiday closure, or FAQ in plain words and I'll learn it immediately.`,
    },
  ]);

  const teachPrompts = [
    'We are closed on Sundays.',
    'Always mention free estimates before quoting.',
    'Offer 10% discount on first visit.',
  ];

  const handleTeach = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || saving) return;
    setSaving(true);
    setInput('');
    setHistory((prev) => [...prev, { role: 'owner', text }]);
    try {
      await apiRequest('/api/ai/knowledge', {
        method: 'POST',
        body: {
          title: `Owner Instruction (${new Date().toLocaleDateString()})`,
          text,
          sourceType: 'manual',
        },
      });

      const currentPersona = draft.settings?.persona || {};
      const currentGuidelines = Array.isArray(currentPersona.chatGuidelines)
        ? currentPersona.chatGuidelines
        : [];
      if (!currentGuidelines.includes(text)) {
        onEdit({
          settings: {
            ...(draft.settings || ({} as NonNullable<FormAgentData['settings']>)),
            persona: {
              ...currentPersona,
              chatGuidelines: [...currentGuidelines, text],
            },
          },
        });
      }

      setHistory((prev) => [
        ...prev,
        { role: 'bot', text: `Got it! I saved "${text}" to my knowledge base and chat guidelines.` },
      ]);
      onTrained();
    } catch (e) {
      setHistory((prev) => [
        ...prev,
        { role: 'bot', text: `Could not save that yet: ${(e as Error).message}` },
      ]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 12, alignItems: 'center', paddingVertical: 18 }}>
        <Image
          source={{ uri: draft.avatarUrl || DEFAULT_AVATAR }}
          style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#E2E8F0' }}
        />
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
            Teach {draft.name}
          </Text>
          <Text style={ui.caption}>Prepare your Agent by simply talking</Text>
        </View>
      </Card>

      <Card style={{ gap: 10 }}>
        {history.map((item, idx) => (
          <View
            key={idx}
            style={[
              styles.teachBubble,
              item.role === 'owner' ? styles.teachBubbleOwner : styles.teachBubbleBot,
            ]}
          >
            <Text
              style={{
                fontSize: 13,
                color: item.role === 'owner' ? '#FFFFFF' : colors.ink,
                lineHeight: 19,
              }}
            >
              {item.text}
            </Text>
          </View>
        ))}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {teachPrompts.map((p) => (
            <Chip key={p} label={p} selected={false} onPress={() => void handleTeach(p)} />
          ))}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Type here to teach your assistant…"
            placeholderTextColor={colors.muted}
            style={[styles.inlineInput, { flex: 1 }]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={!input.trim() || saving}
            onPress={() => void handleTeach()}
            style={[
              styles.sendTeachBtn,
              (!input.trim() || saving) ? { opacity: 0.45 } : null,
            ]}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <MaterialIcons name="send" size={18} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  channelTabsWrap: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 16,
  },
  channelTabBtn: {
    paddingBottom: 8,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  channelTabBtnActive: {
    borderBottomColor: colors.brand,
  },
  channelTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
  },
  channelTabTextActive: {
    color: colors.brand,
  },
  subLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
  },
  sliderTrackWrap: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
  },
  sliderTrackBg: {
    position: 'absolute',
    left: 6,
    right: 6,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
  },
  sliderTrackFill: {
    position: 'absolute',
    left: 6,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.brand,
  },
  sliderStopHit: {
    padding: 4,
    zIndex: 2,
  },
  sliderKnob: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#CBD5E1',
  },
  guidelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  guidelineText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.ink,
  },
  guidelineTrash: {
    padding: 4,
  },
  addGuidelineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  inlineInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: colors.ink,
    backgroundColor: '#FFFFFF',
  },
  kbCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderLeftWidth: 4,
    padding: 12,
  },
  kbIconBox: {
    width: 36,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kbTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: 0.3,
  },
  kbDesc: {
    fontSize: 11.5,
    color: colors.muted,
    lineHeight: 16,
  },
  kbCtaBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  kbCtaText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
  },
  toolsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  toolCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 6,
  },
  toolIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.ink,
  },
  toolDesc: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 15,
  },
  toolUsage: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
    marginTop: 2,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  teachBubble: {
    maxWidth: '88%',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  teachBubbleBot: {
    alignSelf: 'flex-start',
    backgroundColor: '#F1F5F9',
  },
  teachBubbleOwner: {
    alignSelf: 'flex-end',
    backgroundColor: colors.brand,
  },
  sendTeachBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
