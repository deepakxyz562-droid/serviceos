'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  createDesign,
  validateDesign,
  createFieserosCampaignDesign,
  createCommercialPosterDesign,
  type MarketingDesign,
  type DesignLayer,
  type CommercialTheme,
  type PosterTemplateLayout,
  COMMERCIAL_THEMES,
  COMMERCIAL_THEME_KEYS,
  POSTER_TEMPLATES as FLYER_LAYOUT_TEMPLATES,
} from '../../../shared/marketing-design';
import { EditableMarketingDesign } from './editable-marketing-design';
import { getTemplateById } from '../../../shared/poster-templates';
import type { PosterTemplate } from '../../../shared/poster-templates';
import { PosterTemplateGallery } from './poster-template-gallery';
import { FullscreenImageLightbox } from './fullscreen-image-lightbox';
import {
  IMAGE_PROVIDER_LABELS,
  appendImageCandidate,
  isTextOnlyImageProvider,
  type ImageCandidate,
  type ImageProviderChoice,
} from '../../../shared/image-review';
import {
  Sparkles,
  Send,
  Paperclip,
  Image as ImageIcon,
  Check,
  ChevronDown,
  RotateCcw,
  RotateCw,
  Type,
  Palette,
  Maximize2,
  ZoomIn,
  Share2,
  FileText,
  Copy,
  Calendar,
  Clock,
  Info,
  ExternalLink,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Plus,
  RefreshCw,
  Facebook,
  Instagram,
  SlidersHorizontal,
  X,
  Link2,
  Upload,
  Download,
  Heart,
  MessageCircle,
  Bookmark,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { authFetch, authFetchWithRetry } from '@/lib/api';
import { cn } from '@/lib/utils';

// ─── Visual Direction Types ─────────────────────────────────────────────────

export type VisualDirectionId = 'editorial' | 'photo_led' | 'bold';
export type AspectRatio = '1:1' | '4:5' | '9:16' | '16:9';

interface CreativeDirection {
  id: VisualDirectionId;
  name: string;
  headline: string;
  badge: string;
  subhead: string;
  ctaText: string;
  theme: CommercialTheme;
  photoUrl: string;
}

const DEFAULT_DIRECTIONS: CreativeDirection[] = [
  {
    id: 'editorial',
    name: 'Editorial',
    headline: 'Make more of your weekend.',
    badge: '20% OFF',
    subhead: 'Selected services',
    ctaText: 'Book now',
    theme: 'royal_gold',
    photoUrl: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'photo_led',
    name: 'Photo-led',
    headline: '20% OFF',
    badge: 'EXCLUSIVE',
    subhead: 'Selected services',
    ctaText: 'Book now',
    theme: 'rose_chic',
    photoUrl: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'bold',
    name: 'Bold',
    headline: 'WEEKEND OFFER',
    badge: '20% OFF',
    subhead: 'Selected services',
    ctaText: 'Claim offer',
    theme: 'cyber_tech',
    photoUrl: 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1200&q=80',
  },
];

const CURATED_PHOTOS = [
  {
    id: 'p1',
    label: 'Minimal Bouclé Living',
    category: 'interior',
    url: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p2',
    label: 'Warm Clay & Plants',
    category: 'interior',
    url: 'https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p3',
    label: 'Deep Emerald Minimalist',
    category: 'luxury',
    url: 'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p4',
    label: 'Sunlit Studio Desk',
    category: 'interior',
    url: 'https://images.unsplash.com/photo-1507652313519-d4e9174996dd?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p5',
    label: 'Salon & Spa Treatment',
    category: 'salon',
    url: 'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p6',
    label: 'Artisanal Cafe & Dining',
    category: 'food',
    url: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p7',
    label: 'Luxury Auto & Detailing',
    category: 'auto',
    url: 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p8',
    label: 'Modern Home & Craft',
    category: 'service',
    url: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'p9',
    label: 'Wellness & Fitness Studio',
    category: 'wellness',
    url: 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?auto=format&fit=crop&w=1200&q=80',
  },
];

interface MarketingCanvasStudioProps {
  businessName?: string;
  category?: string;
  activeProfileId?: string;
  connectedAccounts?: Array<{ id: string; platform: string; name: string; accountId?: string }>;
  onPublishSuccess?: (postId: string) => void;
  onNavigateToPosts?: () => void;
}

function buildDefaultStudioCaption(businessName?: string, website?: string, category?: string) {
  const name = businessName && businessName !== 'Commercial Brand' ? businessName : 'our business';
  const web = website && website !== 'visit website' ? `\n\nVisit us: https://${website.replace(/^https?:\/\//, '')}` : '';
  const catTag = category ? ` #${category.replace(/[^a-zA-Z0-9]/g, '')}` : '';
  return `✨ Exciting updates from ${name}!\n\nWe take pride in providing exceptional quality and service you can count on. Whether you're looking for our latest offerings or customized solutions, we're here to help.${web}\n\n#${name.replace(/[^a-zA-Z0-9]/g, '')}${catTag} #QualityService #CustomerFirst`;
}

const DEFAULT_ALT_HEADLINES = [
  'Quality & Service You Can Trust.',
  'Discover What We Have In Store.',
  'Elevate Your Experience With Us.',
];

export function MarketingCanvasStudio({
  businessName = 'Fieseros',
  category = 'Professional Services',
  activeProfileId,
  connectedAccounts = [],
  onPublishSuccess,
  onNavigateToPosts,
}: MarketingCanvasStudioProps) {
  // ─── Studio State ─────────────────────────────────────────────────────────

  const [hasGenerated, setHasGenerated] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [activeUserPrompt, setActiveUserPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingStage, setGeneratingStage] = useState<string>('');
  const [generationMode, setGenerationMode] = useState<'poster' | 'graphic' | 'image_only'>('poster');
  const [activeVisualFormat, setActiveVisualFormat] = useState<'poster' | 'canvas'>('poster');
  const [posterUrl, setPosterUrl] = useState<string>('');
  const [bgCandidates, setBgCandidates] = useState<ImageCandidate[]>([]);
  const [bgApprovedUrl, setBgApprovedUrl] = useState<string | null>(null);
  const [inspectLightboxMode, setInspectLightboxMode] = useState<false | 'poster' | 'photo'>(false);
  const [aiProviderChoice, setAiProviderChoice] = useState<ImageProviderChoice>('cloudflare');
  const [lastBgPromptUsed, setLastBgPromptUsed] = useState('');
  const [aiLightboxError, setAiLightboxError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Array<{ id: string; category?: string; chipLabel?: string; icon?: string; title?: string; prompt: string }>>([]);
  const [websiteTags, setWebsiteTags] = useState<string[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [alternativeHeadlines, setAlternativeHeadlines] = useState<string[]>(DEFAULT_ALT_HEADLINES);

  // Active Direction & Design Elements
  const [directions, setDirections] = useState<CreativeDirection[]>(DEFAULT_DIRECTIONS);
  const [selectedDirectionId, setSelectedDirectionId] = useState<VisualDirectionId>('bold');

  const activeDirection = useMemo(
    () => directions.find((d) => d.id === selectedDirectionId) || directions[0],
    [directions, selectedDirectionId]
  );

  // Canvas overrides — dynamic business-aware defaults
  const [headline, setHeadline] = useState('');
  const [badgeText, setBadgeText] = useState('SPECIAL OFFER');
  const [subheadText, setSubheadText] = useState('Quality & Service You Can Trust.');
  const [ctaText, setCtaText] = useState('Learn More');
  const [photoUrl, setPhotoUrl] = useState(
    'https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80'
  );
  const [theme, setTheme] = useState<CommercialTheme>('royal_gold');
  const activeThemeConfig = COMMERCIAL_THEMES[theme] || COMMERCIAL_THEMES.royal_gold;

  // Caption state
  const [caption, setCaption] = useState('');
  const [isEditingCaption, setIsEditingCaption] = useState(false);

  // Canvas Settings — 4:5 Portrait default
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('4:5');
  const [activeRightTab, setActiveRightTab] = useState<'design' | 'preview'>('design');

  // Social & Scheduling Settings — Default to Google Business + Instagram + Facebook
  const [linkUrl, setLinkUrl] = useState('');
  const [offerStartDate, setOfferStartDate] = useState(() =>
    new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  );
  const [offerEndDate, setOfferEndDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  );
  const [selectedChannels, setSelectedChannels] = useState<string[]>(['googlebusiness', 'instagram', 'facebook']);
  const toggleChannel = useCallback((channelId: string) => {
    setSelectedChannels((prev) =>
      prev.includes(channelId) ? prev.filter((c) => c !== channelId) : [...prev, channelId]
    );
  }, []);
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now');
  const [scheduledDateTime, setScheduledDateTime] = useState('');

  // Auto-sync selectedChannels with connected accounts
  useEffect(() => {
    if (connectedAccounts && connectedAccounts.length > 0) {
      const activePlatforms = Array.from(
        new Set(
          connectedAccounts.map((a) =>
            a.platform === 'gbp' || a.platform === 'google_business' || a.platform === 'google'
              ? 'googlebusiness'
              : a.platform
          )
        )
      );
      if (activePlatforms.length > 0) {
        setSelectedChannels((prev) => {
          const valid = prev.filter((p) => activePlatforms.includes(p));
          const withGbp = activePlatforms.includes('googlebusiness') && !valid.includes('googlebusiness')
            ? ['googlebusiness', ...valid]
            : valid;
          return withGbp.length > 0 ? withGbp : [activePlatforms[0]];
        });
      }
    }
  }, [connectedAccounts]);

  const isPlatformConnected = useCallback(
    (platform: string) =>
      connectedAccounts.some((a) => {
        if (a.platform === platform) return true;
        if (platform === 'googlebusiness' && (a.platform === 'gbp' || a.platform === 'google_business' || a.platform === 'google')) {
          return true;
        }
        return false;
      }),
    [connectedAccounts]
  );

  const [workspaceInfo, setWorkspaceInfo] = useState<{ name?: string; phone?: string; slug?: string; businessName?: string } | null>(null);
  const [brandLogo, setBrandLogo] = useState<string | null>(null);
  const [brandTagline, setBrandTagline] = useState<string>('');
  const [brandWebsite, setBrandWebsite] = useState<string>('');
  const [brandName, setBrandName] = useState<string>('');
  const [brandSettingsOpen, setBrandSettingsOpen] = useState(false);

  // Business reference photos for AI image generation (max 3)
  const [businessRefPhotos, setBusinessRefPhotos] = useState<
    Array<{ id: string; url: string; title?: string }>
  >([]);
  const [selectedRefUrls, setSelectedRefUrls] = useState<string[]>([]);
  const [refPhotosLoading, setRefPhotosLoading] = useState(false);
  const [refPhotosError, setRefPhotosError] = useState<string | null>(null);
  const [uploadingRefPhoto, setUploadingRefPhoto] = useState(false);
  const refPhotoInputRef = useRef<HTMLInputElement>(null);

  const loadBusinessRefPhotos = useCallback(async () => {
    setRefPhotosLoading(true);
    setRefPhotosError(null);
    try {
      const res = await authFetch('/api/social/ai-image-ideas?includeGoogle=0');
      const json = (await res.json().catch(() => ({}))) as {
        previousPhotos?: Array<{ id: string; url: string; title?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setRefPhotosError(json.error || 'Could not load saved business photos.');
        return;
      }
      if (Array.isArray(json.previousPhotos)) {
        setBusinessRefPhotos(json.previousPhotos.filter((p) => Boolean(p.url)));
      }
    } catch {
      setRefPhotosError('Could not load saved business photos right now.');
    } finally {
      setRefPhotosLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBusinessRefPhotos();
    const onProfileChange = () => {
      setHasGenerated(false);
      setPosterUrl('');
      setCustomDesign(null);
      setHeadline('');
      setCaption('');
      void loadBusinessRefPhotos();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('gbp-profile-changed', onProfileChange);
      return () => window.removeEventListener('gbp-profile-changed', onProfileChange);
    }
  }, [loadBusinessRefPhotos]);

  const toggleRefPhoto = (url: string) => {
    setSelectedRefUrls((prev) => {
      if (prev.includes(url)) return prev.filter((u) => u !== url);
      return prev.length >= 3 ? [...prev.slice(1), url] : [...prev, url];
    });
  };

  const handleUploadRefPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingRefPhoto(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('folder', 'gbp-media');
      form.append('visibility', 'public');
      const res = await authFetch('/api/omnichannel/upload', { method: 'POST', body: form });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || 'Reference upload failed');
      const uploadedUrl = data.url;
      setBusinessRefPhotos((prev) => [
        { id: `ref-${Date.now()}`, url: uploadedUrl, title: file.name || 'Reference Photo' },
        ...prev.filter((p) => p.url !== uploadedUrl),
      ]);
      setSelectedRefUrls((prev) => {
        if (prev.includes(uploadedUrl)) return prev;
        return prev.length >= 3 ? [...prev.slice(1), uploadedUrl] : [...prev, uploadedUrl];
      });
      toast.success('Reference photo uploaded and selected for AI generation.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not upload reference photo');
    } finally {
      setUploadingRefPhoto(false);
    }
  };

  const effectiveBusinessName = brandName || workspaceInfo?.businessName || (businessName !== 'Fieseros' && businessName !== 'Your Business' ? businessName : '') || 'Your Business';
  const effectivePhone = workspaceInfo?.phone;
  const effectiveWebsite = brandWebsite || (workspaceInfo?.slug ? `bgos.site/b/${workspaceInfo.slug}` : 'bgos.site');
  const effectiveTagline = brandTagline || '';

  const effectiveHeadline = headline || (effectiveBusinessName !== 'Commercial Brand' ? `Welcome to ${effectiveBusinessName}` : 'Special Offer');
  const effectiveCaption = caption || buildDefaultStudioCaption(effectiveBusinessName, effectiveWebsite, brandTagline || category);

  const userInitials = useMemo(() => {
    const raw = effectiveBusinessName || workspaceInfo?.name || 'ME';
    const parts = raw.trim().split(/\s+/);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return raw.slice(0, 2).toUpperCase();
  }, [effectiveBusinessName, workspaceInfo?.name]);

  const [customDesign, setCustomDesign] = useState<MarketingDesign | null>(null);
  const [posterLayout, setPosterLayout] = useState<PosterTemplateLayout>('bold_offer');
  const design = useMemo(() => {
    if (customDesign) return customDesign;
    return createCommercialPosterDesign({
      brand: effectiveBusinessName,
      headline: headline || effectiveHeadline,
      subtitle: subheadText || 'Quality & Service You Can Trust.',
      badge: badgeText || 'SPECIAL OFFER',
      cta: ctaText || 'Learn More',
      phone: undefined,
      website: effectiveWebsite,
      photo: activeVisualFormat === 'poster' ? (posterUrl || photoUrl) : photoUrl,
      ratio: aspectRatio,
      theme: theme,
      logoUrl: brandLogo || undefined,
      tagline: effectiveTagline || undefined,
      layout: posterLayout,
    });
  }, [
    customDesign,
    effectiveBusinessName,
    headline,
    effectiveHeadline,
    subheadText,
    badgeText,
    ctaText,
    effectiveWebsite,
    activeVisualFormat,
    posterUrl,
    photoUrl,
    aspectRatio,
    theme,
    brandLogo,
    effectiveTagline,
    posterLayout,
  ]);

  const activePosterImage = posterUrl || photoUrl;

  const applySelectedBgImage = useCallback((url: string) => {
    setPosterUrl(url);
    setPhotoUrl(url);
    setCustomDesign((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === 'bg_photo' || l.type === 'image' ? { ...l, src: url } : l,
        ),
      };
    });
  }, []);

  // ─── AI-First Post Creator (matching mobile app UX) ──────────────────────
  const [entryView, setEntryView] = useState<'ai' | 'gallery' | 'studio'>('ai');
  const [aiPrompt, setAiPrompt] = useState('');
  const [attachedImageUrl, setAttachedImageUrl] = useState<string | null>(null);
  const [isUploadingAttachedPhoto, setIsUploadingAttachedPhoto] = useState(false);
  const [isGeneratingAiPost, setIsGeneratingAiPost] = useState(false);
  const [isAiPublishing, setIsAiPublishing] = useState(false);
  const [aiGeneratedPost, setAiGeneratedPost] = useState<{
    headline: string;
    caption: string;
    imageUrl?: string;
    postType: string;
    ctaAction?: string;
  } | null>(null);

  const dynamicInspirationIdeas = useMemo(() => {
    const cat = ((category || '') + ' ' + (businessName || '')).toLowerCase();
    if (/(film|cinema|movie|video|studio|production|filmmaking)/i.test(cat)) {
      return [
        `Behind the scenes of cinematic storytelling at ${businessName}`,
        'From script to screen: Creative film and video production excellence',
        'Professional on-set direction, cinematography, and post-production',
        'Showcasing compelling visuals and branded commercial storytelling',
      ];
    }
    if (/(software company|software development|saas platform|it consulting firm|cloud consulting)/i.test(cat)) {
      return [
        `Discover verified technology solutions at ${businessName}`,
        'Strategic roadmaps to scale your systems and reduce operational risk',
        'Modern software architecture and workflow optimization',
        'High-impact digital solutions built for modern business performance',
      ];
    }
    if (cat.includes('farm') || cat.includes('pool') || cat.includes('resort') || cat.includes('stay') || cat.includes('villa')) {
      return [
        'Perfect venue for your next family pool party',
        'Create unforgettable memories at our private farmhouse pool',
        'Weekend getaway destination with private swimming & dining',
        'Safe and fun swimming for kids and families of all ages',
      ];
    }
    if (cat.includes('salon') || cat.includes('spa') || cat.includes('beauty') || cat.includes('hair')) {
      return [
        'Weekend relaxation: Treat yourself to our signature spa care',
        'Special 20% off all hair styling & treatments this Thursday',
        'Bridal glow packages now open for booking',
        'Expert skin care routines tailored for you',
      ];
    }
    if (cat.includes('restaurant') || cat.includes('cafe') || cat.includes('food') || cat.includes('dine')) {
      return [
        'Weekend chef special: Freshly crafted seasonal delicacies',
        'Reserve your table for tonight’s family dinner experience',
        'Midweek lunch combo with complimentary refreshing beverages',
        'Celebrate your special occasions with our private dining',
      ];
    }
    if (cat.includes('car') || cat.includes('auto') || cat.includes('mechanic') || cat.includes('repair')) {
      return [
        'Complete multi-point vehicle inspection before your road trip',
        'Fast turnaround oil change & brake service by certified pros',
        'Special seasonal maintenance package for worry-free driving',
        'Genuine parts, transparent pricing, and 100% satisfaction guaranteed',
      ];
    }
    return [
      `Discover why local customers rate ${businessName} 5 stars on Google`,
      'Exclusive limited-time promotional offer for our valued community',
      'Behind the scenes: Dedicated craftsmanship and authentic care',
      'Book your appointment early to secure your preferred slot',
    ];
  }, [businessName, category]);

  const handleAiImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingAttachedPhoto(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/omnichannel/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url) {
        setAttachedImageUrl(data.url);
        setPhotoUrl(data.url);
        toast.success('Photo uploaded to cloud storage!');
      } else {
        toast.error(data?.error || 'Failed to upload photo');
      }
    } catch {
      toast.error('Network error uploading image');
    } finally {
      setIsUploadingAttachedPhoto(false);
    }
  };

  const handleGenerateAiPost = async (customPrompt?: string) => {
    const activeTopic = (customPrompt || aiPrompt).trim() || dynamicInspirationIdeas[0];
    setIsGeneratingAiPost(true);
    try {
      const res = await authFetch('/api/social/ai-generate-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: activeTopic,
          photoUrl: attachedImageUrl || undefined,
          referenceImageUrl: attachedImageUrl || undefined,
          attachedImageUrl: attachedImageUrl || undefined,
          targetKeyword: category || 'local services',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'AI generation failed');

      const genHeadline = data.headline || data.title || activeTopic;
      const genCaption =
        data.caption ||
        `${activeTopic}\n\nExperience high-quality service at ${businessName}. Contact us today to learn more!\n\n#${businessName.replace(/\W+/g, '')} #LocalBusiness`;
      const finalImg =
        attachedImageUrl ||
        data.imageUrl ||
        data.photoUrl ||
        photoUrl ||
        posterUrl ||
        brandLogo ||
        'https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80';

      setAiGeneratedPost({
        headline: genHeadline,
        caption: genCaption,
        imageUrl: finalImg,
        postType: data.gbpPostType || 'standard',
        ctaAction: data.gbpCtaAction || 'CALL',
      });
      setCaption(genCaption);
      setHeadline(genHeadline);
      setPhotoUrl(finalImg);
      setPosterUrl(finalImg);
      toast.success('AI crafted your post & visual!');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'AI post generation failed');
    } finally {
      setIsGeneratingAiPost(false);
    }
  };

  const handleAiDirectPublish = async (isScheduled = false) => {
    const effHeadline = (aiGeneratedPost?.headline || headline || '').trim();
    const effCaption = (aiGeneratedPost?.caption || caption || effectiveCaption || '').trim();
    const fullContent = effHeadline ? `${effHeadline}\n\n${effCaption}` : effCaption;

    if (!fullContent.trim()) {
      toast.error('Please generate or enter post content before publishing');
      return;
    }
    setIsAiPublishing(true);
    try {
      const targets = getResolvedTargets();
      const rawImage =
        aiGeneratedPost?.imageUrl ||
        attachedImageUrl ||
        posterUrl ||
        photoUrl ||
        brandLogo ||
        'https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80';
      const finalImage = rawImage ? toAbsoluteUrl(rawImage) : '';

      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: isScheduled ? 'scheduled' : 'published',
          scheduledAt: isScheduled ? scheduledDateTime : null,
          content: fullContent.trim(),
          mediaUrls: finalImage ? [finalImage] : [],
          isPoster: false,
          isPreRendered: true,
          design: undefined,
          platforms: selectedChannels,
          targets: targets.length > 0 ? targets : undefined,
          headline: effHeadline,
          gbpPostType: aiGeneratedPost?.postType === 'offer' ? 'offer' : 'standard',
          gbpOfferData: {
            title: effHeadline,
            couponCode: badgeText.replace(/[^A-Za-z0-9]/g, '') || undefined,
            redeemUrl: linkUrl || undefined,
          },
        }),
      });

      if (res.ok) {
        toast.success(
          isScheduled
            ? 'Post scheduled successfully!'
            : 'Post published to connected channels! Checking delivery status...'
        );
        if (onNavigateToPosts) {
          onNavigateToPosts();
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        toast.error(errJson?.error || 'Failed to publish post. Please check connected channels.');
      }
    } catch {
      toast.error('Network error during publishing');
    } finally {
      setIsAiPublishing(false);
    }
  };

  // ─── Template Gallery entry (Flyer-Maker-style one-tap posters) ───────────
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [isExportingHd, setIsExportingHd] = useState(false);
  const activeTemplateBgPrompt = activeTemplateId
    ? getTemplateById(activeTemplateId)?.bgPrompt
    : undefined;

  const applyTemplate = (t: PosterTemplate) => {
    setActiveTemplateId(t.id);
    setCustomDesign(null);
    setPosterLayout(t.layout);
    setHeadline(t.headline);
    setBadgeText(t.badge);
    setSubheadText(t.subtitle);
    setCtaText(t.cta);
    setTheme(t.theme);
    setAspectRatio(t.aspect);
    setActiveVisualFormat('poster');
    setGenerationMode('poster');
    setPhotoUrl(t.photo);
    setPosterUrl('');
    setBgCandidates([]);
    setBgApprovedUrl(null);
    setAiLightboxError(null);
    setActiveUserPrompt('');
    setActiveRightTab('design');
    setEntryView('studio');
  };

  const handleExportHd = async () => {
    if (isExportingHd) return;
    setIsExportingHd(true);
    try {
      const res = await authFetch('/api/social/designs/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ design }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.imageUrl) throw new Error(json.error || 'Export failed. Please retry.');
      const link = document.createElement('a');
      link.href = json.imageUrl as string;
      link.download = `${effectiveBusinessName.replace(/\W+/g, '-').toLowerCase() || 'poster'}-hd.png`;
      link.target = '_blank';
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('HD poster exported — check your downloads!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExportingHd(false);
    }
  };

  useEffect(() => {
    authFetch('/api/bgos/workspace')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setWorkspaceInfo({
            name: data.name,
            phone: data.phone,
            slug: data.slug,
            businessName: data.businessName,
          });
        }
      })
      .catch(() => {});

    authFetch('/api/brand-profile')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.profile) {
          if (data.profile.businessName) setBrandName(data.profile.businessName);
          if (data.profile.website) setBrandWebsite(data.profile.website);
          if (data.profile.industry) setBrandTagline(data.profile.industry);
          const combined = `${data.profile.industry || ''} ${data.profile.businessName || ''}`.toLowerCase();
          if (/sweet|mithai|bakery|dessert|restaurant|cafe|food/.test(combined)) {
            setTheme('royal_gold');
          } else if (/jewel|gold|diamond|gem|luxury/.test(combined)) {
            setTheme('luxe_dark');
          } else if (/cloth|saree|boutique|fashion|bridal|apparel|garment|textile/.test(combined)) {
            setTheme('rose_chic');
          } else if (/software|tech|it\b|code|saas|cloud|digital|ai\b|data/.test(combined)) {
            setTheme('cyber_tech');
          } else if (/plumb|hvac|electr|repair|construct|paint|handyman|pest/.test(combined)) {
            setTheme('trust_amber');
          }
        }
        if (data?.logo) setBrandLogo(data.logo);
        if (data?.brandDetails?.logoUrl) setBrandLogo(data.brandDetails.logoUrl);
        if (data?.brandDetails?.tagline) setBrandTagline(data.brandDetails.tagline);
      })
      .catch(() => {});
  }, []);

  const [designDrafts, setDesignDrafts] = useState<Array<{ id: string; content: string; designJson?: string; mediaUrls?: string[]; updatedAt: string }>>([]);
  const [draftRevision, setDraftRevision] = useState<string | null>(null);
  const savedDesignSnapshot = useRef('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftPage, setDraftPage] = useState(1);
  const [moreDrafts, setMoreDrafts] = useState(false);
  const loadDesignDrafts = async (page = 1) => {
    try {
      const res = await authFetch(`/api/social/posts?status=draft&limit=20&page=${page}`);
      if (!res.ok) throw new Error('Load failed');
      const json = await res.json();
      const rows = (json.data || []).filter((p: { designJson?: string; mediaUrls?: string[] }) => p.designJson || (Array.isArray(p.mediaUrls) && p.mediaUrls.length > 0));
      setDesignDrafts((previous) => (page === 1 ? rows : [...previous, ...rows]));
      setDraftPage(page);
      setMoreDrafts((json.data || []).length === 20);
    } catch {
      toast.error('Could not load saved designs');
    }
  };

  const fetchSuggestions = useCallback(async (refresh = false) => {
    setLoadingSuggestions(true);
    try {
      const params = new URLSearchParams();
      if (refresh) params.set('refresh', '1');
      if (activeProfileId) params.set('profileId', activeProfileId);
      const effName = brandName || workspaceInfo?.businessName || (businessName !== 'Fieseros' ? businessName : '');
      if (effName) params.set('businessName', effName);
      if (brandTagline) params.set('category', brandTagline);
      const effWeb = brandWebsite || (workspaceInfo?.slug ? `fieseros.com/p/${workspaceInfo.slug}` : 'fieseros.com');
      if (effWeb) params.set('website', effWeb);
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await authFetch(`/api/social/prompts/suggestions${query}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.suggestions)) {
          setSuggestions(data.suggestions);
        }
        if (Array.isArray(data.websiteTags)) {
          setWebsiteTags(data.websiteTags);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingSuggestions(false);
    }
  }, [activeProfileId, brandName, workspaceInfo?.businessName, workspaceInfo?.slug, businessName, brandTagline, brandWebsite]);

  useEffect(() => {
    void fetchSuggestions(false);
  }, [fetchSuggestions]);

  const handlePosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/omnichannel/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url) {
        setPosterUrl(data.url);
        setPhotoUrl(data.url);
        setActiveVisualFormat('poster');
        toast.success('Custom graphic uploaded to cloud!');
        return;
      }
    } catch {}

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setPosterUrl(result);
        setPhotoUrl(result);
        setActiveVisualFormat('poster');
        toast.success('Custom promotional graphic loaded!');
      }
    };
    reader.readAsDataURL(file);
  };

  // Modals
  const [editTextOpen, setEditTextOpen] = useState(false);
  const [replaceImageOpen, setReplaceImageOpen] = useState(false);
  const [photoCategory, setPhotoCategory] = useState<string>('all');
  const [brandColoursOpen, setBrandColoursOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [channelPickerOpen, setChannelPickerOpen] = useState(false);
  const [linkEditorOpen, setLinkEditorOpen] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        pushHistory();
        setPhotoUrl(result);
        setReplaceImageOpen(false);
        toast.success('Custom photo applied to canvas!');
      }
    };
    reader.readAsDataURL(file);
  };

  // History for Undo / Redo
  const [history, setHistory] = useState<
    Array<{
      headline: string;
      badgeText: string;
      subheadText: string;
      ctaText: string;
      photoUrl: string;
      theme: CommercialTheme;
      posterLayout?: PosterTemplateLayout;
    }>
  >([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  const pushHistory = useCallback(() => {
    setHistory((prev) => [
      ...prev.slice(0, historyIndex + 1),
      { headline, badgeText, subheadText, ctaText, photoUrl, theme, posterLayout },
    ]);
    setHistoryIndex((prev) => prev + 1);
  }, [headline, badgeText, subheadText, ctaText, photoUrl, theme, posterLayout, historyIndex]);

  const handleUndo = () => {
    if (historyIndex > 0) {
      const prev = history[historyIndex - 1];
      setHeadline(prev.headline);
      setBadgeText(prev.badgeText);
      setSubheadText(prev.subheadText);
      setCtaText(prev.ctaText);
      setPhotoUrl(prev.photoUrl);
      setTheme(prev.theme);
      if (prev.posterLayout) setPosterLayout(prev.posterLayout);
      setCustomDesign(null);
      setHistoryIndex(historyIndex - 1);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const next = history[historyIndex + 1];
      setHeadline(next.headline);
      setBadgeText(next.badgeText);
      setSubheadText(next.subheadText);
      setCtaText(next.ctaText);
      setPhotoUrl(next.photoUrl);
      setTheme(next.theme);
      if (next.posterLayout) setPosterLayout(next.posterLayout);
      setCustomDesign(null);
      setHistoryIndex(historyIndex + 1);
    }
  };

  // Switch Direction Card
  const handleSelectDirection = (dir: CreativeDirection) => {
    pushHistory();
    setSelectedDirectionId(dir.id);
    setHeadline(dir.headline);
    setBadgeText(dir.badge);
    setSubheadText(dir.subhead);
    setCtaText(dir.ctaText);
    setTheme(dir.theme);
    setPhotoUrl(dir.photoUrl);
  };

  const handleSelectHeadline = (newHeadline: string) => {
    pushHistory();
    setHeadline(newHeadline);
    if (customDesign) {
      setCustomDesign({
        ...customDesign,
        layers: customDesign.layers.map((l) =>
          l.id === 'headline' ? { ...l, text: newHeadline } : l
        ),
      });
    }
    toast.success('Headline updated on canvas!');
  };

  // AI Prompt Send — Direct generation on canvas or high-res poster
  const handleSendPrompt = async () => {
    const text = promptInput.trim();
    if (!text) return;

    setIsGenerating(true);
    setHasGenerated(true);
    setGeneratingStage('Synthesizing marketing message and headlines...');
    setActiveUserPrompt(text);
    setPromptInput('');

    if (generationMode === 'poster' || generationMode === 'image_only') {
      try {
        const initialProvider: ImageProviderChoice =
          selectedRefUrls.length > 0 && isTextOnlyImageProvider(aiProviderChoice)
            ? 'gemini'
            : aiProviderChoice;
        setLastBgPromptUsed(text);
        setAiLightboxError(null);
        const requestId = `web-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
        const [genOutcome, imageOutcome] = await Promise.allSettled([
          authFetchWithRetry('/api/social/designs/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            maxTransientRetries: 1,
            body: JSON.stringify({
              prompt: text,
              design,
              caption: caption || effectiveCaption,
              mode: generationMode === 'image_only' ? 'image_only' : 'graphic',
            }),
          }),
          authFetchWithRetry('/api/social/designs/image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            maxTransientRetries: 2,
            body: JSON.stringify({
              prompt: text,
              provider: initialProvider,
              requestId,
              isPoster: generationMode === 'poster',
              aspectRatio,
              autoFromBusiness: false,
              referenceImageUrls: selectedRefUrls,
              businessName: effectiveBusinessName,
              category: brandTagline || '',
              website: effectiveWebsite,
            }),
          }),
        ]);

        const genRes = genOutcome.status === 'fulfilled' ? genOutcome.value : null;
        if (genRes?.ok) {
          const json = await genRes.json();
          setCaption(json.caption);
          if (Array.isArray(json.alternativeHeadlines) && json.alternativeHeadlines.length > 0) {
            setAlternativeHeadlines(json.alternativeHeadlines);
          }
          if (json.design) {
            setCustomDesign(json.design);
            const hl = json.design.layers?.find((l: any) => l.id === 'headline' || l.type === 'text');
            if (hl?.text) setHeadline(hl.text);
            const bd = json.design.layers?.find((l: any) => l.id === 'badge');
            if (bd?.text) setBadgeText(bd.text);
            const sub = json.design.layers?.find((l: any) => l.id === 'subtitle');
            if (sub?.text) setSubheadText(sub.text);
          }
        }

        const imageRes = imageOutcome.status === 'fulfilled' ? imageOutcome.value : null;
        if (imageRes?.ok) {
          const imageJson = await imageRes.json().catch(() => null);
          const targetJobId = imageJson?.jobId || requestId;
          setGeneratingStage(
            generationMode === 'image_only'
              ? 'Rendering clean high-resolution AI commercial image...'
              : 'Rendering high-resolution AI poster graphic (1080 × 1350)...',
          );
          const pollStart = Date.now();
          let transientPollErrors = 0;
          let checking = false;
          const poll = setInterval(async () => {
            if (checking) return;
            checking = true;
            try {
              const check = await authFetch(`/api/social/designs/image?id=${encodeURIComponent(targetJobId)}`);
              if (check.ok) {
                transientPollErrors = 0;
                const job = await check.json();
                if (job.status === 'completed' && job.result?.url) {
                  clearInterval(poll);
                  const newImg = job.result.url;
                  applySelectedBgImage(newImg);
                  setBgCandidates((prev) =>
                    appendImageCandidate(prev, {
                      id: targetJobId,
                      url: newImg,
                      prompt: text,
                      provider: initialProvider,
                      aspectRatio,
                    }),
                  );
                  setBgApprovedUrl(null);
                  setActiveVisualFormat('poster');
                  setIsGenerating(false);
                  setGeneratingStage('');
                  toast.success(
                    generationMode === 'image_only'
                      ? 'Clean AI commercial image generated!'
                      : 'Finished AI Poster generated successfully!',
                  );
                  return;
                } else if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'uncertain') {
                  clearInterval(poll);
                  setIsGenerating(false);
                  setGeneratingStage('');
                  toast.info(job.error || 'AI generation key pending. Retaining sample.');
                  return;
                }
              } else if (check.status === 408 || check.status === 502 || check.status === 503 || check.status === 504) {
                transientPollErrors += 1;
                if (transientPollErrors <= 4 && Date.now() - pollStart < 95000) {
                  return;
                }
                clearInterval(poll);
                setIsGenerating(false);
                setGeneratingStage('');
                toast.error(`Server gateway error (HTTP ${check.status}). Please try again.`);
                return;
              }
              if (Date.now() - pollStart > 95000) {
                clearInterval(poll);
                setIsGenerating(false);
                setGeneratingStage('');
                toast.error('Image generation timed out after 95s. Please try again.');
              }
            } catch {
              transientPollErrors += 1;
              if (transientPollErrors <= 4 && Date.now() - pollStart < 95000) {
                return;
              }
              clearInterval(poll);
              setIsGenerating(false);
              setGeneratingStage('');
              toast.error('Connection interrupted while checking image status. Please retry.');
            } finally {
              checking = false;
            }
          }, 2500);
          return;
        } else {
          if (genRes?.ok) {
            setActiveVisualFormat('poster');
            setIsGenerating(false);
            setGeneratingStage('');
            toast.success('Campaign copy updated! Ready for publishing.');
          } else {
            throw new Error('Could not generate poster copy or image');
          }
        }
      } catch {
        setIsGenerating(false);
        setGeneratingStage('');
        toast.error('Generation failed. Retaining current poster.');
      }
      return;
    }

    try {
      setGeneratingStage('Synthesizing canvas design layers...');
      const res = await authFetchWithRetry('/api/social/designs/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        maxTransientRetries: 1,
        body: JSON.stringify({ prompt: text, design, caption: caption || effectiveCaption, mode: generationMode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Generation failed');
      setCustomDesign(json.design);
      setCaption(json.caption);
      if (Array.isArray(json.alternativeHeadlines) && json.alternativeHeadlines.length > 0) {
        setAlternativeHeadlines(json.alternativeHeadlines);
      }
      const hlLayer = json.design?.layers?.find((l: DesignLayer) => l.id === 'headline');
      if (hlLayer?.text) {
        setHeadline(hlLayer.text);
      }
      toast.success('Design updated. Every layer remains editable.');
    } catch {
      setPromptInput(text);
      toast.error('Generation failed. Your design is unchanged. Please retry.');
    } finally {
      setIsGenerating(false);
      setGeneratingStage('');
    }
  };

  // AI Helpers
  const handleRegenerateImage = async (opts?: {
    promptOverride?: string;
    providerOverride?: ImageProviderChoice;
    openInspector?: boolean;
  }) => {
    if (isGenerating) return;
    const effectivePrompt =
      opts?.promptOverride?.trim() ||
      activeUserPrompt ||
      promptInput.trim() ||
      activeTemplateBgPrompt ||
      'commercial product photography';
    const effectiveProvider: ImageProviderChoice =
      opts?.providerOverride ??
      (selectedRefUrls.length > 0 && isTextOnlyImageProvider(aiProviderChoice)
        ? 'gemini'
        : aiProviderChoice);
    if (opts?.providerOverride) {
      setAiProviderChoice(opts.providerOverride);
    }
    setLastBgPromptUsed(effectivePrompt);
    setAiLightboxError(null);
    if (opts?.openInspector) {
      setInspectLightboxMode('photo');
    }
    setIsGenerating(true);
    setGeneratingStage(
      selectedRefUrls.length > 0
        ? `Blending ${selectedRefUrls.length} reference business photo${selectedRefUrls.length > 1 ? 's' : ''} with Gemini AI...`
        : effectiveProvider === 'openrouter'
          ? 'Rendering high-detail commercial visual with Flux Pro...'
          : effectiveProvider === 'gemini'
            ? 'Rendering commercial photography background with Gemini Vision...'
            : effectiveProvider === 'siliconflow'
              ? 'Rendering commercial photography visual with SiliconFlow...'
              : effectiveProvider === 'nvidia'
                ? 'Rendering commercial photography visual with NVIDIA FLUX...'
                : 'Rendering commercial photography background with Cloudflare FLUX.2...'
    );
    try {
      const requestId = `web-img-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const res = await authFetchWithRetry('/api/social/designs/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        maxTransientRetries: 2,
        body: JSON.stringify({
          prompt: effectivePrompt,
          provider: effectiveProvider,
          requestId,
          isPoster: true,
          aspectRatio,
          autoFromBusiness: false,
          referenceImageUrls: selectedRefUrls,
          businessName: effectiveBusinessName,
          category: brandTagline || '',
          website: effectiveWebsite,
        }),
      });

      if (res.ok) {
        const imageJson = await res.json().catch(() => null);
        const targetJobId = imageJson?.jobId || requestId;
        const pollStart = Date.now();
        let transientPollErrors = 0;
        let checking = false;
        const poll = setInterval(async () => {
          if (checking) return;
          checking = true;
          try {
            const check = await authFetch(`/api/social/designs/image?id=${encodeURIComponent(targetJobId)}`);
            if (check.ok) {
              transientPollErrors = 0;
              const job = await check.json();
              if (job.status === 'completed' && job.result?.url) {
                clearInterval(poll);
                const newImg = job.result.url;
                applySelectedBgImage(newImg);
                setBgCandidates((prev) =>
                  appendImageCandidate(prev, {
                    id: targetJobId,
                    url: newImg,
                    prompt: effectivePrompt,
                    provider: effectiveProvider,
                    aspectRatio,
                  }),
                );
                setBgApprovedUrl(null);
                setActiveVisualFormat('poster');
                setIsGenerating(false);
                setGeneratingStage('');
                setInspectLightboxMode('photo');
                toast.success('✨ Fresh AI commercial photo background generated!');
                return;
              } else if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'uncertain') {
                clearInterval(poll);
                setIsGenerating(false);
                setGeneratingStage('');
                const errMsg = job.error || 'Image generation failed';
                setAiLightboxError(errMsg);
                toast.error(errMsg);
                return;
              }
            } else if (check.status === 408 || check.status === 502 || check.status === 503 || check.status === 504) {
              transientPollErrors += 1;
              if (transientPollErrors <= 4 && Date.now() - pollStart < 95000) {
                return;
              }
              clearInterval(poll);
              setIsGenerating(false);
              setGeneratingStage('');
              const errMsg = `Server gateway error (HTTP ${check.status}). Please try again.`;
              setAiLightboxError(errMsg);
              toast.error(errMsg);
              return;
            }
            if (Date.now() - pollStart > 95000) {
              clearInterval(poll);
              setIsGenerating(false);
              setGeneratingStage('');
              setAiLightboxError('Image generation timed out after 95s');
              toast.error('Image generation timed out after 95s');
            }
          } catch {
            transientPollErrors += 1;
            if (transientPollErrors <= 4 && Date.now() - pollStart < 95000) {
              return;
            }
            clearInterval(poll);
            setIsGenerating(false);
            setGeneratingStage('');
            const errMsg = 'Could not check image status. Please try again.';
            setAiLightboxError(errMsg);
            toast.error(errMsg);
          } finally {
            checking = false;
          }
        }, 1500);
      } else {
        const errPayload = await res.json().catch(() => ({} as { error?: string }));
        const errMsg = errPayload.error || 'Could not initiate image generation';
        setIsGenerating(false);
        setGeneratingStage('');
        setAiLightboxError(errMsg);
        toast.error(errMsg);
      }
    } catch {
      setIsGenerating(false);
      setGeneratingStage('');
      setAiLightboxError('Image generation encountered an error');
      toast.error('Image generation encountered an error');
    }
  };

  const handleMakeShorter = () => {
    const cur = caption || effectiveCaption;
    const sentences = cur.split('. ');
    if (sentences.length > 1) {
      setCaption(sentences.slice(0, 2).join('. ') + (sentences[1]?.endsWith('.') ? '' : '.'));
      toast.success('Caption shortened!');
    } else {
      setCaption('Save 20% on selected services this weekend only. Book your appointment today.');
    }
  };

  const handleModifierPill = (type: 'style' | 'less_text' | 'use_photo') => {
    pushHistory();
    if (type === 'style') {
      const nextIndex = (COMMERCIAL_THEME_KEYS.indexOf(theme) + 1) % COMMERCIAL_THEME_KEYS.length;
      const nextTheme = COMMERCIAL_THEME_KEYS[nextIndex];
      setTheme(nextTheme);
      if (customDesign) {
        setCustomDesign(
          createCommercialPosterDesign({
            brand: effectiveBusinessName,
            headline,
            subtitle: subheadText,
            badge: badgeText,
            cta: ctaText,
            phone: undefined,
            website: effectiveWebsite,
            photo: activeVisualFormat === 'poster' ? (posterUrl || photoUrl) : photoUrl,
            ratio: aspectRatio,
            theme: nextTheme,
            logoUrl: brandLogo || undefined,
            tagline: effectiveTagline || undefined,
          })
        );
      }
      toast.success(`Switched brand style to ${COMMERCIAL_THEMES[nextTheme].name}!`);
    } else if (type === 'less_text') {
      handleMakeShorter();
      setSubheadText('');
    } else if (type === 'use_photo') {
      setReplaceImageOpen(true);
    }
  };

  // Normalize relative media URLs to absolute URLs
  const toAbsoluteUrl = useCallback((url: string) => {
    if (!url || typeof url !== 'string') return url;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
    const origin = typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'https://bgos.site';
    return `${origin.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
  }, []);

  // Build resolved target list for publish / save
  const getResolvedTargets = useCallback(() => {
    return selectedChannels
      .map((p) => {
        if (p === 'googlebusiness') {
          const gbpList = connectedAccounts.filter(
            (a) => a.platform === 'googlebusiness' || a.platform === 'gbp' || a.platform === 'google_business' || a.platform === 'google'
          );
          if (gbpList.length === 0) return null;
          // Smart match: activeProfileId or active workspace businessName, then first active GBP
          const target =
            gbpList.find(
              (a) =>
                (activeProfileId && (a.id === activeProfileId || a.accountId === activeProfileId)) ||
                (effectiveBusinessName && effectiveBusinessName !== 'Your Business' && a.name?.toLowerCase().includes(effectiveBusinessName.toLowerCase())) ||
                (businessName && businessName !== 'Fieseros' && a.name?.toLowerCase().includes(businessName.toLowerCase()))
            ) || gbpList[0];
          return { platform: 'googlebusiness', socialAccountId: target.id };
        }
        const found = connectedAccounts.find((a) => a.platform === p);
        return found ? { platform: p, socialAccountId: found.id } : null;
      })
      .filter(Boolean);
  }, [selectedChannels, connectedAccounts, activeProfileId, businessName]);

  // Save Draft
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftSaveError,setDraftSaveError]=useState('');
  const draftSaving=useRef(false);
  const draftRequest=useRef<{body:string;key:string}|null>(null);
  const handleSaveDraft = async (silent=false) => {
    if(draftSaving.current || isPublishing)return;
    draftSaving.current=true;setDraftSaveError('');
    const snapshot=JSON.stringify({design,caption});
    setIsSavingDraft(true);
    try {
      const targets = getResolvedTargets();
      const isPosterMode = activeVisualFormat === 'poster';
      const resolvedPosterUrl = toAbsoluteUrl(posterUrl || photoUrl || '');
      const mediaList = isPosterMode && resolvedPosterUrl ? [resolvedPosterUrl] : photoUrl ? [toAbsoluteUrl(photoUrl)] : [];

      const requestBody=JSON.stringify({
          status: 'draft',
          expectedUpdatedAt: draftRevision,
          content: (caption || effectiveCaption).trim(),
          mediaUrls: mediaList,
          isPoster: isPosterMode,
          isPreRendered: false,
          design: design,
          linkUrl,
          platforms: selectedChannels,
          targets: targets.length > 0 ? targets : undefined,
          headline,
          gbpPostType: headline || badgeText ? 'offer' : 'whats_new',
          gbpOfferData: {
            title: headline,
            couponCode: badgeText.replace(/[^A-Za-z0-9]/g, ''),
            redeemUrl: linkUrl,
          },
        });
      if(draftRequest.current?.body!==requestBody)draftRequest.current={body:requestBody,key:crypto.randomUUID()};
      const res = await authFetch(editingDraftId ? `/api/social/posts/${editingDraftId}` : '/api/social/posts', {
        method: editingDraftId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key':draftRequest.current.key },
        body:requestBody,
      });
      if (res.ok) {
        const saved=await res.json();
        if(!saved.data?.id||!saved.data.updatedAt)throw new Error('The server did not confirm the saved draft. Retry saving.');
        draftRequest.current=null;
        if(saved.data?.id)setEditingDraftId(saved.data.id);
        if(saved.data?.updatedAt)setDraftRevision(saved.data.updatedAt);
        savedDesignSnapshot.current=snapshot;
        if(!silent)toast.success('Draft saved successfully!');
      } else {
        const result=await res.json().catch(()=>({}));
        throw new Error(result.error||(res.status===409?'This draft changed elsewhere. Reopen the latest saved design before saving.':'Draft could not be saved. Please retry.'));
      }
    } catch(error) {
      const message=error instanceof Error?error.message:'Draft could not be saved. Check your connection and retry.';
      setDraftSaveError(message);if(!silent)toast.error(message);
    } finally {
      draftSaving.current=false;setIsSavingDraft(false);
    }
  };

  // Final Publish
  const [isPublishing, setIsPublishing] = useState(false);
  const handlePublishNow = async () => {
    setIsPublishing(true);
    try {
      const targets = getResolvedTargets();
      const isPosterMode = activeVisualFormat === 'poster';
      const resolvedPosterUrl = toAbsoluteUrl(posterUrl || photoUrl || '');
      const mediaList = isPosterMode && resolvedPosterUrl ? [resolvedPosterUrl] : photoUrl ? [toAbsoluteUrl(photoUrl)] : [];

      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId: editingDraftId || undefined,
          expectedUpdatedAt: draftRevision,
          status: publishMode === 'schedule' ? 'scheduled' : 'published',
          scheduledAt: publishMode === 'schedule' ? scheduledDateTime : null,
          content: (caption || effectiveCaption).trim(),
          mediaUrls: mediaList,
          isPoster: isPosterMode,
          isPreRendered: false,
          design: design,
          linkUrl,
          platforms: selectedChannels,
          targets: targets.length > 0 ? targets : undefined,
          headline,
          gbpPostType: headline || badgeText ? 'offer' : 'whats_new',
          gbpOfferData: {
            title: headline,
            couponCode: badgeText.replace(/[^A-Za-z0-9]/g, ''),
            redeemUrl: linkUrl,
          },
        }),
      });

      if (res.ok) {
        const json = await res.json();
        toast.success(
          publishMode === 'schedule'
            ? 'Post scheduled successfully!'
            : 'Post queued for publishing. Check Posts for delivery status.'
        );
        setReviewModalOpen(false);
        if (onPublishSuccess && json.post?.id) {
          onPublishSuccess(json.post.id);
        } else if (onNavigateToPosts) {
          onNavigateToPosts();
        }
      } else {
        const errJson = await res.json().catch(() => ({}));
        toast.error(errJson?.error || 'Failed to publish post. Please check connected accounts.');
      }
    } catch {
      toast.error('Network error during publishing.');
    } finally {
      setIsPublishing(false);
    }
  };

  const currentDesignSnapshot=JSON.stringify({design,caption});
  useEffect(()=>{
    if(!editingDraftId||isSavingDraft||isPublishing||draftSaveError||savedDesignSnapshot.current===currentDesignSnapshot)return;
    const timer=setTimeout(()=>{void handleSaveDraft(true);},1500);
    return ()=>clearTimeout(timer);
  },[currentDesignSnapshot,editingDraftId,isSavingDraft,isPublishing,draftSaveError]);

  // ─── Mode Switcher Bar ──────────────────────────────────────────────────
  const renderModeSwitcher = () => (
    <div className="flex items-center justify-between flex-wrap gap-2.5 pb-2 border-b border-border/70">
      <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
        <button
          type="button"
          onClick={() => setEntryView('ai')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
            entryView === 'ai'
              ? 'bg-white dark:bg-slate-900 text-[#009F50] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          )}
        >
          <Sparkles className="size-3.5 text-[#009F50]" />
          <span>AI Post Creator</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-[#009F50] font-semibold">
            Default
          </span>
        </button>
        <button
          type="button"
          onClick={() => setEntryView('gallery')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
            entryView === 'gallery'
              ? 'bg-white dark:bg-slate-900 text-[#009F50] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          )}
        >
          <LayoutTemplate className="size-3.5" />
          <span>Flyer Templates</span>
        </button>
        <button
          type="button"
          onClick={() => setEntryView('studio')}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
            entryView === 'studio'
              ? 'bg-white dark:bg-slate-900 text-[#009F50] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          )}
        >
          <Palette className="size-3.5" />
          <span>Canvas Studio</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-muted-foreground hidden sm:inline">
          {entryView === 'ai'
            ? 'AI-generated localized post copy & multi-channel dispatch'
            : entryView === 'gallery'
            ? 'One-tap business flyer templates'
            : 'Multi-layer graphic canvas designer'}
        </span>
      </div>
    </div>
  );

  // ─── AI-First Post Creator (matching mobile app UX) ──────────────────────
  if (entryView === 'ai') {
    return (
      <div className="w-full space-y-5">
        {renderModeSwitcher()}

        {/* AI Creator Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Topic Prompt + Photo Upload + Suggestions */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-card border border-border/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="size-7 rounded-lg bg-emerald-500/10 text-[#009F50] flex items-center justify-center">
                    <Sparkles className="size-4" />
                  </div>
                  <h2 className="text-sm font-bold text-foreground">
                    Create Post with AI (Google Business, Facebook &amp; Instagram)
                  </h2>
                </div>
                <Badge variant="outline" className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 border-emerald-300/40">
                  AI + Photo Upload
                </Badge>
              </div>

              {/* Prompt Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>What would you like to post about today?</span>
                  <span className="text-[10px] text-muted-foreground font-normal">
                    Describe your offer, update, or pick an idea below
                  </span>
                </label>
                <Textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="e.g. Verified IT Strategy & Consulting services for growing businesses in Patna with free 30-min architecture consultation..."
                  className="text-xs resize-none h-24 bg-background leading-relaxed"
                />
              </div>

              {/* Inspiration Chips */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-muted-foreground flex items-center gap-1">
                  <Sparkles className="size-3 text-[#009F50]" />
                  Inspiration Ideas for {effectiveBusinessName}:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {dynamicInspirationIdeas.map((idea, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setAiPrompt(idea)}
                      className={cn(
                        'text-left text-[11px] py-1 px-2.5 rounded-lg border transition-all',
                        aiPrompt === idea
                          ? 'bg-[#E8F8EF] dark:bg-emerald-950/40 border-[#009F50] text-[#009F50] font-bold'
                          : 'bg-background hover:bg-muted text-slate-700 dark:text-slate-300 border-border'
                      )}
                    >
                      {idea}
                    </button>
                  ))}
                </div>
              </div>

              {/* Upload Photo Section */}
              <div className="space-y-2 pt-2 border-t border-border/70">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="size-3.5 text-[#009F50]" />
                    Attach Image (Optional)
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    Upload your real photo, or leave empty for AI generation
                  </span>
                </label>

                {attachedImageUrl ? (
                  <div className="flex items-center justify-between p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/40 bg-emerald-50/50 dark:bg-emerald-950/20">
                    <div className="flex items-center gap-3">
                      <img
                        src={attachedImageUrl}
                        alt="Attached"
                        className="size-12 rounded-lg object-cover border border-emerald-300/40"
                      />
                      <div>
                        <p className="text-xs font-bold text-foreground">Custom Photo Attached</p>
                        <p className="text-[11px] text-muted-foreground">Will be published directly with your post</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setAttachedImageUrl(null)}
                      className="size-8 p-0 text-slate-500 hover:text-rose-600"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-border hover:border-[#009F50] bg-muted/30 hover:bg-[#E8F8EF]/30 cursor-pointer transition-colors">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/jpg"
                      onChange={handleAiImageUpload}
                      disabled={isUploadingAttachedPhoto}
                      className="hidden"
                    />
                    {isUploadingAttachedPhoto ? (
                      <>
                        <Loader2 className="size-4 animate-spin text-[#009F50]" />
                        <span className="text-xs font-medium text-muted-foreground">Uploading photo to cloud storage...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="size-4 text-[#009F50]" />
                        <span className="text-xs font-medium text-foreground">
                          Click to upload an authentic image (PNG, JPG, WebP)
                        </span>
                      </>
                    )}
                  </label>
                )}
              </div>

              {/* Generate Action Button */}
              <Button
                type="button"
                onClick={() => handleGenerateAiPost()}
                disabled={isGeneratingAiPost || isUploadingAttachedPhoto}
                className="w-full h-10 gap-2 bg-[#009F50] hover:bg-[#008A45] text-white font-bold text-xs rounded-xl shadow-xs"
              >
                {isGeneratingAiPost ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>AI Crafting Local SEO Copy &amp; Visual...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4" />
                    <span>Generate Post &amp; Visual with AI</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Right Column: Live Visual Preview & Instant Publishing */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-card border border-border/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Post Preview &amp; Publishing</span>
                <span className="text-[10px] text-muted-foreground">Ready to review</span>
              </div>

              {/* Post Creative Card */}
              <div className="border border-border/80 rounded-xl overflow-hidden bg-background shadow-2xs">
                <div className="aspect-video w-full bg-muted/40 relative overflow-hidden">
                  <img
                    src={
                      aiGeneratedPost?.imageUrl ||
                      attachedImageUrl ||
                      photoUrl ||
                      posterUrl ||
                      brandLogo ||
                      'https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80'
                    }
                    alt="Preview"
                    onError={(e) => {
                      const el = e.currentTarget as HTMLImageElement;
                      if (!el.src.includes('1557804506')) {
                        el.src = 'https://images.unsplash.com/photo-1557804506-669a67965ba0?auto=format&fit=crop&w=1200&q=80';
                        el.style.display = 'block';
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2">
                    <Badge className="bg-black/70 text-white text-[10px] border-none font-semibold">
                      {effectiveBusinessName}
                    </Badge>
                  </div>
                </div>

                <div className="p-3.5 space-y-2">
                  <input
                    type="text"
                    value={aiGeneratedPost?.headline || headline || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHeadline(val);
                      if (aiGeneratedPost) setAiGeneratedPost({ ...aiGeneratedPost, headline: val });
                    }}
                    placeholder="Post Headline (Catchy & Local Search Friendly)"
                    className="w-full text-xs font-bold text-foreground bg-transparent border-b border-border/60 pb-1 focus:outline-none focus:border-[#009F50]"
                  />
                  <Textarea
                    rows={4}
                    value={aiGeneratedPost?.caption || caption || effectiveCaption || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCaption(val);
                      if (aiGeneratedPost) setAiGeneratedPost({ ...aiGeneratedPost, caption: val });
                    }}
                    placeholder="Post caption and localized SEO copy..."
                    className="text-xs resize-none bg-background leading-relaxed"
                  />
                </div>
              </div>

              {/* Publishing Channels Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Target Channels</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'googlebusiness', label: 'Google Business Profile' },
                    { id: 'facebook', label: 'Facebook Page' },
                    { id: 'instagram', label: 'Instagram' },
                  ].map((ch) => {
                    const isSelected = selectedChannels.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChannel(ch.id)}
                        className={cn(
                          'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all',
                          isSelected
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-[#009F50] text-[#009F50]'
                            : 'bg-background border-border text-muted-foreground'
                        )}
                      >
                        <span className={cn('size-2 rounded-full', isSelected ? 'bg-[#009F50]' : 'bg-slate-300')} />
                        {ch.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Publish Actions */}
              <div className="pt-2 border-t border-border/70 space-y-2">
                <Button
                  type="button"
                  onClick={() => handleAiDirectPublish(false)}
                  disabled={isAiPublishing || isGeneratingAiPost}
                  className="w-full h-10 gap-2 bg-[#009F50] hover:bg-[#008A45] text-white font-bold text-xs rounded-xl shadow-xs"
                >
                  {isAiPublishing ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>Publishing to Connected Channels...</span>
                    </>
                  ) : (
                    <>
                      <Send className="size-3.5" />
                      <span>Publish to Channels Now</span>
                    </>
                  )}
                </Button>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAiDirectPublish(true)}
                    disabled={isAiPublishing || isGeneratingAiPost}
                    className="h-8 text-xs font-semibold gap-1.5"
                  >
                    <Calendar className="size-3.5" />
                    <span>Schedule</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEntryView('studio')}
                    className="h-8 text-xs font-semibold gap-1.5 text-primary"
                  >
                    <Palette className="size-3.5" />
                    <span>Canvas Studio</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── Gallery entry: Flyer-Maker-style template picker ────────────────
  if (entryView === 'gallery') {
    return (
      <div className="w-full space-y-4">
        {renderModeSwitcher()}
        <PosterTemplateGallery
          business={{
            businessName: effectiveBusinessName,
            category,
            phone: effectivePhone,
            website: effectiveWebsite,
            logoUrl: brandLogo,
            tagline: effectiveTagline,
          }}
          onSelect={applyTemplate}
          onStartFromPrompt={() => setEntryView('studio')}
        />
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      {renderModeSwitcher()}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="rounded border px-3 py-2" disabled={isSavingDraft||isPublishing} onClick={()=>loadDesignDrafts()}>Open saved design</button>
        {moreDrafts&&<button type="button" onClick={()=>loadDesignDrafts(draftPage+1)}>Load more drafts</button>}
        {designDrafts.length>0&&<select disabled={isSavingDraft||isPublishing} aria-label="Saved designs" className="rounded-xl border border-border/80 bg-card text-xs p-2" value={editingDraftId||''} onChange={e=>{
          const draft=designDrafts.find(d=>d.id===e.target.value);
          if(!draft)return;
          if(savedDesignSnapshot.current!==currentDesignSnapshot&&!window.confirm('Open this saved design and replace unsaved changes?'))return;
          try{
            if (Array.isArray(draft.mediaUrls) && draft.mediaUrls.length > 0 && typeof draft.mediaUrls[0] === 'string') {
              setPosterUrl(draft.mediaUrls[0]);
              setActiveVisualFormat('poster');
            }
            if (draft.designJson) {
              try {
                setCustomDesign(validateDesign(JSON.parse(draft.designJson)));
                savedDesignSnapshot.current=JSON.stringify({design:JSON.parse(draft.designJson),caption:draft.content});
              } catch {
                throw new Error('Invalid saved design');
              }
            } else {
              savedDesignSnapshot.current=JSON.stringify({design:null,caption:draft.content});
            }
            setCaption(draft.content || '');
            setEditingDraftId(draft.id);
            setDraftRevision(draft.updatedAt);setDraftSaveError('');draftRequest.current=null;
            toast.success('Design draft loaded!');
          }catch{
            toast.error('This design could not be opened');
          }
        }}>
          <option value="">Choose a draft</option>{designDrafts.map(d=><option key={d.id} value={d.id}>{d.content ? d.content.slice(0,70) : 'Saved draft'}</option>)}
        </select>}
      </div>
      {draftSaveError&&<div role="alert" className="rounded-lg border border-red-300 p-3 text-sm"><p>{draftSaveError}</p><button type="button" disabled={isSavingDraft} onClick={()=>void handleSaveDraft()}>Retry save</button></div>}
      {/* ─── 2-Column Canvas Studio Layout ──────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ─── LEFT COLUMN: Creative Copilot (5 cols) ───────────────────────── */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Brand Pill Header */}
          <div className="bg-card border border-border/80 rounded-2xl p-3 flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-xl bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center shrink-0 shadow-2xs">
                {businessName.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-foreground">Brand: {businessName}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </div>
                <p className="text-[11px] text-muted-foreground">Professional · Friendly</p>
              </div>
            </div>
            <Badge variant="outline" className="text-[10px] font-semibold text-primary border-primary/20 bg-primary/5">
              Active
            </Badge>
            <button
              type="button"
              onClick={() => setEntryView('gallery')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted/50 transition-all"
            >
              <LayoutGrid className="size-3.5 text-primary" />
              Templates{activeTemplateId && getTemplateById(activeTemplateId) ? `: ${getTemplateById(activeTemplateId)!.name}` : ''}
            </button>
          </div>

          {/* 2. Conversational Copilot Chat Thread */}
          <div className="bg-card border border-border/80 rounded-2xl p-4 space-y-4 shadow-2xs">
            {/* User message */}
            {hasGenerated && activeUserPrompt ? (
              <div className="flex items-start justify-end gap-2.5">
                <div className="bg-muted/70 hover:bg-muted text-foreground text-xs leading-relaxed rounded-2xl rounded-tr-xs p-3.5 max-w-[85%] border border-border/50">
                  {activeUserPrompt}
                </div>
                <div className="size-7 rounded-full bg-slate-800 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-1">
                  {userInitials}
                </div>
              </div>
            ) : null}

            {/* AI Assistant Direct Generation State */}
            <div className="flex items-start gap-2.5">
              <div className="size-7 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-1 border border-primary/20">
                <Sparkles className="size-3.5" />
              </div>
              <div className="space-y-3 flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-semibold text-foreground">
                    {isGenerating
                      ? generatingStage || 'Synthesizing creative post...'
                      : hasGenerated
                      ? 'Content & design synthesized directly to canvas.'
                      : `Welcome to ${effectiveBusinessName} Marketing Studio. Generate on-brand social posts in 1 tap.`}
                  </p>
                  <Badge variant="outline" className="text-[10px] font-semibold text-primary border-primary/20 bg-primary/5">
                    {generationMode === 'image_only' ? '🖼️ Image Only' : generationMode === 'poster' ? '🖼️ AI Poster' : '🎨 Graphic + Copy'}
                  </Badge>
                </div>

                {/* Generated Creative Preview Card in Chat */}
                <div className="border border-border/80 rounded-xl p-2.5 bg-background/80 flex items-center gap-3 shadow-2xs">
                  <div className="size-14 rounded-lg overflow-hidden shrink-0 border border-border/60 bg-muted/30 relative">
                    <img
                      src={activeVisualFormat === 'poster' ? (posterUrl || photoUrl) : photoUrl}
                      alt="Visual Preview"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = photoUrl;
                      }}
                    />
                    {isGenerating && (
                      <div className="absolute inset-0 bg-background/70 backdrop-blur-xs flex items-center justify-center">
                        <Sparkles className="size-4 text-primary animate-spin" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{headline || effectiveHeadline}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{subheadText || (caption || effectiveCaption).slice(0, 50)}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRightTab('design');
                        setActiveVisualFormat('poster');
                      }}
                      className="text-[10px] font-bold text-primary hover:underline mt-0.5 flex items-center gap-1"
                    >
                      <span>View full canvas</span>
                      <span>→</span>
                    </button>
                  </div>
                </div>

                {/* Alternative Headlines Chips */}
                <div className="space-y-2 pt-1 bg-muted/20 border border-border/60 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
                      <Sparkles className="size-3 text-primary" />
                      Alternative Headlines
                    </span>
                    <span className="text-[10px] text-muted-foreground">Click to apply to canvas</span>
                  </div>
                  <div className="space-y-1.5">
                    {alternativeHeadlines.map((altHl, idx) => {
                      const isActive = headline === altHl;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectHeadline(altHl)}
                          className={`w-full text-left p-2.5 rounded-lg text-xs font-medium border transition-all flex items-start justify-between gap-2 ${
                            isActive
                              ? 'bg-primary/10 border-primary text-primary font-bold shadow-2xs'
                              : 'bg-card border-border/80 hover:border-primary/40 text-foreground hover:bg-muted/50'
                          }`}
                        >
                          <span className="leading-snug flex-1">"{altHl}"</span>
                          {isActive && <Check className="size-3.5 text-primary shrink-0 mt-0.5 stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Caption Card */}
            <div className="bg-muted/30 border border-border/80 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <FileText className="size-3.5 text-primary" />
                  <span>Marketing Caption</span>
                  <span className="text-[10px] text-muted-foreground font-normal ml-1">
                    ({(caption || effectiveCaption).trim().split(/\s+/).filter(Boolean).length} words)
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(caption || effectiveCaption);
                      toast.success('Caption copied to clipboard!');
                    }}
                    className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
                  >
                    <Copy className="size-3" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingCaption(!isEditingCaption)}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    {isEditingCaption ? 'Done' : 'Edit caption'}
                  </button>
                  <button
                    type="button"
                    onClick={handleMakeShorter}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Make shorter
                  </button>
                </div>
              </div>

              {isEditingCaption ? (
                <Textarea
                  value={caption || effectiveCaption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={6}
                  className="text-xs bg-card resize-none"
                />
              ) : (
                <p className="text-xs text-muted-foreground leading-relaxed select-text whitespace-pre-line">
                  {caption || effectiveCaption}
                </p>
              )}
            </div>

            {/* 4. Info Alert */}
            <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl flex items-start gap-2 text-xs text-blue-700 dark:text-blue-300">
              <Info className="size-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
              <span>Click any text or element on the canvas to edit inline. All changes are saved automatically.</span>
            </div>

            {/* 5. Prompt Modifier Pills */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleModifierPill('style')}
                className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-card border border-border hover:border-primary/30 text-foreground transition-all"
              >
                Change style
              </button>
              <button
                type="button"
                onClick={() => handleModifierPill('less_text')}
                className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-card border border-border hover:border-primary/30 text-foreground transition-all"
              >
                Less text
              </button>
              <button
                type="button"
                onClick={() => handleModifierPill('use_photo')}
                className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-card border border-border hover:border-primary/30 text-foreground transition-all"
              >
                Use my photo
              </button>
            </div>

            {/* Dynamic Prompt Suggestions based on Google Business Profile & Website */}
            {suggestions.length > 0 && (
              <div className="space-y-1.5 p-3 rounded-2xl bg-muted/30 border border-border/60">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <span>💡 Suggested for your business:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchSuggestions(true)}
                    disabled={loadingSuggestions}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1 font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCw className={`size-3 ${loadingSuggestions ? 'animate-spin' : ''}`} />
                    <span>Refresh Ideas</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
                  {suggestions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setPromptInput(s.prompt);
                        toast.info(`Loaded suggestion: ${s.title || s.chipLabel || 'Marketing idea'}`);
                      }}
                      className="shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold bg-card border border-border/80 hover:border-primary/50 hover:bg-primary/5 text-foreground transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <span>{s.icon || '💡'}</span>
                      <span>{s.title || s.chipLabel}</span>
                    </button>
                  ))}
                </div>
                {websiteTags.length > 0 && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-thin pt-1 border-t border-border/40">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0 mr-1">Website Features:</span>
                    {websiteTags.map((tag, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          const cleanTag = tag.replace(/^[^\w\s]+/, '').trim();
                          setPromptInput((prev) => (prev ? `${prev} - ${cleanTag}` : cleanTag));
                          toast.info(`Added feature: ${tag}`);
                        }}
                        className="shrink-0 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-muted/60 hover:bg-primary/10 hover:text-primary text-muted-foreground transition-all cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 6. Prompt Input Bar with Mode Switcher */}
            <div className="space-y-2">
              {/* 3-Way Mode Switcher Pill */}
              <div className="flex items-center gap-1.5 p-1 bg-muted/40 rounded-xl border border-border/60 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setGenerationMode('poster');
                    setActiveVisualFormat('poster');
                  }}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    generationMode === 'poster'
                      ? 'bg-card text-foreground shadow-2xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Sparkles className="size-3.5 text-primary" />
                  <span>🖼️ AI Poster</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGenerationMode('graphic');
                    setActiveVisualFormat('canvas');
                  }}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    generationMode === 'graphic'
                      ? 'bg-card text-foreground shadow-2xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Palette className="size-3.5 text-primary" />
                  <span>✏️ Editable Canvas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGenerationMode('image_only')}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    generationMode === 'image_only'
                      ? 'bg-card text-foreground shadow-2xs border border-border/80'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ImageIcon className="size-3.5 text-primary" />
                  <span>📷 Photo Only</span>
                </button>
              </div>

              <div className="relative border border-border/80 rounded-2xl bg-card p-2 shadow-2xs focus-within:border-primary/50 transition-all">
                <Textarea
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendPrompt();
                    }
                  }}
                  placeholder={
                    generationMode === 'poster'
                      ? 'Describe your campaign to generate a finished AI creative poster (e.g. Fieseros AI Assistant)...'
                      : generationMode === 'image_only'
                      ? 'Describe the image or photography to generate...'
                      : 'Describe your promotional campaign, offer or layout adjustments...'
                  }
                  rows={2}
                  className="border-0 focus-visible:ring-0 shadow-none text-xs resize-none p-1 placeholder:text-muted-foreground/70"
                />

                {selectedRefUrls.length > 0 && (
                  <div className="flex items-center gap-1.5 px-1 pb-1 flex-wrap">
                    <span className="text-[10px] font-bold text-purple-600 uppercase tracking-wide">
                      AI Ref ({selectedRefUrls.length}/3):
                    </span>
                    {selectedRefUrls.map((url) => (
                      <div
                        key={url}
                        className="relative size-8 rounded-md overflow-hidden border border-purple-400 shrink-0 group"
                      >
                        <img src={url} alt="Selected AI reference" className="size-full object-cover" />
                        <button
                          type="button"
                          onClick={() => toggleRefPhoto(url)}
                          aria-label="Remove reference photo"
                          className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-border/40 mt-1">
                  <div className="flex items-center gap-1.5">
                  <input
                    ref={refPhotoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadRefPhoto}
                    className="hidden"
                    aria-label="Upload business reference photo for AI"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => refPhotoInputRef.current?.click()}
                    disabled={uploadingRefPhoto}
                    className="h-7 px-2 text-[11px] font-medium text-purple-600 hover:text-purple-700 hover:bg-purple-50 gap-1 rounded-lg"
                  >
                    {uploadingRefPhoto ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
                    <span>{uploadingRefPhoto ? 'Uploading…' : 'AI Ref Photo'}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setReplaceImageOpen(true)}
                    className="h-7 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground gap-1 rounded-lg"
                  >
                    <ImageIcon className="size-3.5" />
                    <span>Image ({selectedRefUrls.length > 0 ? `${selectedRefUrls.length} Ref` : '▾'})</span>
                  </Button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  disabled={!promptInput.trim() || isGenerating}
                  onClick={handleSendPrompt}
                  className="size-7 p-0 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs shrink-0"
                >
                  <Send className={`size-3.5 ${isGenerating ? 'animate-pulse' : ''}`} />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── RIGHT COLUMN: Live Visual Canvas & Editor (7 cols) ───────────── */}
        <div className="lg:col-span-7 space-y-4">
          {/* Top View Selector Tabs: Finished AI Poster | Editable Canvas | Channel preview */}
          <div className="flex items-center justify-between border-b border-border pb-1">
            <div className="flex items-center gap-4 sm:gap-6">
              <button
                type="button"
                onClick={() => {
                  setActiveRightTab('design');
                  setActiveVisualFormat('poster');
                }}
                className={`relative py-2 text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  activeRightTab === 'design' && activeVisualFormat === 'poster'
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>🖼️ Finished AI Poster</span>
                {activeRightTab === 'design' && activeVisualFormat === 'poster' && (
                  <span className="absolute bottom-[-1px] left-0 right-0 h-[2.5px] rounded-t-full bg-primary" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveRightTab('design');
                  setActiveVisualFormat('canvas');
                }}
                className={`relative py-2 text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  activeRightTab === 'design' && activeVisualFormat === 'canvas'
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>✏️ Editable Canvas</span>
                {activeRightTab === 'design' && activeVisualFormat === 'canvas' && (
                  <span className="absolute bottom-[-1px] left-0 right-0 h-[2.5px] rounded-t-full bg-primary" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveRightTab('preview')}
                className={`relative py-2 text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  activeRightTab === 'preview'
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>Channel preview</span>
                {activeRightTab === 'preview' && (
                  <span className="absolute bottom-[-1px] left-0 right-0 h-[2.5px] rounded-t-full bg-primary" />
                )}
              </button>
            </div>

            {/* Undo / Redo + Aspect Ratio Controls */}
            <div className="flex items-center gap-2">
              {/* Aspect Ratio Picker */}
              <button
                type="button"
                onClick={() => {
                  const ratios: AspectRatio[] = ['4:5', '1:1', '9:16', '16:9'];
                  const nextRatio = ratios[(ratios.indexOf(aspectRatio) + 1) % ratios.length];
                  setAspectRatio(nextRatio);
                  setCustomDesign(null);
                  toast.info(`Aspect ratio changed to ${nextRatio} — design re-laid out`);
                }}
                className="flex items-center gap-1 bg-card hover:bg-muted/50 border border-border rounded-xl px-2.5 py-1 text-xs font-semibold text-foreground transition-all cursor-pointer"
              >
                <span className="size-2.5 border border-foreground/60 rounded-xs" />
                <span>
                  {aspectRatio === '4:5'
                    ? 'Portrait'
                    : aspectRatio === '1:1'
                    ? 'Square'
                    : aspectRatio === '9:16'
                    ? 'Story'
                    : 'Landscape'}{' '}
                  · {aspectRatio}
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground ml-1" />
              </button>

              {/* Undo / Redo */}
              <div className="flex items-center border border-border rounded-xl bg-card overflow-hidden">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={historyIndex <= 0}
                  className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted/50 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                  title="Undo"
                >
                  <RotateCcw className="size-3.5" />
                </button>
                <div className="w-[1px] h-4 bg-border" />
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={historyIndex >= history.length - 1}
                  className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted/50 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                  title="Redo"
                >
                  <RotateCw className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Pro Flyer Layout Template Selector (Parity with Mobile) */}
          <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-none">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider shrink-0 mr-1">
              Flyer Style:
            </span>
            {FLYER_LAYOUT_TEMPLATES.map((tmpl) => {
              const isSelected = posterLayout === tmpl.id;
              return (
                <button
                  key={tmpl.id}
                  type="button"
                  onClick={() => {
                    pushHistory();
                    setPosterLayout(tmpl.id);
                    setCustomDesign(null);
                    toast.info(`Layout switched to ${tmpl.name}!`);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 shrink-0 ${
                    isSelected
                      ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                      : 'bg-card text-foreground border-border hover:bg-muted/50'
                  }`}
                  title={tmpl.description}
                >
                  <span>{tmpl.name}</span>
                  <span
                    className={`text-[10px] font-medium ${
                      isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    ({tmpl.badge.split('&')[0].trim()})
                  </span>
                </button>
              );
            })}
          </div>

          {activeRightTab === 'design' ? (
            activeVisualFormat === 'poster' ? (
              /* ─── FINISHED AI CREATIVE POSTER VIEW ────────────────────────── */
              <div className="space-y-3">
                <div className="relative rounded-2xl overflow-hidden border border-border shadow-md bg-gradient-to-b from-card to-muted/20 flex flex-col items-center justify-center p-3 sm:p-5">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Inspect finished poster in full screen"
                    onClick={() => {
                      if (!isGenerating) setInspectLightboxMode('poster');
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !isGenerating) {
                        e.preventDefault();
                        setInspectLightboxMode('poster');
                      }
                    }}
                    className="relative max-w-[420px] w-full aspect-[4/5] rounded-xl overflow-hidden shadow-2xl bg-zinc-950 border border-border/80 group cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <img
                      src={activePosterImage}
                      alt="Promotional marketing poster"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.opacity = '0.5';
                      }}
                      className={`w-full h-full object-cover transition-all duration-500 ${isGenerating ? 'opacity-30 scale-95 blur-xs' : 'opacity-100 scale-100 group-hover:scale-[1.01]'}`}
                    />

                    {/* Animated AI Generator Overlay */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-background/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-20 animate-in fade-in duration-300">
                        <div className="size-14 rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-center mb-3 shadow-inner">
                          <Sparkles className="size-7 text-primary animate-pulse" />
                        </div>
                        <h4 className="text-sm font-bold text-foreground">Creating Your AI Campaign</h4>
                        <p className="text-xs text-muted-foreground mt-1 max-w-xs leading-relaxed">
                          {generatingStage || 'Synthesizing professional poster layout & copy...'}
                        </p>
                        <div className="flex items-center gap-2 mt-4">
                          <span className="size-2 rounded-full bg-primary animate-ping" />
                          <span className="text-[11px] font-semibold text-primary">Gemini Vision & Layout</span>
                        </div>
                      </div>
                    )}

                    {/* Top Scrim with Offer Badge, Full Screen & Download Actions */}
                    <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
                      <div
                        style={{ backgroundColor: activeThemeConfig.badgeBg, color: activeThemeConfig.badgeText }}
                        className="font-black text-[11px] px-3 py-1 rounded-full uppercase tracking-wider shadow-sm pointer-events-auto border border-white/20"
                      >
                        {badgeText || 'SPECIAL OFFER'}
                      </div>
                      <div className="flex items-center gap-1.5 pointer-events-auto">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectLightboxMode('poster');
                          }}
                          className="bg-black/75 backdrop-blur-md px-2.5 py-1 rounded-full text-[10px] font-bold text-white tracking-wide uppercase border border-white/20 shadow-xs flex items-center gap-1 hover:text-emerald-300 transition-colors cursor-pointer"
                          title="Inspect full screen"
                        >
                          <Maximize2 className="size-3" />
                          <span>Full Screen</span>
                        </button>
                        {activePosterImage ? (
                          <a
                            href={activePosterImage}
                            download="marketing-poster.jpg"
                            onClick={(e) => e.stopPropagation()}
                            className="bg-black/75 backdrop-blur-md px-2.5 py-1 rounded-full text-[10px] font-bold text-white tracking-wide uppercase border border-white/20 shadow-xs flex items-center gap-1 hover:text-primary transition-colors"
                            title="Download image"
                          >
                            <Download className="size-3" />
                            <span>Save Visual</span>
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {/* Headline Banner Scrim with Smooth Vignette */}
                    <div
                      style={{ background: 'linear-gradient(to top, rgba(7, 10, 19, 0.95) 0%, rgba(7, 10, 19, 0.8) 60%, transparent 100%)' }}
                      className="absolute bottom-14 inset-x-0 pt-12 pb-3 px-4 text-white"
                    >
                      <h3
                        style={{ textShadow: '0 2px 8px rgba(0,0,0,0.95)' }}
                        className="font-black text-lg sm:text-xl leading-tight tracking-tight"
                      >
                        {headline || effectiveHeadline}
                      </h3>
                      {subheadText && (
                        <p
                          style={{ color: activeThemeConfig.subColor, textShadow: '0 1px 4px rgba(0,0,0,0.85)' }}
                          className="text-xs font-semibold mt-1"
                        >
                          {subheadText}
                        </p>
                      )}
                    </div>

                    {/* Auto-Branded Footer Strip */}
                    <div
                      style={{ backgroundColor: activeThemeConfig.footerBg }}
                      className="absolute bottom-0 inset-x-0 h-14 backdrop-blur-md border-t border-white/10 px-4 flex items-center justify-between text-white"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-3">
                        {brandLogo ? (
                          <img src={brandLogo} alt="Logo" className="size-8 rounded-lg object-cover bg-slate-900 border border-white/20 shrink-0" />
                        ) : (
                          <div
                            style={{ backgroundColor: activeThemeConfig.accent }}
                            className="size-8 rounded-lg flex items-center justify-center font-black text-white text-xs shrink-0"
                          >
                            {effectiveBusinessName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-extrabold text-xs text-white truncate">
                            {effectiveBusinessName}
                          </p>
                          <p
                            style={{ color: activeThemeConfig.subColor }}
                            className="text-[10px] font-medium truncate"
                          >
                            {effectiveTagline || `🌐 ${effectiveWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '')}`}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          style={{ backgroundColor: activeThemeConfig.ctaBg, color: activeThemeConfig.ctaText }}
                          className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md shadow-xs"
                        >
                          {ctaText || 'VISIT STORE'}
                        </span>
                        <p className="text-[9px] text-sky-400 font-mono mt-0.5 truncate max-w-[120px]">
                          {effectiveWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Poster Quick Tools Bar */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer h-8 px-3 text-xs font-semibold rounded-xl border border-border bg-card hover:bg-muted/50 transition-all text-foreground shadow-2xs">
                      <Upload className="size-3.5 text-primary" />
                      <span>Upload custom graphic</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handlePosterUpload}
                        className="hidden"
                      />
                    </label>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRegenerateImage()}
                      disabled={isGenerating}
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card text-emerald-600 hover:text-emerald-700"
                    >
                      <Sparkles className="size-3.5 text-emerald-500" />
                      <span>New AI photo</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setInspectLightboxMode('photo')}
                      disabled={isGenerating || !activePosterImage}
                      className={`h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card ${
                        bgApprovedUrl && bgApprovedUrl === activePosterImage
                          ? 'border-emerald-500/50 text-emerald-700 dark:text-emerald-400'
                          : 'text-foreground'
                      }`}
                    >
                      <ZoomIn className="size-3.5 text-emerald-600" />
                      <span>
                        {bgApprovedUrl && bgApprovedUrl === activePosterImage
                          ? 'AI Photo Approved'
                          : `Inspect AI Photo${bgCandidates.length > 1 ? ` (${bgCandidates.length})` : ''}`}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportHd}
                      disabled={isExportingHd}
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card text-foreground"
                    >
                      {isExportingHd ? (
                        <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                      ) : (
                        <Download className="size-3.5 text-emerald-600" />
                      )}
                      <span>{isExportingHd ? 'Exporting…' : 'Export HD'}</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setBrandColoursOpen(true)}
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                    >
                      <Palette className="size-3.5 text-primary" />
                      <span>Style: {activeThemeConfig.name.split(' ')[0]}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setBrandSettingsOpen(true)}
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                    >
                      <span>🏷️ Brand & Logo</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setInspectLightboxMode('poster')}
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card text-foreground"
                    >
                      <Maximize2 className="size-3.5 text-primary" />
                      <span>Inspect Full Screen</span>
                    </Button>
                    <a
                      href={activePosterImage}
                      download="marketing-poster.jpg"
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-all shadow-xs"
                    >
                      <Download className="size-3.5" />
                      <span>Download</span>
                    </a>
                  </div>
                </div>
              </div>
            ) : (
              /* ─── LIVE VISUAL CANVAS ─────────────────────────────────────────── */
              <div className="space-y-3">
                <EditableMarketingDesign design={design} onChange={setCustomDesign} />

                {/* ─── Canvas Quick Tools Bar (Below Canvas) ──────────────────── */}
                <div className="flex items-center justify-center sm:justify-start gap-2 pt-1 border-t border-border/40 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditTextOpen(true)}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                  >
                    <Type className="size-3.5 text-muted-foreground" />
                    <span>Edit text</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setReplaceImageOpen(true)}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                  >
                    <ImageIcon className="size-3.5 text-muted-foreground" />
                    <span>Replace image</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setBrandColoursOpen(true)}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                  >
                    <Palette className="size-3.5 text-muted-foreground" />
                    <span>Brand colours</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setBrandSettingsOpen(true)}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                  >
                    <span>🏷️ Brand & Logo</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const ratios: AspectRatio[] = ['1:1', '4:5', '16:9', '9:16'];
                      const nextRatio = ratios[(ratios.indexOf(aspectRatio) + 1) % ratios.length];
                      setAspectRatio(nextRatio);
                      setCustomDesign(null);
                      toast.info(`Resized to ${nextRatio} — text preserved, layout rebuilt`);
                    }}
                    className="h-8 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card"
                  >
                    <Maximize2 className="size-3.5 text-muted-foreground" />
                    <span>Resize</span>
                  </Button>
                </div>
              </div>
            )
          ) : (
            /* ─── CHANNEL PREVIEW VIEW (Instagram / Facebook Mockup) ───────── */
            <div className="bg-card border border-border/80 rounded-2xl p-4 sm:p-6 space-y-4 max-w-lg mx-auto shadow-sm">
              {/* Instagram Feed Post Card */}
              <div className="border border-border/60 rounded-2xl overflow-hidden bg-background">
                {/* Header */}
                <div className="p-3 flex items-center justify-between border-b border-border/40">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-full bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center">
                      {businessName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-foreground">{businessName.toLowerCase().replace(/\s+/g, '')}</p>
                      <p className="text-[10px] text-muted-foreground">Sponsored · Just now</p>
                    </div>
                  </div>
                  <Instagram className="size-4 text-pink-600" />
                </div>

                {/* Media */}
                {activeVisualFormat === 'poster' ? (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Inspect channel preview poster in full screen"
                    onClick={() => setInspectLightboxMode('poster')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectLightboxMode('poster');
                      }
                    }}
                    className="relative w-full aspect-[4/5] bg-zinc-950 overflow-hidden cursor-pointer group focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <img
                      src={activePosterImage}
                      alt="Promotional marketing poster"
                      className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.opacity = '0.5';
                      }}
                    />
                    {/* Top Scrim */}
                    <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2 pointer-events-none">
                      <span
                        style={{ backgroundColor: activeThemeConfig.badgeBg, color: activeThemeConfig.badgeText }}
                        className="font-black text-[9.5px] px-2 py-0.5 rounded uppercase shadow-xs pointer-events-auto"
                      >
                        {badgeText || 'SPECIAL OFFER'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectLightboxMode('poster');
                        }}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/75 px-2 py-0.5 text-[9.5px] font-bold text-white hover:text-emerald-300 cursor-pointer"
                      >
                        <Maximize2 className="size-2.5" />
                        <span>Full Screen</span>
                      </button>
                    </div>
                    {/* Bottom Headline Scrim */}
                    <div
                      style={{ backgroundColor: activeThemeConfig.scrimBg }}
                      className="absolute bottom-11 inset-x-0 p-3 text-white"
                    >
                      <p
                        style={{ textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}
                        className="font-extrabold text-sm leading-snug line-clamp-2"
                      >
                        {headline || 'Professional Business Services'}
                      </p>
                      {subheadText && (
                        <p
                          style={{ color: activeThemeConfig.subColor }}
                          className="text-[10.5px] font-semibold mt-0.5 line-clamp-1"
                        >
                          {subheadText}
                        </p>
                      )}
                    </div>
                    {/* Auto-Branded Footer Strip */}
                    <div
                      style={{ backgroundColor: activeThemeConfig.footerBg }}
                      className="absolute bottom-0 inset-x-0 h-11 px-3 flex items-center justify-between text-white border-t border-white/10"
                    >
                      <div className="flex items-center gap-2 min-w-0 pr-2">
                        {brandLogo ? (
                          <img src={brandLogo} alt="Logo" className="size-6 rounded-md object-cover bg-slate-900 border border-white/20 shrink-0" />
                        ) : (
                          <div
                            style={{ backgroundColor: activeThemeConfig.accent }}
                            className="size-6 rounded-md flex items-center justify-center font-black text-white text-[10px] shrink-0"
                          >
                            {effectiveBusinessName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-[10.5px] truncate">{effectiveBusinessName}</p>
                          <p
                            style={{ color: activeThemeConfig.subColor }}
                            className="text-[9px] truncate"
                          >
                            {effectiveTagline || `🌐 ${effectiveWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '')}`}
                          </p>
                        </div>
                      </div>
                      <span
                        style={{ backgroundColor: activeThemeConfig.ctaBg, color: activeThemeConfig.ctaText }}
                        className="text-[9px] font-bold px-2 py-0.5 rounded shrink-0"
                      >
                        {ctaText || 'VISIT STORE'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Inspect post visual in full screen"
                    onClick={() => setInspectLightboxMode('photo')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectLightboxMode('photo');
                      }
                    }}
                    className="relative w-full aspect-square bg-zinc-950 overflow-hidden cursor-pointer group"
                  >
                    <img
                      src={photoUrl}
                      alt="Campaign post visual"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/75 px-2 py-0.5 text-[9.5px] font-bold text-white">
                      <Maximize2 className="size-2.5" />
                      <span>Full Screen</span>
                    </span>
                  </div>
                )}

                {/* Caption & Actions */}
                <div className="p-3 space-y-2">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <div className="flex items-center gap-3">
                      <Heart className="size-4 hover:text-rose-500 transition-colors" />
                      <MessageCircle className="size-4" />
                      <Send className="size-4" />
                    </div>
                    <Bookmark className="size-4" />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Instagram Feed Preview
                  </p>
                  <p className="text-xs leading-relaxed text-foreground">
                    <span className="font-bold mr-1.5">{businessName.toLowerCase().replace(/\s+/g, '')}</span>
                    {caption}
                  </p>
                  <a
                    href={linkUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-primary block hover:underline"
                  >
                    👉 {linkUrl}
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* ─── BOTTOM ACTION STRIP ────────────────────────────────────────── */}
          <div className="pt-3 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
            {/* Left: Connected Channels & Link */}
            <div className="flex items-center gap-3 flex-wrap">
              {/* Channels badge */}
              <button
                type="button"
                onClick={() => setChannelPickerOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:border-primary/30 transition-all cursor-pointer"
              >
                <div className="flex items-center -space-x-1">
                  <span className="size-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[8px]">
                    f
                  </span>
                  <span className="size-4 rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white flex items-center justify-center text-[8px]">
                    📸
                  </span>
                </div>
                <span>{selectedChannels.length} accounts selected</span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>

              {/* Link button */}
              <button
                type="button"
                onClick={() => setLinkEditorOpen(true)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
              >
                <Link2 className="size-3.5" />
                <span>Change link</span>
              </button>
            </div>

            {/* Right: Save Draft & Review / Schedule */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Check className="size-3.5 stroke-[3]" />
                <span>Draft saved just now</span>
              </span>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={()=>handleSaveDraft()}
                disabled={isSavingDraft}
                className="h-9 px-4 text-xs font-semibold rounded-xl border-border bg-card"
              >
                {isSavingDraft ? 'Saving...' : 'Save draft'}
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={() => setReviewModalOpen(true)}
                className="h-9 px-5 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs gap-1.5"
              >
                <span>Review & schedule</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* ─── MODAL: Edit Text ──────────────────────────────────────────────── */}
      <Dialog open={editTextOpen} onOpenChange={setEditTextOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Edit Canvas Typography</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Main Headline</label>
              <Input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Make more of your weekend."
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Discount / Offer Badge</label>
              <Input
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                placeholder="e.g. 20% OFF"
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Services Subtitle</label>
              <Input
                value={subheadText}
                onChange={(e) => setSubheadText(e.target.value)}
                placeholder="e.g. Selected services"
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">CTA Button Label</label>
              <Input
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                placeholder="e.g. Book now"
                className="text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                pushHistory();
                setEditTextOpen(false);
                toast.success('Canvas text updated!');
              }}
              className="bg-primary text-primary-foreground font-bold text-xs"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Replace Image ─────────────────────────────────────────── */}
      <Dialog open={replaceImageOpen} onOpenChange={setReplaceImageOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Replace Canvas Background Image</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Upload Button */}
            <label className="flex items-center justify-center gap-2 p-3.5 rounded-xl border border-dashed border-primary/50 bg-primary/5 hover:bg-primary/10 text-primary cursor-pointer text-xs font-bold transition-all">
              <Upload className="size-4" />
              <span>Upload Custom Photo (from Computer/Device)</span>
              <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
            </label>

            {/* Previous Business Photos for AI Reference */}
            <div className="space-y-2 rounded-xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/15 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-foreground">
                    Previous Business Photos ({selectedRefUrls.length}/3 selected for AI)
                  </p>
                  <p className="text-[10.5px] text-muted-foreground">
                    Click &quot;Use as AI Ref&quot; to blend your real business photo into generated AI backgrounds.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploadingRefPhoto}
                  onClick={() => refPhotoInputRef.current?.click()}
                  className="h-7 px-2.5 text-[11px] font-bold border-purple-300 text-purple-700"
                >
                  {uploadingRefPhoto ? 'Uploading…' : '+ Upload Ref'}
                </Button>
              </div>
              {refPhotosLoading ? (
                <p className="text-[11px] text-muted-foreground">Loading your saved business photos…</p>
              ) : refPhotosError ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
                  <span className="truncate">{refPhotosError}</span>
                  <button
                    type="button"
                    onClick={() => void loadBusinessRefPhotos()}
                    className="shrink-0 font-bold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : businessRefPhotos.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {businessRefPhotos.slice(0, 8).map((bp) => {
                    const isRefSelected = selectedRefUrls.includes(bp.url);
                    return (
                      <div
                        key={bp.id}
                        className={`rounded-lg overflow-hidden border bg-card transition-all ${
                          isRefSelected ? 'border-purple-600 ring-2 ring-purple-400/40' : 'border-border'
                        }`}
                      >
                        <img
                          src={bp.url}
                          alt={bp.title || 'Previous business photo'}
                          className="h-16 w-full object-cover"
                        />
                        <div className="flex divide-x divide-border text-[9.5px] font-bold">
                          <button
                            type="button"
                            onClick={() => toggleRefPhoto(bp.url)}
                            className={`flex-1 py-1 ${
                              isRefSelected
                                ? 'bg-purple-600 text-white'
                                : 'text-purple-700 hover:bg-purple-50'
                            }`}
                          >
                            {isRefSelected ? '✓ AI Ref' : 'AI Ref'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pushHistory();
                              setPhotoUrl(bp.url);
                              setReplaceImageOpen(false);
                              toast.success('Applied photo to canvas!');
                            }}
                            className="flex-1 py-1 text-foreground hover:bg-muted"
                          >
                            Use Bg
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  No previous business photos found yet. Upload a photo above or via &quot;+ Upload Ref&quot;.
                </p>
              )}
            </div>

            {/* Category Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: 'all', label: 'All Photos' },
                { id: 'interior', label: 'Minimal Living' },
                { id: 'salon', label: 'Salon & Spa' },
                { id: 'food', label: 'Cafe & Dining' },
                { id: 'auto', label: 'Auto & Tech' },
                { id: 'luxury', label: 'Emerald Luxury' },
                { id: 'service', label: 'Home Services' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPhotoCategory(c.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all ${
                    photoCategory === c.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Photo Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {CURATED_PHOTOS.filter(
                (p) => photoCategory === 'all' || p.category === photoCategory
              ).map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => {
                    pushHistory();
                    setPhotoUrl(photo.url);
                    setReplaceImageOpen(false);
                    toast.success('Updated canvas photography!');
                  }}
                  className={`group rounded-xl overflow-hidden border transition-all text-left relative ${
                    photoUrl === photo.url ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:border-primary/60'
                  }`}
                >
                  <div
                    className="h-24 w-full bg-cover bg-center"
                    style={{ backgroundImage: `url(${photo.url})` }}
                  />
                  <div className="p-2 bg-card">
                    <p className="text-[10px] font-bold text-foreground truncate">{photo.label}</p>
                  </div>
                  {photoUrl === photo.url && (
                    <div className="absolute top-1.5 right-1.5 size-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                      <Check className="size-2.5 stroke-[3]" />
                    </div>
                  )}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-border">
              <label className="text-xs font-bold text-foreground">Or Direct Image URL</label>
              <Input
                value={photoUrl}
                onChange={(e) => setPhotoUrl(e.target.value)}
                placeholder="Paste direct HTTPS image link"
                className="text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                pushHistory();
                setReplaceImageOpen(false);
              }}
              className="bg-primary text-primary-foreground font-bold text-xs"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Brand Colours ─────────────────────────────────────────── */}
      <Dialog open={brandColoursOpen} onOpenChange={setBrandColoursOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Brand Colour Themes</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {COMMERCIAL_THEME_KEYS.map((themeKey) => {
              const cfg = COMMERCIAL_THEMES[themeKey];
              const isSelected = theme === themeKey;
              return (
                <button
                  key={themeKey}
                  type="button"
                  onClick={() => {
                    pushHistory();
                    setTheme(themeKey);
                    if (customDesign) {
                      setCustomDesign(
                        createCommercialPosterDesign({
                          brand: effectiveBusinessName,
                          headline,
                          subtitle: subheadText,
                          badge: badgeText,
                          cta: ctaText,
                          phone: undefined,
                          website: effectiveWebsite,
                          photo: activeVisualFormat === 'poster' ? (posterUrl || photoUrl) : photoUrl,
                          ratio: aspectRatio,
                          theme: themeKey,
                          logoUrl: brandLogo || undefined,
                          tagline: effectiveTagline || undefined,
                          layout: posterLayout,
                        })
                      );
                    }
                    setBrandColoursOpen(false);
                    toast.success(`Switched to ${cfg.name}!`);
                  }}
                  className={`w-full p-3 rounded-xl border flex items-center justify-between text-left transition-all ${
                    isSelected ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-border hover:bg-muted/30'
                  }`}
                >
                  <div>
                    <p className="text-xs font-bold text-foreground">{cfg.name}</p>
                    <p className="text-[11px] text-muted-foreground">Coordinated badge, scrim & CTA palette</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="size-4 rounded-full border border-white/20 shadow-xs" style={{ backgroundColor: cfg.badgeBg }} title="Badge" />
                    <span className="size-4 rounded-full border border-white/20 shadow-xs" style={{ backgroundColor: cfg.ctaBg }} title="CTA" />
                    <span className="size-4 rounded-full border border-white/20 shadow-xs" style={{ backgroundColor: cfg.accent }} title="Accent" />
                  </div>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Select Connected Channels ─────────────────────────────── */}
      <Dialog open={channelPickerOpen} onOpenChange={setChannelPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Select Publishing Channels</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-xs text-muted-foreground">
              Choose the social accounts where you want to publish or schedule this post:
            </p>
            <div className="space-y-2">
              <label
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('instagram') ? prev.filter((c) => c !== 'instagram') : [...prev, 'instagram']
                  );
                }}
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                  selectedChannels.includes('instagram')
                    ? 'border-pink-500 bg-pink-500/5'
                    : 'border-border hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="size-9 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white flex items-center justify-center">
                    <Instagram className="size-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">Instagram</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                      <span>Feed & Story</span>
                      <span>·</span>
                      <span className={isPlatformConnected('instagram') ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}>
                        {isPlatformConnected('instagram') ? 'Connected' : 'Not connected'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={`size-5 rounded-md border flex items-center justify-center ${
                    selectedChannels.includes('instagram')
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'border-input'
                  }`}
                >
                  {selectedChannels.includes('instagram') && <Check className="size-3 stroke-[3]" />}
                </div>
              </label>

              <label
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('facebook') ? prev.filter((c) => c !== 'facebook') : [...prev, 'facebook']
                  );
                }}
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                  selectedChannels.includes('facebook')
                    ? 'border-blue-600 bg-blue-600/5'
                    : 'border-border hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="size-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                    <Facebook className="size-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">Facebook Page</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                      <span>Official Business Page</span>
                      <span>·</span>
                      <span className={isPlatformConnected('facebook') ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}>
                        {isPlatformConnected('facebook') ? 'Connected' : 'Not connected'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={`size-5 rounded-md border flex items-center justify-center ${
                    selectedChannels.includes('facebook')
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'border-input'
                  }`}
                >
                  {selectedChannels.includes('facebook') && <Check className="size-3 stroke-[3]" />}
                </div>
              </label>

              <label
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('googlebusiness') ? prev.filter((c) => c !== 'googlebusiness') : [...prev, 'googlebusiness']
                  );
                }}
                className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                  selectedChannels.includes('googlebusiness')
                    ? 'border-emerald-600 bg-emerald-600/5'
                    : 'border-border hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="size-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                    <Sparkles className="size-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">Google Business Profile</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                      <span>Local Search & Maps Update</span>
                      <span>·</span>
                      <span className={isPlatformConnected('googlebusiness') ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}>
                        {isPlatformConnected('googlebusiness') ? 'Connected' : 'Not connected'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={`size-5 rounded-md border flex items-center justify-center ${
                    selectedChannels.includes('googlebusiness')
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'border-input'
                  }`}
                >
                  {selectedChannels.includes('googlebusiness') && <Check className="size-3 stroke-[3]" />}
                </div>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => setChannelPickerOpen(false)}
              className="bg-primary text-primary-foreground font-bold text-xs"
            >
              Done ({selectedChannels.length} Selected)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Change Link ───────────────────────────────────────────── */}
      <Dialog open={linkEditorOpen} onOpenChange={setLinkEditorOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Booking / Website Link</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-xs text-muted-foreground">
              Customers who click your post or CTA will be directed here:
            </p>
            <Input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://fieseros.com/book"
              className="text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setLinkEditorOpen(false);
                toast.success('Link updated!');
              }}
              className="bg-primary text-primary-foreground font-bold text-xs"
            >
              Save Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Brand & Logo Customization ─────────────────────────────── */}
      <Dialog open={brandSettingsOpen} onOpenChange={setBrandSettingsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <span>🏷️ Brand, Logo & Website</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground">Business Logo</label>
              <div className="flex items-center gap-3">
                {brandLogo ? (
                  <img src={brandLogo} alt="Logo" className="size-12 rounded-xl object-cover border border-border shadow-xs" />
                ) : (
                  <div className="size-12 rounded-xl bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground border border-dashed border-border">
                    No logo
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer h-8 px-3 text-xs font-semibold rounded-xl border border-border bg-card hover:bg-muted transition-all text-foreground">
                    <Upload className="size-3.5 text-primary" />
                    <span>{brandLogo ? 'Change Logo' : 'Upload Logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            if (ev.target?.result) setBrandLogo(ev.target.result as string);
                          };
                          reader.readAsDataURL(f);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                  {brandLogo && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setBrandLogo(null)}
                      className="h-8 text-xs text-rose-500 hover:text-rose-600"
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Brand / Business Name</label>
              <Input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder={effectiveBusinessName}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Brand Tagline / Specialty</label>
              <Input
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                placeholder="e.g. 100% Pure Desi Ghee Sweets & Mithai"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Official Website URL</label>
              <Input
                value={brandWebsite}
                onChange={(e) => setBrandWebsite(e.target.value)}
                placeholder={effectiveWebsite}
                className="text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setBrandSettingsOpen(false);
                toast.success('Brand details updated');
              }}
              className="w-full text-xs font-bold"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Review & Schedule ─────────────────────────────────────── */}
      <Dialog open={reviewModalOpen} onOpenChange={setReviewModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <span>Review Post</span>
              <Badge variant="outline" className="text-[10px] font-semibold text-emerald-600 border-emerald-500/30">
                Ready to publish
              </Badge>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {connectedAccounts.length === 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <Info className="size-4 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">No social accounts connected yet</p>
                  <p className="text-[11px] text-amber-700/90 dark:text-amber-300/90 leading-relaxed">
                    Connect your Google Business Profile, Facebook, or Instagram in the Accounts tab to publish live, or save this design as a draft.
                  </p>
                </div>
              </div>
            )}

            {/* Platform toggles */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('instagram') ? prev.filter((c) => c !== 'instagram') : [...prev, 'instagram']
                  );
                }}
                className={`flex-1 p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all ${
                  selectedChannels.includes('instagram')
                    ? 'border-pink-500 bg-pink-500/10 text-pink-700 dark:text-pink-300'
                    : 'border-border text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Instagram className="size-4" />
                  <span>Instagram</span>
                </div>
                <span className="text-[10px] font-normal opacity-75">
                  {isPlatformConnected('instagram') ? '🟢 Connected' : '⚪ Not connected'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('facebook') ? prev.filter((c) => c !== 'facebook') : [...prev, 'facebook']
                  );
                }}
                className={`flex-1 p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all ${
                  selectedChannels.includes('facebook')
                    ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                    : 'border-border text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Facebook className="size-4" />
                  <span>Facebook</span>
                </div>
                <span className="text-[10px] font-normal opacity-75">
                  {isPlatformConnected('facebook') ? '🟢 Connected' : '⚪ Not connected'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedChannels((prev) =>
                    prev.includes('googlebusiness') ? prev.filter((c) => c !== 'googlebusiness') : [...prev, 'googlebusiness']
                  );
                }}
                className={`flex-1 p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all ${
                  selectedChannels.includes('googlebusiness')
                    ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-border text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Sparkles className="size-4 text-emerald-600" />
                  <span>Google</span>
                </div>
                <span className="text-[10px] font-normal opacity-75">
                  {isPlatformConnected('googlebusiness') ? '🟢 Connected' : '⚪ Not connected'}
                </span>
              </button>
            </div>

            {/* Offer details & Link */}
            <div className="grid grid-cols-2 gap-3 bg-muted/30 p-3.5 rounded-xl border border-border/60">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-foreground">Offer Starts</label>
                <Input
                  value={offerStartDate}
                  onChange={(e) => setOfferStartDate(e.target.value)}
                  className="text-xs bg-card"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-foreground">Offer Ends</label>
                <Input
                  value={offerEndDate}
                  onChange={(e) => setOfferEndDate(e.target.value)}
                  className="text-xs bg-card"
                />
              </div>
            </div>

            {/* Publish Timing Toggle */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground">Publish Timing</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPublishMode('now')}
                  className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all ${
                    publishMode === 'now'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Publish Now
                </button>
                <button
                  type="button"
                  onClick={() => setPublishMode('schedule')}
                  className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all ${
                    publishMode === 'schedule'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Schedule Later
                </button>
              </div>

              {publishMode === 'schedule' && (
                <div className="pt-2">
                  <Input
                    type="datetime-local"
                    value={scheduledDateTime}
                    onChange={(e) => setScheduledDateTime(e.target.value)}
                    className="text-xs bg-card"
                  />
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReviewModalOpen(false)}
              className="text-xs font-semibold"
            >
              Back to design
            </Button>
            {connectedAccounts.length > 0 && selectedChannels.some((p) => isPlatformConnected(p)) ? (
              <Button
                type="button"
                disabled={isPublishing || selectedChannels.length === 0}
                onClick={handlePublishNow}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs px-6"
              >
                {isPublishing
                  ? 'Publishing...'
                  : publishMode === 'schedule'
                  ? `Schedule to ${selectedChannels.filter((p) => isPlatformConnected(p)).length} accounts`
                  : `Publish to ${selectedChannels.filter((p) => isPlatformConnected(p)).length} accounts`}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={isSavingDraft}
                onClick={() => {
                  void handleSaveDraft(false);
                  setReviewModalOpen(false);
                }}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs px-6"
              >
                {isSavingDraft ? 'Saving draft...' : 'Save as Draft'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FullscreenImageLightbox
        open={Boolean(inspectLightboxMode)}
        onOpenChange={(v) => {
          if (!v) setInspectLightboxMode(false);
        }}
        imageUrl={activePosterImage}
        alt="Full screen campaign visual"
        title={
          inspectLightboxMode === 'poster'
            ? 'Full Screen Poster Inspection'
            : 'AI Photo Quality Review'
        }
        subtitle={
          inspectLightboxMode === 'poster'
            ? `${aspectRatio} · Scroll or double-click to inspect typography & layout`
            : `${aspectRatio} · ${IMAGE_PROVIDER_LABELS[aiProviderChoice] ?? aiProviderChoice}`
        }
        renderCustomContent={
          inspectLightboxMode === 'poster'
            ? () => (
                <div
                  style={{
                    height: 'min(74dvh, 640px)',
                    maxWidth: '90vw',
                    aspectRatio: aspectRatio.replace(':', ' / '),
                  }}
                  className="relative rounded-2xl overflow-hidden shadow-2xl bg-zinc-950 border border-white/15"
                >
                  <img
                    src={activePosterImage}
                    alt="Promotional marketing poster full screen"
                    draggable={false}
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.opacity = '0.5';
                    }}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-3 inset-x-3 flex items-center justify-between pointer-events-none">
                    <div
                      style={{ backgroundColor: activeThemeConfig.badgeBg, color: activeThemeConfig.badgeText }}
                      className="font-black text-xs px-3 py-1 rounded-full uppercase tracking-wider shadow-sm border border-white/20"
                    >
                      {badgeText || 'SPECIAL OFFER'}
                    </div>
                  </div>
                  <div
                    style={{
                      background:
                        'linear-gradient(to top, rgba(7, 10, 19, 0.95) 0%, rgba(7, 10, 19, 0.8) 60%, transparent 100%)',
                    }}
                    className="absolute bottom-14 inset-x-0 pt-12 pb-3 px-4 text-white text-left"
                  >
                    <h3
                      style={{ textShadow: '0 2px 8px rgba(0,0,0,0.95)' }}
                      className="font-black text-lg sm:text-xl leading-tight tracking-tight"
                    >
                      {headline || effectiveHeadline}
                    </h3>
                    {subheadText ? (
                      <p
                        style={{ color: activeThemeConfig.subColor, textShadow: '0 1px 4px rgba(0,0,0,0.85)' }}
                        className="text-xs font-semibold mt-1"
                      >
                        {subheadText}
                      </p>
                    ) : null}
                  </div>
                  <div
                    style={{ backgroundColor: activeThemeConfig.footerBg }}
                    className="absolute bottom-0 inset-x-0 h-14 backdrop-blur-md border-t border-white/10 px-4 flex items-center justify-between text-white"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-3">
                      {brandLogo ? (
                        <img
                          src={brandLogo}
                          alt="Logo"
                          className="size-8 rounded-lg object-cover bg-slate-900 border border-white/20 shrink-0"
                        />
                      ) : (
                        <div
                          style={{ backgroundColor: activeThemeConfig.accent }}
                          className="size-8 rounded-lg flex items-center justify-center font-black text-white text-xs shrink-0"
                        >
                          {effectiveBusinessName.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 text-left">
                        <p className="font-extrabold text-xs text-white truncate">{effectiveBusinessName}</p>
                        <p style={{ color: activeThemeConfig.subColor }} className="text-[10px] font-medium truncate">
                          {effectiveTagline || `🌐 ${effectiveWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '')}`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        style={{ backgroundColor: activeThemeConfig.ctaBg, color: activeThemeConfig.ctaText }}
                        className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md shadow-xs"
                      >
                        {ctaText || 'VISIT STORE'}
                      </span>
                      <p className="text-[9px] text-sky-400 font-mono mt-0.5 truncate max-w-[120px]">
                        {effectiveWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                      </p>
                    </div>
                  </div>
                </div>
              )
            : undefined
        }
        candidates={inspectLightboxMode === 'photo' ? bgCandidates : undefined}
        selectedUrl={activePosterImage}
        onSelectCandidate={(cand) => {
          applySelectedBgImage(cand.url);
        }}
        reviewMode={inspectLightboxMode === 'photo'}
        isApproved={Boolean(activePosterImage && bgApprovedUrl === activePosterImage)}
        onApprove={(url) => {
          applySelectedBgImage(url);
          setBgApprovedUrl(url);
          toast.success('AI photo approved for this campaign!');
        }}
        basePrompt={lastBgPromptUsed || activeUserPrompt || promptInput || activeTemplateBgPrompt || ''}
        activeProvider={aiProviderChoice}
        allowProviderSwitch={inspectLightboxMode === 'photo'}
        regenerating={isGenerating}
        errorMessage={aiLightboxError}
        onRegenerate={
          inspectLightboxMode === 'photo'
            ? ({ prompt, provider }) =>
                handleRegenerateImage({
                  promptOverride: prompt,
                  providerOverride: provider,
                  openInspector: true,
                })
            : undefined
        }
      />
    </div>
  );
}
