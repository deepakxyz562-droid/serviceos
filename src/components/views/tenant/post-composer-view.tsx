'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Facebook,
  Instagram,
  MapPin,
  Linkedin,
  Image as ImageIcon,
  Twitter,
  Sparkles,
  Loader2,
  ImagePlus,
  X,
  CalendarClock,
  Send,
  Save,
  Wand2,
  Zap,
  Link as LinkIcon,
  AlertCircle,
  Video,
  Play,
  Pencil,
  FileText,
  LayoutTemplate,
  CheckCircle2,
  Share2,
  ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store';
import { isBgosWorkspace } from '../../../../shared/product-context';

/**
 * Post Composer View
 * ------------------
 * Multi-format, omnichannel social media composer supporting:
 *   1. 🎨 Image + Text (Branded Split Card / Graphic) — Bloom & Co. style
 *   2. 🖼️ Image Only (High-res photo / graphic asset)
 *   3. 🎬 Video Post (Reels / MP4 / MOV clip with player preview)
 *   4. 📝 Text / Update (Status / Google Business update / Offer)
 *
 * Supported platforms:
 *   - Google Business Profile
 *   - Facebook Pages
 *   - Instagram Business
 *   - LinkedIn
 *   - X (Twitter)
 */

// ─── Platform metadata ─────────────────────────────────────────────────────

function PinterestIcon({ className }: { className?: string }) {
  return (
    <svg className={cn('size-4', className)} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0a12 12 0 0 0-4.37 23.18c-.05-.98-.1-2.48.02-3.55.11-.98.74-6.3 0.74-6.3s-.19-.38-.19-.94c0-.88.51-1.54 1.15-1.54.54 0 .8.41.8.9 0 .55-.35 1.37-.53 2.13-.15.64.32 1.16.95 1.16 1.14 0 2.02-1.2 2.02-2.93 0-1.53-1.1-2.6-2.67-2.6-1.82 0-2.89 1.36-2.89 2.77 0 .55.21 1.14.48 1.46.05.06.06.12.04.18-.05.2-.16.65-.18.74-.03.11-.09.13-.21.08-1-.46-1.62-1.92-1.62-3.1 0-2.52 1.83-4.84 5.29-4.84 2.78 0 4.93 1.98 4.93 4.63 0 2.76-1.74 4.99-4.16 4.99-.81 0-1.58-.42-1.84-.92l-.5 1.91c-.18.7-.67 1.57-1 2.1A12 12 0 1 0 12 0z"/>
    </svg>
  );
}

function ThreadsIcon({ className }: { className?: string }) {
  return (
    <svg className={cn('size-4', className)} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.186 20.548c-4.484 0-7.85-3.187-7.85-7.868 0-4.633 3.39-7.982 8.04-7.982 4.417 0 7.426 3.037 7.426 7.218 0 4.97-3.93 7.824-7.538 7.824-2.274 0-3.953-1.077-4.444-2.146l1.32-.825c.34.73 1.597 1.481 3.124 1.481 2.825 0 5.928-2.18 5.928-6.334 0-3.375-2.29-5.728-5.816-5.728-3.791 0-6.425 2.766-6.425 6.496 0 3.844 2.733 6.368 6.235 6.368 1.83 0 3.256-.582 4.095-1.39l.99 1.18c-1.08 1.054-2.868 1.708-5.085 1.708z"/>
    </svg>
  );
}

interface PlatformMeta {
  key: string;
  label: string;
  icon: React.ElementType;
  color: string;
  charLimit: number;
}

const PLATFORMS: PlatformMeta[] = [
  { key: 'googlebusiness', label: 'Google Business', icon: MapPin, color: 'bg-emerald-600', charLimit: 1500 },
  { key: 'facebook', label: 'Facebook Page', icon: Facebook, color: 'bg-blue-600', charLimit: 5000 },
  { key: 'instagram', label: 'Instagram Business', icon: Instagram, color: 'bg-pink-600', charLimit: 2200 },
  { key: 'linkedin', label: 'LinkedIn', icon: Linkedin, color: 'bg-sky-700', charLimit: 3000 },
  { key: 'pinterest', label: 'Pinterest', icon: PinterestIcon, color: 'bg-red-600', charLimit: 500 },
  { key: 'threads', label: 'Threads', icon: ThreadsIcon, color: 'bg-zinc-900', charLimit: 500 },
  { key: 'twitter', label: 'X (Twitter)', icon: Twitter, color: 'bg-zinc-900', charLimit: 280 },
];

function getPlatformMeta(key: string): PlatformMeta | undefined {
  return PLATFORMS.find((p) => p.key === key);
}

// ─── Post Formats ──────────────────────────────────────────────────────────

export type PostFormat = 'image_text' | 'image_only' | 'video' | 'text';

interface FormatOption {
  key: PostFormat;
  title: string;
  subtitle: string;
  icon: React.ElementType;
  badge?: string;
}

const FORMAT_OPTIONS: FormatOption[] = [
  {
    key: 'image_text',
    title: 'Image with Text',
    subtitle: 'Branded split card & editorial graphic (Bloom & Co. style)',
    icon: LayoutTemplate,
    badge: 'Popular',
  },
  {
    key: 'image_only',
    title: 'Image Only',
    subtitle: 'Visual-first photo or promotional artwork',
    icon: ImageIcon,
  },
  {
    key: 'video',
    title: 'Video / Reel',
    subtitle: 'Upload MP4/MOV clip for Facebook & Instagram Reels',
    icon: Video,
    badge: 'High Reach',
  },
  {
    key: 'text',
    title: 'Text / Update',
    subtitle: 'Quick announcement, offer, or status update',
    icon: FileText,
  },
];

// ─── Types ─────────────────────────────────────────────────────────────────

interface SocialAccount {
  id: string;
  platform: string;
  accountName: string;
  accountId: string;
  isActive: boolean;
  metadata?: {
    defaultBoardId?: string;
    boards?: Array<{ id: string; name: string }>;
  } | null;
}

// ─── Component ─────────────────────────────────────────────────────────────

export function PostComposerView({ embedded = false }: { embedded?: boolean } = {}) {
  const auth = useAppStore((s) => s.auth);
  const showGoogleBusiness = embedded || isBgosWorkspace(auth);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);

  // Post Format selection
  const [postFormat, setPostFormat] = useState<PostFormat>('image_text');

  // Form state
  const [content, setContent] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [linkUrl, setLinkUrl] = useState('');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);

  // Branded Split Card fields (for image_text format)
  const [brandHeadline, setBrandHeadline] = useState('A little self-care goes a long way.');
  const [brandSubtitle, setBrandSubtitle] = useState('Refresh your look with a personalised hair consultation. Book your next visit.');
  const [brandName, setBrandName] = useState('');

  // Platform-specific
  const [gbpPostType, setGbpPostType] = useState<string>('whats_new');
  const [gbpOfferTitle, setGbpOfferTitle] = useState('');
  const [gbpOfferStartDate, setGbpOfferStartDate] = useState('');
  const [gbpOfferEndDate, setGbpOfferEndDate] = useState('');
  const [gbpOfferCoupon, setGbpOfferCoupon] = useState('');
  const [pinterestBoard, setPinterestBoard] = useState('');

  // Schedule
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now');
  const [scheduledAt, setScheduledAt] = useState<string>('');

  // AI assist
  const [aiTopic, setAiTopic] = useState('');
  const [aiTone, setAiTone] = useState('professional, friendly');
  const [isGenerating, setIsGenerating] = useState(false);

  // File upload
  const [isUploading, setIsUploading] = useState(false);

  // Submit
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<{
    status: string;
    failureReason?: string | null;
    publishTargets?: Array<{
      platform: string;
      permalink?: string;
      externalPostId?: string;
      status: string;
    }>;
  } | null>(null);

  // ── Load connected accounts ──
  const loadAccounts = useCallback(async () => {
    setIsLoadingAccounts(true);
    try {
      const res = await authFetch('/api/social/accounts');
      if (res.ok) {
        const json = await res.json();
        const accList: SocialAccount[] = json.data || [];
        setAccounts(accList);
        // Default brandName to first active account name if available
        if (accList.length > 0 && accList[0].accountName) {
          setBrandName(accList[0].accountName);
        }
      }
    } catch {
      // silent
    } finally {
      setIsLoadingAccounts(false);
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  // Group accounts by platform for display
  const accountsByPlatform = useMemo(() => {
    const map = new Map<string, SocialAccount[]>();
    for (const a of accounts) {
      if (!a.isActive) continue;
      if (!showGoogleBusiness && a.platform === 'googlebusiness') continue;
      const list = map.get(a.platform) || [];
      list.push(a);
      map.set(a.platform, list);
    }
    return map;
  }, [accounts, showGoogleBusiness]);

  const selectedPlatforms = useMemo(() => {
    const set = new Set<string>();
    for (const accId of selectedAccountIds) {
      const acc = accounts.find((a) => a.id === accId);
      if (acc) set.add(acc.platform);
    }
    return Array.from(set);
  }, [selectedAccountIds, accounts]);

  // Tightest character limit across selected platforms
  const charLimit = useMemo(() => {
    if (selectedPlatforms.length === 0) return 5000;
    return Math.min(
      ...selectedPlatforms.map((p) => getPlatformMeta(p)?.charLimit ?? 5000),
    );
  }, [selectedPlatforms]);

  const hasGbp = selectedPlatforms.includes('googlebusiness');
  const hasInstagram = selectedPlatforms.includes('instagram');
  const hasPinterest = selectedPlatforms.includes('pinterest');

  const availablePinterestBoards = useMemo(() => {
    const pAccounts = accounts.filter(
      (a) => a.platform === 'pinterest' && selectedAccountIds.includes(a.id),
    );
    const boards: Array<{ id: string; name: string }> = [];
    for (const acc of pAccounts) {
      if (acc.metadata?.boards && Array.isArray(acc.metadata.boards)) {
        boards.push(...acc.metadata.boards);
      }
    }
    return boards;
  }, [accounts, selectedAccountIds]);

  // Pre-select first Pinterest board if none selected
  useEffect(() => {
    if (hasPinterest && !pinterestBoard && availablePinterestBoards.length > 0) {
      setPinterestBoard(availablePinterestBoards[0].id);
    }
  }, [hasPinterest, pinterestBoard, availablePinterestBoards]);

  const selectedAccountObject = useMemo(() => {
    return accounts.find((a) => selectedAccountIds.includes(a.id));
  }, [accounts, selectedAccountIds]);

  const displayBrandName = brandName || selectedAccountObject?.accountName || 'Your Business';

  // ── Handlers ──

  const toggleAccount = (accId: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(accId) ? prev.filter((id) => id !== accId) : [...prev, accId],
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setIsUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('saveToLibrary', 'true');
        fd.append('folder', file.type.startsWith('video/') ? 'social-videos' : 'social-posts');
        const res = await authFetch('/api/upload', { method: 'POST', body: fd });
        if (res.ok) {
          const json = await res.json();
          if (json.url) {
            uploaded.push(json.url);
            if (file.type.startsWith('video/')) {
              setPostFormat('video');
            }
          }
        } else {
          const err = await res.json().catch(() => ({}));
          toast.error(err.error || `Failed to upload ${file.name}`);
        }
      }
      if (uploaded.length > 0) {
        setMediaUrls((prev) => [...prev, ...uploaded]);
        toast.success(`${uploaded.length} file(s) added successfully`);
      }
    } catch {
      toast.error('File upload failed');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const removeImage = (url: string) => {
    setMediaUrls((prev) => prev.filter((u) => u !== url));
  };

  const [isRegeneratingGraphic, setIsRegeneratingGraphic] = useState(false);

  const handleAiGenerate = async (forcedTopic?: string) => {
    const topicToUse = (typeof forcedTopic === 'string' ? forcedTopic : aiTopic).trim();
    if (!topicToUse) {
      toast.error('Enter a topic for the AI to write about');
      return;
    }
    const platformsToTarget = selectedPlatforms.length > 0
      ? selectedPlatforms
      : (showGoogleBusiness ? ['googlebusiness', 'facebook', 'instagram'] : ['facebook', 'instagram']);
    setIsGenerating(true);
    try {
      const res = await authFetch('/api/social/ai-generate-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topicToUse,
          platforms: platformsToTarget,
          tone: aiTone,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.caption) {
          setContent(json.caption);
          if (json.headline) setBrandHeadline(json.headline);
          if (json.subtitle) setBrandSubtitle(json.subtitle);
          if (json.title) setGbpOfferTitle(json.title);
          if (json.imageUrl) {
            setMediaUrls([json.imageUrl]);
            setPostFormat('image_text');
          }
          toast.success('✨ AI Post with SEO copy & 1080x1080 graphic generated!');
        } else {
          toast.error(json.error || 'AI returned an empty response');
        }
      } else {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || 'AI generation failed');
      }
    } catch {
      toast.error('Network error calling AI');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerateGraphic = async () => {
    setIsRegeneratingGraphic(true);
    try {
      const res = await authFetch('/api/social/ai-generate-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: brandHeadline || content.slice(0, 80) || 'Special Announcement',
          badge: 'SPECIAL',
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.imageUrl) {
          setMediaUrls([json.imageUrl]);
          toast.success('🎨 Branded 1080x1080 graphic updated!');
        }
      } else {
        toast.error('Could not generate graphic');
      }
    } catch {
      toast.error('Error regenerating graphic');
    } finally {
      setIsRegeneratingGraphic(false);
    }
  };

  const validate = (): string | null => {
    if (selectedAccountIds.length === 0) return 'Select at least one connected social account.';

    if (hasInstagram && mediaUrls.length === 0) {
      return 'Instagram requires a photo or video. Please upload an image or video, or deselect Instagram.';
    }

    if (postFormat === 'text') {
      if (!content.trim()) return 'Post text is required.';
      if (hasInstagram) {
        return 'Instagram requires a photo or video. Switch format to "Image with Text", "Image Only", or "Video" to post to Instagram.';
      }
      if (hasPinterest) {
        return 'Pinterest requires an image pin. Switch format to "Image with Text" or "Image Only" to pin to Pinterest.';
      }
    }

    if (postFormat === 'image_only') {
      if (mediaUrls.length === 0) return 'Please upload at least one photo for an Image Only post.';
    }

    if (postFormat === 'image_text') {
      if (!brandHeadline.trim() && !content.trim()) return 'Please provide a headline or caption for your branded post.';
    }

    if (postFormat === 'video') {
      if (mediaUrls.length === 0) return 'Please upload a video file (MP4/MOV) for a Video post.';
    }

    if (publishMode === 'schedule' && !scheduledAt) return 'Pick a date and time to schedule.';

    if (hasGbp && gbpPostType === 'offer') {
      if (!gbpOfferTitle.trim()) return 'Google Business offer requires a title.';
      if (!gbpOfferStartDate || !gbpOfferEndDate) return 'Google Business offer requires start and end dates.';
    }

    const effectiveText = content || `${brandHeadline} ${brandSubtitle}`;
    if (effectiveText.length > charLimit) {
      return `Caption is ${effectiveText.length} chars — exceeds the ${charLimit}-char limit for the selected platforms.`;
    }

    return null;
  };

  const buildPayload = (status: 'draft' | 'scheduled' | 'published', overrideMedia?: string[]) => {
    const targets = selectedAccountIds.map((accId) => {
      const acc = accounts.find((a) => a.id === accId)!;
      return { platform: acc.platform, socialAccountId: acc.id };
    });

    // Ensure caption is never an empty string if caption is blank
    const effectiveContent = content.trim()
      ? content
      : brandHeadline
        ? `${brandHeadline}\n\n${brandSubtitle}`.trim()
        : displayBrandName
          ? `Discover what's new at ${displayBrandName}! Contact us today to learn more.`
          : 'Check out our latest update! Contact us today to learn more.';

    const payload: Record<string, unknown> = {
      content: effectiveContent,
      mediaUrls: overrideMedia || mediaUrls,
      linkUrl: linkUrl || undefined,
      targets,
      status,
      postFormat,
      metadata: {
        postFormat,
        brandHeadline,
        brandSubtitle,
        brandName: displayBrandName,
      },
    };

    if (status === 'scheduled' && scheduledAt) {
      payload.scheduledAt = scheduledAt;
    }

    if (hasGbp) {
      payload.gbpPostType = gbpPostType;
      if (gbpPostType === 'offer' && gbpOfferTitle) {
        payload.gbpOfferData = {
          title: gbpOfferTitle,
          startDate: gbpOfferStartDate,
          endDate: gbpOfferEndDate,
          couponCode: gbpOfferCoupon || undefined,
        };
      }
    }

    if (hasPinterest && pinterestBoard) {
      payload.pinterestBoard = pinterestBoard;
    }

    return payload;
  };

  const submitPost = async (status: 'draft' | 'scheduled' | 'published') => {
    const err = validate();
    if (err) {
      toast.error(err);
      return;
    }
    setIsSaving(true);
    setPublishResult(null);

    let activeMedia = [...mediaUrls];

    // If Image with Text format has no uploaded photo, auto-generate the branded 1080x1080 graphic
    if (postFormat === 'image_text' && activeMedia.length === 0 && (brandHeadline || content)) {
      try {
        toast.info('Generating 1080x1080 branded graphic for social channels…');
        const genRes = await authFetch('/api/social/ai-generate-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            topic: brandHeadline || content.slice(0, 100),
            badge: 'SPECIAL',
          }),
        });
        if (genRes.ok) {
          const genJson = await genRes.json();
          if (genJson.imageUrl) {
            activeMedia = [genJson.imageUrl];
            setMediaUrls(activeMedia);
          }
        }
      } catch (genErr) {
        console.warn('Auto graphic generation error:', genErr);
      }
    }

    try {
      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload(status, activeMedia)),
      });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        const postId = json?.data?.id;

        if (status === 'published' && postId) {
          setIsPublishing(true);
          setIsSaving(false);
          toast.info('Publishing to selected channels…');

          // Poll for post completion (up to 12s)
          let pollAttempts = 0;
          let finalPost: any = null;

          while (pollAttempts < 8) {
            await new Promise((r) => setTimeout(r, 1500));
            try {
              const checkRes = await authFetch(`/api/social/posts/${postId}`);
              if (checkRes.ok) {
                const checkJson = await checkRes.json();
                const currentStatus = checkJson?.data?.status;
                if (currentStatus === 'published' || currentStatus === 'failed' || currentStatus === 'partial') {
                  finalPost = checkJson.data;
                  break;
                }
              }
            } catch {}
            pollAttempts++;
          }

          setIsPublishing(false);

          if (finalPost) {
            setPublishResult(finalPost);
            if (finalPost.status === 'published') {
              toast.success('🎉 Published successfully across your selected channels!');
              // Reset form on success
              setContent('');
              setMediaUrls([]);
              setLinkUrl('');
              setAiTopic('');
              setGbpOfferTitle('');
              setGbpOfferCoupon('');
              setGbpOfferStartDate('');
              setGbpOfferEndDate('');
              setPinterestBoard('');
              setScheduledAt('');
            } else if (finalPost.status === 'partial') {
              toast.warning(`⚠️ Partially published: ${finalPost.failureReason || 'Some channels failed'}`);
            } else {
              // Failed: do NOT wipe the form so user text is preserved!
              toast.error(`❌ Publishing failed: ${finalPost.failureReason || 'Failed to publish to channels'}`, { duration: 9000 });
            }
          } else {
            toast.success('Post queued for publishing! You can view live status in Posts List.');
          }
        } else if (status === 'scheduled') {
          toast.success('Post successfully scheduled.');
          // Reset form
          setContent('');
          setMediaUrls([]);
          setLinkUrl('');
          setScheduledAt('');
        } else {
          toast.success('Draft saved successfully.');
        }
      } else {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || `Failed to ${status === 'published' ? 'publish' : 'save'} post`);
      }
    } catch {
      toast.error('Network error saving post');
    } finally {
      setIsSaving(false);
      setIsPublishing(false);
    }
  };

  // ── Render ──

  if (isLoadingAccounts) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="size-6 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (accounts.length === 0) {
    return (
      <div>
        <Card className="border-dashed">
          <CardContent className="py-12 text-center">
            <AlertCircle className="size-10 mx-auto text-amber-500" />
            <h2 className="mt-4 text-lg font-semibold">No social accounts connected</h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
              Connect Google Business, Facebook Page, or Instagram Business to compose and publish posts.
            </p>
            <Button
              className="mt-4 bg-primary text-primary-foreground font-semibold"
              onClick={() => (window.location.hash = 'social-accounts')}
            >
              Connect Accounts
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Post</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Publish across Google, Facebook, and Instagram with high-converting visual formats.
            </p>
          </div>
        </div>
      )}

      {/* ─── 1. POST FORMAT SELECTOR ─────────────────────────────────────── */}
      <div className="space-y-2">
        <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Select Post Format
        </Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FORMAT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isSelected = postFormat === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPostFormat(opt.key)}
                className={cn(
                  'relative text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2',
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20 shadow-xs ring-1 ring-emerald-500'
                    : 'border-border bg-card hover:bg-muted/40',
                )}
              >
                {opt.badge && (
                  <span className="absolute top-2.5 right-2.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-600 text-white shadow-2xs">
                    {opt.badge}
                  </span>
                )}
                <div className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      'size-8 rounded-lg flex items-center justify-center shrink-0',
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="size-4" />
                  </div>
                  <span className="text-sm font-bold text-foreground">{opt.title}</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                  {opt.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main composer (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {/* Platform selector */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Publish to</CardTitle>
                  <CardDescription className="text-xs">
                    Select target accounts across Google, Facebook, and Instagram.
                  </CardDescription>
                </div>
                {selectedAccountIds.length > 0 && (
                  <Badge variant="outline" className="text-xs font-semibold">
                    {selectedAccountIds.length} selected
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {PLATFORMS.map((p) => {
                const accs = accountsByPlatform.get(p.key) || [];
                if (accs.length === 0) return null;
                const Icon = p.icon;
                return (
                  <div key={p.key} className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Icon className="size-3.5" />
                      {p.label}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {accs.map((acc) => {
                        const checked = selectedAccountIds.includes(acc.id);
                        return (
                          <label
                            key={acc.id}
                            className={cn(
                              'flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors',
                              checked
                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/20'
                                : 'border-border hover:bg-muted/40',
                            )}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleAccount(acc.id)}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold truncate">{acc.accountName}</div>
                              <div className="text-[10px] text-muted-foreground truncate">
                                {acc.accountId}
                              </div>
                            </div>
                            <div
                              className={cn(
                                'flex items-center justify-center size-6 rounded-md text-white shrink-0',
                                p.color,
                              )}
                            >
                              <Icon className="size-3" />
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* AI Generator Hero Box */}
          <div className="rounded-2xl border border-primary/20 bg-linear-to-br from-primary/5 via-purple-500/5 to-muted p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="size-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
                  <Sparkles className="size-3.5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-foreground">AI Post Assistant</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Generate high-converting headlines, body copy, and hashtags instantly.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Input
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="Topic or offer (e.g. 'Weekend self-care hair spa special 20% off')"
                className="bg-card text-xs h-9"
              />
              <div className="flex gap-2">
                <Input
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value)}
                  placeholder="Tone (e.g. friendly, editorial, energetic)"
                  className="bg-card text-xs h-9 flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAiGenerate}
                  disabled={isGenerating || !aiTopic.trim()}
                  className="h-9 px-4 text-xs font-bold rounded-xl bg-linear-to-r from-purple-600 via-pink-600 to-indigo-600 text-white hover:opacity-95 shadow-xs"
                >
                  {isGenerating ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  <span>✨ Generate AI Post ✨</span>
                </Button>
              </div>

              {/* Quick Prompt Ideas */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '🏷️ Weekend 20% Off Promo', prompt: 'Weekend special discount 20% off on premium services' },
                  { label: '⭐ 5-Star Review Spotlight', prompt: 'Thanking our loyal clients for incredible 5-star reviews and love' },
                  { label: '💡 Pro Service Advice', prompt: 'Top 3 essential tips for maintenance, care, and best results' },
                  { label: '🚀 New Service Launch', prompt: 'Excited to announce our new signature service package now live' },
                  { label: '🌸 Festive / Holiday Special', prompt: 'Festive season celebrations and exclusive booking slots' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setAiTopic(item.prompt);
                      void handleAiGenerate(item.prompt);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-foreground transition-all hover:scale-[1.02] shadow-2xs cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ─── FORMAT-SPECIFIC FORM CONTROLS ───────────────────────────── */}

          {/* 1. Branded Graphic Fields (if image_text format) */}
          {postFormat === 'image_text' && (
            <Card className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <LayoutTemplate className="size-4 text-primary" />
                  Branded Graphic Content (Bloom & Co. Style)
                </CardTitle>
                <CardDescription className="text-xs">
                  This text renders in the editorial card alongside your business photo.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Business / Brand Name</Label>
                  <Input
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="e.g. Bloom & Co. SALON"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Hero Headline</Label>
                  <Input
                    value={brandHeadline}
                    onChange={(e) => setBrandHeadline(e.target.value)}
                    placeholder="e.g. A little self-care goes a long way."
                    className="h-9 text-xs font-medium"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Sub-Headline / Body</Label>
                  <Textarea
                    value={brandSubtitle}
                    onChange={(e) => setBrandSubtitle(e.target.value)}
                    placeholder="e.g. Refresh your look with a personalised hair consultation. Book your next visit."
                    className="min-h-20 text-xs"
                  />
                </div>
                <div className="pt-2 flex items-center justify-between border-t border-border">
                  <span className="text-[11px] text-muted-foreground">
                    Auto-composites into 1080x1080 graphic for Meta & Google.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleRegenerateGraphic}
                    disabled={isRegeneratingGraphic}
                    className="h-8 text-xs font-semibold gap-1.5 border-primary/30 text-primary hover:bg-primary/5"
                  >
                    {isRegeneratingGraphic ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="size-3.5" />
                    )}
                    <span>Regenerate 1080x1080 Graphic</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* 2. Media Upload (Photos or Videos) */}
          {(postFormat === 'image_text' || postFormat === 'image_only' || postFormat === 'video') && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    {postFormat === 'video' ? (
                      <Video className="size-4 text-primary" />
                    ) : (
                      <ImageIcon className="size-4 text-primary" />
                    )}
                    {postFormat === 'video' ? 'Upload Video Clip' : 'Upload Photos'}
                  </CardTitle>
                  <span className="text-[11px] text-muted-foreground">
                    {postFormat === 'video' ? 'MP4, MOV (up to 100MB)' : 'PNG, JPG, WEBP'}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {mediaUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {mediaUrls.map((url) => {
                      const isVid = url.match(/\.(mp4|mov|webm|m4v)/i);
                      return (
                        <div
                          key={url}
                          className="relative aspect-video rounded-lg overflow-hidden border bg-muted"
                        >
                          {isVid ? (
                            <div className="relative size-full flex items-center justify-center bg-black/90">
                              <Play className="size-6 text-white/80" />
                              <span className="absolute bottom-1 left-2 text-[10px] text-white font-mono font-bold">
                                VIDEO
                              </span>
                            </div>
                          ) : (
                            <img
                              src={url}
                              alt="Upload preview"
                              className="size-full object-cover"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => removeImage(url)}
                            className="absolute top-1.5 right-1.5 size-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black transition-colors"
                            aria-label="Remove media"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <label className="flex items-center justify-center gap-2 p-3.5 border border-dashed rounded-xl cursor-pointer hover:bg-muted/40 text-xs font-semibold text-muted-foreground transition-colors">
                  {isUploading ? (
                    <>
                      <Loader2 className="size-4 animate-spin text-primary" />
                      <span>Uploading to cloud storage…</span>
                    </>
                  ) : (
                    <>
                      {postFormat === 'video' ? (
                        <Video className="size-4 text-primary" />
                      ) : (
                        <ImagePlus className="size-4 text-primary" />
                      )}
                      <span>
                        {postFormat === 'video'
                          ? 'Select video clip (.mp4, .mov)'
                          : 'Select images (upload or drag & drop)'}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept={postFormat === 'video' ? 'video/mp4,video/quicktime,video/webm' : 'image/*'}
                    multiple={postFormat !== 'video'}
                    className="hidden"
                    onChange={handleFileUpload}
                    disabled={isUploading}
                  />
                </label>
              </CardContent>
            </Card>
          )}

          {/* 3. Caption Textarea */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold">
                    {postFormat === 'image_text' ? 'Feed Caption & Hashtags' : 'Post Caption'}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Social text accompanying your post on Facebook, Instagram, and Google.
                  </CardDescription>
                </div>
                <Badge
                  variant={content.length > charLimit ? 'destructive' : 'secondary'}
                  className="font-mono text-xs"
                >
                  {content.length} / {charLimit}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write your post caption or generate with AI above…"
                className="min-h-28 text-xs resize-y"
              />

              {/* Instagram Media Warning */}
              {hasInstagram && postFormat === 'text' && (
                <div className="p-2.5 rounded-lg bg-pink-500/10 border border-pink-500/20 text-pink-700 dark:text-pink-300 text-xs flex items-center gap-2">
                  <Instagram className="size-4 shrink-0" />
                  <span>
                    Instagram requires an image or video. Switch format to <strong>Image with Text</strong> or <strong>Video</strong> to publish to Instagram.
                  </span>
                </div>
              )}

              {/* Link URL */}
              <div className="space-y-1.5 pt-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1.5 font-semibold">
                  <LinkIcon className="size-3.5" />
                  Link URL (Optional)
                </Label>
                <Input
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://your-business.com/booking"
                  type="url"
                  className="h-9 text-xs"
                />
              </div>
            </CardContent>
          </Card>

          {/* Platform-specific options (Google Business & Pinterest) */}
          {hasGbp && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <MapPin className="size-4 text-emerald-600" />
                  Google Business Profile Options
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Post Type</Label>
                  <Select value={gbpPostType} onValueChange={setGbpPostType}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="whats_new">What's New (Standard Update)</SelectItem>
                      <SelectItem value="offer">Special Offer / Promotion</SelectItem>
                      <SelectItem value="event">Event Announcement</SelectItem>
                      <SelectItem value="product">Product Spotlight</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {gbpPostType === 'offer' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border p-3 bg-muted/20">
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs">Offer Title</Label>
                      <Input
                        value={gbpOfferTitle}
                        onChange={(e) => setGbpOfferTitle(e.target.value)}
                        placeholder="e.g. 20% Off Weekend Hair Styling"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Start Date</Label>
                      <Input
                        type="date"
                        value={gbpOfferStartDate}
                        onChange={(e) => setGbpOfferStartDate(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">End Date</Label>
                      <Input
                        type="date"
                        value={gbpOfferEndDate}
                        onChange={(e) => setGbpOfferEndDate(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs">Coupon Code (optional)</Label>
                      <Input
                        value={gbpOfferCoupon}
                        onChange={(e) => setGbpOfferCoupon(e.target.value)}
                        placeholder="e.g. SAVE20"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Pinterest Board Options */}
          {hasPinterest && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <PinterestIcon className="size-4 text-red-600" />
                  Pinterest Board Options
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Target Board</Label>
                  {availablePinterestBoards.length > 0 ? (
                    <Select value={pinterestBoard || availablePinterestBoards[0]?.id} onValueChange={setPinterestBoard}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Choose a board" />
                      </SelectTrigger>
                      <SelectContent>
                        {availablePinterestBoards.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={pinterestBoard}
                      onChange={(e) => setPinterestBoard(e.target.value)}
                      placeholder="Enter Pinterest Board ID or Name"
                      className="h-8 text-xs"
                    />
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Pins must be attached to a board. Select an existing board or specify a Board ID.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar / Live Preview (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Scheduling & Publish Actions Card */}
          <Card className="border-border shadow-xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold">Publishing Options</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                  Publishing Schedule
                </Label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-muted/60 rounded-xl border border-border/60">
                  <button
                    type="button"
                    onClick={() => setPublishMode('now')}
                    className={cn(
                      'flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all',
                      publishMode === 'now'
                        ? 'bg-background text-foreground shadow-xs font-bold'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Zap className="size-3.5 text-amber-500" />
                    Publish Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublishMode('schedule')}
                    className={cn(
                      'flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all',
                      publishMode === 'schedule'
                        ? 'bg-background text-foreground shadow-xs font-bold'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <CalendarClock className="size-3.5 text-primary" />
                    Schedule
                  </button>
                </div>
              </div>

              {publishMode === 'schedule' && (
                <div className="space-y-1.5 pt-1">
                  <Label className="text-xs font-semibold">Choose Date & Time</Label>
                  <Input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              )}

              {/* Status Notice if previous publish had an error */}
              {publishResult && publishResult.status === 'failed' && (
                <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-destructive space-y-1">
                  <div className="font-bold flex items-center gap-1">
                    <AlertCircle className="size-3.5" /> Publishing Failed
                  </div>
                  <div className="text-[11px] leading-relaxed break-words">
                    {publishResult.failureReason || 'Failed to publish to selected channels.'}
                  </div>
                </div>
              )}

              {publishResult && publishResult.status === 'published' && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                    Published Successfully!
                  </div>
                  <div className="text-[11px] leading-relaxed">
                    Your post is now live across your selected channels.
                  </div>
                  {Array.isArray(publishResult.publishTargets) && (
                    <div className="pt-1 flex flex-wrap gap-1.5">
                      {publishResult.publishTargets.map((target, idx) => {
                        if (target.status !== 'published') return null;
                        const url =
                          target.permalink ||
                          (target.platform === 'facebook' && target.externalPostId
                            ? `https://www.facebook.com/${target.externalPostId}`
                            : null);
                        if (!url) return null;
                        const label =
                          target.platform === 'facebook'
                            ? 'Facebook'
                            : target.platform === 'instagram'
                            ? 'Instagram'
                            : target.platform;
                        return (
                          <a
                            key={idx}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:text-emerald-950 dark:hover:text-white bg-emerald-100/80 dark:bg-emerald-900/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-700 transition-colors"
                          >
                            <span>Open on {label}</span>
                            <ExternalLink className="size-3" />
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* SINGLE Primary Action Button */}
              <Button
                className="w-full h-10 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs gap-1.5"
                disabled={isSaving || isPublishing}
                onClick={() =>
                  submitPost(publishMode === 'schedule' ? 'scheduled' : 'published')
                }
              >
                {isSaving || isPublishing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {isPublishing
                      ? 'Publishing to Channels…'
                      : publishMode === 'schedule'
                      ? 'Scheduling…'
                      : 'Saving…'}
                  </>
                ) : publishMode === 'schedule' ? (
                  <>
                    <CalendarClock className="size-4" />
                    Schedule Post
                  </>
                ) : (
                  <>
                    <Send className="size-4" />
                    {selectedAccountIds.length > 0
                      ? `Publish Now (${selectedAccountIds.length} channel${selectedAccountIds.length > 1 ? 's' : ''}) 🚀`
                      : 'Publish Now 🚀'}
                  </>
                )}
              </Button>

              <Button
                variant="outline"
                className="w-full h-9 text-xs font-semibold rounded-xl"
                disabled={isSaving || isPublishing}
                onClick={() => submitPost('draft')}
              >
                <Save className="size-3.5 mr-1" />
                Save as Draft
              </Button>
            </CardContent>
          </Card>

          {/* ─── LIVE PREVIEW MOCKUP (Matches Screenshot 2: Bloom & Co. split card) ─── */}
          <Card className="border-border shadow-xs overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" />
                  Live Preview Mockup
                </CardTitle>
                <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider">
                  {selectedPlatforms[0] || 'Omnichannel'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              {/* Profile Bar */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="size-9 rounded-full bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                    {displayBrandName[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      {displayBrandName}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {publishMode === 'schedule' && scheduledAt
                        ? `Scheduled for ${new Date(scheduledAt).toLocaleDateString()}`
                        : 'Just now • Public'}
                    </p>
                  </div>
                </div>
                <Share2 className="size-4 text-muted-foreground/60" />
              </div>

              {/* ─── FORMAT-BASED PREVIEWS ─── */}

              {/* 1. Bloom & Co. Style Split Card (Format: image_text) */}
              {postFormat === 'image_text' && (
                <div className="rounded-2xl overflow-hidden border border-border shadow-xs bg-[#FBF9F5] dark:bg-zinc-900 grid grid-cols-1 sm:grid-cols-2">
                  {/* Left Side: Photo */}
                  <div className="relative aspect-square sm:aspect-auto min-h-[180px] bg-muted overflow-hidden">
                    {mediaUrls.length > 0 ? (
                      <img
                        src={mediaUrls[0]}
                        alt="Post media preview"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="size-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-primary/10 via-amber-500/10 to-muted">
                        <ImageIcon className="size-8 text-muted-foreground/50 mb-1.5" />
                        <span className="text-[11px] font-semibold text-muted-foreground">
                          Attach business photo
                        </span>
                        <span className="text-[9px] text-muted-foreground/70">
                          Renders side-by-side with your brand message
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right Side: Editorial Branded Card */}
                  <div className="p-4 flex flex-col justify-between space-y-3 bg-[#FBF9F5] dark:bg-zinc-900 border-t sm:border-t-0 sm:border-l border-border/60">
                    <div className="space-y-2">
                      {/* Logo / Header */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                          🌿 {displayBrandName}
                        </span>
                      </div>
                      <div className="w-8 h-[1.5px] bg-foreground/30" />

                      {/* Serif Editorial Headline */}
                      <h4 className="text-sm sm:text-base font-serif font-bold text-foreground leading-snug">
                        {brandHeadline || 'A little self-care goes a long way.'}
                      </h4>

                      {/* Subtitle / Description */}
                      <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-4">
                        {brandSubtitle ||
                          'Refresh your look with a personalised consultation. Book your next visit with our expert team.'}
                      </p>
                    </div>

                    {/* Action Buttons Mockup */}
                    <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                      <div className="flex-1 py-1 rounded-md border border-border text-[10px] font-semibold text-center text-foreground flex items-center justify-center gap-1">
                        <Pencil className="size-2.5" /> Edit
                      </div>
                      <div className="flex-1 py-1 rounded-md bg-emerald-600 text-[10px] font-bold text-center text-white flex items-center justify-center gap-1 shadow-2xs">
                        <CalendarClock className="size-2.5" /> Schedule
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. Video Post Preview */}
              {postFormat === 'video' && (
                <div className="rounded-xl overflow-hidden border border-border bg-black relative aspect-video flex items-center justify-center">
                  {mediaUrls.length > 0 && mediaUrls[0].match(/\.(mp4|mov|webm|m4v)/i) ? (
                    <video
                      src={mediaUrls[0]}
                      controls
                      className="size-full object-contain"
                    />
                  ) : (
                    <div className="text-center p-4 space-y-2">
                      <div className="size-12 rounded-full bg-white/10 flex items-center justify-center mx-auto text-white">
                        <Play className="size-6" />
                      </div>
                      <p className="text-xs font-semibold text-white">
                        Upload video clip to preview reel
                      </p>
                      <p className="text-[10px] text-white/60">
                        Plays natively on Instagram Reels & Facebook Watch
                      </p>
                    </div>
                  )}
                  <span className="absolute top-2 left-2 rounded-md bg-black/60 backdrop-blur-xs px-2 py-0.5 text-[10px] font-bold text-white flex items-center gap-1">
                    <Video className="size-3" /> Reel
                  </span>
                </div>
              )}

              {/* 3. Image Only Preview */}
              {postFormat === 'image_only' && (
                <div className="rounded-xl overflow-hidden border border-border bg-muted relative aspect-square">
                  {mediaUrls.length > 0 ? (
                    <img
                      src={mediaUrls[0]}
                      alt="Full bleed preview"
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="size-full flex flex-col items-center justify-center p-4 text-center">
                      <ImageIcon className="size-8 text-muted-foreground/50 mb-1" />
                      <span className="text-xs font-semibold text-muted-foreground">
                        Upload high-res photo
                      </span>
                    </div>
                  )}
                  {mediaUrls.length > 1 && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      +{mediaUrls.length - 1} more
                    </span>
                  )}
                </div>
              )}

              {/* Caption Preview */}
              <div className="text-xs text-foreground space-y-1">
                <p className="whitespace-pre-wrap leading-relaxed line-clamp-3">
                  {content || (
                    <span className="italic text-muted-foreground">
                      Caption text will appear here. Write above or generate with AI…
                    </span>
                  )}
                </p>
                {linkUrl && (
                  <p className="text-[11px] text-primary underline truncate font-medium">
                    {linkUrl}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default PostComposerView;
