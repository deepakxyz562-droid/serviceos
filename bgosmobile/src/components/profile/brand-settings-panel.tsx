import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Action, Card, Loading, colors, ui } from '../ui';
import { useResource } from '../../hooks/use-resource';
import { apiRequest } from '../../lib/api';

interface SellingItem {
  id: string;
  name: string;
  description: string;
  price?: string;
  imageUrl?: string;
}

interface BrandProfileApiResponse {
  logo?: string | null;
  profile?: {
    businessName: string;
    industry: string;
    location?: string;
    tone?: string;
    forbiddenPhrases?: string;
  };
  brandDetails?: {
    logoUrl?: string | null;
    logoFileName?: string;
    brandColor?: string;
    secondaryColor?: string;
    logoUsage?: 'original' | 'black_background';
    phoneOnPoster?: string;
    addressOnPoster?: string;
    cityName?: string;
    additionalInfo?: string;
    communicationPhone?: string;
    storefrontPhoto?: string;
    founder?: { name?: string; bio?: string };
    businessStory?: string;
    hashtags?: string[];
  };
  sellingItems?: SellingItem[];
  marketingTargets?: {
    weeklyTargetPosts?: number;
    weeklyTargetPhotos?: number;
  };
}

interface NotificationPrefApiResponse {
  inAppEnabled?: boolean;
  pushEnabled?: boolean;
  typePrefsJson?: string;
}

export function BrandSettingsPanel({
  onSaved,
}: {
  onSaved?: () => void;
} = {}) {
  const router = useRouter();
  const prefRes = useResource<BrandProfileApiResponse>('/api/brand-profile');
  const notifPrefRes = useResource<NotificationPrefApiResponse>('/api/notifications/preferences');

  const [saving, setSaving] = useState(false);

  // Selling Items State
  const [items, setItems] = useState<SellingItem[]>([]);
  const [modalItemOpen, setModalItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');

  // Branding State
  const [brandName, setBrandName] = useState('');
  const [phoneOnPoster, setPhoneOnPoster] = useState('');
  const [addressOnPoster, setAddressOnPoster] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [cityName, setCityName] = useState('');
  const [commPhone, setCommPhone] = useState('');
  const [founderName, setFounderName] = useState('');
  const [founderBio, setFounderBio] = useState('');
  const [businessStory, setBusinessStory] = useState('');
  const [hashtags, setHashtags] = useState('');

  // AI Voice, Targets & Alerts State
  const [tone, setTone] = useState('Professional & Engaging');
  const [weeklyPosts, setWeeklyPosts] = useState('2');
  const [weeklyPhotos, setWeeklyPhotos] = useState('3');
  const [forbiddenPhrases, setForbiddenPhrases] = useState('');
  const [reviewPushAlerts, setReviewPushAlerts] = useState(true);
  const [dailyGrowthTips, setDailyGrowthTips] = useState(true);
  const [rawTypePrefs, setRawTypePrefs] = useState<Record<string, unknown>>({});
  const [savingReviewToggle, setSavingReviewToggle] = useState(false);
  const [savingDailyToggle, setSavingDailyToggle] = useState(false);

  useEffect(() => {
    const raw = notifPrefRes.data?.typePrefsJson;
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        setRawTypePrefs(rec);
        setReviewPushAlerts(rec.customer_review !== false);
        setDailyGrowthTips(rec.daily_growth_tips !== false);
      }
    } catch {}
  }, [notifPrefRes.data]);

  async function handleToggleReviewPushAlerts(nextVal: boolean) {
    const prev = reviewPushAlerts;
    setReviewPushAlerts(nextVal);
    setSavingReviewToggle(true);
    try {
      const merged = {
        ...rawTypePrefs,
        customer_review: nextVal,
        daily_growth_tips: dailyGrowthTips,
      };
      setRawTypePrefs(merged);
      await apiRequest('/api/notifications/preferences', {
        method: 'PUT',
        body: {
          pushEnabled: notifPrefRes.data?.pushEnabled ?? true,
          typePrefsJson: JSON.stringify(merged),
        },
      });
    } catch (err) {
      setReviewPushAlerts(prev);
      Alert.alert(
        'Could not save notification preference',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSavingReviewToggle(false);
    }
  }

  async function handleToggleDailyGrowthTips(nextVal: boolean) {
    const prev = dailyGrowthTips;
    setDailyGrowthTips(nextVal);
    setSavingDailyToggle(true);
    try {
      const merged = {
        ...rawTypePrefs,
        customer_review: reviewPushAlerts,
        daily_growth_tips: nextVal,
      };
      setRawTypePrefs(merged);
      await apiRequest('/api/notifications/preferences', {
        method: 'PUT',
        body: {
          pushEnabled: notifPrefRes.data?.pushEnabled ?? true,
          typePrefsJson: JSON.stringify(merged),
        },
      });
    } catch (err) {
      setDailyGrowthTips(prev);
      Alert.alert(
        'Could not save notification preference',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSavingDailyToggle(false);
    }
  }

  useEffect(() => {
    if (prefRes.data) {
      const d = prefRes.data;
      if (d.profile?.businessName) setBrandName(d.profile.businessName);
      if (d.profile?.location) setCityName(d.profile.location);
      if (d.profile?.tone) setTone(d.profile.tone);

      if (d.sellingItems && Array.isArray(d.sellingItems)) {
        setItems(d.sellingItems);
      }

      if (d.brandDetails) {
        const bd = d.brandDetails;
        if (bd.phoneOnPoster) setPhoneOnPoster(bd.phoneOnPoster);
        if (bd.addressOnPoster) setAddressOnPoster(bd.addressOnPoster);
        if (bd.additionalInfo) setAdditionalInfo(bd.additionalInfo);
        if (bd.cityName) setCityName(bd.cityName);
        if (bd.communicationPhone) setCommPhone(bd.communicationPhone);
        if (bd.founder?.name) setFounderName(bd.founder.name);
        if (bd.founder?.bio) setFounderBio(bd.founder.bio);
        if (bd.businessStory) setBusinessStory(bd.businessStory);
        if (bd.hashtags && Array.isArray(bd.hashtags)) setHashtags(bd.hashtags.join(', '));
      }

      if (d.marketingTargets) {
        if (d.marketingTargets.weeklyTargetPosts) setWeeklyPosts(String(d.marketingTargets.weeklyTargetPosts));
        if (d.marketingTargets.weeklyTargetPhotos) setWeeklyPhotos(String(d.marketingTargets.weeklyTargetPhotos));
      }

      if (d.profile?.forbiddenPhrases) {
        try {
          const parsed = JSON.parse(d.profile.forbiddenPhrases);
          if (Array.isArray(parsed)) setForbiddenPhrases(parsed.join(', '));
        } catch {}
      }
    }
  }, [prefRes.data]);

  const completenessPct = Math.min(
    100,
    Math.round(
      ((brandName ? 15 : 0) +
        (cityName ? 15 : 0) +
        (phoneOnPoster ? 15 : 0) +
        (addressOnPoster ? 15 : 0) +
        (items.length > 0 ? 20 : 0) +
        (founderName ? 10 : 0) +
        (businessStory ? 10 : 0)),
    ),
  );

  async function handleSaveAll() {
    setSaving(true);
    try {
      const parsedHashtags = hashtags
        .split(/[,\s]+/)
        .map((h) => (h.startsWith('#') ? h : `#${h}`))
        .filter((h) => h.length > 1);

      const parsedForbidden = forbiddenPhrases
        .split(',')
        .map((f) => f.trim())
        .filter((f) => f.length > 0);

      await apiRequest('/api/brand-profile', {
        method: 'PUT',
        body: {
          businessName: brandName,
          industry: prefRes.data?.profile?.industry || 'Local Business',
          location: cityName,
          tone,
          forbiddenPhrases: parsedForbidden,
          skipAiSummary: true,
          brandDetails: {
            ...(prefRes.data?.brandDetails || {}),
            phoneOnPoster,
            addressOnPoster,
            cityName,
            additionalInfo,
            communicationPhone: commPhone,
            founder: { name: founderName, bio: founderBio },
            businessStory,
            hashtags: parsedHashtags,
          },
          sellingItems: items,
          marketingTargets: {
            weeklyTargetPosts: parseInt(weeklyPosts, 10) || 2,
            weeklyTargetPhotos: parseInt(weeklyPhotos, 10) || 3,
          },
        },
      });

      await apiRequest('/api/notifications/preferences', {
        method: 'PUT',
        body: {
          pushEnabled: notifPrefRes.data?.pushEnabled ?? true,
          typePrefsJson: JSON.stringify({
            ...rawTypePrefs,
            customer_review: reviewPushAlerts,
            daily_growth_tips: dailyGrowthTips,
          }),
        },
      });

      await Promise.all([prefRes.refresh(), notifPrefRes.refresh()]);
      onSaved?.();
      Alert.alert('Saved', 'Brand settings updated successfully.');
    } catch (err: unknown) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save brand settings');
    } finally {
      setSaving(false);
    }
  }

  function handleAddItem() {
    if (!newItemName.trim()) {
      Alert.alert('Validation', 'Please enter a product or service name.');
      return;
    }
    const newItem: SellingItem = {
      id: `item-${Date.now()}`,
      name: newItemName.trim(),
      description: newItemDesc.trim(),
      price: newItemPrice.trim() || undefined,
    };
    setItems([...items, newItem]);
    setNewItemName('');
    setNewItemDesc('');
    setNewItemPrice('');
    setModalItemOpen(false);
  }

  function handleDeleteItem(id: string) {
    setItems(items.filter((it) => it.id !== id));
  }

  if (prefRes.loading && !prefRes.data) {
    return <Loading />;
  }

  return (
    <View style={{ gap: 14 }}>
      {/* ── 1. Brand Summary & Completeness ── */}
      <Card style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {prefRes.data?.brandDetails?.logoUrl || prefRes.data?.logo ? (
            <Image
              source={{ uri: (prefRes.data?.brandDetails?.logoUrl || prefRes.data?.logo) as string }}
              style={{
                width: 50,
                height: 50,
                borderRadius: 25,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                backgroundColor: '#FFFFFF',
              }}
              resizeMode="contain"
            />
          ) : (
            <View
              style={{
                width: 50,
                height: 50,
                borderRadius: 25,
                backgroundColor: colors.brand,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#FFFFFF' }}>
                {(brandName || 'B').charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16.5, fontWeight: '800', color: colors.ink }}>
              {brandName || 'Brand Identity'}
            </Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>
              Used across AI posts, review replies &amp; WhatsApp
            </Text>
          </View>
          <Action
            compact
            label={saving ? 'Saving…' : 'Save'}
            disabled={saving}
            onPress={() => void handleSaveAll()}
          />
        </View>

        <View style={{ marginTop: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.ink }}>Brand completeness</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>{completenessPct}%</Text>
          </View>
          <View style={{ height: 6, backgroundColor: colors.line, borderRadius: 3, overflow: 'hidden' }}>
            <View style={{ width: `${completenessPct}%`, height: '100%', backgroundColor: colors.brand }} />
          </View>
        </View>
      </Card>

      {/* ── 2. Logo & Visual Identity ── */}
      <Pressable
        onPress={() => router.push('/logo-management' as any)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#EFF6FF',
          borderRadius: 14,
          borderWidth: 1,
          borderColor: '#BFDBFE',
          padding: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              backgroundColor: '#1E6FFB',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="image" size={22} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '700', color: '#0F172A' }}>
              Logo &amp; Brand Colors
            </Text>
            <Text style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
              Upload logo, AI generate, brand colors &amp; watermark
            </Text>
          </View>
        </View>
        <MaterialIcons name="chevron-right" size={22} color="#1E6FFB" />
      </Pressable>

      {/* ── 3. Top Selling Items ── */}
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={ui.heading}>Featured Products &amp; Services</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>
              Highlighted automatically in posts, quotes &amp; AI chat
            </Text>
          </View>
          <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.ink }}>{items.length}</Text>
          </View>
        </View>

        {items.map((it) => (
          <View
            key={it.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              padding: 11,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.line,
              backgroundColor: '#F8FAFC',
            }}
          >
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 8,
                backgroundColor: '#E2E8F0',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons name="inventory" size={20} color={colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.ink }}>{it.name}</Text>
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                {it.description || 'No description added'}
              </Text>
              {it.price ? (
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand, marginTop: 2 }}>
                  {it.price}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={() => handleDeleteItem(it.id)} style={{ padding: 6 }}>
              <MaterialIcons name="delete-outline" size={20} color={colors.danger} />
            </Pressable>
          </View>
        ))}

        <Action
          secondary
          label="Add Product / Service +"
          icon="add"
          onPress={() => setModalItemOpen(true)}
        />
      </Card>

      {/* ── 4. Poster Details & Business Story ── */}
      <Card style={{ gap: 12 }}>
        <Text style={ui.heading}>Poster Contact &amp; Brand Story</Text>
        <Text style={{ fontSize: 12, color: colors.muted }}>
          Printed on promotional creatives and used in About / caption copy
        </Text>

        <View>
          <Text style={ui.caption}>Brand Name</Text>
          <TextInput
            value={brandName}
            onChangeText={setBrandName}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="Business Name"
          />
        </View>

        <View>
          <Text style={ui.caption}>Phone on Poster</Text>
          <TextInput
            value={phoneOnPoster}
            onChangeText={setPhoneOnPoster}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="+91 98765 43210"
            keyboardType="phone-pad"
          />
        </View>

        <View>
          <Text style={ui.caption}>Address on Poster</Text>
          <TextInput
            value={addressOnPoster}
            onChangeText={setAddressOnPoster}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="Street address, Area, City"
          />
        </View>

        <View>
          <Text style={ui.caption}>Target City / Locality</Text>
          <TextInput
            value={cityName}
            onChangeText={setCityName}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="e.g. Patna, Bihar"
          />
        </View>

        <View>
          <Text style={ui.caption}>Offer / Disclaimer on Post</Text>
          <TextInput
            value={additionalInfo}
            onChangeText={setAdditionalInfo}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="e.g. Free delivery on orders above ₹499"
          />
        </View>

        <View>
          <Text style={ui.caption}>Communication WhatsApp Phone</Text>
          <TextInput
            value={commPhone}
            onChangeText={setCommPhone}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="Number to receive reports & alerts"
            keyboardType="phone-pad"
          />
        </View>

        <View>
          <Text style={ui.caption}>Founder Name</Text>
          <TextInput
            value={founderName}
            onChangeText={setFounderName}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="Founder / Owner name"
          />
        </View>

        <View>
          <Text style={ui.caption}>Founder Bio / Experience</Text>
          <TextInput
            value={founderBio}
            onChangeText={setFounderBio}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="e.g. 15 years experience in local service"
          />
        </View>

        <View>
          <Text style={ui.caption}>Business Story</Text>
          <TextInput
            value={businessStory}
            onChangeText={setBusinessStory}
            style={[ui.input, { height: 70, textAlignVertical: 'top', marginTop: 4 }]}
            placeholder="How your business started and what makes you unique"
            multiline
          />
        </View>

        <View>
          <Text style={ui.caption}>Brand &amp; Local Hashtags</Text>
          <TextInput
            value={hashtags}
            onChangeText={setHashtags}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="#PatnaSoftware, #BestLocalServices"
          />
        </View>
      </Card>

      {/* ── 5. AI Tone, Weekly Targets & Alerts ── */}
      <Card style={{ gap: 14 }}>
        <Text style={ui.heading}>AI Tone, Posting Targets &amp; Alerts</Text>
        <Text style={{ fontSize: 12, color: colors.muted }}>
          Control how AI writes posts, review replies &amp; reminders
        </Text>

        <View>
          <Text style={ui.caption}>Brand Tone</Text>
          <TextInput
            value={tone}
            onChangeText={setTone}
            style={[ui.input, { marginTop: 4 }]}
            placeholder="e.g. Professional & Engaging, or Friendly & Local"
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={ui.caption}>Weekly Posts Target</Text>
            <TextInput
              value={weeklyPosts}
              onChangeText={setWeeklyPosts}
              style={[ui.input, { marginTop: 4 }]}
              keyboardType="numeric"
              placeholder="2"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={ui.caption}>Weekly Photos Target</Text>
            <TextInput
              value={weeklyPhotos}
              onChangeText={setWeeklyPhotos}
              style={[ui.input, { marginTop: 4 }]}
              keyboardType="numeric"
              placeholder="3"
            />
          </View>
        </View>

        <View>
          <Text style={ui.caption}>Forbidden Phrases (comma separated)</Text>
          <TextInput
            value={forbiddenPhrases}
            onChangeText={setForbiddenPhrases}
            style={[ui.input, { height: 60, textAlignVertical: 'top', marginTop: 4 }]}
            placeholder="Phrases AI must never use"
            multiline
          />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: colors.line,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.ink }}>
              Google Review Push Alerts
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
              Real-time alerts when new Google reviews arrive or need a reply.
            </Text>
          </View>
          <Switch
            value={reviewPushAlerts}
            disabled={savingReviewToggle}
            onValueChange={(val) => void handleToggleReviewPushAlerts(val)}
            trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
            thumbColor={reviewPushAlerts ? '#009F50' : '#F8FAFC'}
          />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingTop: 12,
            borderTopWidth: 1,
            borderTopColor: colors.line,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.ink }}>
              Daily Post &amp; Promo Reminders
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
              Morning reminder with a post idea when nothing is scheduled today.
            </Text>
          </View>
          <Switch
            value={dailyGrowthTips}
            disabled={savingDailyToggle}
            onValueChange={(val) => void handleToggleDailyGrowthTips(val)}
            trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
            thumbColor={dailyGrowthTips ? '#009F50' : '#F8FAFC'}
          />
        </View>

        <Action
          label={saving ? 'Saving Brand Settings…' : 'Save Brand Settings'}
          disabled={saving}
          onPress={() => void handleSaveAll()}
        />
      </Card>

      {/* ── MODAL: ADD PRODUCT / SERVICE ── */}
      <Modal visible={modalItemOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>Add Selling Item</Text>
              <Pressable onPress={() => setModalItemOpen(false)}>
                <MaterialIcons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>

            <View style={{ gap: 12 }}>
              <View>
                <Text style={ui.caption}>Item Name *</Text>
                <TextInput
                  value={newItemName}
                  onChangeText={setNewItemName}
                  style={[ui.input, { marginTop: 4 }]}
                  placeholder="e.g. Website Development or AC Repair"
                />
              </View>

              <View>
                <Text style={ui.caption}>Short Description</Text>
                <TextInput
                  value={newItemDesc}
                  onChangeText={setNewItemDesc}
                  style={[ui.input, { marginTop: 4 }]}
                  placeholder="Brief details our AI can highlight"
                />
              </View>

              <View>
                <Text style={ui.caption}>Starting Price / Offer (Optional)</Text>
                <TextInput
                  value={newItemPrice}
                  onChangeText={setNewItemPrice}
                  style={[ui.input, { marginTop: 4 }]}
                  placeholder="e.g. ₹999 or Contact for Quote"
                />
              </View>

              <View style={{ marginTop: 8 }}>
                <Action label="Add Item to Catalog" onPress={handleAddItem} />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
});
