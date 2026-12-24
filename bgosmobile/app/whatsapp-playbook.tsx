import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Screen, Card, ErrorNotice, Loading, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import { withProtectedRoute } from '../src/components/navigation/protected-route';

type PlaybookIndustry = string;

interface PlaybookItem {
  id: string;
  name: string;
  price: number;
  category: string;
  description?: string;
  durationMins?: number;
  isActive: boolean;
  availableToday?: boolean;
  source?: string;
}

interface PlaybookData {
  enabled: boolean;
  industry: PlaybookIndustry;
  categoryLabel?: string;
  mode?: string;
  actionButtonLabel?: string;
  businessName?: string;
  welcomeMessage?: string;
  upiId?: string;
  currencySymbol: string;
  items: PlaybookItem[];
}

interface SimMessage {
  id: string;
  sender: 'customer' | 'bot';
  text: string;
  buttons?: Array<{ id: string; title: string }>;
  list?: {
    buttonText: string;
    sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>;
  };
}

function WhatsAppPlaybookScreen() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingCategory, setGeneratingCategory] = useState(false);
  const [searchingCat, setSearchingCat] = useState(false);
  const [syncingStore, setSyncingStore] = useState(false);
  const [syncingGbp, setSyncingGbp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [playbook, setPlaybook] = useState<PlaybookData>({
    enabled: false,
    industry: 'local_business',
    currencySymbol: '₹',
    items: [],
  });
  const [categoryQuery, setCategoryQuery] = useState('');
  const [categoryResults, setCategoryResults] = useState<string[]>([]);
  const [counts, setCounts] = useState({
    shopifyProducts: 0,
    woocommerceProducts: 0,
    gbpServices: 0,
    gbpMenuItems: 0,
  });

  const [storePlatform, setStorePlatform] = useState<'shopify' | 'woocommerce'>('shopify');
  const [storeUrl, setStoreUrl] = useState('');
  const [storeToken, setStoreToken] = useState('');
  const [storeSecret, setStoreSecret] = useState('');

  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCategory, setNewCategory] = useState("Today's Menu");

  const [simState, setSimState] = useState<any>(null);
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simMessages, setSimMessages] = useState<SimMessage[]>([
    {
      id: 'intro',
      sender: 'bot',
      text: 'Tap "Test Hi" below to preview your WhatsApp Menu / Catalog & Booking flow.',
    },
  ]);

  const loadPlaybook = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiRequest<{
        activeCategory?: string | null;
        playbook?: PlaybookData;
        counts?: typeof counts;
      }>('/api/whatsapp/playbook');
      if (data?.playbook) {
        setPlaybook(data.playbook);
        setCategoryQuery(data.playbook.categoryLabel || data.activeCategory || '');
      } else if (data?.activeCategory) {
        setCategoryQuery(data.activeCategory);
      }
      if (data?.counts) setCounts(data.counts);
    } catch (err: any) {
      setError(err?.message || 'Could not load WhatsApp Sales & Booking Bot');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlaybook();
  }, [loadPlaybook]);

  const savePlaybook = async (next: PlaybookData) => {
    try {
      setSaving(true);
      const res = await apiRequest<{ playbook?: PlaybookData }>('/api/whatsapp/playbook', {
        method: 'POST',
        body: { action: 'save', playbook: next },
      });
      if (res?.playbook) setPlaybook(res.playbook);
      Alert.alert('Saved', 'WhatsApp Sales & Booking flow saved and synced.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save playbook');
    } finally {
      setSaving(false);
    }
  };

  const searchCategories = async (q: string) => {
    setCategoryQuery(q);
    if (q.trim().length < 2) {
      setCategoryResults([]);
      return;
    }
    try {
      setSearchingCat(true);
      const res = await apiRequest<{ categories?: string[] }>(
        `/api/gbp/categories?query=${encodeURIComponent(q.trim())}`,
      );
      setCategoryResults(Array.isArray(res?.categories) ? res.categories.slice(0, 6) : []);
    } catch {
      // Ignore typeahead errors
    } finally {
      setSearchingCat(false);
    }
  };

  const generateForCategory = async (chosenCategory?: string) => {
    const targetCategory = (chosenCategory || categoryQuery || playbook.categoryLabel || '').trim();
    if (!targetCategory) {
      Alert.alert('Category Required', 'Search or enter your Google Business category first.');
      return;
    }
    try {
      setGeneratingCategory(true);
      setCategoryResults([]);
      setCategoryQuery(targetCategory);
      const res = await apiRequest<{ playbook?: PlaybookData }>('/api/whatsapp/playbook', {
        method: 'POST',
        body: { action: 'generate_for_category', category: targetCategory },
      });
      if (res?.playbook) {
        setPlaybook(res.playbook);
        setSimState(null);
        setSimMessages([
          {
            id: 'reset',
            sender: 'bot',
            text: `AI generated flow for "${targetCategory}" (${res.playbook.items.length} items). Tap "Test Hi" to try it!`,
          },
        ]);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to generate flow for category');
    } finally {
      setGeneratingCategory(false);
    }
  };

  const importFromGbp = async () => {
    try {
      setSyncingGbp(true);
      const res = await apiRequest<{ playbook?: PlaybookData; importedCount?: number }>(
        '/api/whatsapp/playbook',
        {
          method: 'POST',
          body: { action: 'import_gbp' },
        },
      );
      if (res?.playbook) {
        setPlaybook(res.playbook);
        Alert.alert('Imported', `Loaded ${res.importedCount || 0} items from Google Business Profile.`);
      }
    } catch (err: any) {
      Alert.alert('Notice', err?.message || 'No GBP menu/services found yet');
    } finally {
      setSyncingGbp(false);
    }
  };

  const syncStore = async () => {
    try {
      setSyncingStore(true);
      if (storeUrl.trim()) {
        if (storePlatform === 'shopify') {
          await apiRequest('/api/ecommerce/shopify/sync', {
            method: 'POST',
            body: { storeUrl: storeUrl.trim(), accessToken: storeToken.trim() || undefined },
          });
        } else {
          await apiRequest('/api/ecommerce/woocommerce/sync', {
            method: 'POST',
            body: {
              siteUrl: storeUrl.trim(),
              consumerKey: storeToken.trim() || undefined,
              consumerSecret: storeSecret.trim() || undefined,
            },
          });
        }
      }
      const res = await apiRequest<{ playbook?: PlaybookData; importedCount?: number }>(
        '/api/whatsapp/playbook',
        {
          method: 'POST',
          body: { action: storePlatform === 'woocommerce' ? 'import_woocommerce' : 'import_shopify' },
        },
      );
      if (res?.playbook) {
        setPlaybook(res.playbook);
        Alert.alert('Synced', `Loaded ${res.importedCount || 0} ${storePlatform} products into WhatsApp flow.`);
      }
    } catch (err: any) {
      Alert.alert('Sync Failed', err?.message || `Enter your ${storePlatform} URL first.`);
    } finally {
      setSyncingStore(false);
    }
  };

  const addItem = () => {
    if (!newName.trim()) {
      Alert.alert('Required', 'Enter an item or service name');
      return;
    }
    const price = Number(newPrice || 0);
    const created: PlaybookItem = {
      id: `item_${Date.now().toString(36)}`,
      name: newName.trim(),
      price: Number.isFinite(price) ? Math.max(0, price) : 0,
      category: newCategory.trim() || "Today's Menu",
      isActive: true,
      availableToday: true,
      source: 'manual',
    };
    setPlaybook((p) => ({ ...p, items: [created, ...p.items] }));
    setNewName('');
    setNewPrice('');
  };

  const runSimulation = async (
    textBody: string,
    interactiveId?: string,
    interactiveTitle?: string,
    reset = false,
  ) => {
    const label = interactiveTitle || textBody;
    if (!label.trim()) return;
    const userMsg: SimMessage = { id: `u_${Date.now()}`, sender: 'customer', text: label };
    setSimMessages((prev) => (reset ? [userMsg] : [...prev, userMsg]));
    setSimInput('');
    setSimLoading(true);
    try {
      const res = await apiRequest<{ simulation?: { handled: boolean; state: any; outbound: any[] } }>(
        '/api/whatsapp/playbook',
        {
          method: 'POST',
          body: {
            action: 'simulate',
            textBody,
            interactiveId,
            interactiveTitle,
            flowState: reset ? null : simState,
            playbook: { ...playbook, enabled: true },
          },
        },
      );
      if (res?.simulation) {
        setSimState(res.simulation.state);
        const outbound = res.simulation.outbound || [];
        if (!res.simulation.handled || outbound.length === 0) {
          setSimMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              sender: 'bot',
              text: 'AI Knowledge Base will answer this free-form question using your website/docs.',
              buttons: [{ id: 'flow_browse', title: 'View Menu / Catalog' }],
            },
          ]);
        } else {
          setSimMessages((prev) => [
            ...prev,
            ...outbound.map((m, idx) => ({
              id: `b_${Date.now()}_${idx}`,
              sender: 'bot' as const,
              text: m.message,
              buttons: m.interactiveButtons,
              list: m.interactiveList,
            })),
          ]);
        }
      }
    } catch (err: any) {
      Alert.alert('Simulator Error', err?.message || 'Could not simulate reply');
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <Screen
      title="WHATSAPP SALES & BOOKING BOT"
      subtitle="Menu, Salon Rate Card & Shopify/Woo Store Flows"
      showBack
      onRefresh={loadPlaybook}
    >
      <ErrorNotice message={error} retry={loadPlaybook} />
      {loading ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.heading}>Enable Interactive WhatsApp Bot</Text>
                <Text style={styles.muted}>
                  Reply to "Hi" with today&apos;s interactive menu, prices, slot booking, or checkout link.
                </Text>
              </View>
              <Switch
                value={playbook.enabled}
                onValueChange={(val) => {
                  const next = { ...playbook, enabled: val };
                  setPlaybook(next);
                  void savePlaybook(next);
                }}
                trackColor={{ false: '#CBD5E1', true: '#059669' }}
              />
            </View>
          </Card>

          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.heading}>1. Business Category (4,000+ GBP Categories)</Text>
              {searchingCat ? <ActivityIndicator size="small" color="#059669" /> : null}
            </View>
            {playbook.categoryLabel ? (
              <Text style={styles.muted}>Active category: {playbook.categoryLabel}</Text>
            ) : (
              <Text style={styles.muted}>
                Search any Google Business category below to auto-build orders, bookings &amp; starter items.
              </Text>
            )}
            <TextInput
              style={styles.input}
              placeholder="Search category (e.g. Bakery, Dental Clinic, Coaching Center)..."
              value={categoryQuery}
              onChangeText={(txt) => void searchCategories(txt)}
            />
            {categoryResults.length > 0 ? (
              <View style={{ gap: 6 }}>
                {categoryResults.map((cat) => (
                  <Pressable
                    key={cat}
                    onPress={() => void generateForCategory(cat)}
                    style={styles.presetBtn}
                  >
                    <Text style={styles.presetTitle}>{cat}</Text>
                    <Text style={styles.presetHint}>Tap to AI auto-setup</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Pressable
              onPress={() => void generateForCategory()}
              disabled={generatingCategory}
              style={styles.primaryBtn}
            >
              {generatingCategory ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  AI Auto-Setup Flow for {categoryQuery.trim() || 'Category'}
                </Text>
              )}
            </Pressable>
          </Card>

          <Card style={styles.card}>
            <Text style={styles.heading}>2. Import Menu / Store Catalog</Text>
            <Pressable
              onPress={() => void importFromGbp()}
              disabled={syncingGbp}
              style={styles.secondaryBtn}
            >
              {syncingGbp ? (
                <ActivityIndicator size="small" color="#0F766E" />
              ) : (
                <MaterialIcons name="storefront" size={16} color="#0F766E" />
              )}
              <Text style={styles.secondaryBtnText}>
                Import GBP Menu & Services ({counts.gbpMenuItems + counts.gbpServices})
              </Text>
            </Pressable>

            <View style={styles.segmentRow}>
              <Pressable
                onPress={() => setStorePlatform('shopify')}
                style={[styles.segmentPill, storePlatform === 'shopify' && styles.segmentPillActive]}
              >
                <Text style={[styles.segmentText, storePlatform === 'shopify' && { color: '#065F46' }]}>
                  Shopify ({counts.shopifyProducts})
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setStorePlatform('woocommerce')}
                style={[styles.segmentPill, storePlatform === 'woocommerce' && styles.segmentPillActive]}
              >
                <Text style={[styles.segmentText, storePlatform === 'woocommerce' && { color: '#065F46' }]}>
                  WooCommerce ({counts.woocommerceProducts})
                </Text>
              </Pressable>
            </View>

            <TextInput
              style={styles.input}
              placeholder={
                storePlatform === 'shopify' ? 'mystore.myshopify.com' : 'https://mywooshop.com'
              }
              value={storeUrl}
              onChangeText={setStoreUrl}
              autoCapitalize="none"
            />
            <TextInput
              style={styles.input}
              placeholder={
                storePlatform === 'shopify'
                  ? 'Admin token (optional if public)'
                  : 'Consumer Key ck_... (optional)'
              }
              value={storeToken}
              onChangeText={setStoreToken}
              autoCapitalize="none"
            />
            {storePlatform === 'woocommerce' && (
              <TextInput
                style={styles.input}
                placeholder="Consumer Secret cs_... (optional)"
                value={storeSecret}
                onChangeText={setStoreSecret}
                secureTextEntry
                autoCapitalize="none"
              />
            )}
            <Pressable
              onPress={() => void syncStore()}
              disabled={syncingStore}
              style={styles.primaryBtn}
            >
              {syncingStore ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  Sync {storePlatform === 'shopify' ? 'Shopify' : 'WooCommerce'} Catalog
                </Text>
              )}
            </Pressable>
          </Card>

          <Card style={styles.card}>
            <Text style={styles.heading}>3. Quick Add & Today&apos;s Availability ({playbook.items.length})</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 2 }]}
                placeholder="Dish / Service name"
                value={newName}
                onChangeText={setNewName}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Price"
                value={newPrice}
                onChangeText={setNewPrice}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Category"
                value={newCategory}
                onChangeText={setNewCategory}
              />
              <Pressable onPress={addItem} style={[styles.primaryBtn, { paddingHorizontal: 16 }]}>
                <Text style={styles.primaryBtnText}>+ Add</Text>
              </Pressable>
            </View>

            <View style={{ gap: 8, marginTop: 4 }}>
              {playbook.items.slice(0, 20).map((it) => (
                <View key={it.id} style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{it.name}</Text>
                    <Text style={styles.muted}>
                      {playbook.currencySymbol || '₹'}{it.price} · {it.category}
                    </Text>
                  </View>
                  <Switch
                    value={it.availableToday !== false}
                    onValueChange={(v) =>
                      setPlaybook((p) => ({
                        ...p,
                        items: p.items.map((x) =>
                          x.id === it.id ? { ...x, availableToday: v, isActive: v } : x,
                        ),
                      }))
                    }
                    trackColor={{ false: '#CBD5E1', true: '#059669' }}
                  />
                  <Pressable
                    onPress={() =>
                      setPlaybook((p) => ({ ...p, items: p.items.filter((x) => x.id !== it.id) }))
                    }
                    style={{ padding: 6 }}
                  >
                    <MaterialIcons name="delete-outline" size={18} color="#EF4444" />
                  </Pressable>
                </View>
              ))}
            </View>

            <Text style={[styles.label, { marginTop: 6 }]}>Welcome Greeting</Text>
            <TextInput
              style={[styles.input, { minHeight: 62 }]}
              multiline
              value={playbook.welcomeMessage || ''}
              onChangeText={(t) => setPlaybook((p) => ({ ...p, welcomeMessage: t }))}
              placeholder="Hi! Welcome! Tap below to see today's menu & prices..."
            />

            <Text style={styles.label}>UPI ID (or connect Razorpay in Settings)</Text>
            <TextInput
              style={styles.input}
              value={playbook.upiId || ''}
              onChangeText={(t) => setPlaybook((p) => ({ ...p, upiId: t }))}
              placeholder="merchant@okicici"
              autoCapitalize="none"
            />

            <Pressable
              onPress={() => void savePlaybook(playbook)}
              disabled={saving}
              style={styles.primaryBtn}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Save & Train WhatsApp Bot</Text>
              )}
            </Pressable>
          </Card>

          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.heading}>4. Live Customer Simulator</Text>
              <Pressable
                onPress={() => void runSimulation('Hi', 'flow_start', 'Hi', true)}
                style={styles.testHiPill}
              >
                <Text style={styles.testHiText}>Test &quot;Hi&quot;</Text>
              </Pressable>
            </View>

            <View style={styles.chatBox}>
              {simMessages.map((m) => (
                <View
                  key={m.id}
                  style={[styles.bubble, m.sender === 'customer' ? styles.bubbleOut : styles.bubbleIn]}
                >
                  <Text style={styles.bubbleText}>{m.text}</Text>
                  {m.buttons?.map((b) => (
                    <Pressable
                      key={b.id}
                      onPress={() => void runSimulation(b.title, b.id, b.title)}
                      style={styles.simActionBtn}
                    >
                      <Text style={styles.simActionText}>{b.title}</Text>
                    </Pressable>
                  ))}
                  {m.list?.sections?.map((sec) => (
                    <View key={sec.title} style={{ marginTop: 6, gap: 4 }}>
                      <Text style={styles.simSecTitle}>{sec.title}</Text>
                      {sec.rows.map((r) => (
                        <Pressable
                          key={r.id}
                          onPress={() => void runSimulation(r.title, r.id, r.title)}
                          style={styles.simListRow}
                        >
                          <Text style={styles.simListTitle}>{r.title}</Text>
                          {r.description ? (
                            <Text style={styles.simListDesc}>{r.description}</Text>
                          ) : null}
                        </Pressable>
                      ))}
                    </View>
                  ))}
                </View>
              ))}
              {simLoading && <ActivityIndicator size="small" color="#059669" />}
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Type message as customer (e.g. Hi, 2, home delivery)"
                value={simInput}
                onChangeText={setSimInput}
              />
              <Pressable
                onPress={() => void runSimulation(simInput)}
                disabled={simLoading || !simInput.trim()}
                style={[styles.primaryBtn, { paddingHorizontal: 14 }]}
              >
                <Text style={styles.primaryBtnText}>Send</Text>
              </Pressable>
            </View>
          </Card>
        </ScrollView>
      )}
    </Screen>
  );
}

export default withProtectedRoute(WhatsAppPlaybookScreen);

const styles = StyleSheet.create({
  container: { gap: 14, paddingBottom: 32 },
  card: { gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155' },
  muted: { fontSize: 12, color: colors.muted, marginTop: 2 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetBtn: {
    width: '48%',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#FFFFFF',
  },
  presetBtnActive: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  presetTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  presetHint: { fontSize: 11, color: colors.muted, marginTop: 2 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segmentPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  segmentPillActive: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  segmentText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
    color: '#0F172A',
  },
  primaryBtn: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#99F6E4',
    backgroundColor: '#F0FDFA',
    borderRadius: 10,
    paddingVertical: 9,
  },
  secondaryBtnText: { color: '#0F766E', fontSize: 12.5, fontWeight: '700' },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 9,
    backgroundColor: '#F8FAFC',
  },
  itemTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  testHiPill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#10B981',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  testHiText: { fontSize: 12, fontWeight: '700', color: '#065F46' },
  chatBox: {
    backgroundColor: '#ECE5DD',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  bubble: {
    borderRadius: 10,
    padding: 10,
    maxWidth: '90%',
  },
  bubbleIn: { backgroundColor: '#FFFFFF', alignSelf: 'flex-start' },
  bubbleOut: { backgroundColor: '#DCF8C6', alignSelf: 'flex-end' },
  bubbleText: { fontSize: 12.5, color: '#0F172A', lineHeight: 18 },
  simActionBtn: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#059669',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
  },
  simActionText: { color: '#065F46', fontSize: 12, fontWeight: '700' },
  simSecTitle: { fontSize: 11, fontWeight: '800', color: '#0F766E', textTransform: 'uppercase' },
  simListRow: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 8,
    backgroundColor: '#F8FAFC',
  },
  simListTitle: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  simListDesc: { fontSize: 11, color: '#475569', marginTop: 1 },
});
