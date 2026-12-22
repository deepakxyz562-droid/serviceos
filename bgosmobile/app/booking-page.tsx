import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Action, Badge, Card, ErrorNotice, Field, Loading, Screen, colors, ui } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { invalidateResourceScope } from '../src/lib/resource-cache';
import { BGOS_PUBLIC_WEB_URL } from '../src/lib/constants';
import { normalizePendingUpload, uploadFileToStorage } from '../src/lib/upload';
import { BookingLinkModal } from '../src/components/gbp/booking-link-modal';
import { WhatsAppNumberField } from '../src/components/whatsapp-number-field';
import { MobileLinksAndUpiTab } from '../src/components/business-page/links-tab';
import { MobilePageAnalyticsTab } from '../src/components/business-page/analytics-tab';
import type { GbpPlaceResult } from '../src/components/gbp/types';
import type {
  BgosButtonStyle,
  BgosPageTheme,
  BgosPageVisibility,
  BgosPageWallpaper,
  BgosSocialProfiles,
  BgosWorkspace,
} from '../../shared/bgos-contracts';

interface ServiceItem {
  id: string;
  name: string;
  description?: string | null;
  longDescription?: string | null;
  basePrice?: number;
  price?: number;
  duration?: number;
  isActive?: boolean;
}

type StudioTab = 'design' | 'links' | 'info' | 'services' | 'analytics' | 'controls';
type PageConfig = NonNullable<BgosWorkspace['bookingPageConfig']>;

const THEME_PRESETS: Array<{ id: BgosPageTheme; label: string }> = [
  { id: 'classic', label: 'Classic Hub' },
  { id: 'bio_card', label: 'Bio Card (Linktree)' },
  { id: 'link_hub', label: 'Link Hub + Store' },
  { id: 'dark_luxe', label: 'Dark Luxe' },
  { id: 'minimal_warm', label: 'Minimal Warm' },
];

const WALLPAPER_PRESETS: Array<{ id: BgosPageWallpaper; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'lavender_aura', label: 'Lavender Aura' },
  { id: 'emerald_glow', label: 'Emerald Mint' },
  { id: 'sunset_blush', label: 'Sunset Blush' },
  { id: 'midnight_glass', label: 'Midnight Glass' },
];

const BUTTON_PRESETS: Array<{ id: BgosButtonStyle; label: string }> = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'pill', label: 'Full Pill' },
  { id: 'outline', label: 'Outline' },
  { id: 'soft', label: 'Soft Tint' },
];

const ACCENT_PRESETS = [
  '#009F50',
  '#0F766E',
  '#1E6FFB',
  '#2563EB',
  '#7C3AED',
  '#EA580C',
  '#DC2626',
  '#0F172A',
];

const DEFAULT_VISIBILITY: BgosPageVisibility = {
  published: true,
  showAbout: true,
  showServices: true,
  showProducts: true,
  showPhotos: true,
  showReviews: true,
  showFaqs: true,
  showInquiryForm: true,
  showHours: true,
  showChatbot: true,
  showCustomLinks: true,
  showSocialLinks: true,
  showMediaEmbeds: true,
  showPayments: true,
  showVipSignup: true,
};

const EMPTY_SERVICE = {
  name: '',
  price: '',
  duration: '60',
  description: '',
  isActive: true,
  syncToGoogle: true,
};

function formatPreviewInitials(name?: string): string {
  const words = (name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'B';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function normalizeSlugPreview(raw?: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export default function BusinessPageSettingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab: StudioTab =
    params.tab === 'info' || params.tab === 'services' || params.tab === 'controls'
      ? params.tab
      : 'design';

  const workspace = useResource<BgosWorkspace>('/api/bgos/workspace');

  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');

  const services = useResource<{
    services: ServiceItem[];
    hasSeededDummyServices?: boolean;
    pagination: { total: number; totalPages: number };
  }>(
    `/api/services?limit=20&page=${page}&search=${encodeURIComponent(search)}`,
    0,
    tab === 'services',
  );
  const bookingSettings = useResource<{ autoConfirm: boolean; googleCalendarSync: boolean }>(
    '/api/bookings/settings',
    0,
    tab === 'controls',
  );
  const gbpPlace = useResource<GbpPlaceResult>('/api/gbp/place', 0, tab === 'controls');

  const [bookingLinkModalOpen, setBookingLinkModalOpen] = useState(false);

  const [config, setConfig] = useState<PageConfig>({});
  const [socialProfiles, setSocialProfiles] = useState<BgosSocialProfiles>({});
  const [dirty, setDirty] = useState(false);
  const [websiteTemplate, setWebsiteTemplate] = useState<string>('original');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const [busy, setBusy] = useState(false);
  const [aiIdentityField, setAiIdentityField] = useState<'tagline' | 'headline' | 'description' | null>(null);
  const [savingAutoConfirm, setSavingAutoConfirm] = useState(false);
  const [enablingAiMode, setEnablingAiMode] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'cover' | 'logo' | null>(null);
  const [coverLoadError, setCoverLoadError] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  // Live Slug Availability & Smart Suggestion State
  const [slugChecking, setSlugChecking] = useState(false);
  const [slugStatus, setSlugStatus] = useState<{
    available: boolean;
    error?: string;
    reason?: string;
    suggestions: string[];
  } | null>(null);

  const [editor, setEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_SERVICE);

  useEffect(() => {
    if (
      params.tab === 'design' ||
      params.tab === 'links' ||
      params.tab === 'info' ||
      params.tab === 'services' ||
      params.tab === 'analytics' ||
      params.tab === 'controls'
    ) {
      setTab(params.tab);
    }
  }, [params.tab]);

  useEffect(() => {
    if (workspace.data && !dirtyRef.current) {
      setConfig({
        businessName: workspace.data.name,
        onlineBookingEnabled: true,
        accentColor: '#009F50',
        theme: 'classic',
        wallpaper: 'default',
        buttonStyle: 'rounded',
        customLinks: [],
        mediaEmbeds: [],
        paymentConfig: { enabled: false, label: 'Pay Now / UPI' },
        publicSlug: workspace.data.publicSlug || '',
        ...workspace.data.bookingPageConfig,
        pageVisibility: {
          ...DEFAULT_VISIBILITY,
          ...(workspace.data.bookingPageConfig?.pageVisibility || {}),
        },
      });
      setSocialProfiles(workspace.data.socialProfiles || {});
      setCoverLoadError(false);
      setLogoLoadError(false);
    }
  }, [workspace.data]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  // Debounced real-time slug availability check
  useEffect(() => {
    const raw = (config.publicSlug || '').trim();
    if (!raw) {
      setSlugStatus(null);
      setSlugChecking(false);
      return;
    }
    const candidate = normalizeSlugPreview(raw);
    const currentSlug = workspace.data?.publicSlug || '';
    if (!candidate || candidate === currentSlug) {
      setSlugStatus({ available: true, suggestions: [] });
      setSlugChecking(false);
      return;
    }

    setSlugChecking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{
          available: boolean;
          error?: string;
          reason?: string;
          suggestions?: string[];
        }>(`/api/bgos/slug/check?slug=${encodeURIComponent(candidate)}&businessName=${encodeURIComponent(config.businessName || '')}`);
        setSlugStatus({
          available: Boolean(res?.available),
          error: res?.error,
          reason: res?.reason,
          suggestions: Array.isArray(res?.suggestions) ? res.suggestions : [],
        });
      } catch (err: any) {
        setSlugStatus({
          available: false,
          error: err?.message || 'Failed to check handle availability',
          suggestions: [],
        });
      } finally {
        setSlugChecking(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [config.publicSlug, workspace.data?.publicSlug, config.businessName]);

  useEffect(() => {
    const tpl = (workspace.data as any)?.websiteTemplate;
    if (typeof tpl === 'string' && tpl) setWebsiteTemplate(tpl);
  }, [(workspace.data as any)?.websiteTemplate]);

  const setField = <K extends keyof PageConfig>(key: K, value: PageConfig[K]) => {
    setDirty(true);
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const visibility: BgosPageVisibility = useMemo(
    () => ({
      ...DEFAULT_VISIBILITY,
      ...(config.pageVisibility || {}),
    }),
    [config.pageVisibility],
  );

  const setVisibilityFlag = (key: keyof BgosPageVisibility, value: boolean) => {
    setDirty(true);
    setConfig((prev) => ({
      ...prev,
      pageVisibility: {
        ...DEFAULT_VISIBILITY,
        ...(prev.pageVisibility || {}),
        [key]: value,
      },
    }));
  };

  const resetUnsavedEdits = () => {
    if (!workspace.data) return;
    setConfig({
      businessName: workspace.data.name,
      onlineBookingEnabled: true,
      accentColor: '#009F50',
      theme: 'classic',
      wallpaper: 'default',
      buttonStyle: 'rounded',
      customLinks: [],
      mediaEmbeds: [],
      paymentConfig: { enabled: false, label: 'Pay Now / UPI' },
      publicSlug: workspace.data.publicSlug || '',
      ...workspace.data.bookingPageConfig,
      pageVisibility: {
        ...DEFAULT_VISIBILITY,
        ...(workspace.data.bookingPageConfig?.pageVisibility || {}),
      },
    });
    setSocialProfiles(workspace.data.socialProfiles || {});
    setCoverLoadError(false);
    setLogoLoadError(false);
    setDirty(false);
    setError(null);
  };

  const resolvedAccent = /^#[0-9a-f]{6}$/i.test((config.accentColor || '').trim())
    ? config.accentColor!.trim()
    : '#009F50';

  const slugCandidate =
    normalizeSlugPreview(config.publicSlug) ||
    workspace.data?.publicSlug ||
    normalizeSlugPreview(workspace.data?.links?.profile?.replace(/^\/b\//, '') || '') ||
    'your-business';

  const fullPublicUrl = `https://${slugCandidate}.bgos.site`;
  const currencySymbol = workspace.data?.billing?.currency === 'USD' ? '$' : '₹';

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3500);
  };

  const leave = () => {
    if (!dirty) return router.back();
    Alert.alert('Discard changes?', 'You have unsaved Business Page edits.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  };

  const pickAndUploadImage = async (kind: 'cover' | 'logo') => {
    setError(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Permission Needed',
            'Allow access to your media library so BGOS can upload your photo.',
          );
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: kind === 'cover' ? [16, 9] : [1, 1],
        quality: 0.9,
      });
      if (result.canceled || !result.assets[0]?.uri) return;
      const asset = result.assets[0];
      const normalized = normalizePendingUpload({
        uri: asset.uri,
        name: asset.fileName || `${kind}_${Date.now().toString(36).slice(-6)}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        file: (asset as any).file,
        fileSize: asset.fileSize,
        mediaType: 'image',
      });

      setUploadingMedia(kind);
      const uploadedUrl = await uploadFileToStorage(normalized, {
        folder: kind === 'cover' ? 'business-covers' : 'brand-logos',
        visibility: 'public',
      });
      if (kind === 'cover') {
        setCoverLoadError(false);
        setField('coverImage', uploadedUrl);
      } else {
        setLogoLoadError(false);
        setField('logoUrl', uploadedUrl);
      }
      showToast(kind === 'cover' ? 'Cover image uploaded — tap Save Changes' : 'Logo uploaded — tap Save Changes');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to upload image to cloud storage');
    } finally {
      setUploadingMedia(null);
    }
  };

  const savePageConfig = async () => {
    if (uploadingMedia) {
      Alert.alert('Upload in progress', 'Please wait for your image upload to finish.');
      return;
    }
    if (slugStatus && !slugStatus.available) {
      Alert.alert(
        'Handle Unavailable',
        slugStatus.reason || slugStatus.error || 'This short URL is already taken. Please choose an available handle.'
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/bgos/workspace', {
        method: 'PATCH',
        body: {
          socialProfiles,
          bookingPageConfig: {
            ...config,
            publicSlug: normalizeSlugPreview(config.publicSlug) || undefined,
            accentColor: resolvedAccent,
            pageVisibility: visibility,
          },
        },
      });
      setDirty(false);
      invalidateResourceScope();
      await workspace.refresh();
      showToast('Website settings saved live');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleClearDummyServices = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ removedDummyCount?: number }>('/api/bgos/workspace', {
        method: 'PATCH',
        body: { clearSeededDummyServices: true },
      });
      await Promise.all([workspace.refresh(), services.refresh()]);
      showToast(`Removed ${res.removedDummyCount || 0} template service(s)`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleImportGbpServices = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ importedGbpCount?: number }>('/api/bgos/workspace', {
        method: 'PATCH',
        body: { importGbpServices: true },
      });
      await Promise.all([workspace.refresh(), services.refresh()]);
      showToast(
        res.importedGbpCount
          ? `Imported ${res.importedGbpCount} Google service(s)`
          : 'All Google Business services are already synced',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (svc?: ServiceItem) => {
    setModalError(null);
    setEditingId(svc?.id || null);
    setForm(
      svc
        ? {
            name: svc.name,
            price: String(svc.basePrice ?? svc.price ?? 0),
            duration: String(svc.duration ?? 60),
            description: svc.longDescription || svc.description || '',
            isActive: svc.isActive !== false,
            syncToGoogle: true,
          }
        : EMPTY_SERVICE,
    );
    setEditor(true);
  };

  const saveService = async () => {
    const price = Number(form.price || 0);
    const duration = Number(form.duration || 60);
    if (!form.name.trim() || Number.isNaN(price) || price < 0 || !Number.isInteger(duration) || duration < 5) {
      setModalError('Enter a service name, valid price (>= 0), and whole-minute duration (>= 5).');
      return;
    }
    setBusy(true);
    setModalError(null);
    try {
      const cleanDesc = form.description.trim();
      const res = await apiRequest<{
        googleSync?: { attempted?: boolean; synced?: boolean; warnings?: string[] };
      }>(editingId ? `/api/services/${editingId}` : '/api/services', {
        method: editingId ? 'PUT' : 'POST',
        body: {
          name: form.name.trim(),
          basePrice: price,
          duration,
          description: cleanDesc ? cleanDesc.slice(0, 500) : null,
          longDescription: cleanDesc ? cleanDesc.slice(0, 500) : null,
          isActive: form.isActive,
          isPublic: form.isActive,
          syncToGoogle: form.syncToGoogle,
        },
      });
      setEditor(false);
      invalidateResourceScope();
      await Promise.all([services.refresh(), workspace.refresh()]);
      const warnSuffix =
        !res.googleSync?.synced && res.googleSync?.warnings?.[0]
          ? ` (${res.googleSync.warnings[0]})`
          : '';
      showToast(
        res.googleSync?.synced
          ? editingId
            ? 'Service updated & synced to Google Business'
            : 'Service added & synced to Google Business'
          : `${editingId ? 'Service updated' : 'Service added'}${warnSuffix}`,
      );
    } catch (e) {
      setModalError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteService = (svc: ServiceItem) => {
    Alert.alert(
      'Remove service?',
      `Delete "${svc.name}" from your Business Page and sync the updated list to Google Business?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            setError(null);
            try {
              await apiRequest(`/api/services/${svc.id}?syncToGoogle=true`, { method: 'DELETE' });
              invalidateResourceScope();
              await Promise.all([services.refresh(), workspace.refresh()]);
              showToast('Service removed & catalog synced');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  const saveBookingAutoConfirm = async (value: boolean) => {
    setSavingAutoConfirm(true);
    setError(null);
    try {
      await apiRequest('/api/bookings/settings', {
        method: 'PATCH',
        body: { autoConfirm: value },
      });
      await bookingSettings.refresh();
      showToast('Auto-confirm setting updated');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingAutoConfirm(false);
    }
  };

  const enableGoogleAiMode = async () => {
    setEnablingAiMode(true);
    setError(null);
    try {
      const res = await apiRequest<{
        success?: boolean;
        syncedToGoogle?: boolean;
        message?: string;
        googleWarnings?: string[];
      }>('/api/gbp/growth-actions', {
        method: 'POST',
        body: { action: 'enable_ai_mode_booking' },
      });
      await Promise.all([gbpPlace.refresh(), workspace.refresh()]);
      const warn = res?.googleWarnings?.length ? `\n\n${res.googleWarnings.join(' ')}` : '';
      showToast(
        res?.syncedToGoogle
          ? 'Google AI Mode booking link synced to Google'
          : 'Google AI Mode booking link enabled',
      );
      if (warn) {
        Alert.alert('Google Business Profile Notice', `${res?.message || 'Booking link saved.'}${warn}`);
      }
    } catch (e) {
      setError((e as Error).message || 'Could not enable Google AI Mode booking');
    } finally {
      setEnablingAiMode(false);
    }
  };

  const openLivePage = () => {
    void Linking.openURL(fullPublicUrl);
  };

  const generateIdentityField = async (field: 'tagline' | 'headline' | 'description') => {
    if (aiIdentityField) return;
    setAiIdentityField(field);
    setError(null);
    try {
      const res = await apiRequest<{ tagline?: string; headline?: string; description?: string }>(
        '/api/bgos/business-identity/ai',
        {
          method: 'POST',
          body: {
            field,
            businessName: config.businessName || workspace.data?.name || '',
            description: config.seoDescription || '',
            currentTagline: config.tagline || '',
            currentHeadline: config.headline || '',
            currentDescription: config.seoDescription || '',
          },
        },
      );
      const generated =
        field === 'tagline'
          ? res?.tagline
          : field === 'headline'
            ? res?.headline
            : res?.description;
      if (generated && generated.trim()) {
        setField(field === 'description' ? 'seoDescription' : field, generated.trim());
        showToast(
          field === 'tagline'
            ? 'AI generated a fresh tagline'
            : field === 'headline'
              ? 'AI generated a fresh headline'
              : 'AI wrote your About description',
        );
      }
    } catch (e) {
      setError((e as Error).message || 'Could not auto-fill with AI');
    } finally {
      setAiIdentityField(null);
    }
  };

  const shareOnWhatsApp = () => {
    const title = config.businessName || workspace.data?.name || 'Our Business';
    const text = encodeURIComponent(
      `${title} — View services, hours, directions & chat with us: ${fullPublicUrl}`,
    );
    void Linking.openURL(`https://wa.me/?text=${text}`);
  };

  const gbpServices = workspace.data?.gbpServices || [];
  const hasDummyServices = Boolean(
    workspace.data?.hasSeededDummyServices || services.data?.hasSeededDummyServices,
  );
  const showStickySave = dirty && tab !== 'services' && tab !== 'analytics';

  return (
    <Screen
      title="My Website"
      subtitle="Design, public link, synced services & website controls"
      showBack
      onBack={leave}
      refreshing={workspace.loading}
      onRefresh={async () => {
        await Promise.all([
          workspace.refresh(),
          tab === 'services' ? services.refresh() : Promise.resolve(),
        ]);
      }}
      rightAction={
        <Pressable
          onPress={openLivePage}
          style={({ pressed }) => [styles.previewPill, pressed && { opacity: 0.85 }]}
        >
          <MaterialIcons name="open-in-new" size={14} color={colors.brand} />
          <Text style={styles.previewPillText}>Live Page</Text>
        </Pressable>
      }
      floatingAction={
        showStickySave ? (
          <View style={styles.stickySaveBar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.stickySaveTitle}>Unsaved changes</Text>
              <Text style={styles.stickySaveSub}>Tap Save to update your live page &amp; chatbot</Text>
            </View>
            <Pressable
              onPress={resetUnsavedEdits}
              disabled={busy}
              style={({ pressed }) => [styles.discardBtn, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.discardBtnText}>Reset</Text>
            </Pressable>
            <Pressable
              onPress={() => void savePageConfig()}
              disabled={busy || uploadingMedia !== null}
              style={({ pressed }) => [
                styles.savePillBtn,
                { backgroundColor: resolvedAccent },
                (busy || uploadingMedia !== null) && { opacity: 0.6 },
                pressed && { opacity: 0.85 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <MaterialIcons name="check" size={16} color="#FFFFFF" />
              )}
              <Text style={styles.savePillBtnText}>{busy ? 'Saving...' : 'Save'}</Text>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      {workspace.loading && !workspace.data ? (
        <Loading />
      ) : (
        <>
          {/* Live Hero Preview Card */}
          <Card style={{ padding: 0, overflow: 'hidden', borderRadius: 18 }}>
            <View style={[styles.coverPreview, { backgroundColor: resolvedAccent }]}>
              {config.coverImage && !coverLoadError ? (
                <Image
                  source={{ uri: config.coverImage }}
                  style={styles.coverImage}
                  resizeMode="cover"
                  onError={() => setCoverLoadError(true)}
                />
              ) : (
                <View style={[styles.gradientBackdrop, { backgroundColor: resolvedAccent }]}>
                  <View style={styles.gradientOrbTop} />
                  <View style={styles.gradientOrbBottom} />
                  <View style={styles.gradientLabelPill}>
                    <MaterialIcons name="auto-awesome" size={13} color="#FFFFFF" />
                    <Text style={styles.gradientLabelText}>Brand Gradient Active</Text>
                  </View>
                </View>
              )}
              <View style={styles.statusOverlay}>
                <Badge
                  label={visibility.published ? 'Published' : 'Paused'}
                  accent={visibility.published}
                />
              </View>
            </View>

            <View style={styles.previewBody}>
              <View style={styles.previewLogoBox}>
                {config.logoUrl && !logoLoadError ? (
                  <Image
                    source={{ uri: config.logoUrl }}
                    style={styles.previewLogoImg}
                    resizeMode="contain"
                    onError={() => setLogoLoadError(true)}
                  />
                ) : (
                  <View style={[styles.previewLogoFallback, { backgroundColor: resolvedAccent }]}>
                    <Text style={styles.previewLogoInitials}>
                      {formatPreviewInitials(config.businessName || workspace.data?.name)}
                    </Text>
                  </View>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.previewTitle} numberOfLines={1}>
                  {config.businessName || workspace.data?.name || 'Your Business'}
                </Text>
                <Text style={styles.previewUrl} numberOfLines={1}>
                  {fullPublicUrl.replace(/^https?:\/\//, '')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share public link"
                onPress={() => void Share.share({ message: fullPublicUrl, url: fullPublicUrl })}
                style={({ pressed }) => [styles.iconCircleBtn, pressed && { opacity: 0.75 }]}
              >
                <MaterialIcons name="share" size={17} color={colors.ink} />
              </Pressable>
            </View>
          </Card>

          {/* Segmented Horizontal Tab Bar */}
          <View style={styles.segmentedBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, flexGrow: 1 }}>
              {(
                [
                  ['design', 'Design'],
                  ['links', 'Links & UPI'],
                  ['info', 'Details'],
                  ['services', 'Services'],
                  ['analytics', 'Stats'],
                  ['controls', 'Controls'],
                ] as [StudioTab, string][]
              ).map(([key, label]) => {
                const active = tab === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setError(null);
                      setTab(key);
                    }}
                    style={[styles.segmentedBtn, { paddingHorizontal: 12 }, active && styles.segmentedBtnActive]}
                  >
                    <Text style={[styles.segmentedText, active && { color: resolvedAccent, fontWeight: '800' }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <ErrorNotice message={error || workspace.error} retry={workspace.refresh} />
          {notice ? (
            <View style={styles.noticeBanner}>
              <MaterialIcons name="check-circle" size={16} color={colors.success} />
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}

          {/* TAB 1: DESIGN & MEDIA */}
          {tab === 'design' ? (
            <>
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={ui.heading}>Page Layout Mode</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {savingTemplate ? <ActivityIndicator size="small" color={resolvedAccent} /> : null}
                    <Pressable
                      onPress={openLivePage}
                      style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: '#F1F5F9' }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.brand }}>Preview ↗</Text>
                    </Pressable>
                  </View>
                </View>
                <Text style={{ fontSize: 12, color: colors.muted, marginBottom: 6 }}>
                  Choose either a Linktree-style Bio Card or a Full Business Website for https://{slugCandidate}.bgos.site
                </Text>

                {/* Unified 2-Mode Switcher */}
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {[
                    {
                      id: 'bio' as const,
                      title: 'Bio Card / Linktree',
                      sub: 'Links, Theme & Button Shape',
                      isActive: !['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery'].includes((websiteTemplate || '').toLowerCase()),
                      targetTpl: 'original',
                    },
                    {
                      id: 'website' as const,
                      title: 'Full Website',
                      sub: 'Multi-section Template',
                      isActive: ['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery'].includes((websiteTemplate || '').toLowerCase()),
                      targetTpl: 'clean',
                    },
                  ].map((modeOpt) => (
                    <Pressable
                      key={modeOpt.id}
                      onPress={async () => {
                        if (modeOpt.isActive) return;
                        setWebsiteTemplate(modeOpt.targetTpl);
                        if (modeOpt.id === 'bio' && (!config.theme || config.theme === 'classic')) {
                          setField('theme', 'bio_card');
                        }
                        setSavingTemplate(true);
                        try {
                          await apiRequest('/api/gbp/website/generate', {
                            method: 'POST',
                            body: {
                              template: modeOpt.targetTpl,
                              accentColor: resolvedAccent,
                              syncToGoogle: false,
                            },
                          });
                          showToast(`Switched to ${modeOpt.title}`);
                        } catch {
                          Alert.alert('Update Failed', 'Please try again.');
                        } finally {
                          setSavingTemplate(false);
                        }
                      }}
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        borderWidth: 1.5,
                        borderColor: modeOpt.isActive ? resolvedAccent : '#E2E8F0',
                        backgroundColor: modeOpt.isActive ? `${resolvedAccent}12` : '#F8FAFC',
                        padding: 10,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: modeOpt.isActive ? resolvedAccent : colors.ink }}>
                        {modeOpt.title}
                      </Text>
                      <Text style={{ fontSize: 10.5, color: colors.muted, marginTop: 2 }}>
                        {modeOpt.sub}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery'].includes((websiteTemplate || '').toLowerCase()) ? (
                  <>
                    <Text style={ui.label}>Website Template</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {[
                        { id: 'clean', label: 'Clean', bg: '#FFFFFF', dot: '#2563EB' },
                        { id: 'elegant', label: 'Elegant', bg: '#FAF8F5', dot: '#1C1917' },
                        { id: 'bold', label: 'Bold', bg: '#141414', dot: '#FACC15' },
                        { id: 'warm', label: 'Warm', bg: '#FFFBF4', dot: '#D97706' },
                        { id: 'direct', label: 'Direct', bg: '#F8FAFC', dot: '#009F50' },
                        { id: 'gallery', label: 'Gallery', bg: '#0B0D10', dot: '#38BDF8' },
                      ].map((tpl) => {
                        const active = websiteTemplate === tpl.id;
                        return (
                          <Pressable
                            key={tpl.id}
                            onPress={async () => {
                              setWebsiteTemplate(tpl.id);
                              setSavingTemplate(true);
                              try {
                                await apiRequest('/api/gbp/website/generate', {
                                  method: 'POST',
                                  body: {
                                    template: tpl.id,
                                    accentColor: resolvedAccent,
                                    syncToGoogle: false,
                                  },
                                });
                                showToast(`Website template updated to ${tpl.label}`);
                              } catch {
                                Alert.alert('Template Update Failed', 'Please try again.');
                              } finally {
                                setSavingTemplate(false);
                              }
                            }}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              borderRadius: 12,
                              borderWidth: 1.5,
                              borderColor: active ? resolvedAccent : '#E2E8F0',
                              backgroundColor: active ? `${resolvedAccent}15` : '#FFFFFF',
                              paddingHorizontal: 11,
                              paddingVertical: 8,
                            }}
                          >
                            <View
                              style={{
                                width: 14,
                                height: 14,
                                borderRadius: 7,
                                backgroundColor: tpl.bg,
                                borderWidth: 2,
                                borderColor: tpl.dot,
                              }}
                            />
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? resolvedAccent : colors.ink }}>
                              {tpl.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </>
                ) : (
                  <Text style={{ fontSize: 11.5, color: '#059669', fontWeight: '600' }}>
                    ✓ Bio Card / Linktree mode active — customize your Page Theme, Wallpaper &amp; Button Shape below.
                  </Text>
                )}
              </Card>

              <Card>
                <View style={styles.cardHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={ui.heading}>Cover Banner</Text>
                    <Text style={styles.mutedText}>
                      Displays your banner at the top. If removed, visitors see your accent gradient.
                    </Text>
                  </View>
                  {config.coverImage && !coverLoadError ? (
                    <Badge label="Custom Photo" accent />
                  ) : (
                    <Badge label="Gradient" />
                  )}
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Action
                      label={uploadingMedia === 'cover' ? 'Uploading...' : config.coverImage ? 'Change Cover' : 'Upload Cover'}
                      icon="add-photo-alternate"
                      disabled={uploadingMedia !== null}
                      onPress={() => void pickAndUploadImage('cover')}
                    />
                  </View>
                  {config.coverImage ? (
                    <Action
                      label="Use Gradient"
                      danger
                      compact
                      onPress={() => setField('coverImage', null)}
                    />
                  ) : null}
                </View>
              </Card>

              <Card>
                <View style={styles.cardHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={ui.heading}>Business Logo</Text>
                    <Text style={styles.mutedText}>
                      Square PNG or JPG. Synced to your Business Page header, Home card, and AI chat.
                    </Text>
                  </View>
                  {config.logoUrl && !logoLoadError ? (
                    <Badge label="Uploaded" accent />
                  ) : (
                    <Badge label="Initials" />
                  )}
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Action
                      label={uploadingMedia === 'logo' ? 'Uploading...' : config.logoUrl ? 'Replace Logo' : 'Upload Logo'}
                      icon="image"
                      secondary
                      disabled={uploadingMedia !== null}
                      onPress={() => void pickAndUploadImage('logo')}
                    />
                  </View>
                  {config.logoUrl ? (
                    <Action
                      label="Remove"
                      danger
                      compact
                      onPress={() => setField('logoUrl', null)}
                    />
                  ) : null}
                </View>
              </Card>

              <Card>
                <Text style={ui.heading}>Brand Accent Color</Text>
                <View style={styles.swatchRow}>
                  {ACCENT_PRESETS.map((hex) => {
                    const selected = resolvedAccent.toLowerCase() === hex.toLowerCase();
                    return (
                      <Pressable
                        key={hex}
                        onPress={() => setField('accentColor', hex)}
                        style={[
                          styles.swatch,
                          { backgroundColor: hex },
                          selected && styles.swatchSelected,
                        ]}
                      >
                        {selected ? <MaterialIcons name="check" size={16} color="#FFFFFF" /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                <Field
                  label="Custom Hex Color"
                  value={config.accentColor || ''}
                  onChangeText={(v) => setField('accentColor', v)}
                  placeholder="#009F50"
                  autoCapitalize="none"
                />
              </Card>

              {!['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery'].includes((websiteTemplate || '').toLowerCase()) ? (
              <Card>
                <Text style={ui.heading}>Page Theme &amp; Button Shape</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {THEME_PRESETS.map((t) => {
                    const active = (config.theme || 'classic') === t.id;
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => setField('theme', t.id)}
                        style={{
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: active ? resolvedAccent : '#E2E8F0',
                          backgroundColor: active ? `${resolvedAccent}15` : '#FFFFFF',
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? resolvedAccent : colors.ink }}>
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[ui.label, { marginTop: 8 }]}>Backdrop Wallpaper</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {WALLPAPER_PRESETS.map((w) => {
                    const active = (config.wallpaper || 'default') === w.id;
                    return (
                      <Pressable
                        key={w.id}
                        onPress={() => setField('wallpaper', w.id)}
                        style={{
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: active ? resolvedAccent : '#E2E8F0',
                          backgroundColor: active ? `${resolvedAccent}15` : '#FFFFFF',
                          paddingHorizontal: 12,
                          paddingVertical: 7,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? resolvedAccent : colors.muted }}>
                          {w.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[ui.label, { marginTop: 8 }]}>Button Style</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {BUTTON_PRESETS.map((b) => {
                    const active = (config.buttonStyle || 'rounded') === b.id;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setField('buttonStyle', b.id)}
                        style={{
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? resolvedAccent : '#E2E8F0',
                          backgroundColor: active ? resolvedAccent : '#FFFFFF',
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : colors.muted }}>
                          {b.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Card>
              ) : null}
            </>
          ) : null}

          {/* TAB: CUSTOM LINKS, REELS & UPI PAY */}
          {tab === 'links' ? (
            <MobileLinksAndUpiTab
              customLinks={Array.isArray(config.customLinks) ? config.customLinks : []}
              mediaEmbeds={Array.isArray(config.mediaEmbeds) ? config.mediaEmbeds : []}
              paymentConfig={config.paymentConfig || { enabled: false, label: 'Pay Now / UPI' }}
              accent={resolvedAccent}
              publicSlug={normalizeSlugPreview(config.publicSlug) || workspace.data?.publicSlug}
              whatsappNumber={config.whatsapp || config.phone}
              onChangeLinks={(next) => setField('customLinks', next)}
              onChangeEmbeds={(next) => setField('mediaEmbeds', next)}
              onChangePayment={(next) => setField('paymentConfig', next)}
            />
          ) : null}

          {/* TAB 2: DETAILS, CONTACT & URL */}
          {tab === 'info' ? (
            <>
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={ui.heading}>Public Short URL</Text>
                  <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: '#E0F2FE' }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1' }}>bgos.site</Text>
                  </View>
                </View>

                {/* Live Clean Short URL preview banner */}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: '#F8FAFC',
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                    marginVertical: 6,
                  }}
                >
                  <MaterialIcons name="link" size={18} color="#009F50" style={{ marginRight: 8 }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }} numberOfLines={1}>
                      https://{slugCandidate}.bgos.site
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '500', color: '#64748B' }} numberOfLines={1}>
                      Official public link shared across Home &amp; Business Page
                    </Text>
                  </View>
                </View>

                <Field
                  label="URL Handle (Slug)"
                  value={config.publicSlug || ''}
                  onChangeText={(v) => {
                    setField('publicSlug', v);
                    setDirty(true);
                  }}
                  placeholder="e.g. kanvi"
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                {/* Live Availability Feedback */}
                {slugChecking ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -4, marginBottom: 8 }}>
                    <ActivityIndicator size="small" color="#009F50" />
                    <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '500' }}>
                      Checking availability...
                    </Text>
                  </View>
                ) : slugStatus ? (
                  <View style={{ marginTop: -4, marginBottom: 10 }}>
                    {slugStatus.available ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#DCFCE7' }}>
                        <MaterialIcons name="check-circle" size={16} color="#15803D" />
                        <Text style={{ fontSize: 12, fontWeight: '600', color: '#15803D' }}>
                          Available: {slugCandidate}.bgos.site
                        </Text>
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#FEE2E2' }}>
                          <MaterialIcons name="error-outline" size={16} color="#B91C1C" />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: '#B91C1C', flex: 1 }}>
                            {slugStatus.reason || slugStatus.error || 'This URL is already taken.'}
                          </Text>
                        </View>

                        {slugStatus.suggestions.length > 0 ? (
                          <View style={{ gap: 6 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475569' }}>
                              Recommended available handles:
                            </Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                              {slugStatus.suggestions.map((sug) => (
                                <Pressable
                                  key={sug}
                                  onPress={() => {
                                    setField('publicSlug', sug);
                                    setDirty(true);
                                  }}
                                  style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 5,
                                    borderRadius: 14,
                                    backgroundColor: '#EFF6FF',
                                    borderWidth: 1,
                                    borderColor: '#BFDBFE',
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#1D4ED8' }}>
                                    + {sug}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        ) : null}
                      </View>
                    )}
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                  <View style={{ flex: 1 }}>
                    <Action label="Open Page" icon="open-in-new" secondary compact onPress={openLivePage} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Action
                      label="Share Link"
                      icon="share"
                      secondary
                      compact
                      onPress={() => void Share.share({ message: fullPublicUrl, url: fullPublicUrl })}
                    />
                  </View>
                </View>
              </Card>

              <Card>
                <Text style={ui.heading}>Business Identity &amp; Contact</Text>
                <Field
                  label="Business Name"
                  value={config.businessName || ''}
                  onChangeText={(v) => setField('businessName', v)}
                  placeholder="Your Business Name"
                />
                <View style={{ gap: 6, marginBottom: 12 }}>
                  <Text style={ui.label}>Tagline</Text>
                  <View
                    style={[
                      ui.input,
                      { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 6 },
                    ]}
                  >
                    <TextInput
                      style={{ flex: 1, fontSize: 15, color: colors.ink, paddingVertical: 11 }}
                      value={config.tagline || ''}
                      onChangeText={(v) => setField('tagline', v)}
                      placeholder="Fast, reliable service in your city"
                      placeholderTextColor={colors.muted}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Auto-fill tagline with AI"
                      onPress={() => void generateIdentityField('tagline')}
                      disabled={aiIdentityField !== null}
                      hitSlop={8}
                      style={({ pressed }) => ({
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        backgroundColor: '#ECFDF5',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: aiIdentityField === 'tagline' ? 0.6 : pressed ? 0.75 : 1,
                      })}
                    >
                      {aiIdentityField === 'tagline' ? (
                        <ActivityIndicator size="small" color="#059669" />
                      ) : (
                        <MaterialIcons name="auto-awesome" size={17} color="#059669" />
                      )}
                    </Pressable>
                  </View>
                </View>

                <View style={{ gap: 6, marginBottom: 12 }}>
                  <Text style={ui.label}>Headline</Text>
                  <View
                    style={[
                      ui.input,
                      { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 6 },
                    ]}
                  >
                    <TextInput
                      style={{ flex: 1, fontSize: 15, color: colors.ink, paddingVertical: 11 }}
                      value={config.headline || ''}
                      onChangeText={(v) => setField('headline', v)}
                      placeholder="Book an appointment or chat with our team"
                      placeholderTextColor={colors.muted}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Auto-fill headline with AI"
                      onPress={() => void generateIdentityField('headline')}
                      disabled={aiIdentityField !== null}
                      hitSlop={8}
                      style={({ pressed }) => ({
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        backgroundColor: '#ECFDF5',
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: aiIdentityField === 'headline' ? 0.6 : pressed ? 0.75 : 1,
                      })}
                    >
                      {aiIdentityField === 'headline' ? (
                        <ActivityIndicator size="small" color="#059669" />
                      ) : (
                        <MaterialIcons name="auto-awesome" size={17} color="#059669" />
                      )}
                    </Pressable>
                  </View>
                </View>
                <View style={{ gap: 6, marginBottom: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={ui.label}>About / Description</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Auto-fill About description with AI"
                      onPress={() => void generateIdentityField('description')}
                      disabled={aiIdentityField !== null}
                      hitSlop={8}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 8,
                        backgroundColor: '#ECFDF5',
                        opacity: aiIdentityField === 'description' ? 0.6 : pressed ? 0.75 : 1,
                      })}
                    >
                      {aiIdentityField === 'description' ? (
                        <ActivityIndicator size="small" color="#059669" />
                      ) : (
                        <MaterialIcons name="auto-awesome" size={14} color="#059669" />
                      )}
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#047857' }}>
                        {aiIdentityField === 'description' ? 'Writing…' : 'AI Write'}
                      </Text>
                    </Pressable>
                  </View>
                  <TextInput
                    style={[ui.input, { minHeight: 96, textAlignVertical: 'top', fontSize: 15, color: colors.ink }]}
                    value={config.seoDescription || ''}
                    onChangeText={(v) => setField('seoDescription', v)}
                    placeholder="Describe what your business specializes in..."
                    placeholderTextColor={colors.muted}
                    multiline
                  />
                </View>
                <Field
                  label="Phone Number"
                  value={config.phone || ''}
                  onChangeText={(v) => setField('phone', v)}
                  keyboardType="phone-pad"
                />
                <WhatsAppNumberField
                  label="WhatsApp Number"
                  value={config.whatsapp || ''}
                  onChange={(v) => setField('whatsapp', v)}
                  defaultCountryCode={workspace.data?.locale?.country}
                  helperText="Country code is included automatically for your WhatsApp button."
                />
                <Field
                  label="Email Address"
                  value={config.email || ''}
                  onChangeText={(v) => setField('email', v)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <Field
                  label="Website"
                  value={config.website || ''}
                  onChangeText={(v) => setField('website', v)}
                  keyboardType="url"
                  autoCapitalize="none"
                  placeholder="https://example.com"
                />
                <Field
                  label="Street Address"
                  value={config.address || ''}
                  onChangeText={(v) => setField('address', v)}
                  multiline
                />
              </Card>

              <Card>
                <Text style={ui.heading}>Social Media Profiles</Text>
                <Field
                  label="Instagram URL"
                  value={socialProfiles.instagram || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, instagram: v }));
                  }}
                  placeholder="https://instagram.com/..."
                  autoCapitalize="none"
                />
                <Field
                  label="YouTube URL"
                  value={socialProfiles.youtube || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, youtube: v }));
                  }}
                  placeholder="https://youtube.com/@..."
                  autoCapitalize="none"
                />
                <Field
                  label="Facebook URL"
                  value={socialProfiles.facebook || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, facebook: v }));
                  }}
                  placeholder="https://facebook.com/..."
                  autoCapitalize="none"
                />
                <Field
                  label="Threads URL"
                  value={socialProfiles.threads || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, threads: v }));
                  }}
                  placeholder="https://threads.net/@..."
                  autoCapitalize="none"
                />
                <Field
                  label="Spotify / Podcast URL"
                  value={socialProfiles.spotify || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, spotify: v }));
                  }}
                  placeholder="https://open.spotify.com/..."
                  autoCapitalize="none"
                />
                <Field
                  label="Pinterest URL"
                  value={socialProfiles.pinterest || ''}
                  onChangeText={(v) => {
                    setDirty(true);
                    setSocialProfiles((prev) => ({ ...prev, pinterest: v }));
                  }}
                  placeholder="https://pinterest.com/..."
                  autoCapitalize="none"
                />
              </Card>
            </>
          ) : null}

          {/* TAB 3: SERVICES CATALOG */}
          {tab === 'services' ? (
            <>
              {hasDummyServices ? (
                <Card style={{ borderColor: colors.noteBorder, backgroundColor: colors.note }}>
                  <Text style={[ui.heading, { color: colors.noteText }]}>
                    Template Placeholder Services Detected
                  </Text>
                  <Text style={styles.mutedText}>
                    Auto-seeded template services exist in your database. Tap below to permanently remove them from your workspace.
                  </Text>
                  <Action
                    label={busy ? 'Removing...' : 'Remove Dummy Services'}
                    icon="delete-sweep"
                    danger
                    disabled={busy}
                    onPress={() => void handleClearDummyServices()}
                  />
                </Card>
              ) : null}

              {gbpServices.length > 0 ? (
                <Card>
                  <View style={styles.cardHeaderRow}>
                    <Text style={ui.heading}>Google Business Services</Text>
                    <Badge label={`${gbpServices.length} synced`} accent />
                  </View>
                  <Text style={styles.mutedText} numberOfLines={2}>
                    {gbpServices.join(' • ')}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Action
                        label={busy ? 'Importing...' : 'Import From Google'}
                        icon="cloud-download"
                        secondary
                        compact
                        disabled={busy}
                        onPress={() => void handleImportGbpServices()}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Action
                        label="SEO Optimizer"
                        icon="auto-awesome"
                        secondary
                        compact
                        onPress={() => router.push('/services-management')}
                      />
                    </View>
                  </View>
                </Card>
              ) : null}

              <View style={styles.toolbarRow}>
                <View style={{ flex: 1 }}>
                  <Field label="Search services" value={query} onChangeText={setQuery} placeholder="Filter catalog..." />
                </View>
                <View style={{ paddingTop: 22 }}>
                  <Action label="Add" icon="add" compact onPress={() => openEditor()} />
                </View>
              </View>

              <ErrorNotice message={services.error} retry={services.refresh} />
              {services.loading ? <Loading /> : null}

              {(services.data?.services || []).map((svc) => (
                <Card key={svc.id}>
                  <View style={styles.cardHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={ui.heading}>{svc.name}</Text>
                      <Text style={styles.mutedText}>
                        {svc.duration || 60} min ·{' '}
                        {svc.basePrice && svc.basePrice > 0
                          ? `${currencySymbol}${svc.basePrice.toLocaleString()}`
                          : 'Request Quote'}
                      </Text>
                    </View>
                    <Badge label={svc.isActive === false ? 'Hidden' : 'Active'} accent={svc.isActive !== false} />
                  </View>
                  {!!(svc.longDescription || svc.description) && (
                    <Text numberOfLines={2} style={styles.mutedText}>
                      {svc.longDescription || svc.description}
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Action label="Edit" icon="edit" secondary compact onPress={() => openEditor(svc)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Action label="Delete" icon="delete-outline" danger compact onPress={() => deleteService(svc)} />
                    </View>
                  </View>
                </Card>
              ))}

              {!services.loading && (services.data?.services || []).length === 0 ? (
                <Card>
                  <Text style={styles.mutedText}>
                    No custom bookable services yet. Tap &ldquo;Add&rdquo; or import from Google Business Profile above.
                  </Text>
                </Card>
              ) : null}

              {services.data?.pagination && services.data.pagination.totalPages > 1 ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Action label="Previous" secondary compact disabled={page <= 1} onPress={() => setPage((p) => p - 1)} />
                  <Text style={styles.mutedText}>
                    Page {page} of {services.data.pagination.totalPages}
                  </Text>
                  <Action
                    label="Next"
                    secondary
                    compact
                    disabled={page >= services.data.pagination.totalPages}
                    onPress={() => setPage((p) => p + 1)}
                  />
                </View>
              ) : null}
            </>
          ) : null}

          {/* TAB: PAGE ANALYTICS */}
          {tab === 'analytics' ? (
            <MobilePageAnalyticsTab accent={resolvedAccent} active={tab === 'analytics'} />
          ) : null}

          {/* TAB 4: VISIBILITY, BOOKING & SHARE CONTROLS */}
          {tab === 'controls' ? (
            <>
              <Card>
                <Text style={ui.heading}>Website Status &amp; Section Visibility</Text>
                {(
                  [
                    ['published', 'Publish Public Website', 'When off, visitors see a temporary paused notice'],
                    ['showCustomLinks', 'Custom Links Section', 'Displays your Linktree-style action links'],
                    ['showSocialLinks', 'Hero Social Icons', 'Shows Instagram, YouTube, Facebook & email pills'],
                    ['showPayments', 'Pay / UPI Button', 'Shows instant UPI QR & payment sheet'],
                    ['showMediaEmbeds', 'Videos & Reels Embeds', 'Displays embedded YouTube & Instagram videos'],
                    ['showAbout', 'About Us Section', 'Highlights your business story, specialties, and overview'],
                    ['showChatbot', 'AI Assistant & Owner Chat', 'Auto-trained floating chat widget on every page'],
                    ['showServices', 'Services Section', 'Displays your synced & bookable services menu'],
                    ['showProducts', 'Products & Storefront', 'Shows products catalog, pickup & delivery options'],
                    ['showPhotos', 'Google & Business Photos', 'Shows photo gallery below Services'],
                    ['showReviews', 'Google Reviews & Rating', 'Shows star rating, reviews & Write a Review link'],
                    ['showFaqs', 'FAQs Accordion', 'Displays owner-configured FAQs'],
                    ['showInquiryForm', 'Inquiry / Callback Form', 'Lets visitors send instant quote or callback requests'],
                    ['showVipSignup', '1-Tap VIP / Offer Alerts', 'Lets visitors subscribe via WhatsApp or email in 1 tap'],
                    ['showHours', 'Business Hours', 'Shows live Open/Closed status and weekly schedule'],
                  ] as [keyof BgosPageVisibility, string, string][]
                ).map(([key, title, desc]) => (
                  <View key={key} style={styles.toggleRow}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.toggleTitle}>{title}</Text>
                      <Text style={styles.toggleDesc}>{desc}</Text>
                    </View>
                    <Switch
                      value={visibility[key] !== false}
                      onValueChange={(v) => setVisibilityFlag(key, v)}
                      trackColor={{ true: resolvedAccent }}
                    />
                  </View>
                ))}
              </Card>

              <Card>
                <Text style={ui.heading}>Appointment Booking Controls</Text>
                <View style={styles.toggleRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.toggleTitle}>Accept Online Bookings</Text>
                    <Text style={styles.toggleDesc}>Show Book Appointment &amp; live time slots</Text>
                  </View>
                  <Switch
                    value={config.onlineBookingEnabled !== false}
                    onValueChange={(v) => setField('onlineBookingEnabled', v)}
                    trackColor={{ true: resolvedAccent }}
                  />
                </View>
                <View style={styles.toggleRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.toggleTitle}>Auto-Confirm Bookings (Instant Save)</Text>
                    <Text style={styles.toggleDesc}>Confirm new requests immediately without manual approval</Text>
                  </View>
                  {savingAutoConfirm ? (
                    <ActivityIndicator size="small" color={resolvedAccent} />
                  ) : (
                    <Switch
                      value={Boolean(bookingSettings.data?.autoConfirm)}
                      disabled={bookingSettings.loading || savingAutoConfirm}
                      onValueChange={(v) => void saveBookingAutoConfirm(v)}
                      trackColor={{ true: resolvedAccent }}
                    />
                  )}
                </View>
                <View style={[styles.toggleRow, { alignItems: 'flex-start', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' }]}>
                  <View style={{ flex: 1, paddingRight: 10, gap: 3 }}>
                    <Text style={styles.toggleTitle}>Google Business Booking Link</Text>
                    {gbpPlace.data?.place?.googleBookingUrl ? (
                      <Pressable onPress={() => Linking.openURL(gbpPlace.data!.place!.googleBookingUrl!).catch(() => {})}>
                        <Text selectable style={{ fontSize: 12, fontWeight: '600', color: '#2563EB' }}>
                          {gbpPlace.data.place.googleBookingUrl}
                        </Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.toggleDesc}>
                        {gbpPlace.loading
                          ? 'Checking live Google Business link...'
                          : gbpPlace.data?.place?.savedBookingUrl ||
                            gbpPlace.data?.tenantFallback?.bookingUrl ||
                            'Not set on Google Business Profile'}
                      </Text>
                    )}
                  </View>
                  <Action
                    label="Update"
                    icon="edit"
                    secondary
                    compact
                    onPress={() => setBookingLinkModalOpen(true)}
                  />
                </View>
              </Card>

              <Card>
                {(() => {
                  const aiReadiness =
                    gbpPlace.data?.place?.aiModeReadiness ||
                    gbpPlace.data?.tenantFallback?.aiModeReadiness;
                  const checks = [
                    { label: 'Google Business Profile connected', ok: Boolean(aiReadiness?.gbpConnected) },
                    { label: 'Business address matched & synced', ok: Boolean(aiReadiness?.addressMatched) },
                    { label: 'Online booking page active', ok: Boolean(aiReadiness?.bookingPageActive ?? (config.onlineBookingEnabled !== false)) },
                    { label: 'AI Mode booking link live on Google', ok: Boolean(aiReadiness?.bookingLinkSynced) },
                  ];
                  return (
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={ui.heading}>Google AI Mode Discovery</Text>
                          <Text style={styles.toggleDesc}>
                            Let customers finding you in Google AI Mode book directly with automatic attribution &amp; alerts.
                          </Text>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 999,
                            backgroundColor: aiReadiness?.ready ? '#DCFCE7' : '#ECFEFF',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '800',
                              color: aiReadiness?.ready ? '#15803D' : '#0E7490',
                            }}
                          >
                            {aiReadiness?.ready ? 'AI Mode Active' : 'Setup Ready'}
                          </Text>
                        </View>
                      </View>
                      <View style={{ gap: 6 }}>
                        {checks.map((item) => (
                          <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <MaterialIcons
                              name={item.ok ? 'check-circle' : 'radio-button-unchecked'}
                              size={16}
                              color={item.ok ? '#15803D' : '#94A3B8'}
                            />
                            <Text style={{ fontSize: 12.5, color: item.ok ? '#0F172A' : '#64748B', fontWeight: item.ok ? '600' : '400' }}>
                              {item.label}
                            </Text>
                          </View>
                        ))}
                      </View>
                      <Action
                        label={
                          enablingAiMode
                            ? 'Syncing to Google...'
                            : aiReadiness?.ready
                              ? 'Re-Sync Google AI Mode Link'
                              : 'Enable & Sync to Google AI Mode'
                        }
                        icon="auto-awesome"
                        disabled={enablingAiMode}
                        onPress={() => void enableGoogleAiMode()}
                      />
                    </View>
                  );
                })()}
              </Card>

              <Card>
                {(() => {
                  const hasCatalog =
                    (services.data?.services?.length ?? 0) > 0 ||
                    (workspace.data?.gbpServices?.length ?? 0) > 0;
                  const pagePublished = visibility.published !== false;
                  const faqsActive = visibility.showFaqs !== false;
                  const llmsUrl = `${fullPublicUrl}/llms.txt`;
                  const feedUrl = `${BGOS_PUBLIC_WEB_URL}/api/public/business/${encodeURIComponent(slugCandidate)}/products-feed`;
                  const aiSearchChecks = [
                    { label: 'Public BGOS business profile live', ok: pagePublished },
                    { label: 'Services / catalog published for AI search', ok: hasCatalog },
                    { label: 'FAQPage JSON-LD schema enabled', ok: faqsActive },
                    { label: 'llms.txt crawler feed active', ok: pagePublished },
                  ];
                  const shareChatGptPack = () => {
                    const summary = [
                      `ChatGPT Business Hub & AI Search Summary — ${config.businessName || workspace.data?.name || 'My Business'}`,
                      `Website & Booking URL: ${fullPublicUrl}?book=1&utm_source=chatgpt`,
                      `AI Crawler Feed (llms.txt): ${llmsUrl}`,
                      `Products Feed JSON: ${feedUrl}`,
                      config.address ? `Address: ${config.address}` : null,
                      config.phone ? `Phone: ${config.phone}` : null,
                    ]
                      .filter(Boolean)
                      .join('\n');
                    void Share.share({
                      title: 'AI Search & ChatGPT Business Hub Pack',
                      message: summary,
                    });
                  };
                  return (
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={ui.heading}>AI Search &amp; ChatGPT Hub</Text>
                          <Text style={styles.toggleDesc}>
                            Publish structured FAQPage schema &amp; llms.txt so ChatGPT, Gemini &amp; Perplexity recommend you.
                          </Text>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 999,
                            backgroundColor: pagePublished && faqsActive ? '#EEF2FF' : '#F1F5F9',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '800',
                              color: pagePublished && faqsActive ? '#4338CA' : '#64748B',
                            }}
                          >
                            {pagePublished && faqsActive ? 'AI Indexed' : 'Draft'}
                          </Text>
                        </View>
                      </View>
                      <View style={{ gap: 6 }}>
                        {aiSearchChecks.map((item) => (
                          <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <MaterialIcons
                              name={item.ok ? 'check-circle' : 'radio-button-unchecked'}
                              size={16}
                              color={item.ok ? '#4338CA' : '#94A3B8'}
                            />
                            <Text style={{ fontSize: 12.5, color: item.ok ? '#0F172A' : '#64748B', fontWeight: item.ok ? '600' : '400' }}>
                              {item.label}
                            </Text>
                          </View>
                        ))}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Action
                            label="Copy Hub Pack"
                            icon="share"
                            compact
                            onPress={shareChatGptPack}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Action
                            label="View llms.txt"
                            icon="description"
                            secondary
                            compact
                            onPress={() => void Linking.openURL(llmsUrl).catch(() => {})}
                          />
                        </View>
                      </View>
                    </View>
                  );
                })()}
              </Card>

              <Card>
                <Text style={ui.heading}>Share &amp; Chatbot Training</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Action label="WhatsApp Share" icon="chat" compact onPress={shareOnWhatsApp} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Action
                      label="QR Standee"
                      icon="qr-code"
                      secondary
                      compact
                      onPress={() => router.push('/qr-standee')}
                    />
                  </View>
                </View>
                <Action
                  label="AI Chatbot & Unanswered Qs"
                  icon="smart-toy"
                  secondary
                  onPress={() => router.push('/agents')}
                />
              </Card>
            </>
          ) : null}

          {!dirty && tab !== 'services' ? (
            <Action
              label={busy ? 'Saving...' : 'Save Changes'}
              icon="check"
              disabled={busy || uploadingMedia !== null}
              onPress={() => void savePageConfig()}
            />
          ) : null}
        </>
      )}

      {/* SERVICE ADD/EDIT MODAL */}
      <Modal
        visible={editor}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!busy) setEditor(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingId ? 'Edit Service' : 'Add Service'}</Text>
              <Pressable onPress={() => !busy && setEditor(false)} hitSlop={8}>
                <MaterialIcons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <ErrorNotice message={modalError} />
              <Field
                label="Service Name"
                value={form.name}
                onChangeText={(name) => setForm((f) => ({ ...f, name }))}
                placeholder="e.g. Technical Consulting"
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label={`Price (${currencySymbol}, 0 = Quote)`}
                    value={form.price}
                    onChangeText={(price) => setForm((f) => ({ ...f, price }))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Duration (mins)"
                    value={form.duration}
                    onChangeText={(duration) => setForm((f) => ({ ...f, duration }))}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <Field
                label="Description (optional, synced to Page & Google)"
                value={form.description}
                onChangeText={(description) => setForm((f) => ({ ...f, description }))}
                placeholder="Describe what is included in this service..."
                multiline
              />
              <View style={styles.toggleRow}>
                <Text style={styles.toggleTitle}>Visible on Public Page</Text>
                <Switch
                  value={form.isActive}
                  onValueChange={(isActive) => setForm((f) => ({ ...f, isActive }))}
                  trackColor={{ true: resolvedAccent }}
                />
              </View>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.toggleTitle}>Sync to Google Business Profile</Text>
                  <Text style={styles.toggleDesc}>Update Google Business services when saving</Text>
                </View>
                <Switch
                  value={form.syncToGoogle}
                  onValueChange={(syncToGoogle) => setForm((f) => ({ ...f, syncToGoogle }))}
                  trackColor={{ true: resolvedAccent }}
                />
              </View>
              <Action
                label={busy ? 'Saving...' : editingId ? 'Save & Sync Service' : 'Add & Sync Service'}
                icon="check"
                disabled={busy}
                onPress={() => void saveService()}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {uploadingMedia ? (
        <View style={styles.uploadOverlay}>
          <ActivityIndicator color={colors.brand} size="small" />
          <Text style={styles.uploadOverlayText}>Uploading {uploadingMedia} image...</Text>
        </View>
      ) : null}

      <BookingLinkModal
        visible={bookingLinkModalOpen}
        googleBookingUrl={gbpPlace.data?.place?.googleBookingUrl || null}
        currentBookingUrl={
          gbpPlace.data?.place?.savedBookingUrl ||
          gbpPlace.data?.place?.bookingUrl ||
          gbpPlace.data?.tenantFallback?.bookingUrl ||
          null
        }
        defaultBookingUrl={
          gbpPlace.data?.place?.defaultBookingUrl ||
          gbpPlace.data?.tenantFallback?.defaultBookingUrl ||
          `${fullPublicUrl}/book`
        }
        isLocked={
          gbpPlace.data?.place?.pendingGoogleUpdate?.status === 'PENDING' ||
          gbpPlace.data?.place?.pendingGoogleUpdate?.status === 'VERIFICATION_REQUIRED'
        }
        pendingUpdateLabel={gbpPlace.data?.place?.pendingGoogleUpdate?.label}
        onClose={() => setBookingLinkModalOpen(false)}
        onSaved={async (res) => {
          await Promise.all([gbpPlace.refresh(), workspace.refresh()]);
          showToast(res.syncedToGoogle ? 'Booking link synced to Google' : 'Booking link saved');
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  previewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.brandSoft,
  },
  previewPillText: { fontSize: 12, fontWeight: '700', color: colors.brand },
  coverPreview: { height: 112, position: 'relative', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  coverImage: { width: '100%', height: '100%' },
  gradientBackdrop: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  gradientOrbTop: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(255,255,255,0.14)',
    top: -70,
    right: -30,
  },
  gradientOrbBottom: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(15,23,42,0.18)',
    bottom: -60,
    left: -20,
  },
  gradientLabelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(15,23,42,0.28)',
  },
  gradientLabelText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  statusOverlay: { position: 'absolute', top: 10, right: 10 },
  previewBody: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  previewLogoBox: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewLogoImg: { width: 46, height: 46 },
  previewLogoFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewLogoInitials: { color: '#FFFFFF', fontWeight: '800', fontSize: 16 },
  previewTitle: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
  previewUrl: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  iconCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentedBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentedText: { fontSize: 12.5, fontWeight: '600', color: '#64748B' },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.successSoft,
  },
  noticeText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.success },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 4 },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: { borderWidth: 3, borderColor: '#FFFFFF', elevation: 3 },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  toggleTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  toggleDesc: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  mutedText: { fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  stickySaveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 5,
  },
  stickySaveTitle: { color: '#0F172A', fontSize: 13, fontWeight: '800' },
  stickySaveSub: { color: '#64748B', fontSize: 10.5, marginTop: 1 },
  discardBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  discardBtnText: { color: '#475569', fontSize: 12, fontWeight: '700' },
  savePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  savePillBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  uploadOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  uploadOverlayText: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
});
