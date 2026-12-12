import React, { useCallback, useEffect, useState } from 'react';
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
import * as ImagePicker from 'expo-image-picker';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, Action, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { invalidateResourceScope } from '../src/lib/resource-cache';
import { PendingUpdateBanner } from '../src/components/gbp/pending-update-banner';
import type { PendingGoogleUpdate } from '../src/components/gbp/types';

type DietaryTag = 'VEGETARIAN' | 'VEGAN' | 'GLUTEN_FREE' | 'HALAL' | 'KOSHER';

interface DishItem {
  id: string;
  name: string;
  description?: string;
  price?: number | null;
  currencyCode?: string;
  dietary?: DietaryTag[];
  isSpicy?: boolean;
  available?: boolean;
}

interface MenuSection {
  id: string;
  name: string;
  description?: string;
  items: DishItem[];
}

interface FoodMenuDoc {
  menuName: string;
  currencyCode: string;
  sections: MenuSection[];
  syncedToGoogle?: boolean;
  lastSyncedAt?: string | null;
  publishedToBgosPage?: boolean;
}

interface FoodMenuApiResponse {
  isFoodBusiness: boolean;
  foodBusinessLabel: string | null;
  googleMenusSupported: boolean;
  category: string;
  currencyCode: string;
  connectedToGoogle: boolean;
  itemCount: number;
  menu: FoodMenuDoc;
  pendingGoogleUpdate?: PendingGoogleUpdate | null;
}

const DIETARY_CHIPS: Array<{ key: DietaryTag; label: string }> = [
  { key: 'VEGETARIAN', label: 'Veg' },
  { key: 'VEGAN', label: 'Vegan' },
  { key: 'GLUTEN_FREE', label: 'GF' },
  { key: 'HALAL', label: 'Halal' },
];

export default function FoodMenuManagementScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const menuRes = useResource<FoodMenuApiResponse>('/api/gbp/food-menu');

  const [menu, setMenu] = useState<FoodMenuDoc | null>(null);
  const [newSectionName, setNewSectionName] = useState('');
  const [syncToBgosPage, setSyncToBgosPage] = useState(true);
  const [saving, setSaving] = useState(false);
  const [parsingAi, setParsingAi] = useState(false);
  const [pullingGoogle, setPullingGoogle] = useState(false);

  // Text / Starter AI modal
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [menuTextInput, setMenuTextInput] = useState('');

  // Dish modal
  const [dishModalOpen, setDishModalOpen] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [dishName, setDishName] = useState('');
  const [dishPrice, setDishPrice] = useState('');
  const [dishDesc, setDishDesc] = useState('');
  const [dishDietary, setDishDietary] = useState<DietaryTag[]>([]);
  const [dishSpicy, setDishSpicy] = useState(false);

  useEffect(() => {
    if (menuRes.data?.menu && !menu) {
      setMenu(menuRes.data.menu);
    }
  }, [menuRes.data, menu]);

  const currencySymbol = menuRes.data?.currencyCode === 'INR' ? '₹' : '$';
  const totalDishes = (menu?.sections || []).reduce((sum, s) => sum + s.items.length, 0);

  const handlePullFromGoogle = useCallback(async () => {
    setPullingGoogle(true);
    try {
      const fresh = await apiRequest<FoodMenuApiResponse>('/api/gbp/food-menu?refresh=true');
      if (fresh?.menu) setMenu(fresh.menu);
      Alert.alert(
        'Synced from Google',
        fresh.itemCount > 0
          ? `Loaded ${fresh.itemCount} dish(es) from Google Business Profile.`
          : 'No menu dishes found on Google yet. Try scanning a menu photo!',
      );
    } catch (err: unknown) {
      Alert.alert('Refresh Failed', err instanceof Error ? err.message : 'Could not fetch Google menu.');
    } finally {
      setPullingGoogle(false);
    }
  }, []);

  const handleAiPhotoScan = async (source: 'camera' | 'gallery') => {
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (perm.status !== 'granted') {
        Alert.alert(
          'Permission Needed',
          `Allow ${source === 'camera' ? 'camera' : 'photo library'} access to scan your menu card.`,
        );
        return;
      }

      const picked =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.7,
              base64: true,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.7,
              base64: true,
            });

      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      const dataUrl = `data:${mime};base64,${asset.base64}`;

      setParsingAi(true);
      const res = await apiRequest<{ success: boolean; menu: FoodMenuDoc; message?: string }>(
        '/api/gbp/food-menu/parse',
        {
          method: 'POST',
          body: { imageDataUrl: dataUrl },
        },
      );
      if (res?.menu) {
        setMenu(res.menu);
        Alert.alert('Menu Scanned!', res.message || 'Review dishes and tap Push to Google Maps.');
      }
    } catch (err: unknown) {
      Alert.alert('Scan Error', err instanceof Error ? err.message : 'Could not parse menu photo.');
    } finally {
      setParsingAi(false);
    }
  };

  const handleAiTextOrStarter = async () => {
    setParsingAi(true);
    try {
      const res = await apiRequest<{ success: boolean; menu: FoodMenuDoc; message?: string }>(
        '/api/gbp/food-menu/parse',
        {
          method: 'POST',
          body: { menuText: menuTextInput.trim() },
        },
      );
      if (res?.menu) {
        setMenu(res.menu);
        setAiModalOpen(false);
        setMenuTextInput('');
        Alert.alert('Menu Structured', res.message || 'Review dishes and save or push to Google.');
      }
    } catch (err: unknown) {
      Alert.alert('AI Error', err instanceof Error ? err.message : 'Failed to parse menu text.');
    } finally {
      setParsingAi(false);
    }
  };

  const handleAddSection = () => {
    const clean = newSectionName.trim();
    if (!clean || !menu) return;
    setMenu({
      ...menu,
      sections: [
        ...menu.sections,
        { id: `sec_${Date.now()}`, name: clean, items: [] },
      ],
    });
    setNewSectionName('');
  };

  const openDishEditor = (secId: string, dish?: DishItem) => {
    setEditingSectionId(secId);
    setEditingDishId(dish?.id || null);
    setDishName(dish?.name || '');
    setDishPrice(dish?.price != null ? String(dish.price) : '');
    setDishDesc(dish?.description || '');
    setDishDietary(Array.isArray(dish?.dietary) ? dish.dietary : ['VEGETARIAN']);
    setDishSpicy(Boolean(dish?.isSpicy));
    setDishModalOpen(true);
  };

  const saveDishFromModal = () => {
    if (!menu || !editingSectionId) return;
    const cleanName = dishName.trim();
    if (!cleanName) {
      Alert.alert('Dish Name Required', 'Please enter a dish name.');
      return;
    }
    const parsedPrice = dishPrice.trim() === '' ? null : Number(dishPrice.trim());
    const validPrice =
      parsedPrice !== null && Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : null;

    const nextDish: DishItem = {
      id: editingDishId || `dish_${Date.now()}`,
      name: cleanName,
      description: dishDesc.trim() || undefined,
      price: validPrice,
      currencyCode: menuRes.data?.currencyCode || 'INR',
      dietary: dishDietary,
      isSpicy: dishSpicy,
      available: true,
    };

    setMenu({
      ...menu,
      sections: menu.sections.map((sec) => {
        if (sec.id !== editingSectionId) return sec;
        const exists = sec.items.some((i) => i.id === nextDish.id);
        return {
          ...sec,
          items: exists
            ? sec.items.map((i) => (i.id === nextDish.id ? nextDish : i))
            : [...sec.items, nextDish],
        };
      }),
    });
    setDishModalOpen(false);
  };

  const deleteDish = (secId: string, dishId: string) => {
    if (!menu) return;
    setMenu({
      ...menu,
      sections: menu.sections.map((sec) =>
        sec.id === secId ? { ...sec, items: sec.items.filter((i) => i.id !== dishId) } : sec,
      ),
    });
  };

  const deleteSection = (secId: string) => {
    if (!menu) return;
    Alert.alert('Remove Section', 'Delete this entire menu section and its dishes?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          setMenu({
            ...menu,
            sections: menu.sections.filter((s) => s.id !== secId),
          }),
      },
    ]);
  };

  const handleSave = async (pushToGoogle: boolean) => {
    if (!menu) return;
    setSaving(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        menu: FoodMenuDoc;
        message?: string;
        warning?: string;
      }>('/api/gbp/food-menu', {
        method: 'PUT',
        body: { menu, pushToGoogle, syncToBgosPage },
      });
      if (res?.menu) setMenu(res.menu);
      await invalidateResourceScope();
      await menuRes.refresh();
      if (res?.warning) {
        Alert.alert('Saved with Notice', res.warning);
      } else {
        Alert.alert('Success', res?.message || 'Food menu saved!');
      }
    } catch (err: unknown) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save menu');
    } finally {
      setSaving(false);
    }
  };

  const isFood = menuRes.data?.isFoodBusiness !== false;

  return (
    <Screen
      title="GBP Food Menu"
      subtitle={menuRes.data?.foodBusinessLabel || 'Restaurant & Cafe Menu Manager'}
      showBack
      onBack={() => router.back()}
      onRefresh={menuRes.refresh}
    >
      {menuRes.loading && !menuRes.data ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={styles.muted}>Checking restaurant category &amp; menu...</Text>
        </View>
      ) : !isFood ? (
        <View style={styles.emptyCard}>
          <MaterialIcons name="restaurant-menu" size={34} color="#64748B" />
          <Text style={styles.emptyTitle}>Restaurant Category Not Detected</Text>
          <Text style={styles.emptySub}>
            Google Business Food Menu Manager is shown automatically for Restaurants, Cafes, Bakeries, and Food businesses. Current category: {menuRes.data?.category}.
          </Text>
          <Action label="Go Back" secondary onPress={() => router.back()} />
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <PendingUpdateBanner
              pending={menuRes.data?.pendingGoogleUpdate}
              onRefresh={menuRes.refresh}
            />

            {/* Header Hero Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroBadgeRow}>
                <View style={styles.greenBadge}>
                  <MaterialIcons name="restaurant-menu" size={13} color="#047857" />
                  <Text style={styles.greenBadgeText}>
                    {menuRes.data?.foodBusinessLabel || 'Restaurant Detected'}
                  </Text>
                </View>
                {menu?.syncedToGoogle ? (
                  <View style={styles.blueBadge}>
                    <MaterialIcons name="check-circle" size={13} color="#1D4ED8" />
                    <Text style={styles.blueBadgeText}>Synced to Google</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.heroTitle}>Sync Dishes Directly to Google Maps</Text>
              <Text style={styles.heroSub}>
                Snap a printed menu photo with AI or edit sections below ({menu?.sections.length || 0} sections · {totalDishes} dishes).
              </Text>

              <View style={styles.aiButtonsRow}>
                <Pressable
                  disabled={parsingAi}
                  onPress={() => void handleAiPhotoScan('camera')}
                  style={styles.aiBtnPrimary}
                >
                  {parsingAi ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <MaterialIcons name="photo-camera" size={16} color="#FFFFFF" />
                  )}
                  <Text style={styles.aiBtnPrimaryText}>Snap Menu Card</Text>
                </Pressable>
                <Pressable
                  disabled={parsingAi}
                  onPress={() => void handleAiPhotoScan('gallery')}
                  style={styles.aiBtnSecondary}
                >
                  <MaterialIcons name="photo-library" size={16} color="#0F172A" />
                  <Text style={styles.aiBtnSecondaryText}>Upload Photo</Text>
                </Pressable>
              </View>

              <View style={styles.aiButtonsRow}>
                <Pressable
                  disabled={parsingAi}
                  onPress={() => setAiModalOpen(true)}
                  style={styles.aiBtnSecondary}
                >
                  <MaterialIcons name="auto-awesome" size={16} color="#0B9042" />
                  <Text style={styles.aiBtnSecondaryText}>Paste Text / Starter</Text>
                </Pressable>
                {menuRes.data?.connectedToGoogle ? (
                  <Pressable
                    disabled={pullingGoogle}
                    onPress={() => void handlePullFromGoogle()}
                    style={styles.aiBtnSecondary}
                  >
                    <MaterialIcons name="sync" size={16} color="#0F172A" />
                    <Text style={styles.aiBtnSecondaryText}>
                      {pullingGoogle ? 'Pulling...' : 'Pull Google'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Add Section Row */}
            <View style={styles.addSectionRow}>
              <TextInput
                value={newSectionName}
                onChangeText={setNewSectionName}
                placeholder="New section (e.g. Starters, Mains)"
                placeholderTextColor="#94A3B8"
                style={styles.sectionInput}
              />
              <Pressable onPress={handleAddSection} style={styles.addSectionBtn}>
                <MaterialIcons name="add" size={18} color="#FFFFFF" />
                <Text style={styles.addSectionBtnText}>Section</Text>
              </Pressable>
            </View>

            {/* Menu Sections & Dishes */}
            {(menu?.sections || []).length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No Menu Dishes Yet</Text>
                <Text style={styles.emptySub}>
                  Tap &ldquo;Snap Menu Card&rdquo; to auto-import your menu photo with AI, or add a section above.
                </Text>
              </View>
            ) : (
              (menu?.sections || []).map((sec) => (
                <View key={sec.id} style={styles.sectionCard}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>{sec.name}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Pressable
                        onPress={() => openDishEditor(sec.id)}
                        style={styles.addDishPill}
                      >
                        <MaterialIcons name="add" size={15} color="#047857" />
                        <Text style={styles.addDishPillText}>Add Dish</Text>
                      </Pressable>
                      <Pressable onPress={() => deleteSection(sec.id)} hitSlop={8}>
                        <MaterialIcons name="delete-outline" size={19} color="#DC2626" />
                      </Pressable>
                    </View>
                  </View>

                  {sec.items.length === 0 ? (
                    <Text style={styles.muted}>No dishes in this section yet.</Text>
                  ) : (
                    sec.items.map((dish) => (
                      <View key={dish.id} style={styles.dishRow}>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={styles.dishName}>{dish.name}</Text>
                            {dish.dietary?.map((tag) => (
                              <View key={tag} style={styles.dietaryTag}>
                                <Text style={styles.dietaryTagText}>
                                  {tag === 'VEGETARIAN' ? 'Veg' : tag === 'GLUTEN_FREE' ? 'GF' : tag}
                                </Text>
                              </View>
                            ))}
                            {dish.isSpicy ? (
                              <View style={styles.spicyTag}>
                                <Text style={styles.spicyTagText}>Spicy</Text>
                              </View>
                            ) : null}
                          </View>
                          {dish.description ? (
                            <Text numberOfLines={2} style={styles.dishDesc}>
                              {dish.description}
                            </Text>
                          ) : null}
                        </View>

                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text style={styles.dishPrice}>
                            {dish.price != null ? `${currencySymbol}${dish.price}` : '—'}
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 10 }}>
                            <Pressable onPress={() => openDishEditor(sec.id, dish)} hitSlop={8}>
                              <MaterialIcons name="edit" size={16} color="#2563EB" />
                            </Pressable>
                            <Pressable onPress={() => deleteDish(sec.id, dish.id)} hitSlop={8}>
                              <MaterialIcons name="close" size={16} color="#DC2626" />
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ))
            )}

            {/* Publish to bgos.site QR Menu Switch */}
            <View style={styles.switchCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Publish Digital QR Menu on bgos.site</Text>
                <Text style={styles.switchSub}>
                  Also updates your hosted table QR &amp; ordering page automatically.
                </Text>
              </View>
              <Switch
                value={syncToBgosPage}
                onValueChange={setSyncToBgosPage}
                trackColor={{ false: '#CBD5E1', true: '#0B9042' }}
              />
            </View>
          </ScrollView>

          {/* Sticky Footer Actions */}
          <View style={[styles.footerBar, { paddingBottom: Math.max(12, insets.bottom) }]}>
            <View style={{ flex: 1 }}>
              <Action
                label={saving ? 'Saving...' : 'Save Draft'}
                secondary
                disabled={saving}
                onPress={() => void handleSave(false)}
              />
            </View>
            <View style={{ flex: 1.3 }}>
              <Action
                label={saving ? 'Syncing...' : 'Push to Google'}
                icon="cloud-upload"
                disabled={saving || totalDishes === 0}
                onPress={() => void handleSave(true)}
              />
            </View>
          </View>
        </>
      )}

      {/* Dish Editor Modal */}
      <Modal visible={dishModalOpen} animationType="slide" transparent onRequestClose={() => setDishModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{editingDishId ? 'Edit Dish' : 'Add Dish'}</Text>

            <Text style={styles.fieldLabel}>Dish Name</Text>
            <TextInput
              value={dishName}
              onChangeText={setDishName}
              placeholder="e.g. Paneer Tikka"
              style={styles.modalInput}
            />

            <Text style={styles.fieldLabel}>Price ({currencySymbol})</Text>
            <TextInput
              value={dishPrice}
              onChangeText={setDishPrice}
              keyboardType="decimal-pad"
              placeholder="e.g. 260"
              style={styles.modalInput}
            />

            <Text style={styles.fieldLabel}>Description</Text>
            <TextInput
              value={dishDesc}
              onChangeText={setDishDesc}
              placeholder="Ingredients, portion, or spice notes"
              multiline
              style={[styles.modalInput, { minHeight: 68, textAlignVertical: 'top' }]}
            />

            <Text style={styles.fieldLabel}>Dietary Labels</Text>
            <View style={styles.chipsWrap}>
              {DIETARY_CHIPS.map((c) => {
                const active = dishDietary.includes(c.key);
                return (
                  <Pressable
                    key={c.key}
                    onPress={() =>
                      setDishDietary((prev) =>
                        prev.includes(c.key) ? prev.filter((k) => k !== c.key) : [...prev, c.key],
                      )
                    }
                    style={[styles.chipBtn, active && styles.chipBtnActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => setDishSpicy((v) => !v)}
                style={[styles.chipBtn, dishSpicy && styles.spicyBtnActive]}
              >
                <Text style={[styles.chipText, dishSpicy && { color: '#B91C1C' }]}>Spicy</Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <View style={{ flex: 1 }}>
                <Action label="Cancel" secondary onPress={() => setDishModalOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Action label="Save Dish" onPress={saveDishFromModal} />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* AI Paste / Generate Starter Menu Modal */}
      <Modal visible={aiModalOpen} animationType="slide" transparent onRequestClose={() => setAiModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>AI Menu Builder</Text>
            <Text style={styles.muted}>
              Paste your menu items below, or leave blank to generate a starter menu tailored to your cuisine.
            </Text>
            <TextInput
              value={menuTextInput}
              onChangeText={setMenuTextInput}
              placeholder="Starters&#10;Paneer Tikka - 260&#10;Veg Spring Rolls - 180"
              multiline
              style={[styles.modalInput, { minHeight: 110, textAlignVertical: 'top', marginTop: 10 }]}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <View style={{ flex: 1 }}>
                <Action label="Cancel" secondary onPress={() => setAiModalOpen(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Action
                  label={parsingAi ? 'Working...' : menuTextInput.trim() ? 'Parse Menu' : 'Generate'}
                  disabled={parsingAi}
                  onPress={() => void handleAiTextOrStarter()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  centerState: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  muted: { fontSize: 13, color: '#64748B', lineHeight: 18 },
  scrollBody: { padding: 16, gap: 14, paddingBottom: 100 },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 16,
    gap: 10,
  },
  heroBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  greenBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  greenBadgeText: { fontSize: 11, fontWeight: '800', color: '#047857' },
  blueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  blueBadgeText: { fontSize: 11, fontWeight: '800', color: '#1D4ED8' },
  heroTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  heroSub: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
  aiButtonsRow: { flexDirection: 'row', gap: 8 },
  aiBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B9042',
    paddingVertical: 10,
    borderRadius: 11,
  },
  aiBtnPrimaryText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  aiBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 10,
    borderRadius: 11,
  },
  aiBtnSecondaryText: { color: '#0F172A', fontSize: 12.5, fontWeight: '700' },
  addSectionRow: { flexDirection: 'row', gap: 8 },
  sectionInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: '#0F172A',
  },
  addSectionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0F172A',
    borderRadius: 11,
    paddingHorizontal: 14,
  },
  addSectionBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    alignItems: 'center',
    gap: 8,
    margin: 16,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '800', color: '#0F172A', textAlign: 'center' },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center', lineHeight: 18 },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  addDishPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  addDishPillText: { fontSize: 11.5, fontWeight: '800', color: '#047857' },
  dishRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
  },
  dishName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  dishDesc: { fontSize: 12, color: '#64748B', marginTop: 3 },
  dishPrice: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  dietaryTag: {
    backgroundColor: '#ECFDF5',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dietaryTagText: { fontSize: 10, fontWeight: '800', color: '#047857' },
  spicyTag: {
    backgroundColor: '#FEF2F2',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  spicyTagText: { fontSize: 10, fontWeight: '800', color: '#B91C1C' },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  switchTitle: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  switchSub: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  footerBar: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    gap: 6,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A', marginBottom: 4 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#475569', marginTop: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chipBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#F8FAFC',
  },
  chipBtnActive: { backgroundColor: '#ECFDF5', borderColor: '#0B9042' },
  spicyBtnActive: { backgroundColor: '#FEF2F2', borderColor: '#DC2626' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextActive: { color: '#047857' },
});
