import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Card, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';

type ShortUrlType = 'redirect' | 'bio' | 'vcard' | 'review';

interface ShortUrlItem {
  id: string;
  code: string;
  type: ShortUrlType;
  targetUrl?: string | null;
  label?: string | null;
  clicks: number;
  lastClickedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  shortUrl: string;
}

interface ShortUrlsResponse {
  shortUrls: ShortUrlItem[];
}

const SHORT_URL_TYPES: Array<{
  key: ShortUrlType;
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  desc: string;
}> = [
  {
    key: 'redirect',
    label: 'Redirect',
    icon: 'link',
    desc: 'Forward to any website, offer, menu, or booking link',
  },
  {
    key: 'bio',
    label: 'Bio Link',
    icon: 'person-pin',
    desc: 'Points to your public BGOS business & link-in-bio page',
  },
  {
    key: 'vcard',
    label: 'vCard',
    icon: 'contact-page',
    desc: 'One-tap save-to-contacts (.vcf) digital business card',
  },
  {
    key: 'review',
    label: 'Review',
    icon: 'star-rate',
    desc: 'Directs customers to leave a Google review',
  },
];

function getTypeMeta(type: ShortUrlType) {
  return SHORT_URL_TYPES.find((t) => t.key === type) || SHORT_URL_TYPES[0];
}

export default function ShortUrlsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data, loading, error, refresh } = useResource<ShortUrlsResponse>('/api/bgos/short-urls');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ShortUrlItem | null>(null);
  const [type, setType] = useState<ShortUrlType>('redirect');
  const [code, setCode] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [androidKeyboardHeight, setAndroidKeyboardHeight] = useState(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setAndroidKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setAndroidKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const items = data?.shortUrls || [];

  const openCreateModal = () => {
    setEditingItem(null);
    setType('redirect');
    setCode('');
    setTargetUrl('');
    setLabel('');
    setModalOpen(true);
  };

  const openEditModal = (item: ShortUrlItem) => {
    setEditingItem(item);
    setType(item.type);
    setCode(item.code);
    setTargetUrl(item.targetUrl || '');
    setLabel(item.label || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (type === 'redirect' && !targetUrl.trim()) {
      Alert.alert('Target URL required', 'Please enter the destination URL for your redirect link.');
      return;
    }

    setSaving(true);
    try {
      if (editingItem) {
        await apiRequest('/api/bgos/short-urls', {
          method: 'PATCH',
          body: {
            id: editingItem.id,
            type,
            targetUrl: type === 'redirect' ? targetUrl.trim() : undefined,
            label: label.trim() || undefined,
          },
        });
      } else {
        await apiRequest('/api/bgos/short-urls', {
          method: 'POST',
          body: {
            type,
            code: code.trim() || undefined,
            targetUrl: type === 'redirect' ? targetUrl.trim() : undefined,
            label: label.trim() || undefined,
          },
        });
      }
      setModalOpen(false);
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save short URL.';
      Alert.alert('Unable to save', message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: ShortUrlItem) => {
    Alert.alert(
      'Delete Short URL?',
      `Remove ${item.shortUrl}? Existing links using this alias will stop redirecting.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item.id);
            try {
              await apiRequest(`/api/bgos/short-urls?id=${encodeURIComponent(item.id)}`, {
                method: 'DELETE',
              });
              await refresh();
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Failed to delete short URL.';
              Alert.alert('Delete failed', message);
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  };

  const handleShare = async (item: ShortUrlItem) => {
    try {
      await Share.share({
        message: item.label ? `${item.label}: ${item.shortUrl}` : item.shortUrl,
        url: item.shortUrl,
      });
    } catch {
      // Ignore user cancel
    }
  };

  const handleCopy = (item: ShortUrlItem) => {
    Clipboard.setString(item.shortUrl);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopiedId(item.id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedId((prev) => (prev === item.id ? null : prev));
    }, 1800);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F7FAF8' }}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
        >
          <MaterialIcons name="arrow-back" size={22} color="#0F172A" />
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Short URLs</Text>
          <Text style={styles.headerSubtitle}>bgos.site/your-alias • Bio, vCard &amp; Redirects</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create Short URL"
          onPress={openCreateModal}
          style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.85 }]}
        >
          <MaterialIcons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.newBtnText}>New Link</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 24) + 24,
          gap: 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.tipCard}>
          <View style={styles.tipRow}>
            <MaterialIcons name="bolt" size={18} color="#16A34A" />
            <Text style={styles.tipText}>
              Tip: You can also create links on WhatsApp by sending{' '}
              <Text style={{ fontWeight: '700', color: '#0F172A' }}>short offer https://...</Text> or{' '}
              <Text style={{ fontWeight: '700', color: '#0F172A' }}>short bio</Text>.
            </Text>
          </View>
        </Card>

        {loading && items.length === 0 ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.mutedText}>Loading your short URLs...</Text>
          </View>
        ) : error && items.length === 0 ? (
          <Card>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => void refresh()} style={styles.retryBtn}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </Card>
        ) : items.length === 0 ? (
          <Card style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <MaterialIcons name="link" size={28} color="#16A34A" />
            </View>
            <Text style={styles.emptyTitle}>No Short URLs Yet</Text>
            <Text style={styles.emptyDesc}>
              Create Linktree-style root links on bgos.site for your offers, bio page, digital vCard, or Google review funnel.
            </Text>
            <Pressable onPress={openCreateModal} style={styles.emptyCta}>
              <MaterialIcons name="add" size={18} color="#FFFFFF" />
              <Text style={styles.emptyCtaText}>Create First Short URL</Text>
            </Pressable>
          </Card>
        ) : (
          items.map((item) => {
            const meta = getTypeMeta(item.type);
            return (
              <Card key={item.id} style={styles.linkCard}>
                <View style={styles.linkTopRow}>
                  <View style={styles.typeIconWrap}>
                    <MaterialIcons name={meta.icon} size={18} color="#16A34A" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.titleBadgeRow}>
                      <Pressable onPress={() => handleCopy(item)} style={{ flex: 1 }} hitSlop={4}>
                        <Text style={styles.shortUrlText} numberOfLines={1}>
                          {item.shortUrl}
                        </Text>
                      </Pressable>
                      <Badge label={meta.label} accent />
                    </View>
                    {item.label ? (
                      <Text style={styles.labelText} numberOfLines={1}>
                        {item.label}
                      </Text>
                    ) : null}
                    {item.targetUrl ? (
                      <Text style={styles.targetText} numberOfLines={1}>
                        → {item.targetUrl}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.linkFooter}>
                  <Text style={styles.clicksText}>
                    {item.clicks} {item.clicks === 1 ? 'click' : 'clicks'}
                  </Text>
                  <View style={styles.actionRow}>
                    <Pressable
                      onPress={() => handleCopy(item)}
                      style={[
                        styles.copyActionBtn,
                        copiedId === item.id && styles.copyActionBtnActive,
                      ]}
                      accessibilityLabel="Copy short URL"
                    >
                      <MaterialIcons
                        name={copiedId === item.id ? 'check' : 'content-copy'}
                        size={15}
                        color={copiedId === item.id ? '#15803D' : '#16A34A'}
                      />
                      <Text
                        style={[
                          styles.copyActionText,
                          copiedId === item.id && styles.copyActionTextActive,
                        ]}
                      >
                        {copiedId === item.id ? 'Copied' : 'Copy'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void Linking.openURL(item.shortUrl)}
                      style={styles.iconActionBtn}
                      accessibilityLabel="Open link"
                    >
                      <MaterialIcons name="open-in-new" size={17} color="#475569" />
                    </Pressable>
                    <Pressable
                      onPress={() => void handleShare(item)}
                      style={styles.iconActionBtn}
                      accessibilityLabel="Share link"
                    >
                      <MaterialIcons name="share" size={17} color="#475569" />
                    </Pressable>
                    <Pressable
                      onPress={() => openEditModal(item)}
                      style={styles.iconActionBtn}
                      accessibilityLabel="Edit link"
                    >
                      <MaterialIcons name="edit" size={17} color="#475569" />
                    </Pressable>
                    <Pressable
                      onPress={() => handleDelete(item)}
                      disabled={deletingId === item.id}
                      style={styles.iconActionBtn}
                      accessibilityLabel="Delete link"
                    >
                      {deletingId === item.id ? (
                        <ActivityIndicator size="small" color="#DC2626" />
                      ) : (
                        <MaterialIcons name="delete-outline" size={17} color="#DC2626" />
                      )}
                    </Pressable>
                  </View>
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[
            styles.modalBackdrop,
            Platform.OS === 'android' && androidKeyboardHeight > 0
              ? { paddingBottom: androidKeyboardHeight }
              : null,
          ]}
        >
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingItem ? 'Edit Short URL' : 'Create Short URL'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} style={styles.closeBtn}>
                <MaterialIcons name="close" size={22} color="#475569" />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ gap: 14, paddingBottom: 8 }}
            >
              <View>
                <Text style={styles.fieldLabel}>Link Type</Text>
                <View style={styles.typeGrid}>
                  {SHORT_URL_TYPES.map((t) => {
                    const active = type === t.key;
                    return (
                      <Pressable
                        key={t.key}
                        onPress={() => setType(t.key)}
                        style={[styles.typeChip, active && styles.typeChipActive]}
                      >
                        <MaterialIcons
                          name={t.icon}
                          size={16}
                          color={active ? '#16A34A' : '#64748B'}
                        />
                        <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.fieldHint}>{getTypeMeta(type).desc}</Text>
              </View>

              {!editingItem ? (
                <View>
                  <Text style={styles.fieldLabel}>Custom Alias (optional)</Text>
                  <View style={styles.prefixInputRow}>
                    <Text style={styles.prefixText}>bgos.site/</Text>
                    <TextInput
                      value={code}
                      onChangeText={setCode}
                      placeholder="offer (leave blank for auto)"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.prefixInput}
                    />
                  </View>
                </View>
              ) : (
                <View>
                  <Text style={styles.fieldLabel}>Short URL</Text>
                  <View style={[styles.prefixInputRow, { backgroundColor: '#F1F5F9' }]}>
                    <Text style={{ color: '#475569', fontWeight: '600', fontSize: 14 }}>
                      {editingItem.shortUrl}
                    </Text>
                  </View>
                </View>
              )}

              {type === 'redirect' ? (
                <View>
                  <Text style={styles.fieldLabel}>Destination URL *</Text>
                  <TextInput
                    value={targetUrl}
                    onChangeText={setTargetUrl}
                    placeholder="https://example.com/special-offer"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    style={styles.input}
                  />
                </View>
              ) : null}

              <View>
                <Text style={styles.fieldLabel}>Label (optional)</Text>
                <TextInput
                  value={label}
                  onChangeText={setLabel}
                  placeholder="e.g. Weekend Promo, Instagram Bio"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
              </View>

              <Pressable
                onPress={() => void handleSave()}
                disabled={saving}
                style={({ pressed }) => [
                  styles.saveBtn,
                  saving && { opacity: 0.6 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingItem ? 'Save Changes' : 'Create Short URL'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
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
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#16A34A',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  newBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  tipCard: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  tipText: {
    flex: 1,
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
  },
  centerBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  mutedText: {
    fontSize: 13,
    color: '#64748B',
  },
  errorText: {
    fontSize: 13,
    color: '#DC2626',
    marginBottom: 10,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#0F172A',
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 10,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  emptyDesc: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
  },
  emptyCta: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyCtaText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  linkCard: {
    gap: 10,
  },
  linkTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  typeIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F0FDF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  shortUrlText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  labelText: {
    fontSize: 12.5,
    color: '#475569',
    fontWeight: '600',
    marginTop: 2,
  },
  targetText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  linkFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  clicksText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  copyActionBtnActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  copyActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#16A34A',
  },
  copyActionTextActive: {
    color: '#15803D',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 16,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  fieldHint: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 6,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  typeChipActive: {
    borderColor: '#16A34A',
    backgroundColor: '#F0FDF4',
  },
  typeChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  typeChipTextActive: {
    color: '#15803D',
  },
  prefixInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    backgroundColor: '#FFFFFF',
  },
  prefixText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
  },
  prefixInput: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    paddingVertical: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  saveBtn: {
    marginTop: 6,
    backgroundColor: '#16A34A',
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
