'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  BarChart3,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Palette,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Share2,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/client-auth';
import { buildUpiDeepLink, isValidUpiId, sanitizeUpiId } from '@/lib/upi-qr';
import {
  BioSetupGuideCard,
  PageAnalyticsChartAndLinks,
  SortableLinksList,
} from '@/components/bgos/studio-dnd-and-analytics';
import { useAppStore } from '@/store/app-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  BgosButtonStyle,
  BgosCustomLink,
  BgosCustomLinkIcon,
  BgosMediaEmbed,
  BgosPageAnalyticsSummary,
  BgosPagePaymentConfig,
  BgosPageTheme,
  BgosPageVisibility,
  BgosPageWallpaper,
  BgosSocialProfiles,
  BgosWorkspace,
} from '../../../shared/bgos-contracts';

type StudioTab = 'links' | 'design' | 'info' | 'analytics' | 'share';

const THEME_OPTIONS: Array<{
  id: BgosPageTheme;
  name: string;
  desc: string;
  previewBg: string;
  previewCard: string;
}> = [
  {
    id: 'classic',
    name: 'Classic Hub',
    desc: 'Balanced business website + quick links',
    previewBg: '#f8fafc',
    previewCard: '#ffffff',
  },
  {
    id: 'bio_card',
    name: 'Bio Card (Linktree)',
    desc: 'Centered avatar, gradient backdrop & clean link pills',
    previewBg: '#f3e8ff',
    previewCard: '#ffffff',
  },
  {
    id: 'link_hub',
    name: 'Link Hub + Store',
    desc: 'Mobile-first link stack above your business storefront',
    previewBg: '#ecfdf5',
    previewCard: '#ffffff',
  },
  {
    id: 'dark_luxe',
    name: 'Dark Luxe Studio',
    desc: 'High-contrast dark mode for salons & studios',
    previewBg: '#090d16',
    previewCard: '#111827',
  },
  {
    id: 'minimal_warm',
    name: 'Minimal Warm',
    desc: 'Editorial warmth for clinics, cafés & boutiques',
    previewBg: '#faf7f2',
    previewCard: '#ffffff',
  },
];

const WALLPAPER_OPTIONS: Array<{ id: BgosPageWallpaper; label: string; swatch: string }> = [
  { id: 'default', label: 'Theme Default', swatch: '#f1f5f9' },
  { id: 'lavender_aura', label: 'Soft Lavender Aura', swatch: '#ede9fe' },
  { id: 'emerald_glow', label: 'Emerald Mint', swatch: '#d1fae5' },
  { id: 'sunset_blush', label: 'Sunset Blush', swatch: '#ffedd5' },
  { id: 'midnight_glass', label: 'Midnight Indigo', swatch: '#1e1b4b' },
];

const BUTTON_STYLES: Array<{ id: BgosButtonStyle; label: string }> = [
  { id: 'rounded', label: 'Rounded Card' },
  { id: 'pill', label: 'Full Pill' },
  { id: 'outline', label: 'Clean Outline' },
  { id: 'soft', label: 'Soft Tint' },
];

const ACCENT_PRESETS = [
  '#009F50',
  '#0F766E',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#EA580C',
  '#DC2626',
  '#0F172A',
];

const ICON_OPTIONS: Array<{ value: BgosCustomLinkIcon; label: string }> = [
  { value: 'link', label: 'Link' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'phone', label: 'Call' },
  { value: 'calendar', label: 'Booking' },
  { value: 'shopping_bag', label: 'Store / Bag' },
  { value: 'gift', label: 'Offer / Gift' },
  { value: 'file_text', label: 'Menu / PDF' },
  { value: 'utensils', label: 'Food Menu' },
  { value: 'video', label: 'Video' },
  { value: 'credit_card', label: 'Payment' },
  { value: 'map_pin', label: 'Directions' },
  { value: 'star', label: 'Review' },
  { value: 'sparkles', label: 'Highlight' },
  { value: 'globe', label: 'Website' },
  { value: 'mail', label: 'Email' },
  { value: 'app_store', label: 'App Store' },
  { value: 'play_store', label: 'Google Play' },
  { value: 'app_gallery', label: 'AppGallery' },
  { value: 'spotify', label: 'Spotify / Audio' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'threads', label: 'Threads' },
  { value: 'pinterest', label: 'Pinterest' },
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

export function BgosBusinessPageStudio() {
  const setCurrentView = useAppStore((s) => s.setCurrentView);
  const [tab, setTab] = useState<StudioTab>('links');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workspace, setWorkspace] = useState<BgosWorkspace | null>(null);

  // Page config form state
  const [businessName, setBusinessName] = useState('');
  const [tagline, setTagline] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [publicSlug, setPublicSlug] = useState('');
  const [slugCheckMsg, setSlugCheckMsg] = useState<string | null>(null);
  const [accentColor, setAccentColor] = useState('#009F50');
  const [theme, setTheme] = useState<BgosPageTheme>('classic');
  const [websiteTemplate, setWebsiteTemplate] = useState<string>('original');
  const [previewMode, setPreviewMode] = useState<'computer' | 'phone'>('computer');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [savingWebsiteTpl, setSavingWebsiteTpl] = useState(false);
  const [designSaveState, setDesignSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const designSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const accentHexDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wallpaper, setWallpaper] = useState<BgosPageWallpaper>('default');
  const [buttonStyle, setButtonStyle] = useState<BgosButtonStyle>('rounded');
  const [onlineBookingEnabled, setOnlineBookingEnabled] = useState(true);
  const [visibility, setVisibility] = useState<BgosPageVisibility>(DEFAULT_VISIBILITY);

  const [customLinks, setCustomLinks] = useState<BgosCustomLink[]>([]);
  const [mediaEmbeds, setMediaEmbeds] = useState<BgosMediaEmbed[]>([]);
  const [socialProfiles, setSocialProfiles] = useState<BgosSocialProfiles>({});
  const [paymentConfig, setPaymentConfig] = useState<BgosPagePaymentConfig>({
    enabled: false,
    label: 'Pay Now / UPI',
    upiId: '',
    paymentUrl: '',
    note: '',
    suggestedAmount: null,
  });

  // Add-link draft
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkSubtitle, setNewLinkSubtitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkIcon, setNewLinkIcon] = useState<BgosCustomLinkIcon>('link');
  const [newLinkBadge, setNewLinkBadge] = useState('');
  const [newLinkFeatured, setNewLinkFeatured] = useState(false);
  const [newLinkStartAt, setNewLinkStartAt] = useState('');
  const [newLinkEndAt, setNewLinkEndAt] = useState('');

  // Add-embed draft
  const [newEmbedTitle, setNewEmbedTitle] = useState('');
  const [newEmbedUrl, setNewEmbedUrl] = useState('');

  // Analytics state
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30>(30);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analytics, setAnalytics] = useState<BgosPageAnalyticsSummary | null>(null);

  // Share QR
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Short Links (Bitly / Linktree short URLs on bgos.site/<code>)
  const [shortUrls, setShortUrls] = useState<
    Array<{
      id: string;
      code: string;
      type: 'redirect' | 'bio' | 'vcard' | 'review';
      targetUrl?: string | null;
      label?: string | null;
      clicks: number;
      shortUrl: string;
    }>
  >([]);
  const [shortType, setShortType] = useState<'redirect' | 'bio' | 'vcard' | 'review'>('redirect');
  const [shortCode, setShortCode] = useState('');
  const [shortTargetUrl, setShortTargetUrl] = useState('');
  const [shortLabel, setShortLabel] = useState('');
  const [savingShortUrl, setSavingShortUrl] = useState(false);

  const loadShortUrls = useCallback(async () => {
    try {
      const res = await authFetch('/api/bgos/short-urls');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.shortUrls)) {
        setShortUrls(data.shortUrls);
      }
    } catch {}
  }, []);

  const hydrateFromWorkspace = useCallback((ws: BgosWorkspace) => {
    setWorkspace(ws);
    const cfg = ws.bookingPageConfig || {};
    setBusinessName(cfg.businessName || ws.name || '');
    setTagline(cfg.tagline || cfg.headline || '');
    setSeoDescription(cfg.seoDescription || '');
    setPhone(cfg.phone || '');
    setWhatsapp(cfg.whatsapp || '');
    setEmail(cfg.email || '');
    setWebsite(cfg.website || '');
    setAddress(cfg.address || '');
    setPublicSlug(cfg.publicSlug || ws.publicSlug || '');
    setAccentColor(cfg.accentColor || '#009F50');
    setTheme(cfg.theme || 'classic');
    setWebsiteTemplate(ws.websiteTemplate || 'original');
    setWallpaper(cfg.wallpaper || 'default');
    setButtonStyle(cfg.buttonStyle || 'rounded');
    setOnlineBookingEnabled(cfg.onlineBookingEnabled ?? true);
    setVisibility({ ...DEFAULT_VISIBILITY, ...(cfg.pageVisibility || {}) });
    setCustomLinks(Array.isArray(cfg.customLinks) ? cfg.customLinks : []);
    setMediaEmbeds(Array.isArray(cfg.mediaEmbeds) ? cfg.mediaEmbeds : []);
    setSocialProfiles(ws.socialProfiles || {});
    setPaymentConfig({
      enabled: Boolean(cfg.paymentConfig?.enabled),
      label: cfg.paymentConfig?.label || 'Pay Now / UPI',
      upiId: cfg.paymentConfig?.upiId || '',
      paymentUrl: cfg.paymentConfig?.paymentUrl || '',
      note: cfg.paymentConfig?.note || '',
      suggestedAmount: cfg.paymentConfig?.suggestedAmount ?? null,
    });
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/bgos/workspace');
      if (!res.ok) throw new Error('Failed to load workspace');
      const data: BgosWorkspace = await res.json();
      hydrateFromWorkspace(data);
    } catch (err: any) {
      toast.error(err?.message || 'Could not load Business Page Studio');
    } finally {
      setLoading(false);
    }
  }, [hydrateFromWorkspace]);

  const loadAnalytics = useCallback(async (days: 7 | 30) => {
    setAnalyticsLoading(true);
    try {
      const res = await authFetch(`/api/bgos/business-page/analytics?days=${days}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.analytics) setAnalytics(data.analytics);
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
    void loadShortUrls();
  }, [loadWorkspace, loadShortUrls]);

  const handleCreateShortUrl = async () => {
    if (shortType === 'redirect' && !shortTargetUrl.trim()) {
      toast.error('Enter destination URL for redirect short link');
      return;
    }
    setSavingShortUrl(true);
    try {
      const res = await authFetch('/api/bgos/short-urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: shortType,
          code: shortCode.trim() || undefined,
          targetUrl: shortType === 'redirect' ? shortTargetUrl.trim() : undefined,
          label: shortLabel.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error || 'Could not create short link');
        return;
      }
      toast.success(`Created ${json.shortUrl}`);
      setShortCode('');
      setShortTargetUrl('');
      setShortLabel('');
      await loadShortUrls();
    } catch {
      toast.error('Failed to create short link');
    } finally {
      setSavingShortUrl(false);
    }
  };

  const handleDeleteShortUrl = async (id: string) => {
    try {
      const res = await authFetch(`/api/bgos/short-urls?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed');
      setShortUrls((prev) => prev.filter((item) => item.id !== id));
      toast.success('Short link removed');
    } catch {
      toast.error('Could not delete short link');
    }
  };

  useEffect(() => {
    if (tab === 'analytics') {
      void loadAnalytics(analyticsDays);
    }
  }, [tab, analyticsDays, loadAnalytics]);

  const resolvedSlug = useMemo(
    () => (publicSlug || workspace?.publicSlug || '').trim(),
    [publicSlug, workspace?.publicSlug],
  );

  const liveUrl = useMemo(() => {
    const slug = resolvedSlug || 'your-business';
    return `https://${slug}.bgos.site`;
  }, [resolvedSlug]);

  const iframePreviewUrl = useMemo(() => {
    if (!resolvedSlug) return null;
    return `/b/${encodeURIComponent(resolvedSlug)}?preview=1&v=${previewNonce}`;
  }, [resolvedSlug, previewNonce]);

  const queueDesignAutoSave = useCallback(
    (patch: {
      websiteTemplate?: string;
      bookingPageConfig?: {
        theme?: BgosPageTheme;
        wallpaper?: BgosPageWallpaper;
        buttonStyle?: BgosButtonStyle;
        accentColor?: string;
      };
    }) => {
      setDesignSaveState('saving');
      designSaveChainRef.current = designSaveChainRef.current
        .catch(() => {})
        .then(async () => {
          try {
            const res = await authFetch('/api/bgos/workspace', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(patch),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(data?.error || 'Could not save design setting');
            }
            if (data?.workspace) {
              setWorkspace(data.workspace);
            }
            setPreviewNonce((n) => n + 1);
            setDesignSaveState('saved');
          } catch (err: any) {
            setDesignSaveState('idle');
            toast.error(err?.message || 'Failed to save design change');
          }
        });
      return designSaveChainRef.current;
    },
    [],
  );

  const handleSelectWebsiteTemplate = useCallback(
    async (tplId: string, tplName: string) => {
      setWebsiteTemplate(tplId);
      setSavingWebsiteTpl(true);
      try {
        await queueDesignAutoSave({
          websiteTemplate: tplId,
          bookingPageConfig: { accentColor },
        });
        toast.success(`Website template set to ${tplName}`);
      } finally {
        setSavingWebsiteTpl(false);
      }
    },
    [accentColor, queueDesignAutoSave],
  );

  const handleSelectBioTheme = useCallback(
    (nextTheme: BgosPageTheme) => {
      setTheme(nextTheme);
      const needsTemplateSwitch = websiteTemplate !== 'original';
      if (needsTemplateSwitch) {
        setWebsiteTemplate('original');
      }
      void queueDesignAutoSave({
        ...(needsTemplateSwitch ? { websiteTemplate: 'original' } : {}),
        bookingPageConfig: { theme: nextTheme },
      });
    },
    [queueDesignAutoSave, websiteTemplate],
  );

  const handleSelectWallpaper = useCallback(
    (nextWallpaper: BgosPageWallpaper) => {
      setWallpaper(nextWallpaper);
      const needsTemplateSwitch = websiteTemplate !== 'original';
      if (needsTemplateSwitch) {
        setWebsiteTemplate('original');
      }
      void queueDesignAutoSave({
        ...(needsTemplateSwitch ? { websiteTemplate: 'original' } : {}),
        bookingPageConfig: { wallpaper: nextWallpaper },
      });
    },
    [queueDesignAutoSave, websiteTemplate],
  );

  const handleSelectButtonStyle = useCallback(
    (nextButtonStyle: BgosButtonStyle) => {
      setButtonStyle(nextButtonStyle);
      const needsTemplateSwitch = websiteTemplate !== 'original';
      if (needsTemplateSwitch) {
        setWebsiteTemplate('original');
      }
      void queueDesignAutoSave({
        ...(needsTemplateSwitch ? { websiteTemplate: 'original' } : {}),
        bookingPageConfig: { buttonStyle: nextButtonStyle },
      });
    },
    [queueDesignAutoSave, websiteTemplate],
  );

  const handleAccentColorChange = useCallback(
    (rawColor: string, immediate = false) => {
      setAccentColor(rawColor);
      if (accentHexDebounceRef.current) {
        clearTimeout(accentHexDebounceRef.current);
        accentHexDebounceRef.current = null;
      }
      const cleanHex = rawColor.trim();
      if (!/^#[0-9a-f]{6}$/i.test(cleanHex)) return;
      if (immediate) {
        void queueDesignAutoSave({
          bookingPageConfig: { accentColor: cleanHex },
        });
      } else {
        accentHexDebounceRef.current = setTimeout(() => {
          void queueDesignAutoSave({
            bookingPageConfig: { accentColor: cleanHex },
          });
        }, 350);
      }
    },
    [queueDesignAutoSave],
  );

  useEffect(() => {
    return () => {
      if (accentHexDebounceRef.current) {
        clearTimeout(accentHexDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!liveUrl) return;
    QRCode.toDataURL(liveUrl, { width: 320, margin: 2 })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [liveUrl]);

  const planStatus = String(workspace?.plan?.status || '').toLowerCase();
  const isTrialOrFreeExpired = planStatus === 'expired' || planStatus === 'trial_expired';

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const payload = {
        websiteTemplate,
        socialProfiles: {
          instagram: socialProfiles.instagram || '',
          youtube: socialProfiles.youtube || '',
          facebook: socialProfiles.facebook || '',
          linkedin: socialProfiles.linkedin || '',
          twitter: socialProfiles.twitter || '',
          threads: socialProfiles.threads || '',
          spotify: socialProfiles.spotify || '',
          pinterest: socialProfiles.pinterest || '',
        },
        bookingPageConfig: {
          businessName: businessName.trim() || undefined,
          tagline: tagline.trim(),
          seoDescription: seoDescription.trim(),
          phone: phone.trim(),
          whatsapp: whatsapp.trim(),
          email: email.trim(),
          website: website.trim(),
          address: address.trim(),
          accentColor,
          theme,
          wallpaper,
          buttonStyle,
          onlineBookingEnabled,
          ...(publicSlug.trim() && publicSlug.trim() !== workspace?.publicSlug
            ? { publicSlug: publicSlug.trim() }
            : {}),
          customLinks: customLinks.map((l, idx) => ({ ...l, order: idx })),
          mediaEmbeds: mediaEmbeds.map((m, idx) => ({ ...m, order: idx })),
          paymentConfig: {
            enabled: paymentConfig.enabled,
            label: paymentConfig.label || 'Pay Now / UPI',
            upiId: paymentConfig.upiId || '',
            paymentUrl: paymentConfig.paymentUrl || '',
            note: paymentConfig.note || '',
            suggestedAmount: paymentConfig.suggestedAmount ?? null,
          },
          pageVisibility: visibility,
        },
      };

      const res = await authFetch('/api/bgos/workspace', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save changes');
      }
      toast.success('Business Page updated and published!');
      setSlugCheckMsg(null);
      await loadWorkspace();
      setPreviewNonce((n) => n + 1);
    } catch (err: any) {
      toast.error(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckSlug = async () => {
    const clean = publicSlug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    setPublicSlug(clean);
    if (!clean) return;
    try {
      const res = await authFetch(`/api/bgos/slug/check?slug=${encodeURIComponent(clean)}`);
      const data = await res.json();
      setSlugCheckMsg(
        data.available
          ? `${data.slug || clean}.bgos.site is available`
          : data.reason || 'That subdomain is already taken',
      );
    } catch {
      setSlugCheckMsg('Could not check slug availability');
    }
  };

  const handleAddCustomLink = () => {
    if (!newLinkTitle.trim() || !newLinkUrl.trim()) {
      toast.error('Enter both a button title and destination URL');
      return;
    }
    let normalizedUrl = newLinkUrl.trim();
    if (newLinkIcon === 'credit_card' && isValidUpiId(normalizedUrl)) {
      normalizedUrl = buildUpiDeepLink({
        upiId: sanitizeUpiId(normalizedUrl),
        payeeName: businessName || undefined,
        currency: 'INR',
      });
    }
    const nextItem: BgosCustomLink = {
      id: `lnk_${Date.now().toString(36)}`,
      title: newLinkTitle.trim(),
      ...(newLinkSubtitle.trim() ? { subtitle: newLinkSubtitle.trim() } : {}),
      url: normalizedUrl,
      icon: newLinkIcon,
      ...(newLinkBadge.trim() ? { badge: newLinkBadge.trim() } : {}),
      featured: newLinkFeatured,
      enabled: true,
      startAt: newLinkStartAt || null,
      endAt: newLinkEndAt || null,
      order: customLinks.length,
    };
    setCustomLinks((prev) => [...prev, nextItem]);
    setNewLinkTitle('');
    setNewLinkSubtitle('');
    setNewLinkUrl('');
    setNewLinkBadge('');
    setNewLinkFeatured(false);
    setNewLinkStartAt('');
    setNewLinkEndAt('');
    toast.success('Link added to draft — click Save Changes to publish');
  };

  const handleMoveLink = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= customLinks.length) return;
    setCustomLinks((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((item, i) => ({ ...item, order: i }));
    });
  };

  const handleAddPresetLink = (preset: {
    title: string;
    subtitle: string;
    url: string;
    icon: BgosCustomLinkIcon;
    featured?: boolean;
  }) => {
    setCustomLinks((prev) => [
      ...prev,
      {
        id: `lnk_${Date.now().toString(36)}`,
        title: preset.title,
        subtitle: preset.subtitle,
        url: preset.url,
        icon: preset.icon,
        featured: Boolean(preset.featured),
        enabled: true,
        order: prev.length,
      },
    ]);
    toast.success(`Added "${preset.title}"`);
  };

  const handleAddMediaEmbed = () => {
    if (!newEmbedUrl.trim()) {
      toast.error('Paste a YouTube, Shorts, Instagram Reel, or Vimeo link');
      return;
    }
    setMediaEmbeds((prev) => [
      ...prev,
      {
        id: `med_${Date.now().toString(36)}`,
        type: newEmbedUrl.includes('instagram.com') ? 'instagram' : 'youtube',
        title: newEmbedTitle.trim() || 'Featured Video',
        url: newEmbedUrl.trim(),
        embedUrl: newEmbedUrl.trim(),
        enabled: true,
        order: prev.length,
      },
    ]);
    setNewEmbedTitle('');
    setNewEmbedUrl('');
    toast.success('Media added — click Save Changes to validate & publish');
  };

  const handleCopyLiveUrl = async () => {
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopiedUrl(true);
      toast.success('Link copied!');
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {}
  };

  if (loading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading Business Page Studio...
      </div>
    );
  }

  const activeLinksPreview = customLinks.filter((l) => l.enabled !== false).slice(0, 6);
  const isPreviewDark = (!isTrialOrFreeExpired && theme === 'dark_luxe') || wallpaper === 'midnight_glass';
  const isPreviewWarm = !isTrialOrFreeExpired && theme === 'minimal_warm';
  const isPreviewBioCard = theme === 'bio_card';

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
              Business Page Studio
            </h1>
            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold">
              {isTrialOrFreeExpired ? 'Free Link Card Mode' : 'Full Smart Page Active'}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
            One link for your entire business — customize links, themes, social icons, embeds, UPI pay &amp; live analytics at{' '}
            <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-600 hover:underline">
              {liveUrl}
            </a>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleCopyLiveUrl} className="gap-1.5">
            {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedUrl ? 'Copied' : 'Copy Link'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.open(liveUrl, '_blank')} className="gap-1.5">
            <ExternalLink className="h-3.5 w-3.5" />
            View Live
          </Button>
          <Button
            size="sm"
            onClick={handleSaveAll}
            disabled={saving}
            className="gap-1.5 bg-[#009F50] hover:bg-[#008A45] text-white font-bold"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Changes
          </Button>
        </div>
      </div>

      {/* Option B Notice if Trial Expired / Free Plan */}
      {isTrialOrFreeExpired && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-sm font-bold text-amber-950">
                Your public link is active in Free Basic Link Card mode (`Powered by BGOS`)
              </p>
              <p className="mt-0.5 text-xs text-amber-800">
                Customers can still view your contact details, hours, socials &amp; links. Activate Starter to unlock Custom Themes, UPI QR, Video Embeds, Booking, Storefront, CRM Leads &amp; Click Analytics.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => setCurrentView('billing')}
            className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white font-bold"
          >
            Activate Starter Plan →
          </Button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'links', label: 'Links & Embeds', icon: Link2 },
            { id: 'design', label: 'Themes & Layout', icon: Palette },
            { id: 'info', label: 'Info, Socials & UPI', icon: CreditCard },
            { id: 'analytics', label: 'Page Analytics', icon: BarChart3 },
            { id: 'share', label: 'QR & Sharing', icon: QrCode },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                active
                  ? 'border-[#009F50] bg-[#009F50] text-white shadow-xs'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main Split Editor + Live Phone Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {tab === 'links' && (
            <>
              {/* Quick Presets */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  1-Click Quick Buttons
                </h2>
                <div className="flex flex-wrap gap-2">
                  {whatsapp && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAddPresetLink({
                          title: 'Chat on WhatsApp',
                          subtitle: 'Quick inquiry & instant response',
                          url: `https://wa.me/${whatsapp.replace(/[^\d]/g, '')}`,
                          icon: 'whatsapp',
                          featured: true,
                        })
                      }
                    >
                      + WhatsApp Button
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      handleAddPresetLink({
                        title: 'Book an Appointment',
                        subtitle: 'Pick a time slot online',
                        url: `https://${publicSlug || workspace?.publicSlug || 'business'}.bgos.site/book`,
                        icon: 'calendar',
                        featured: true,
                      })
                    }
                  >
                    + Booking Link
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setVisibility((prev) => ({ ...prev, showPayments: true }));
                      if (paymentConfig.upiId?.trim() || paymentConfig.paymentUrl?.trim()) {
                        setPaymentConfig((p) => ({
                          ...p,
                          enabled: true,
                          label: p.label?.trim() || 'Pay Now / UPI',
                        }));
                        toast.success('Pay Now / UPI enabled — click Save Changes to publish');
                      } else {
                        setTab('info');
                        toast.info('Enter your UPI ID (VPA) or Payment URL below & click Save Changes');
                      }
                    }}
                  >
                    + Pay Now / UPI
                  </Button>
                  {workspace?.links?.review && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAddPresetLink({
                          title: 'Rate Us 5★ on Google',
                          subtitle: 'Share your feedback in 15 seconds',
                          url: workspace.links.review!,
                          icon: 'star',
                        })
                      }
                    >
                      + Google Review Link
                    </Button>
                  )}
                  {workspace?.links?.form && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAddPresetLink({
                          title: 'Request Free Quote / Callback',
                          subtitle: 'Takes under 30 seconds',
                          url: workspace.links.form!,
                          icon: 'file_text',
                        })
                      }
                    >
                      + Intake Form Link
                    </Button>
                  )}
                </div>
              </div>

              {/* Add Custom Link Card */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <h2 className="text-sm font-bold text-foreground">Add Custom Link / Button</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Button Title *</label>
                    <Input
                      value={newLinkTitle}
                      onChange={(e) => setNewLinkTitle(e.target.value)}
                      placeholder="e.g. View Our Menu PDF / Order on Swiggy"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Destination URL *</label>
                    <Input
                      value={newLinkUrl}
                      onChange={(e) => setNewLinkUrl(e.target.value)}
                      placeholder={
                        newLinkIcon === 'credit_card'
                          ? 'https://rzp.io/... or business@okhdfcbank'
                          : 'https://... or wa.me/91...'
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Subtitle (optional)</label>
                    <Input
                      value={newLinkSubtitle}
                      onChange={(e) => setNewLinkSubtitle(e.target.value)}
                      placeholder="Short helper text under title"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">Icon</label>
                      <select
                        value={newLinkIcon}
                        onChange={(e) => setNewLinkIcon(e.target.value as BgosCustomLinkIcon)}
                        className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {ICON_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted-foreground">Badge</label>
                      <Input
                        value={newLinkBadge}
                        onChange={(e) => setNewLinkBadge(e.target.value)}
                        placeholder="NEW / OFFER"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Schedule Start (optional)</label>
                    <Input type="date" value={newLinkStartAt} onChange={(e) => setNewLinkStartAt(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Schedule End (optional)</label>
                    <Input type="date" value={newLinkEndAt} onChange={(e) => setNewLinkEndAt(e.target.value)} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <Switch checked={newLinkFeatured} onCheckedChange={setNewLinkFeatured} />
                    Highlight as Featured CTA Button
                  </label>
                  <Button size="sm" onClick={handleAddCustomLink} className="gap-1.5 bg-[#009F50] hover:bg-[#008A45] text-white">
                    <Plus className="h-3.5 w-3.5" /> Add Link
                  </Button>
                </div>
              </div>

              {/* Existing Links List */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-foreground">Your Links ({customLinks.length})</h2>
                  <span className="text-xs text-muted-foreground">Drag grip handle to reorder · Save Changes to publish</span>
                </div>
                {customLinks.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No custom links yet. Add links above or use 1-Click Quick Buttons.
                  </p>
                ) : (
                  <SortableLinksList
                    links={customLinks}
                    onReorder={(next) => setCustomLinks(next)}
                    onMove={handleMoveLink}
                    onToggle={(id, val) =>
                      setCustomLinks((prev) =>
                        prev.map((it) => (it.id === id ? { ...it, enabled: val } : it)),
                      )
                    }
                    onDelete={(id) =>
                      setCustomLinks((prev) => prev.filter((it) => it.id !== id))
                    }
                  />
                )}
              </div>

              {/* Media Embeds Manager */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Play className="h-4 w-4 text-emerald-600" />
                  YouTube &amp; Instagram Reel Embeds
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    value={newEmbedTitle}
                    onChange={(e) => setNewEmbedTitle(e.target.value)}
                    placeholder="Video Title (e.g. Salon Tour)"
                  />
                  <div className="flex gap-2">
                    <Input
                      value={newEmbedUrl}
                      onChange={(e) => setNewEmbedUrl(e.target.value)}
                      placeholder="https://youtube.com/... or instagram.com/reel/..."
                    />
                    <Button size="sm" variant="outline" onClick={handleAddMediaEmbed}>Add</Button>
                  </div>
                </div>
                {mediaEmbeds.length > 0 && (
                  <div className="space-y-2">
                    {mediaEmbeds.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-foreground truncate">{m.title}</p>
                          <p className="truncate text-muted-foreground">{m.url}</p>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setMediaEmbeds((prev) => prev.filter((x) => x.id !== m.id))}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Short Links Manager (bgos.site/<code>) */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Link2 className="h-4 w-4 text-emerald-600" />
                      Custom Short Links (<span className="font-mono text-xs">bgos.site/code</span>)
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Works without Google Business Profile — shorten any URL, share your Bio card, or link a vCard with click tracking.
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px]">
                    {shortUrls.length} links
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: 'redirect', label: 'URL Redirect' },
                      { id: 'bio', label: 'Bio Card' },
                      { id: 'vcard', label: 'Save Contact' },
                      { id: 'review', label: 'Review Link' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setShortType(opt.id)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                        shortType === opt.id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-center rounded-md border border-input bg-background overflow-hidden">
                    <span className="px-2.5 text-xs font-mono text-muted-foreground bg-muted/50 h-9 flex items-center border-r">
                      bgos.site/
                    </span>
                    <Input
                      value={shortCode}
                      onChange={(e) => setShortCode(e.target.value.toLowerCase())}
                      placeholder="custom-alias (optional)"
                      className="h-9 border-0 focus-visible:ring-0 font-mono text-xs"
                    />
                  </div>
                  <Input
                    value={shortLabel}
                    onChange={(e) => setShortLabel(e.target.value)}
                    placeholder="Label (e.g. Summer Promo)"
                    className="h-9 text-xs"
                  />
                </div>

                {shortType === 'redirect' && (
                  <Input
                    value={shortTargetUrl}
                    onChange={(e) => setShortTargetUrl(e.target.value)}
                    placeholder="Destination URL (https://...)"
                    className="h-9 text-xs"
                  />
                )}

                <Button
                  type="button"
                  size="sm"
                  onClick={handleCreateShortUrl}
                  disabled={savingShortUrl}
                  className="bg-[#009F50] hover:bg-emerald-700 text-xs font-semibold"
                >
                  {savingShortUrl ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1.5 h-3.5 w-3.5" />}
                  Create Short Link
                </Button>

                {shortUrls.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-border">
                    {shortUrls.map((su) => (
                      <div
                        key={su.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <a
                              href={su.shortUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono font-bold text-emerald-700 hover:underline truncate"
                            >
                              {su.shortUrl.replace(/^https?:\/\//, '')}
                            </a>
                            <Badge variant="secondary" className="text-[10px]">
                              {su.type}
                            </Badge>
                            <span className="text-[10px] text-muted-foreground">{su.clicks} clicks</span>
                          </div>
                          {(su.label || su.targetUrl) && (
                            <p className="truncate text-[11px] text-muted-foreground">
                              {su.label ? `${su.label} · ` : ''}
                              {su.targetUrl || ''}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              void navigator.clipboard?.writeText(su.shortUrl);
                              toast.success('Copied short link');
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => void handleDeleteShortUrl(su.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'design' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Website Template</h2>
                    <p className="text-[11px] text-muted-foreground">Choose how your live site looks at {liveUrl.replace('https://', '')}</p>
                  </div>
                  {savingWebsiteTpl && <Loader2 className="h-4 w-4 animate-spin text-[#009F50]" />}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {[
                    { id: 'clean', name: 'Clean', desc: 'Spacious, photo beside heading', bg: '#ffffff', bar: '#2563EB' },
                    { id: 'elegant', name: 'Elegant', desc: 'Serif headings & fine lines', bg: '#FAF8F5', bar: '#1C1917' },
                    { id: 'bold', name: 'Bold', desc: 'Strong headings over dark hero', bg: '#141414', bar: '#FACC15' },
                    { id: 'warm', name: 'Warm', desc: 'Rounded shapes & friendly type', bg: '#FFFBF5', bar: '#D97706' },
                    { id: 'direct', name: 'Direct', desc: 'Phone & hours front and center', bg: '#F8FAFC', bar: '#009F50' },
                    { id: 'gallery', name: 'Gallery', desc: 'Leads with your photos', bg: '#0A0A0A', bar: '#38BDF8' },
                    { id: 'original', name: 'Original look', desc: 'Classic BGOS smart bio page', bg: '#F1F5F9', bar: '#0F172A' },
                  ].map((tpl) => {
                    const selected = websiteTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => void handleSelectWebsiteTemplate(tpl.id, tpl.name)}
                        className={`rounded-xl border p-3 text-left transition-all ${
                          selected ? 'border-[#009F50] ring-2 ring-[#009F50]/20 bg-emerald-50/30' : 'border-border hover:bg-muted/40'
                        }`}
                      >
                        <div className="h-12 w-full rounded-md border border-slate-300/60 p-1.5 flex flex-col justify-between mb-2" style={{ backgroundColor: tpl.bg }}>
                          <div className="h-1.5 w-10 rounded-full" style={{ backgroundColor: tpl.bar }} />
                          <div className="flex gap-1">
                            <div className="h-2.5 w-8 rounded-sm opacity-30 bg-current" />
                            <div className="h-2.5 w-5 rounded-sm" style={{ backgroundColor: tpl.bar }} />
                          </div>
                        </div>
                        <p className="text-xs font-bold text-foreground">{tpl.name}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted-foreground leading-snug">{tpl.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Bio Card Theme & Brand Colors</h2>
                    <p className="text-[11px] text-muted-foreground">
                      Changes auto-save automatically. Selecting a Bio Card Theme, Wallpaper, or Button Style switches layout to Original look.
                    </p>
                  </div>
                  {designSaveState === 'saving' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                      <Loader2 className="h-3 w-3 animate-spin" /> Saving...
                    </span>
                  )}
                  {designSaveState === 'saved' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                      <Check className="h-3 w-3" /> Auto-saved
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {THEME_OPTIONS.map((t) => {
                    const selected = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectBioTheme(t.id)}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                          selected ? 'border-[#009F50] ring-2 ring-[#009F50]/20 bg-emerald-50/40' : 'border-border hover:bg-muted/40'
                        }`}
                      >
                        <div
                          className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 flex items-center justify-center"
                          style={{ backgroundColor: t.previewBg }}
                        >
                          <div className="h-5 w-7 rounded border border-slate-300/60" style={{ backgroundColor: t.previewCard }} />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-foreground">{t.name}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{t.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="mb-2 block text-xs font-bold text-foreground">Backdrop Wallpaper</label>
                  <div className="flex flex-wrap gap-2">
                    {WALLPAPER_OPTIONS.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleSelectWallpaper(w.id)}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          wallpaper === w.id
                            ? 'border-[#009F50] ring-2 ring-[#009F50]/20 bg-emerald-50/40'
                            : 'border-border bg-background text-foreground'
                        }`}
                      >
                        <span className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: w.swatch }} />
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-bold text-foreground">Button Style</label>
                  <div className="flex flex-wrap gap-2">
                    {BUTTON_STYLES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleSelectButtonStyle(b.id)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                          buttonStyle === b.id
                            ? 'border-[#009F50] bg-[#009F50] text-white'
                            : 'border-border bg-background text-foreground'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-bold text-foreground">Brand Accent Color (auto-saves)</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => handleAccentColorChange(hex, true)}
                        className={`h-8 w-8 rounded-full border-2 ${accentColor.toLowerCase() === hex.toLowerCase() ? 'border-slate-900 scale-110' : 'border-white shadow-xs'}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Select color ${hex}`}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Pick custom accent color"
                      value={/^#[0-9a-f]{6}$/i.test(accentColor.trim()) ? accentColor.trim() : '#009F50'}
                      onChange={(e) => handleAccentColorChange(e.target.value, false)}
                      className="h-8 w-9 cursor-pointer rounded-md border border-border bg-background p-0.5"
                    />
                    <Input
                      value={accentColor}
                      onChange={(e) => handleAccentColorChange(e.target.value, false)}
                      className="w-28 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-foreground">Custom Subdomain (<span className="font-mono text-xs">{publicSlug || 'your-business'}.bgos.site</span>)</h2>
                  <a
                    href={liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Preview ↗
                  </a>
                </div>
                <div className="flex gap-2">
                  <div className="flex flex-1 items-center rounded-md border border-input bg-background overflow-hidden">
                    <Input
                      value={publicSlug}
                      onChange={(e) => setPublicSlug(e.target.value)}
                      placeholder="rahul-salon"
                      className="border-0 focus-visible:ring-0"
                    />
                    <span className="px-2.5 text-xs font-mono text-muted-foreground bg-muted/50 h-full flex items-center border-l">
                      .bgos.site
                    </span>
                  </div>
                  <Button variant="outline" size="sm" onClick={handleCheckSlug}>Check Availability</Button>
                </div>
                {slugCheckMsg && <p className="text-xs font-medium text-emerald-700">{slugCheckMsg}</p>}
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Visible Sections</h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      ['published', 'Page Published Publicly'],
                      ['showCustomLinks', 'Custom Links Block'],
                      ['showSocialLinks', 'Hero Social Icons'],
                      ['showPayments', 'Pay / UPI Button'],
                      ['showMediaEmbeds', 'YouTube / Reel Embeds'],
                      ['showServices', 'Services & Prices'],
                      ['showProducts', 'Product Storefront'],
                      ['showReviews', 'Google Reviews'],
                      ['showPhotos', 'Photo Gallery'],
                      ['showInquiryForm', 'Lead & Quote Form'],
                      ['showVipSignup', '1-Tap VIP / Offer Alerts'],
                      ['showChatbot', 'AI Business Assistant'],
                      ['showHours', 'Business Hours'],
                    ] as Array<[keyof BgosPageVisibility, string]>
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-xs font-semibold">
                      <span>{label}</span>
                      <Switch
                        checked={visibility[key] !== false}
                        onCheckedChange={(v) => setVisibility((prev) => ({ ...prev, [key]: v }))}
                      />
                    </label>
                  ))}
                  <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-xs font-semibold">
                    <span>Allow Online Appointment Booking</span>
                    <Switch checked={onlineBookingEnabled} onCheckedChange={setOnlineBookingEnabled} />
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === 'info' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Business Profile Details</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Display Business Name</label>
                    <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Tagline / Bio Line</label>
                    <Input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Look good. Feel confident." />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Phone</label>
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">WhatsApp Number</label>
                    <Input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Email</label>
                    <Input value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Website</label>
                    <Input value={website} onChange={(e) => setWebsite(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">Address</label>
                  <Input value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">About Description</label>
                  <textarea
                    rows={3}
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-bold text-foreground">Social Media Links (Shown in Hero)</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input value={socialProfiles.instagram || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, instagram: e.target.value }))} placeholder="Instagram URL" />
                  <Input value={socialProfiles.youtube || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, youtube: e.target.value }))} placeholder="YouTube URL" />
                  <Input value={socialProfiles.facebook || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, facebook: e.target.value }))} placeholder="Facebook URL" />
                  <Input value={socialProfiles.linkedin || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, linkedin: e.target.value }))} placeholder="LinkedIn URL" />
                  <Input value={socialProfiles.twitter || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, twitter: e.target.value }))} placeholder="X / Twitter URL" />
                  <Input value={socialProfiles.threads || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, threads: e.target.value }))} placeholder="Threads URL" />
                  <Input value={socialProfiles.spotify || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, spotify: e.target.value }))} placeholder="Spotify / Podcast URL" />
                  <Input value={socialProfiles.pinterest || ''} onChange={(e) => setSocialProfiles((s) => ({ ...s, pinterest: e.target.value }))} placeholder="Pinterest URL" />
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Direct UPI &amp; Payment Button</h2>
                    <p className="text-xs text-muted-foreground">Let visitors scan your UPI QR or open any payment link</p>
                  </div>
                  <Switch
                    checked={paymentConfig.enabled}
                    onCheckedChange={(val) => setPaymentConfig((p) => ({ ...p, enabled: val }))}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Button Label</label>
                    <Input value={paymentConfig.label} onChange={(e) => setPaymentConfig((p) => ({ ...p, label: e.target.value }))} placeholder="Pay via UPI" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">UPI ID (VPA)</label>
                    <Input
                      value={paymentConfig.upiId || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPaymentConfig((p) => ({
                          ...p,
                          upiId: val,
                          enabled:
                            p.enabled ||
                            (!p.upiId?.trim() && !p.paymentUrl?.trim() && Boolean(val.trim())),
                        }));
                      }}
                      placeholder="business@okhdfcbank"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">External Payment URL (optional)</label>
                    <Input
                      value={paymentConfig.paymentUrl || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPaymentConfig((p) => ({
                          ...p,
                          paymentUrl: val,
                          enabled:
                            p.enabled ||
                            (!p.upiId?.trim() && !p.paymentUrl?.trim() && Boolean(val.trim())),
                        }));
                      }}
                      placeholder="https://rzp.io/..."
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted-foreground">Suggested Amount (optional)</label>
                    <Input
                      type="number"
                      value={paymentConfig.suggestedAmount ?? ''}
                      onChange={(e) =>
                        setPaymentConfig((p) => ({
                          ...p,
                          suggestedAmount: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                      placeholder="499"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'analytics' && (
            <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Public Page Analytics</h2>
                  <p className="text-xs text-muted-foreground">Privacy-safe page views, traffic sources &amp; conversion clicks</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant={analyticsDays === 7 ? 'default' : 'outline'} onClick={() => setAnalyticsDays(7)}>7D</Button>
                  <Button size="sm" variant={analyticsDays === 30 ? 'default' : 'outline'} onClick={() => setAnalyticsDays(30)}>30D</Button>
                  <Button size="icon" variant="ghost" onClick={() => void loadAnalytics(analyticsDays)}>
                    <RefreshCw className={`h-3.5 w-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
              </div>

              {analytics ? (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-border bg-muted/30 p-3">
                      <p className="text-[11px] font-semibold text-muted-foreground">Page Views</p>
                      <p className="mt-1 text-xl font-extrabold text-foreground">{analytics.views}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/30 p-3">
                      <p className="text-[11px] font-semibold text-muted-foreground">Total Clicks</p>
                      <p className="mt-1 text-xl font-extrabold text-foreground">{analytics.totalClicks}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/30 p-3">
                      <p className="text-[11px] font-semibold text-muted-foreground">WhatsApp + Calls</p>
                      <p className="mt-1 text-xl font-extrabold text-emerald-600">
                        {analytics.whatsappClicks + analytics.callClicks}
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/30 p-3">
                      <p className="text-[11px] font-semibold text-muted-foreground">Conversion Rate</p>
                      <p className="mt-1 text-xl font-extrabold text-foreground">{analytics.conversionRate}%</p>
                    </div>
                  </div>

                  <PageAnalyticsChartAndLinks analytics={analytics} />
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Loading analytics...</p>
              )}
            </div>
          )}

          {tab === 'share' && (
            <div className="space-y-5">
            <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <h2 className="text-sm font-bold text-foreground">Share Your Business QR &amp; Link</h2>
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                {qrDataUrl && (
                  <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
                    <img src={qrDataUrl} alt="Business Page QR" className="h-44 w-44" />
                  </div>
                )}
                <div className="flex-1 space-y-3">
                  <p className="text-xs font-semibold text-foreground break-all rounded-xl border border-border bg-muted/40 px-3 py-2">
                    {liveUrl}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={handleCopyLiveUrl} className="gap-1.5">
                      <Copy className="h-3.5 w-3.5" /> Copy URL
                    </Button>
                    {qrDataUrl && (
                      <a
                        href={qrDataUrl}
                        download={`${publicSlug || 'business'}-qr.png`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-semibold hover:bg-muted"
                      >
                        Download QR PNG
                      </a>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        window.open(
                          `https://wa.me/?text=${encodeURIComponent(`${businessName || 'Visit us'} — ${liveUrl}`)}`,
                          '_blank',
                        )
                      }
                      className="gap-1.5 border-emerald-200 text-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> Share on WhatsApp
                    </Button>
                  </div>
                </div>
              </div>
            </div>
            <BioSetupGuideCard liveUrl={liveUrl} />
            </div>
          )}
        </div>

        {/* Sticky Live Preview (Computer | Phone) */}
        <div className="lg:col-span-5">
          <div className="sticky top-6 rounded-3xl border border-border bg-card p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" /> Preview</span>
              <div className="inline-flex rounded-full border border-border bg-muted/40 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode('computer')}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    previewMode === 'computer' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
                  }`}
                >
                  Computer
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('phone')}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                    previewMode === 'phone' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
                  }`}
                >
                  Phone
                </button>
              </div>
            </div>

            {previewMode === 'computer' ? (
              <div className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
                <div className="flex items-center justify-between border-b bg-slate-100 px-3 py-1.5 text-[10.5px] font-mono text-slate-600">
                  <span className="truncate">{liveUrl}</span>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    <button
                      type="button"
                      onClick={() => setPreviewNonce((n) => n + 1)}
                      title="Refresh preview"
                      className="text-slate-500 hover:text-slate-900 transition-colors"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="font-sans font-bold text-[#009F50] hover:underline">
                      Open ↗
                    </a>
                  </div>
                </div>
                {iframePreviewUrl ? (
                  <div className="relative h-[460px] w-full bg-white">
                    {!iframeLoaded && (
                      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-emerald-50/80 via-white to-slate-50 p-6 text-center">
                        <div
                          className="flex h-12 w-12 items-center justify-center rounded-2xl text-lg font-extrabold text-white shadow-sm"
                          style={{ backgroundColor: accentColor || '#009F50' }}
                        >
                          {(businessName || 'B').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-900">{businessName || 'Your Business Page'}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{tagline || address || liveUrl}</p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Loading live page preview…
                        </span>
                      </div>
                    )}
                    <iframe
                      key={`${iframePreviewUrl}-${websiteTemplate}-${previewNonce}`}
                      title="Website Live Preview"
                      src={iframePreviewUrl}
                      onLoad={() => setIframeLoaded(true)}
                      className="h-[460px] w-full border-0"
                    />
                  </div>
                ) : (
                  <div className="flex h-[460px] flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                    <Globe className="h-8 w-8 text-slate-300 mb-2" />
                    <p className="font-semibold text-slate-700">Set your subdomain slug and click Save Changes to load the live preview.</p>
                  </div>
                )}
              </div>
            ) : iframePreviewUrl ? (
              <div className="mx-auto w-[340px] max-w-full overflow-hidden rounded-[2.2rem] border-4 border-slate-900 bg-white shadow-lg">
                <div className="flex items-center justify-center border-b bg-slate-900 py-1.5">
                  <div className="h-1.5 w-14 rounded-full bg-slate-700" />
                </div>
                <div className="relative h-[520px] w-full bg-white">
                  {!iframeLoaded && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-emerald-50/80 via-white to-slate-50 p-5 text-center">
                      <div
                        className="flex h-11 w-11 items-center justify-center rounded-2xl text-base font-extrabold text-white shadow-sm"
                        style={{ backgroundColor: accentColor || '#009F50' }}
                      >
                        {(businessName || 'B').charAt(0).toUpperCase()}
                      </div>
                      <p className="text-sm font-bold text-slate-900">{businessName || 'Your Business'}</p>
                      <p className="text-[11px] text-slate-500">{tagline || liveUrl}</p>
                    </div>
                  )}
                  <iframe
                    key={`phone-${iframePreviewUrl}-${websiteTemplate}-${previewNonce}`}
                    title="Mobile Website Live Preview"
                    src={iframePreviewUrl}
                    onLoad={() => setIframeLoaded(true)}
                    className="h-[520px] w-full border-0"
                  />
                </div>
              </div>
            ) : (
            <div
              className={`mx-auto max-w-[330px] overflow-hidden rounded-[2rem] border-4 border-slate-900 shadow-lg ${
                isPreviewDark
                  ? 'bg-slate-950 text-white'
                  : isPreviewWarm
                    ? 'bg-[#faf7f2] text-stone-900'
                    : wallpaper === 'lavender_aura' || isPreviewBioCard
                      ? 'bg-gradient-to-br from-purple-100 via-white to-indigo-100 text-slate-900'
                      : wallpaper === 'emerald_glow'
                        ? 'bg-gradient-to-br from-emerald-50 via-white to-teal-100 text-slate-900'
                        : wallpaper === 'sunset_blush'
                          ? 'bg-gradient-to-br from-rose-50 via-amber-50 to-orange-100 text-slate-900'
                          : 'bg-slate-50 text-slate-900'
              }`}
            >
              {!isPreviewBioCard && (
                <div className="h-16 w-full" style={{ background: `linear-gradient(135deg, ${accentColor}, #0f172a)` }} />
              )}
              <div className={isPreviewBioCard ? 'px-4 pb-5 pt-5 text-center' : 'px-4 pb-5'}>
                <div
                  className={`${
                    isPreviewBioCard
                      ? 'mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-white text-lg font-extrabold text-white shadow-sm'
                      : '-mt-7 flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-white text-lg font-extrabold text-white shadow-sm'
                  }`}
                  style={{ backgroundColor: accentColor }}
                >
                  {(businessName || 'B').slice(0, 2).toUpperCase()}
                </div>
                <h3 className="mt-2 text-base font-extrabold leading-tight">
                  {businessName || 'Your Business Name'}
                </h3>
                {tagline && <p className="mt-1 text-xs opacity-80">{tagline}</p>}

                {/* Mini Social Row */}
                {visibility.showSocialLinks !== false && (
                  <div className={`mt-2.5 flex flex-wrap gap-1.5 ${isPreviewBioCard ? 'justify-center' : ''}`}>
                    {Object.entries(socialProfiles)
                      .filter(([, u]) => Boolean(u && u.trim()))
                      .map(([k]) => (
                        <span
                          key={k}
                          className="rounded-full border border-current/20 px-2 py-0.5 text-[10px] font-bold uppercase"
                        >
                          {k.slice(0, 2)}
                        </span>
                      ))}
                  </div>
                )}

                {/* Mini Action Pills */}
                <div className="mt-3 flex gap-1.5">
                  {whatsapp && (
                    <span className="flex-1 rounded-xl bg-emerald-600 py-1.5 text-center text-[11px] font-bold text-white">
                      WhatsApp
                    </span>
                  )}
                  {!isTrialOrFreeExpired && onlineBookingEnabled && (
                    <span
                      className="flex-1 rounded-xl py-1.5 text-center text-[11px] font-bold text-white"
                      style={{ backgroundColor: accentColor }}
                    >
                      Book Now
                    </span>
                  )}
                  {!isTrialOrFreeExpired && paymentConfig.enabled && (paymentConfig.upiId || paymentConfig.paymentUrl) && (
                    <span className="rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white">
                      Pay
                    </span>
                  )}
                </div>

                {/* Mini Links Stack */}
                {visibility.showCustomLinks !== false && (
                  <div className="mt-3 space-y-2">
                    {activeLinksPreview.length > 0 ? (
                      activeLinksPreview.map((lnk) => (
                        <div
                          key={lnk.id}
                          style={lnk.featured ? { backgroundColor: accentColor, color: '#ffffff' } : undefined}
                          className={`border px-3 py-2 text-xs font-bold ${
                            buttonStyle === 'pill' ? 'rounded-full' : 'rounded-xl'
                          } ${
                            lnk.featured
                              ? 'border-transparent'
                              : isPreviewDark
                                ? 'border-slate-800 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate">{lnk.title}</span>
                            {lnk.badge && <span className="text-[9px] uppercase opacity-80">{lnk.badge}</span>}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-xl border border-dashed border-current/20 p-3 text-center text-[11px] opacity-60">
                        Custom links will appear here
                      </div>
                    )}
                  </div>
                )}

                {isTrialOrFreeExpired && (
                  <div className="mt-4 rounded-xl bg-emerald-50 p-2 text-center text-[10px] font-bold text-emerald-800">
                    Powered by BGOS · One link. Your entire business.
                  </div>
                )}
              </div>
            </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
