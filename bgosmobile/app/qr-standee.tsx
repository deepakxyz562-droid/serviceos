import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Image,
  ActivityIndicator,
  Share,
  Alert,
  TextInput,
  Switch,
  Modal,
  Platform,
  Linking,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Screen, Card, ui, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import { getMobileHandoffTicket } from '../src/lib/handoff';
import { WEB_URL } from '../src/lib/constants';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const primaryLogo = require('../assets/primary-logo.png');

interface StandeeTemplate {
  id: string;
  name: string;
  themeColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  cardBorder: string;
}

type QrTargetKey = 'review' | 'checkin' | 'store' | 'page' | 'maps';

interface QrTargetEntry {
  url: string;
  qrDataUrl: string;
  headline?: string;
  subheadline?: string;
}

interface StandeeData {
  businessName: string;
  tagline: string;
  rating: number;
  totalReviews: number;
  phone: string;
  address: string;
  reviewUrl?: string;
  smartReviewUrl?: string;
  directReviewUrl?: string;
  reviewMode?: 'ai' | 'direct';
  pageUrl?: string;
  mapsUrl?: string;
  qrDataUrl: string;
  targets?: Record<QrTargetKey, QrTargetEntry>;
  defaultSvg: string;
  logoUrl?: string | null;
  headline?: string;
  templates: StandeeTemplate[];
  sizes: Array<{ id: string; name: string; width: number; height: number }>;
}

const DEFAULT_TEMPLATES: StandeeTemplate[] = [
  {
    id: 'google_grexa_standee',
    name: 'Google Wave Official (With Logo)',
    themeColor: '#1A73E8',
    accentColor: '#EA4335',
    bgColor: '#FFFFFF',
    textColor: '#0F172A',
    cardBorder: '#E2E8F0',
  },
  {
    id: 'google_verified',
    name: 'Google Verified Blue',
    themeColor: '#1A73E8',
    accentColor: '#EA4335',
    bgColor: '#FFFFFF',
    textColor: '#202124',
    cardBorder: '#DADCE0',
  },
  {
    id: 'minimalist_black',
    name: 'Classic Minimalist',
    themeColor: '#0F172A',
    accentColor: '#334155',
    bgColor: '#FFFFFF',
    textColor: '#0F172A',
    cardBorder: '#E2E8F0',
  },
  {
    id: 'warm_gold',
    name: 'Hospitality Gold',
    themeColor: '#B45309',
    accentColor: '#D97706',
    bgColor: '#FFFDF9',
    textColor: '#78350F',
    cardBorder: '#FDE68A',
  },
  {
    id: 'modern_emerald',
    name: 'Modern Emerald',
    themeColor: '#059669',
    accentColor: '#10B981',
    bgColor: '#F0FDF4',
    textColor: '#064E3B',
    cardBorder: '#A7F3D0',
  },
];

const DEFAULT_SIZES = [
  { id: 'a5', name: 'A5 Table Standee (148 × 210 mm)', width: 148, height: 210 },
  { id: 'table_tent', name: 'Countertop Table Tent (4 × 6 in)', width: 102, height: 152 },
  { id: 'square_badge', name: 'Countertop Sticker (100 × 100 mm)', width: 100, height: 100 },
];

export default function QrStandeeScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<StandeeData | null>(null);

  // Customization state
  const [selectedTemplateId, setSelectedTemplateId] = useState('google_grexa_standee');
  const [selectedSize, setSelectedSize] = useState<'a5' | 'table_tent' | 'square_badge'>('a5');
  const [qrTarget, setQrTarget] = useState<QrTargetKey>('review');
  const [studioTab, setStudioTab] = useState<'preview' | 'customize' | 'loyalty'>('preview');
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true);
  const [loyaltyPreset, setLoyaltyPreset] = useState<'cafe' | 'salon' | 'clinic' | 'retail' | 'fitness' | 'custom'>('retail');
  const [stampsRequired, setStampsRequired] = useState('5');
  const [rewardTitle, setRewardTitle] = useState('Special Loyalty Reward on 5th Visit');
  const [reviewPromptMinVisits, setReviewPromptMinVisits] = useState('3');
  const [showIgFollow, setShowIgFollow] = useState(true);
  const [showGoogleRev, setShowGoogleRev] = useState(true);
  const [showWhatsappChat, setShowWhatsappChat] = useState(true);
  const [sendWhatsappReceipt, setSendWhatsappReceipt] = useState(true);
  const [savingLoyalty, setSavingLoyalty] = useState(false);
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);
  const [visitorFilter, setVisitorFilter] = useState<'all' | 'regulars' | 'lapsed'>('all');
  const [loyaltySummary, setLoyaltySummary] = useState<{
    totalMembers: number;
    totalVisits: number;
    repeatVisitors: number;
    regularsCount?: number;
    lapsed14dCount?: number;
    activeCouponsCount: number;
  } | null>(null);
  const [loyaltyVisitors, setLoyaltyVisitors] = useState<
    Array<{
      customerId: string;
      name: string;
      phone: string;
      stamps: number;
      stampsRequired: number;
      visitCount: number;
      daysSinceLastVisit?: number | null;
      isRegular?: boolean;
      isLapsed14d?: boolean;
      activeCoupons: Array<{ code: string; rewardTitle: string; status: string }>;
    }>
  >([]);
  const [reviewMode, setReviewMode] = useState<'ai' | 'direct'>('ai');
  const [headline, setHeadline] = useState('Scan to Rate Us on Google');
  const [subheadline, setSubheadline] = useState('Your feedback helps our team grow!');
  const [showRating, setShowRating] = useState(true);
  const [showContact, setShowContact] = useState(true);
  const [includeLogo, setIncludeLogo] = useState(true);
  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(null);

  // Generated state
  const [generating, setGenerating] = useState(false);
  const [generatedHtml, setGeneratedHtml] = useState<string | null>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      // First attempt: try dedicated /api/bgos/qr/standee
      const [res, brandRes, loyaltyRes] = await Promise.all([
        apiRequest<StandeeData>('/api/bgos/qr/standee'),
        apiRequest<any>('/api/brand-profile').catch(() => null),
        apiRequest<any>('/api/bgos/loyalty').catch(() => null),
      ]);
      setData(res);
      if (loyaltyRes?.loyaltyConfig) {
        const lc = loyaltyRes.loyaltyConfig;
        setLoyaltyEnabled(lc.enabled !== false);
        if (lc.presetKey) setLoyaltyPreset(lc.presetKey);
        if (lc.stampsRequired) setStampsRequired(String(lc.stampsRequired));
        if (lc.rewardTitle) setRewardTitle(lc.rewardTitle);
        if (lc.reviewPromptMinVisits) setReviewPromptMinVisits(String(lc.reviewPromptMinVisits));
        setShowIgFollow(lc.showInstagramFollow !== false);
        setShowGoogleRev(lc.showGoogleReview !== false);
        setShowWhatsappChat(lc.showWhatsappChat !== false);
        setSendWhatsappReceipt(lc.sendWhatsappReceipt !== false);
      }
      if (loyaltyRes?.summary) setLoyaltySummary(loyaltyRes.summary);
      if (Array.isArray(loyaltyRes?.visitors)) setLoyaltyVisitors(loyaltyRes.visitors);
      if (res.reviewMode === 'direct' || res.reviewMode === 'ai') {
        setReviewMode(res.reviewMode);
      }
      if (res.headline) setHeadline(res.headline);
      const resolvedLogo = res.logoUrl || brandRes?.brandDetails?.logoUrl || null;
      if (resolvedLogo) setCustomLogoUrl(resolvedLogo);
    } catch (e: any) {
      // Graceful fallback: synthesize standee from existing /api/gbp/place & /api/bgos/qr
      try {
        const [placeRes, qrRes, brandRes] = await Promise.all([
          apiRequest<any>('/api/gbp/place').catch(() => null),
          apiRequest<any>('/api/bgos/qr?target=review').catch(() => null),
          apiRequest<any>('/api/brand-profile').catch(() => null),
        ]);

        const place = placeRes?.place || placeRes?.tenantFallback;
        const bName = place?.title || place?.name || 'Our Business';
        const phone = place?.phone || '';
        const address = place?.address || '';
        const rating = placeRes?.metrics?.avgRating || 5.0;
        const totalReviews = placeRes?.metrics?.totalReviews || 0;
        const reviewUrl =
          place?.reviewUrl ||
          place?.mapsUrl ||
          qrRes?.url ||
          'https://search.google.com/local/writereview';
        const qrDataUrl = qrRes?.image || '';
        const resolvedLogo = brandRes?.brandDetails?.logoUrl || null;
        if (resolvedLogo) setCustomLogoUrl(resolvedLogo);

        setData({
          businessName: bName,
          tagline: 'We appreciate your business & feedback!',
          rating,
          totalReviews,
          phone,
          address,
          reviewUrl,
          qrDataUrl,
          defaultSvg: '',
          logoUrl: resolvedLogo,
          templates: DEFAULT_TEMPLATES,
          sizes: DEFAULT_SIZES,
        });
      } catch {
        Alert.alert('Notice', 'Connect your Google Business Profile to preview review standees.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenPrintPage = async () => {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && generatedHtml) {
        const win = window.open('', '_blank');
        if (win) {
          win.document.write(generatedHtml);
          win.document.close();
          win.focus();
          setTimeout(() => win.print(), 300);
          return;
        }
      }
      const ticket = await getMobileHandoffTicket();
      const params = new URLSearchParams({
        format: 'html',
        templateId: selectedTemplateId,
        size: selectedSize,
        target: qrTarget,
        reviewMode,
        headline,
        subheadline,
        showRating: String(showRating),
        showContact: String(showContact),
      });
      if (ticket) params.set('ticket', ticket);
      const printableUrl = `${WEB_URL}/api/bgos/qr/standee?${params.toString()}`;

      // Open in device default system browser (Safari/Chrome) where AirPrint and Save as PDF work natively
      const canOpen = await Linking.canOpenURL(printableUrl).catch(() => false);
      if (canOpen) {
        await Linking.openURL(printableUrl);
      } else {
        await WebBrowser.openBrowserAsync(printableUrl);
      }
    } catch (err: unknown) {
      Alert.alert('Print Preview', err instanceof Error ? err.message : 'Unable to open print preview.');
    }
  };

  const handleShareStandee = async () => {
    try {
      const targetUrl =
        activeTargetUrl ||
        data?.pageUrl ||
        data?.reviewUrl ||
        data?.mapsUrl ||
        '';
      if (!targetUrl) {
        Alert.alert('Notice', 'Standee link is still loading.');
        return;
      }

      await Share.share({
        title: `${data?.businessName || 'Business'} - QR Standee (${selectedSize.toUpperCase()})`,
        message: `Scan or open link for ${data?.businessName || 'our business'}:\n${targetUrl}`,
        url: targetUrl,
      });
    } catch {
      Alert.alert('Notice', 'Could not open share dialogue.');
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiRequest<{ success: boolean; html: string; svg: string }>('/api/bgos/qr/standee', {
        method: 'POST',
        body: {
          templateId: selectedTemplateId,
          size: selectedSize,
          target: qrTarget,
          reviewMode,
          saveReviewMode: true,
          headline,
          subheadline,
          showRating,
          showContact,
          logoUrl: includeLogo ? customLogoUrl : null,
        },
      });
      if (res?.html) {
        setGeneratedHtml(res.html);
      }
      setPrintPreviewOpen(true);
    } catch {
      // Offline or network fallback: open print studio with live client standee
      setPrintPreviewOpen(true);
    } finally {
      setGenerating(false);
    }
  };

  const handleShareLink = async () => {
    if (!activeTargetUrl) return;
    try {
      await Share.share({
        message: `${qrTarget === 'review' ? 'Please take 15 seconds to review' : 'Visit'} ${data?.businessName || 'us'}: ${activeTargetUrl}`,
        url: activeTargetUrl,
      });
    } catch {}
  };

  const switchReviewMode = async (next: 'ai' | 'direct') => {
    setReviewMode(next);
    try {
      const res = await apiRequest<StandeeData>(`/api/bgos/qr/standee?reviewMode=${next}`);
      if (res?.qrDataUrl) setData(res);
      await apiRequest('/api/bgos/qr/standee', {
        method: 'POST',
        body: {
          templateId: selectedTemplateId,
          size: selectedSize,
          target: qrTarget,
          reviewMode: next,
          saveReviewMode: true,
          headline,
          subheadline,
          showRating,
          showContact,
          logoUrl: includeLogo ? customLogoUrl : null,
        },
      }).catch(() => null);
    } catch {
      /* keep optimistic toggle */
    }
  };

  const activeTargetEntry = data?.targets?.[qrTarget];
  const activeTargetUrl =
    (qrTarget === 'review'
      ? reviewMode === 'direct'
        ? data?.directReviewUrl || activeTargetEntry?.url || data?.reviewUrl
        : data?.smartReviewUrl || activeTargetEntry?.url || data?.reviewUrl
      : activeTargetEntry?.url ||
        (qrTarget === 'page'
          ? data?.pageUrl
          : qrTarget === 'checkin'
            ? (data?.targets?.checkin?.url || (data?.pageUrl ? `${data.pageUrl}/rewards?src=qr` : undefined))
            : qrTarget === 'store'
              ? (data?.pageUrl ? `${data.pageUrl}/store?src=qr` : undefined)
              : data?.mapsUrl)) ||
    data?.reviewUrl ||
    '';
  const activeQrDataUrl = activeTargetEntry?.qrDataUrl || data?.qrDataUrl || '';

  const selectQrTarget = (next: QrTargetKey) => {
    setQrTarget(next);
    const meta = data?.targets?.[next];
    if (meta?.headline) setHeadline(meta.headline);
    else if (next === 'page') setHeadline('Scan to Book & Order Online');
    else if (next === 'checkin') setHeadline('Scan to Earn Rewards & Follow Us');
    else if (next === 'store') setHeadline('Scan to View Menu & Order');
    else if (next === 'maps') setHeadline('Scan to Find Us on Google Maps');
    else setHeadline('Scan to Rate Us on Google');

    if (meta?.subheadline) setSubheadline(meta.subheadline);
    else if (next === 'page') setSubheadline('Browse services, products & chat instantly!');
    else if (next === 'checkin') setSubheadline('Collect visit stamps, unlock coupons & follow on Instagram!');
    else if (next === 'store') setSubheadline('Browse live menu, apply offer & order via COD or UPI!');
    else if (next === 'maps') setSubheadline('Directions, photos, hours & Google profile');
    else setSubheadline('Your feedback helps our team grow!');
  };

  const handleSaveLoyalty = async () => {
    setSavingLoyalty(true);
    try {
      const parsedStamps = Math.min(20, Math.max(2, Number(stampsRequired) || 5));
      const parsedMinRev = Math.min(20, Math.max(1, Number(reviewPromptMinVisits) || 3));
      await apiRequest('/api/bgos/workspace', {
        method: 'PATCH',
        body: JSON.stringify({
          bookingPageConfig: {
            loyaltyConfig: {
              enabled: loyaltyEnabled,
              presetKey: loyaltyPreset,
              stampsRequired: parsedStamps,
              rewardTitle: rewardTitle.trim() || 'Special Loyalty Reward',
              reviewPromptMinVisits: parsedMinRev,
              showInstagramFollow: showIgFollow,
              showGoogleReview: showGoogleRev,
              showWhatsappChat,
              sendWhatsappReceipt,
              showStampCard: true,
            },
          },
        }),
      });
      Alert.alert('Saved', 'Counter Loyalty & Rewards settings updated!');
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not save loyalty settings');
    } finally {
      setSavingLoyalty(false);
    }
  };

  const handleRedeemCoupon = async (customerId: string, code: string) => {
    setRedeemingCode(code);
    try {
      await apiRequest('/api/bgos/loyalty', {
        method: 'POST',
        body: JSON.stringify({ action: 'redeem', customerId, code }),
      });
      Alert.alert('Redeemed', `Coupon ${code} marked as redeemed!`);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not redeem coupon');
    } finally {
      setRedeemingCode(null);
    }
  };

  const currentTemplate = data?.templates?.find((t) => t.id === selectedTemplateId) || {
    id: 'google_verified',
    name: 'Google Verified Blue',
    themeColor: '#1A73E8',
    bgColor: '#FFFFFF',
    textColor: '#202124',
    cardBorder: '#DADCE0',
  };

  const ratingStars = Math.round(data?.rating || 5);
  const starsString = '★'.repeat(ratingStars);

  return (
    <Screen
      title="Printable QR Standee Studio"
      subtitle="Tabletop review signs with live verified Google rating."
      onRefresh={loadData}
    >
      {loading && !data ? (
        <View style={{ padding: 40, alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={{ marginTop: 12, color: colors.muted, fontSize: 13 }}>Loading review QR studio...</Text>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          {/* JOTFORM-STYLE 3-TAB STUDIO SWITCHER */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: '#E2E8F0',
              borderRadius: 12,
              padding: 4,
              gap: 4,
            }}
          >
            {(
              [
                { key: 'preview', label: 'Preview & Print' },
                { key: 'customize', label: 'Design & Text' },
                { key: 'loyalty', label: 'Loyalty & Rewards' },
              ] as const
            ).map((t) => {
              const active = studioTab === t.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => setStudioTab(t.key)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    paddingHorizontal: 6,
                    borderRadius: 9,
                    alignItems: 'center',
                    backgroundColor: active ? '#FFFFFF' : 'transparent',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      fontWeight: active ? '800' : '600',
                      color: active ? '#0F172A' : '#475569',
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {studioTab === 'preview' ? (
            <>
              {/* 0. QR TARGET DESTINATION SWITCHER */}
              <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink }}>
                What should customers scan to open?
              </Text>
              <View
                style={{
                  backgroundColor: '#F1F5F9',
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 8,
                }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#64748B' }}>
                  {qrTarget === 'review'
                    ? 'Verified Review'
                    : qrTarget === 'checkin'
                      ? 'Stamps + IG + Review'
                      : qrTarget === 'store'
                        ? 'Digital Menu & Offer'
                        : qrTarget === 'page'
                          ? 'Catalog & Assistant'
                          : 'Maps Navigation'}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  {
                    id: 'review',
                    label: 'Google Review',
                    sub: '5-Star Feedback',
                    icon: 'star',
                    activeColor: '#EA4335',
                    activeBg: '#FEF2F2',
                  },
                  {
                    id: 'store',
                    label: 'Order & Offer',
                    sub: 'Menu + Promo QR',
                    icon: 'shopping-bag',
                    activeColor: '#D97706',
                    activeBg: '#FFFBEB',
                  },
                  {
                    id: 'checkin',
                    label: 'Rewards & Follow',
                    sub: 'Stamps + IG + Review',
                    icon: 'card-giftcard',
                    activeColor: '#059669',
                    activeBg: '#ECFDF5',
                  },
                  {
                    id: 'page',
                    label: 'Book & Order',
                    sub: 'Store & Chatbot',
                    icon: 'storefront',
                    activeColor: colors.brand,
                    activeBg: colors.brandSoft,
                  },
                  {
                    id: 'maps',
                    label: 'Google Maps',
                    sub: 'Route & Profile',
                    icon: 'place',
                    activeColor: '#1A73E8',
                    activeBg: '#EFF6FF',
                  },
                ] as const
              ).map((opt) => {
                const selected = qrTarget === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => selectQrTarget(opt.id)}
                    style={{
                      width: '48%',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      paddingVertical: 10,
                      paddingHorizontal: 10,
                      borderRadius: 12,
                      backgroundColor: selected ? opt.activeBg : '#F8FAFC',
                      borderWidth: selected ? 1.5 : 1,
                      borderColor: selected ? opt.activeColor : '#E2E8F0',
                    }}
                  >
                    <View
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        backgroundColor: selected ? opt.activeColor : '#E2E8F0',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <MaterialIcons
                        name={opt.icon}
                        size={15}
                        color={selected ? '#FFFFFF' : '#64748B'}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 11.5,
                          fontWeight: selected ? '800' : '700',
                          color: selected ? opt.activeColor : colors.ink,
                        }}
                      >
                        {opt.label}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 9.5,
                          color: selected ? opt.activeColor : '#64748B',
                        }}
                      >
                        {opt.sub}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {qrTarget === 'review' ? (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 8 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                  AFTER QR SCAN BEHAVIOR
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(
                    [
                      {
                        id: 'ai' as const,
                        label: 'AI 5★ Pre-Written',
                        sub: 'Instant positive review + Copy & Google',
                      },
                      {
                        id: 'direct' as const,
                        label: 'Direct Google Link',
                        sub: 'Blank Google Maps popup',
                      },
                    ] as const
                  ).map((modeOpt) => {
                    const active = reviewMode === modeOpt.id;
                    return (
                      <Pressable
                        key={modeOpt.id}
                        onPress={() => void switchReviewMode(modeOpt.id)}
                        style={{
                          flex: 1,
                          padding: 10,
                          borderRadius: 11,
                          borderWidth: active ? 1.5 : 1,
                          borderColor: active ? colors.brand : '#E2E8F0',
                          backgroundColor: active ? colors.brandSoft : '#F8FAFC',
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: active ? colors.brand : colors.ink }}>
                          {modeOpt.label}
                        </Text>
                        <Text style={{ fontSize: 10, color: '#64748B', marginTop: 2 }}>
                          {modeOpt.sub}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </Card>

          {/* 1. LIVE STANDEE PREVIEW CARD */}
          <Card
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: currentTemplate.bgColor,
              borderColor: currentTemplate.cardBorder,
              borderWidth: 2,
            }}
          >
            {/* Top Accent Stripe / Google 4-Color Wave Header */}
            {selectedTemplateId === 'google_grexa_standee' ? (
              <View style={{ flexDirection: 'row', height: 8, width: '100%' }}>
                <View style={{ flex: 1, backgroundColor: '#EA4335' }} />
                <View style={{ flex: 1, backgroundColor: '#FBBC05' }} />
                <View style={{ flex: 1, backgroundColor: '#34A853' }} />
                <View style={{ flex: 1, backgroundColor: '#4285F4' }} />
              </View>
            ) : (
              <View style={{ height: 6, backgroundColor: currentTemplate.themeColor }} />
            )}

            <View style={{ padding: 20, alignItems: 'center', gap: 12 }}>
              {/* Google "G" Badge & 5 Golden Stars for Google Grexa Template */}
              {selectedTemplateId === 'google_grexa_standee' ? (
                <View style={{ alignItems: 'center', gap: 4 }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      backgroundColor: '#FFFFFF',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 1.5,
                      borderColor: '#F1F5F9',
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.1,
                      shadowRadius: 4,
                      elevation: 3,
                    }}
                  >
                    <Text style={{ fontSize: 22, fontWeight: '900', color: '#4285F4' }}>G</Text>
                  </View>
                  <Text style={{ fontSize: 13, color: '#FBBC05', letterSpacing: 2 }}>★★★★★</Text>
                </View>
              ) : null}

              {/* Business Logo & Name & Tagline */}
              <View style={{ alignItems: 'center' }}>
                {includeLogo && customLogoUrl ? (
                  <Image
                    source={{ uri: customLogoUrl }}
                    style={{ width: 90, height: 26, marginBottom: 4 }}
                    resizeMode="contain"
                  />
                ) : null}
                <Text style={{ fontSize: 18, fontWeight: '800', color: currentTemplate.themeColor, textAlign: 'center' }}>
                  {data?.businessName}
                </Text>
                {data?.tagline ? (
                  <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2, textAlign: 'center' }}>
                    {data.tagline}
                  </Text>
                ) : null}
              </View>

              {/* Callout Box */}
              <View
                style={{
                  width: '100%',
                  backgroundColor: '#FFFFFF',
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: currentTemplate.cardBorder,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: currentTemplate.textColor, textAlign: 'center' }}>
                  {headline}
                </Text>
                <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2, textAlign: 'center' }}>
                  {subheadline}
                </Text>
              </View>

              {/* QR Code Container with optional Google 4-Color Corner Brackets */}
              <View
                style={{
                  backgroundColor: '#FFFFFF',
                  padding: 12,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: currentTemplate.cardBorder,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.06,
                  shadowRadius: 4,
                  elevation: 2,
                  position: 'relative',
                }}
              >
                {selectedTemplateId === 'google_grexa_standee' ? (
                  <>
                    {/* Top-Left Red Bracket */}
                    <View style={{ position: 'absolute', top: 4, left: 4, width: 16, height: 16, borderTopWidth: 3.5, borderLeftWidth: 3.5, borderColor: '#EA4335', borderTopLeftRadius: 6 }} />
                    {/* Top-Right Blue Bracket */}
                    <View style={{ position: 'absolute', top: 4, right: 4, width: 16, height: 16, borderTopWidth: 3.5, borderRightWidth: 3.5, borderColor: '#4285F4', borderTopRightRadius: 6 }} />
                    {/* Bottom-Left Yellow Bracket */}
                    <View style={{ position: 'absolute', bottom: 4, left: 4, width: 16, height: 16, borderBottomWidth: 3.5, borderLeftWidth: 3.5, borderColor: '#FBBC05', borderBottomLeftRadius: 6 }} />
                    {/* Bottom-Right Green Bracket */}
                    <View style={{ position: 'absolute', bottom: 4, right: 4, width: 16, height: 16, borderBottomWidth: 3.5, borderRightWidth: 3.5, borderColor: '#34A853', borderBottomRightRadius: 6 }} />
                  </>
                ) : null}

                {activeQrDataUrl ? (
                  <Image
                    source={{ uri: activeQrDataUrl }}
                    style={{ width: 170, height: 170 }}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={{ width: 170, height: 170, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' }}>
                    <ActivityIndicator size="small" color={colors.brand} />
                  </View>
                )}
              </View>

              {/* Verified Honest Rating Badge */}
              {showRating && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: '#F8FAFC',
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                    borderRadius: 20,
                    borderWidth: 1,
                    borderColor: currentTemplate.cardBorder,
                  }}
                >
                  <Text style={{ fontSize: 13, color: '#F59E0B' }}>{starsString}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: currentTemplate.textColor }}>
                    {data?.rating && data.rating > 0 ? data.rating.toFixed(1) : '5.0'}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#64748B' }}>
                    ({data?.totalReviews || 0} review{data?.totalReviews === 1 ? '' : 's'})
                  </Text>
                </View>
              )}

              {/* Scan Guidance */}
              <View style={{ alignItems: 'center', marginTop: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: currentTemplate.themeColor }}>
                  📷 Open Camera & Point at QR Code
                </Text>
                <Text style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>
                  Takes only 15 seconds • Verified on Google Maps
                </Text>
              </View>

              {/* Powered By BGOS Logo with Icon */}
              <View style={{ alignItems: 'center', marginTop: 4 }}>
                <Text style={{ fontSize: 9.5, fontWeight: '600', color: '#94A3B8', marginBottom: 4 }}>
                  Powered By
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#F8FAFC',
                    paddingHorizontal: 12,
                    paddingVertical: 5,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                  }}
                >
                  <Image
                    source={primaryLogo}
                    alt="BGOS — Grow your local business"
                    style={{ width: 76, height: 36 }}
                    resizeMode="contain"
                  />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#132238', marginLeft: 5 }}>
                    BGOS
                  </Text>
                </View>
              </View>

              {/* Contact Footer */}
              {showContact && (data?.phone || data?.address) ? (
                <View style={{ borderTopWidth: 1, borderTopColor: currentTemplate.cardBorder, paddingTop: 8, width: '100%', alignItems: 'center' }}>
                  <Text style={{ fontSize: 10, color: '#64748B', textAlign: 'center' }}>
                    {[data?.phone, data?.address].filter(Boolean).join(' • ')}
                  </Text>
                </View>
              ) : null}
            </View>
          </Card>

              {/* ACTIONS: GENERATE & SHARE */}
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={handleGenerate}
                  disabled={generating}
                  style={{
                    backgroundColor: colors.brand,
                    paddingVertical: 14,
                    borderRadius: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 8,
                  }}
                >
                  {generating ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <MaterialIcons name="print" size={20} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                        Generate Print-Ready Standee
                      </Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  onPress={handleShareLink}
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1.5,
                    borderColor: '#E2E8F0',
                    paddingVertical: 12,
                    borderRadius: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 8,
                  }}
                >
                  <MaterialIcons name="share" size={18} color={colors.ink} />
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: '700' }}>
                    {qrTarget === 'review' ? 'Share Direct Review Link' : 'Share QR Target Link'}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : null}

          {studioTab === 'customize' ? (
            <>
              {/* 2. THEME & TEMPLATE SELECTOR */}
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={ui.heading}>Design Theme</Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: currentTemplate.themeColor }}>
                {currentTemplate.name}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {(data?.templates || []).map((t) => {
                const isSelected = selectedTemplateId === t.id;
                const isWave = t.id === 'google_grexa_standee';
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setSelectedTemplateId(t.id)}
                    style={{
                      width: '48%',
                      borderRadius: 14,
                      borderWidth: isSelected ? 2 : 1,
                      borderColor: isSelected ? t.themeColor : '#E2E8F0',
                      backgroundColor: isSelected ? '#FFFFFF' : '#FAFAFA',
                      overflow: 'hidden',
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: isSelected ? 2 : 1 },
                      shadowOpacity: isSelected ? 0.08 : 0.03,
                      shadowRadius: isSelected ? 4 : 2,
                      elevation: isSelected ? 2 : 1,
                    }}
                  >
                    {/* Miniature Standee Swatch Header */}
                    {isWave ? (
                      <View style={{ flexDirection: 'row', height: 6, width: '100%' }}>
                        <View style={{ flex: 1, backgroundColor: '#EA4335' }} />
                        <View style={{ flex: 1, backgroundColor: '#FBBC05' }} />
                        <View style={{ flex: 1, backgroundColor: '#34A853' }} />
                        <View style={{ flex: 1, backgroundColor: '#4285F4' }} />
                      </View>
                    ) : (
                      <View style={{ height: 6, backgroundColor: t.themeColor }} />
                    )}

                    <View style={{ padding: 10, gap: 6 }}>
                      {/* Mini Mockup Visual */}
                      <View
                        style={{
                          height: 38,
                          backgroundColor: t.bgColor,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: t.cardBorder,
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexDirection: 'row',
                          gap: 6,
                        }}
                      >
                        {isWave ? (
                          <Text style={{ fontSize: 11, fontWeight: '900', color: '#4285F4' }}>G</Text>
                        ) : (
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: t.themeColor,
                            }}
                          />
                        )}
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 3,
                            borderWidth: 1,
                            borderColor: t.textColor,
                            backgroundColor: '#FFFFFF',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <MaterialIcons name="qr-code-2" size={14} color={t.textColor} />
                        </View>
                        <Text style={{ fontSize: 9, color: '#F59E0B' }}>★★★</Text>
                      </View>

                      {/* Theme Name & Active Indicator */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 4,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 11.5,
                            fontWeight: isSelected ? '800' : '600',
                            color: isSelected ? t.textColor : '#334155',
                            flex: 1,
                          }}
                        >
                          {t.name.replace(' (With Logo)', '')}
                        </Text>
                        {isSelected ? (
                          <MaterialIcons name="check-circle" size={15} color={t.themeColor} />
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {qrTarget === 'review' ? (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 8 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                  AFTER QR SCAN BEHAVIOR
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(
                    [
                      {
                        id: 'ai' as const,
                        label: 'AI 5★ Pre-Written',
                        sub: 'Instant positive review + Copy & Google',
                      },
                      {
                        id: 'direct' as const,
                        label: 'Direct Google Link',
                        sub: 'Blank Google Maps popup',
                      },
                    ] as const
                  ).map((modeOpt) => {
                    const active = reviewMode === modeOpt.id;
                    return (
                      <Pressable
                        key={modeOpt.id}
                        onPress={() => void switchReviewMode(modeOpt.id)}
                        style={{
                          flex: 1,
                          padding: 10,
                          borderRadius: 11,
                          borderWidth: active ? 1.5 : 1,
                          borderColor: active ? colors.brand : '#E2E8F0',
                          backgroundColor: active ? colors.brandSoft : '#F8FAFC',
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: active ? colors.brand : colors.ink }}>
                          {modeOpt.label}
                        </Text>
                        <Text style={{ fontSize: 10, color: '#64748B', marginTop: 2 }}>
                          {modeOpt.sub}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </Card>

          {/* 3. PRINT SIZE SELECTOR */}
          <Card>
            <Text style={ui.heading}>Standee Size</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              {[
                { id: 'a5', label: 'A5 Table Standee\n148 × 210 mm' },
                { id: 'table_tent', label: 'Table Tent\n4 × 6 inches' },
                { id: 'square_badge', label: 'Counter Sticker\n100 × 100 mm' },
              ].map((s) => {
                const isSelected = selectedSize === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setSelectedSize(s.id as any)}
                    style={{
                      flex: 1,
                      padding: 10,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: isSelected ? colors.brand : '#E2E8F0',
                      backgroundColor: isSelected ? colors.surface : '#FFFFFF',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: isSelected ? '800' : '600', color: isSelected ? colors.brand : colors.ink, textAlign: 'center' }}>
                      {s.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {/* 4. CUSTOMIZE HEADINGS & TOGGLES */}
          <Card>
            <Text style={ui.heading}>Custom Messaging</Text>

            <View style={{ gap: 10, marginTop: 6 }}>
              <View>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 4 }}>
                  Main Callout Headline
                </Text>
                <TextInput
                  value={headline}
                  onChangeText={setHeadline}
                  placeholder="Scan to Review Us on Google"
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    fontSize: 12.5,
                    color: colors.ink,
                  }}
                />
              </View>

              <View>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 4 }}>
                  Subtitle / Gratitude Note
                </Text>
                <TextInput
                  value={subheadline}
                  onChangeText={setSubheadline}
                  placeholder="Your feedback helps our team grow!"
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    fontSize: 12.5,
                    color: colors.ink,
                  }}
                />
              </View>

              <View style={[ui.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>
                  Show Live Google Rating Badge
                </Text>
                <Switch value={showRating} onValueChange={setShowRating} />
              </View>

              <View style={[ui.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>
                  Show Phone & Store Address
                </Text>
                <Switch value={showContact} onValueChange={setShowContact} />
              </View>
            </View>
          </Card>

          {/* 5. LOGO & BRANDING */}
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View>
                <Text style={ui.heading}>Store Logo</Text>
                <Text style={{ fontSize: 11, color: '#64748B', marginTop: 1 }}>
                  Display your store logo alongside &quot;Powered by BGOS&quot;
                </Text>
              </View>
              <Switch value={includeLogo} onValueChange={setIncludeLogo} />
            </View>

            {includeLogo && (
              <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 10 }}>
                {customLogoUrl ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F8FAFC', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Image source={{ uri: customLogoUrl }} style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: '#FFFFFF' }} resizeMode="contain" />
                      <View>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>Store Logo Included</Text>
                        <Text style={{ fontSize: 11, color: '#64748B' }}>Active on your standee print</Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => router.push('/logo-management')}
                      style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE' }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' }}>Change</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ backgroundColor: '#F8FAFC', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0', gap: 8 }}>
                    <Text style={{ fontSize: 12, color: '#64748B' }}>
                      No custom logo uploaded yet. Your business name and Powered by BGOS will be featured.
                    </Text>
                    <Pressable
                      onPress={() => router.push('/logo-management')}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        backgroundColor: '#1E293B',
                        paddingVertical: 9,
                        borderRadius: 8,
                      }}
                    >
                      <MaterialIcons name="add-photo-alternate" size={16} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                        Upload Business Logo
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          </Card>
            </>
          ) : null}

          {studioTab === 'loyalty' ? (
            <>
              {/* COUNTER LOYALTY & STAMP REWARDS */}
            <Card style={{ gap: 12, marginTop: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>
                    Counter Loyalty & Stamp Rewards
                  </Text>
                  <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                    Turn every counter scan into repeat visits, Instagram follows & CRM leads.
                  </Text>
                </View>
                <Switch value={loyaltyEnabled} onValueChange={setLoyaltyEnabled} />
              </View>

              {loyaltySummary && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 10, padding: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink }}>{loyaltySummary.totalVisits}</Text>
                    <Text style={{ fontSize: 10, color: colors.muted }}>Visits</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#ECFDF5', borderRadius: 10, padding: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#047857' }}>
                      {loyaltySummary.regularsCount ?? loyaltySummary.repeatVisitors}
                    </Text>
                    <Text style={{ fontSize: 10, color: '#065F46' }}>Regulars (3+)</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#FFFBEB', borderRadius: 10, padding: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#B45309' }}>
                      {loyaltySummary.lapsed14dCount ?? 0}
                    </Text>
                    <Text style={{ fontSize: 10, color: '#92400E' }}>Not Returned</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#EEF2FF', borderRadius: 10, padding: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#4338CA' }}>{loyaltySummary.activeCouponsCount}</Text>
                    <Text style={{ fontSize: 10, color: '#3730A3' }}>Coupons</Text>
                  </View>
                </View>
              )}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {(
                  [
                    { key: 'cafe', label: 'Cafe / Food', stamps: '5', reward: 'Free Drink / Item on 5th Visit' },
                    { key: 'salon', label: 'Salon / Spa', stamps: '5', reward: 'Free Grooming Add-on or 20% Off' },
                    { key: 'clinic', label: 'Clinic', stamps: '3', reward: 'Free Follow-up Consultation' },
                    { key: 'retail', label: 'Retail / Store', stamps: '5', reward: '₹200 / 15% Off Loyalty Voucher' },
                    { key: 'fitness', label: 'Gym / Auto', stamps: '4', reward: 'Free Bonus Session / Wash' },
                  ] as const
                ).map((p) => {
                  const active = loyaltyPreset === p.key;
                  return (
                    <Pressable
                      key={p.key}
                      onPress={() => {
                        setLoyaltyPreset(p.key);
                        setStampsRequired(p.stamps);
                        setRewardTitle(p.reward);
                      }}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: active ? colors.brand : '#E2E8F0',
                        backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: active ? colors.brand : colors.ink }}>
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ width: 92 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 4 }}>Stamps Needed</Text>
                  <TextInput
                    value={stampsRequired}
                    onChangeText={setStampsRequired}
                    keyboardType="number-pad"
                    style={{
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                      fontWeight: '700',
                      color: colors.ink,
                    }}
                  />
                </View>
                <View style={{ width: 104 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 4 }}>Review @ Visit</Text>
                  <TextInput
                    value={reviewPromptMinVisits}
                    onChangeText={setReviewPromptMinVisits}
                    keyboardType="number-pad"
                    style={{
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                      fontWeight: '700',
                      color: colors.ink,
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, marginBottom: 4 }}>Reward Title</Text>
                  <TextInput
                    value={rewardTitle}
                    onChangeText={setRewardTitle}
                    placeholder="e.g. Free Coffee or 20% Off"
                    style={{
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                      color: colors.ink,
                    }}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink }}>Show 1-Tap WhatsApp Button</Text>
                <Switch value={showWhatsappChat} onValueChange={setShowWhatsappChat} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink }}>Show 1-Tap Instagram Follow</Text>
                <Switch value={showIgFollow} onValueChange={setShowIgFollow} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink }}>
                  Nudge Google Review (Visit {reviewPromptMinVisits || 3}+)
                </Text>
                <Switch value={showGoogleRev} onValueChange={setShowGoogleRev} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink }}>Auto-Send WhatsApp Stamp Receipt</Text>
                <Switch value={sendWhatsappReceipt} onValueChange={setSendWhatsappReceipt} />
              </View>

              <Pressable
                onPress={handleSaveLoyalty}
                disabled={savingLoyalty}
                style={{
                  backgroundColor: '#0F172A',
                  paddingVertical: 11,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                  {savingLoyalty ? 'Saving...' : 'Save Loyalty Settings'}
                </Text>
              </Pressable>

              {loyaltyVisitors.length > 0 && (
                <View style={{ marginTop: 4, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'all', label: 'All Guests' },
                        { id: 'regulars', label: 'Regulars (3+)' },
                        { id: 'lapsed', label: 'Not Returned (14d+)' },
                      ] as const
                    ).map((f) => (
                      <Pressable
                        key={f.id}
                        onPress={() => setVisitorFilter(f.id)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          backgroundColor: visitorFilter === f.id ? '#0F172A' : '#F1F5F9',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: visitorFilter === f.id ? '#FFFFFF' : '#475569' }}>
                          {f.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {loyaltyVisitors
                    .filter((v) => {
                      if (visitorFilter === 'regulars') return Boolean(v.isRegular);
                      if (visitorFilter === 'lapsed') return Boolean(v.isLapsed14d);
                      return true;
                    })
                    .slice(0, 8)
                    .map((v) => (
                      <View
                        key={v.customerId}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: '#F8FAFC',
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          borderRadius: 10,
                          padding: 9,
                        }}
                      >
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>
                            {v.name} ({v.phone})
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.muted }}>
                            {v.visitCount} visit{v.visitCount === 1 ? '' : 's'} • {v.stamps}/{v.stampsRequired} stamps
                            {v.isLapsed14d ? ` • ${v.daysSinceLastVisit}d ago` : ''}
                          </Text>
                        </View>
                        {v.activeCoupons.length > 0 ? (
                          <Pressable
                            onPress={() => handleRedeemCoupon(v.customerId, v.activeCoupons[0].code)}
                            disabled={redeemingCode === v.activeCoupons[0].code}
                            style={{
                              backgroundColor: '#059669',
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 8,
                            }}
                          >
                            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                              {redeemingCode === v.activeCoupons[0].code ? '...' : `Redeem ${v.activeCoupons[0].code}`}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ))}
                </View>
              )}

              {loyaltyVisitors.some((v) => v.activeCoupons.length > 0) && (
                <View style={{ marginTop: 4, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9', gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.ink }}>
                    Ready-to-Redeem Customer Coupons
                  </Text>
                  {loyaltyVisitors
                    .filter((v) => v.activeCoupons.length > 0)
                    .slice(0, 5)
                    .map((v) =>
                      v.activeCoupons.map((c) => (
                        <View
                          key={`${v.customerId}-${c.code}`}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            backgroundColor: '#FFFBEB',
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                            borderRadius: 10,
                            padding: 9,
                          }}
                        >
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>
                              {v.name} ({v.phone})
                            </Text>
                            <Text style={{ fontSize: 11, color: '#92400E' }}>
                              {c.code} • {c.rewardTitle}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => handleRedeemCoupon(v.customerId, c.code)}
                            disabled={redeemingCode === c.code}
                            style={{
                              backgroundColor: '#059669',
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 8,
                            }}
                          >
                            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                              {redeemingCode === c.code ? '...' : 'Redeem'}
                            </Text>
                          </Pressable>
                        </View>
                      )),
                    )}
                </View>
              )}
            </Card>
            </>
          ) : null}
        </View>
      )}

      <Modal
        visible={printPreviewOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPrintPreviewOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              gap: 14,
              maxHeight: '90%',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>
                  Print-Ready Standee Studio
                </Text>
                <Text style={{ fontSize: 12, color: colors.brand, fontWeight: '700', marginTop: 2 }}>
                  {currentTemplate.name} • {selectedSize.toUpperCase()} (300 DPI Vector)
                </Text>
              </View>
              <Pressable onPress={() => setPrintPreviewOpen(false)} hitSlop={10} style={{ padding: 4 }}>
                <MaterialIcons name="close" size={24} color={colors.muted} />
              </Pressable>
            </View>

            {/* Visual Mini Standee Card Preview */}
            <View
              style={{
                alignItems: 'center',
                backgroundColor: currentTemplate.bgColor,
                borderRadius: 16,
                borderWidth: 1.5,
                borderColor: currentTemplate.cardBorder,
                padding: 14,
                gap: 8,
              }}
            >
              {selectedTemplateId === 'google_grexa_standee' ? (
                <View style={{ flexDirection: 'row', height: 4, width: '100%', borderRadius: 2, overflow: 'hidden' }}>
                  <View style={{ flex: 1, backgroundColor: '#EA4335' }} />
                  <View style={{ flex: 1, backgroundColor: '#FBBC05' }} />
                  <View style={{ flex: 1, backgroundColor: '#34A853' }} />
                  <View style={{ flex: 1, backgroundColor: '#4285F4' }} />
                </View>
              ) : null}

              <Text style={{ fontSize: 15, fontWeight: '800', color: currentTemplate.themeColor }}>
                {data?.businessName}
              </Text>

              <View
                style={{
                  backgroundColor: '#FFFFFF',
                  paddingVertical: 5,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: currentTemplate.cardBorder,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: currentTemplate.textColor }}>
                  {headline}
                </Text>
              </View>

              {activeQrDataUrl ? (
                <Image
                  source={{ uri: activeQrDataUrl }}
                  style={{ width: 110, height: 110, borderRadius: 10, backgroundColor: '#FFFFFF' }}
                  resizeMode="contain"
                />
              ) : null}

              {showRating ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ fontSize: 11, color: '#FBBC05' }}>★★★★★</Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: currentTemplate.textColor }}>
                    {(data?.rating || 5.0).toFixed(1)} ★ ({data?.totalReviews || 0} reviews)
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Target Destination Chip */}
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 12,
                padding: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <MaterialIcons name="qr-code-2" size={18} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: '#64748B' }}>
                  QR DESTINATION: {qrTarget === 'review' ? 'GOOGLE REVIEW' : qrTarget === 'page' ? 'STORE PAGE' : 'GOOGLE MAPS'}
                </Text>
                <Text style={{ fontSize: 11.5, color: '#0F172A', fontWeight: '600' }} numberOfLines={1}>
                  {activeTargetUrl || data?.reviewUrl}
                </Text>
              </View>
            </View>

            {/* 3 Clear Action Buttons */}
            <View style={{ gap: 8 }}>
              {/* Button 1: Open System Print */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open print page or save PDF"
                onPress={() => {
                  setPrintPreviewOpen(false);
                  void handleOpenPrintPage();
                }}
                style={{
                  backgroundColor: colors.brand,
                  borderRadius: 14,
                  paddingVertical: 13,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <MaterialIcons name="print" size={20} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                  Open Print Page / Save PDF
                </Text>
              </Pressable>

              {/* Button 2: Share Standee File & Direct Link */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share standee file and link"
                onPress={() => {
                  setPrintPreviewOpen(false);
                  void handleShareStandee();
                }}
                style={{
                  backgroundColor: '#0F172A',
                  borderRadius: 14,
                  paddingVertical: 12,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <MaterialIcons name="share" size={18} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>
                  Share Standee Graphic & PDF Link
                </Text>
              </Pressable>

              {/* Button 3: Share QR Target Link */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share target link only"
                onPress={() => {
                  setPrintPreviewOpen(false);
                  void handleShareLink();
                }}
                style={{
                  backgroundColor: '#F1F5F9',
                  borderRadius: 14,
                  paddingVertical: 11,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <MaterialIcons name="link" size={18} color={colors.ink} />
                <Text style={{ color: colors.ink, fontSize: 13, fontWeight: '700' }}>
                  Copy / Share Direct Link Instead
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
