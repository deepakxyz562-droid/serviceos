import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Empty, ErrorNotice, colors, ui } from '../ui';
import * as ImagePicker from 'expo-image-picker';
import { apiRequest } from '../../lib/api';
import { useResource } from '../../hooks/use-resource';
import { normalizePendingUpload, uploadFileToStorage } from '../../lib/upload';
import { getGooglePostUrl } from '../../lib/social-links';
import { relativeDate } from './bits';
import { openSocialAppOrWeb } from '../../lib/social-deeplink';
import {
  dedupePublishTargets,
  getPlatformMeta,
  optimizeThumbnailUrl,
  stripRawCtaLines,
} from '../social/platform-meta';
import {
  ChannelSelectorSection,
  useConnectedSocialChannels,
} from '../social/channel-selector';

export { getGooglePostUrl };

export type PostPill =
  | 'scheduled'
  | 'posted'
  | 'failed'
  | 'not_posted'
  | 'pending'
  | 'approved'
  | 'rejected';

export type SocialPostRow = {
  id: string;
  content: string;
  status: string;
  approvalStatus?: string | null;
  scheduledAt?: string | null;
  publishedAt?: string | null;
  failureReason?: string | null;
  mediaUrls?: string[];
  gbpPostType?: string | null;
  permalink?: string | null;
  googleUrl?: string | null;
  title?: string;
  badge?: string;
  publishTargets?: {
    platform: string;
    status: string;
    error?: string;
    externalPostId?: string;
    permalink?: string;
  }[];
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
};

async function openGooglePostLink(url: string, platform?: string) {
  try {
    await openSocialAppOrWeb(platform || 'googlebusiness', url);
  } catch {
    Alert.alert('Unable to open link', 'Could not open the social post link.');
  }
}

export const MODERN_PILLS: { key: PostPill; label: string; icon: string }[] = [
  { key: 'pending', label: 'Pending', icon: 'pending-actions' },
  { key: 'scheduled', label: 'Scheduled', icon: 'schedule' },
  { key: 'posted', label: 'Published', icon: 'check-circle' },
  { key: 'failed', label: 'Failed', icon: 'error-outline' },
  { key: 'approved', label: 'Approved', icon: 'thumb-up' },
  { key: 'rejected', label: 'Rejected', icon: 'thumb-down' },
];

/** Kept for backwards compatibility */
export const PILL_ROWS: { key: PostPill; label: string }[][] = [
  [
    { key: 'posted', label: 'Published' },
    { key: 'scheduled', label: 'Scheduled' },
    { key: 'failed', label: 'Failed' },
  ],
  [
    { key: 'pending', label: 'Pending' },
    { key: 'approved', label: 'Approved' },
    { key: 'rejected', label: 'Rejected' },
  ],
];

const APPROVAL_PILLS: PostPill[] = ['pending', 'approved', 'rejected'];

export const CHANNEL_FILTERS = [
  { id: 'all', label: 'All', icon: 'public' },
  { id: 'googlebusiness', label: 'Google', icon: 'place' },
  { id: 'facebook', label: 'Facebook', icon: 'facebook' },
  { id: 'instagram', label: 'Instagram', icon: 'photo-camera' },
  { id: 'linkedin', label: 'LinkedIn', icon: 'work' },
];

const EMPTY_COPY: Record<PostPill, { title: string; detail: string }> = {
  pending: {
    title: 'No Pending Posts',
    detail: 'All generated campaigns have been reviewed! New auto-generated posts will appear here.',
  },
  scheduled: {
    title: 'Nothing Scheduled',
    detail: 'Schedule an AI poster or update from Studio to publish automatically on your calendar.',
  },
  posted: {
    title: 'No Published Posts',
    detail: 'Posts published to your Google Business Profile and social pages will appear here.',
  },
  failed: {
    title: 'No Failed Posts',
    detail: 'Great news! All your published and scheduled posts are operating smoothly.',
  },
  not_posted: {
    title: 'Nothing Waiting',
    detail: 'Drafts and posts that failed to publish will show up here.',
  },
  approved: {
    title: 'No Approved Posts',
    detail: 'Posts you approve from Pending will queue up here for automatic publishing.',
  },
  rejected: {
    title: 'No Rejected Posts',
    detail: 'Rejected posts are archived here for your reference.',
  },
};

function postsPath(pill: PostPill, platform?: string): string {
  const platQuery = platform && platform !== 'all' ? `platform=${encodeURIComponent(platform)}&` : '';
  const base = `/api/social/posts?${platQuery}limit=50`;
  if (APPROVAL_PILLS.includes(pill)) return `${base}&approval=${pill}`;
  if (pill === 'posted') return `${base}&status=published`;
  if (pill === 'failed') return `${base}&status=failed`;
  return `${base}&status=${pill}`;
}

export function usePillPosts(pill: PostPill, platform?: string) {
  const isDual = pill === 'not_posted';
  const cached = useResource<{ data?: SocialPostRow[]; posts?: SocialPostRow[] }>(
    postsPath(pill, platform),
    0,
    !isDual,
    60_000,
  );
  const [dualRows, setDualRows] = useState<SocialPostRow[] | null>(null);
  const [dualLoading, setDualLoading] = useState(isDual);
  const [dualError, setDualError] = useState<string | null>(null);
  const generation = useRef(0);

  const loadDual = useCallback(async () => {
    if (!isDual) return;
    const version = ++generation.current;
    setDualLoading(true);
    try {
      const [drafts, failed] = await Promise.allSettled([
        apiRequest<{ data: SocialPostRow[] }>(postsPath('not_posted', platform)),
        apiRequest<{ data: SocialPostRow[] }>(
          `/api/social/posts?${platform && platform !== 'all' ? `platform=${platform}&` : ''}limit=50&status=failed`
        ),
      ]);
      if (drafts.status === 'rejected' && failed.status === 'rejected') {
        const reason = drafts.reason;
        throw reason instanceof Error ? reason : new Error('Failed to load posts');
      }
      const list = [
        ...(drafts.status === 'fulfilled' ? drafts.value.data || [] : []),
        ...(failed.status === 'fulfilled' ? failed.value.data || [] : []),
      ].sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
      if (version === generation.current) {
        setDualRows(list);
        setDualError(null);
      }
    } catch (e) {
      if (version === generation.current) {
        setDualError(e instanceof Error ? e.message : 'Failed to load posts. Tap to retry.');
      }
    } finally {
      if (version === generation.current) setDualLoading(false);
    }
  }, [isDual, platform]);

  useFocusEffect(
    useCallback(() => {
      if (isDual) void loadDual();
    }, [isDual, loadDual])
  );

  if (isDual) {
    return { rows: dualRows, setRows: setDualRows, loading: dualLoading, error: dualError, reload: loadDual };
  }

  const cachedRows = cached.data
    ? Array.isArray(cached.data.data)
      ? cached.data.data
      : Array.isArray(cached.data.posts)
        ? cached.data.posts
        : []
    : null;

  const setRows: React.Dispatch<React.SetStateAction<SocialPostRow[] | null>> = (updater) => {
    cached.setData((prev) => {
      const currentList = prev
        ? Array.isArray(prev.data)
          ? prev.data
          : Array.isArray(prev.posts)
            ? prev.posts
            : []
        : [];
      const next = typeof updater === 'function' ? updater(currentList) : updater;
      return { ...(prev || {}), data: next || [] };
    });
  };

  return {
    rows: cachedRows,
    setRows,
    loading: cached.loading && cachedRows === null,
    error: cached.error,
    reload: cached.refresh,
  };
}

function statusBadge(post: SocialPostRow): {
  label: string;
  bg: string;
  border: string;
  color: string;
} {
  if (post.approvalStatus === 'pending') {
    return { label: 'Pending', bg: '#FFFBEB', border: '#FDE68A', color: '#B45309' };
  }
  if (post.approvalStatus === 'approved') {
    return { label: 'Approved', bg: '#ECFDF5', border: '#A7F3D0', color: '#047857' };
  }
  if (post.approvalStatus === 'rejected') {
    return { label: 'Rejected', bg: '#FEF2F2', border: '#FECACA', color: '#B91C1C' };
  }
  if (post.status === 'published' || post.status === 'partial') {
    return { label: 'Published', bg: '#ECFDF5', border: '#A7F3D0', color: '#047857' };
  }
  if (post.status === 'failed') {
    return { label: 'Failed', bg: '#FEF2F2', border: '#FECACA', color: '#DC2626' };
  }
  if (post.status === 'scheduled') {
    return { label: 'Scheduled', bg: '#EFF6FF', border: '#BFDBFE', color: '#1D4ED8' };
  }
  return { label: 'Draft', bg: '#F8FAFC', border: '#E2E8F0', color: '#475569' };
}

/**
 * Rich Card Component for Single Post
 */
export function PostCard({
  post,
  showApprovalActions = false,
  approveBusy = false,
  rejectBusy = false,
  retryBusy = false,
  deleteBusy = false,
  onApprove,
  onReject,
  onRetry,
  onDelete,
  onPress,
}: {
  post: SocialPostRow;
  showApprovalActions?: boolean;
  approveBusy?: boolean;
  rejectBusy?: boolean;
  retryBusy?: boolean;
  deleteBusy?: boolean;
  onApprove?: () => void;
  onReject?: () => void;
  onRetry?: () => void;
  onDelete?: () => void;
  onPress?: () => void;
}) {
  const badge = statusBadge(post);
  const rawMedia = post.mediaUrls?.[0];
  const thumbUri = optimizeThumbnailUrl(rawMedia, 360);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [thumbUri]);

  const cardParsed = parsePostStructure(
    post.content || '',
    post.title || (post.designJson as any)?.headline || 'Standard Post',
  );
  const title = cardParsed.title || 'Business Update';
  const snippet = stripRawCtaLines(cardParsed.intro || cardParsed.conclusion) || 'No description';

  const targets = dedupePublishTargets(post.publishTargets);
  const googlePostUrl = getGooglePostUrl(post);

  const heroThumbUri = optimizeThumbnailUrl(rawMedia, 960);

  return (
    <Pressable
      onPressIn={() => {
        if (heroThumbUri) void Image.prefetch(heroThumbUri);
      }}
      onPress={onPress}
      style={({ pressed }) => [styles.postCard, pressed && { opacity: 0.94 }]}
    >
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        {thumbUri && !imgFailed ? (
          <Image
            source={{ uri: thumbUri }}
            style={styles.cardImage}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
            accessibilityLabel="Post image"
          />
        ) : (
          <View style={styles.cardImageFallback}>
            <MaterialIcons name="image" size={22} color="#64748B" />
          </View>
        )}

        <View style={{ flex: 1, gap: 5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <Text numberOfLines={1} style={styles.cardTitle}>
              {title}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={[
                  styles.badgeWrap,
                  { backgroundColor: badge.bg, borderColor: badge.border },
                ]}
              >
                <Text style={[styles.badgeText, { color: badge.color }]}>{badge.label}</Text>
              </View>
              {onDelete ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete post"
                  disabled={deleteBusy}
                  hitSlop={8}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    onDelete();
                  }}
                  style={{
                    padding: 4,
                    borderRadius: 6,
                    backgroundColor: '#FEF2F2',
                    borderWidth: 1,
                    borderColor: '#FECACA',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {deleteBusy ? (
                    <ActivityIndicator size={13} color="#DC2626" />
                  ) : (
                    <MaterialIcons name="delete-outline" size={14} color="#DC2626" />
                  )}
                </Pressable>
              ) : null}
            </View>
          </View>

          <Text numberOfLines={2} style={styles.cardSnippet}>
            {snippet}
          </Text>

          {/* Metadata Row: Date + Clean Deduplicated Platform Chips */}
          <View style={styles.metaRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <MaterialIcons name="schedule" size={12.5} color="#94A3B8" />
              <Text style={styles.dateText}>
                {post.status === 'published'
                  ? relativeDate(post.publishedAt || post.scheduledAt || post.createdAt) || 'Published'
                  : post.status === 'scheduled'
                  ? relativeDate(post.scheduledAt || post.createdAt) || 'Scheduled'
                  : relativeDate(post.createdAt || post.updatedAt) || 'Draft'}
              </Text>
            </View>

            {targets.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                {targets.slice(0, 4).map((t) => {
                  const meta = getPlatformMeta(t.platform);
                  return (
                    <View
                      key={t.platform}
                      accessibilityLabel={meta.fullLabel}
                      style={[
                        styles.channelIconBadge,
                        { backgroundColor: meta.bg, borderColor: meta.border },
                      ]}
                    >
                      <MaterialCommunityIcons name={meta.brandIcon} size={13} color={meta.color} />
                    </View>
                  );
                })}
                {targets.length > 4 && (
                  <View style={styles.channelIconBadge}>
                    <Text style={styles.channelChipText}>+{targets.length - 4}</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      </View>

      {googlePostUrl && (post.status === 'published' || post.status === 'partial') ? (
        <Pressable
          accessibilityRole="link"
          onPress={(e) => {
            e.stopPropagation?.();
            void openGooglePostLink(googlePostUrl);
          }}
          style={styles.googleLinkBtn}
        >
          <MaterialIcons name="open-in-new" size={14} color="#009F50" />
          <Text style={styles.googleLinkBtnText}>View Post on Google</Text>
        </Pressable>
      ) : null}

      {/* Failure banner & retry button */}
      {(post.status === 'failed' || post.failureReason) && (
        <View style={styles.failureBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MaterialIcons name="error-outline" size={16} color="#DC2626" />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#DC2626' }}>Publishing Error</Text>
          </View>
          {post.failureReason ? (
            <Text style={{ fontSize: 11, color: '#991B1B' }}>{post.failureReason}</Text>
          ) : null}
          {onRetry && (
            <Pressable
              onPress={onRetry}
              disabled={retryBusy}
              style={styles.retryBtn}
            >
              {retryBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <MaterialIcons name="refresh" size={14} color="#FFFFFF" />
                  <Text style={styles.retryBtnText}>Retry Publish</Text>
                </>
              )}
            </Pressable>
          )}
        </View>
      )}

      {/* 1-Tap Moderation Row for Pending Review posts */}
      {showApprovalActions && (
        <View style={styles.moderationRow}>
          <Pressable
            accessibilityRole="button"
            disabled={rejectBusy || approveBusy}
            onPress={onReject}
            style={[styles.actionBtn, styles.rejectBtn]}
          >
            {rejectBusy ? (
              <ActivityIndicator size="small" color="#DC2626" />
            ) : (
              <>
                <MaterialIcons name="close" size={15} color="#DC2626" />
                <Text style={styles.rejectBtnText}>Reject</Text>
              </>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={approveBusy || rejectBusy}
            onPress={onApprove}
            style={[styles.actionBtn, styles.approveBtn]}
          >
            {approveBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <MaterialIcons name="check" size={16} color="#FFFFFF" />
                <Text style={styles.approveBtnText}>Approve & Schedule</Text>
              </>
            )}
          </Pressable>
        </View>
      )}
    </Pressable>
  );
}

export interface ParsedPostContent {
  title: string;
  intro: string;
  bullets: string[];
  conclusion: string;
  hashtags: string[];
  ctaText: string;
  phone?: string;
}

const GENERIC_POST_TITLES = new Set([
  'standard post',
  'offer post',
  'event post',
  'business update',
  'local business update',
]);

function trimHeadlineOnWordBoundary(text: string, maxChars = 60): string {
  const cleaned = text.replace(/\s+/g, ' ').replace(/[.,;:!?]+$/g, '').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace >= Math.floor(maxChars * 0.5) ? slice.slice(0, lastSpace) : slice).trim();
}

export function parsePostStructure(content: string, fallbackTitle?: string): ParsedPostContent {
  const lines = (content || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const cleanFallback = (fallbackTitle || '').trim();
  const hasSpecificFallback =
    Boolean(cleanFallback) && !GENERIC_POST_TITLES.has(cleanFallback.toLowerCase());

  if (lines.length === 0) {
    return {
      title: cleanFallback || 'Local Business Update',
      intro: '',
      bullets: [],
      conclusion: '',
      hashtags: [],
      ctaText: 'CALL',
    };
  }

  let title = '';
  let intro = '';
  const bullets: string[] = [];
  let conclusion = '';
  const hashtags: string[] = [];
  let ctaText = 'CALL';
  let phone = '';

  let readingSection: 'title' | 'intro' | 'bullets' | 'conclusion' = 'title';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('#') || line.includes(' #')) {
      const tags = line.match(/#[a-zA-Z0-9_]+/g);
      if (tags) {
        hashtags.push(...tags);
        continue;
      }
    }

    if (/^(CTA|Action|Button):/i.test(line)) {
      ctaText = line.replace(/^(CTA|Action|Button):\s*/i, '').trim().toUpperCase() || 'CALL';
      continue;
    }
    if (/^(Phone|Call|Contact|Tel):/i.test(line)) {
      phone = line.replace(/^(Phone|Call|Contact|Tel):\s*/i, '').trim();
      continue;
    }

    if (/^[✓•\-\*]\s*/.test(line)) {
      readingSection = 'bullets';
      bullets.push(line.replace(/^[✓•\-\*]\s*/, '').trim());
      continue;
    }

    if (readingSection === 'title') {
      // Single-paragraph / flat legacy posts: never put an entire paragraph into the bold headline
      if (line.length > 72 || (lines.length === 1 && line.split(/\s+/).length > 10)) {
        const sentenceSplit = line.match(/^([^.!?]{8,62}[.!?])\s+([\s\S]+)$/);
        if (sentenceSplit && !hasSpecificFallback) {
          title = trimHeadlineOnWordBoundary(sentenceSplit[1], 62);
          intro = sentenceSplit[2].trim();
        } else {
          title = hasSpecificFallback
            ? trimHeadlineOnWordBoundary(cleanFallback, 62)
            : trimHeadlineOnWordBoundary(line, 58);
          intro = line;
        }
        readingSection = 'intro';
        continue;
      }
      title = line;
      readingSection = 'intro';
      continue;
    }

    if (readingSection === 'intro') {
      intro = intro ? `${intro}\n\n${line}` : line;
      continue;
    }

    if (readingSection === 'bullets') {
      conclusion = conclusion ? `${conclusion}\n\n${line}` : line;
    }
  }

  if (!title) title = cleanFallback || 'Local Business Update';

  // Ensure intro never duplicates title verbatim
  if (!intro && content && lines.length > 1) {
    intro = lines.slice(1).join('\n\n');
  } else if (intro.trim().toLowerCase() === title.trim().toLowerCase()) {
    intro = '';
  }

  return {
    title,
    intro,
    bullets,
    conclusion,
    hashtags,
    ctaText,
    phone,
  };
}

/**
 * Full Post Inspection & Management Modal (Matches Reference Screenshots 1 & 3)
 */
export function PostDetailModal({
  post,
  visible,
  onClose,
  onApprove,
  onReject,
  onRetry,
  onDelete,
  onEditSave,
  onPublished,
  defaultWebsiteUrl = '',
  defaultBookingUrl = '',
}: {
  post: SocialPostRow | null;
  visible: boolean;
  onClose: () => void;
  onApprove?: (post: SocialPostRow) => void;
  onReject?: (post: SocialPostRow) => void;
  onRetry?: (post: SocialPostRow) => void;
  onDelete?: (post: SocialPostRow) => void;
  onEditSave?: (updatedPost: SocialPostRow) => void;
  onPublished?: () => void;
  defaultWebsiteUrl?: string;
  defaultBookingUrl?: string;
}) {
  const [menuVisible, setMenuVisible] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isScheduling, setIsScheduling] = useState(false);

  // Photo Switcher state
  const [currentMediaUrl, setCurrentMediaUrl] = useState<string | null>(null);
  const [photoSwitcherVisible, setPhotoSwitcherVisible] = useState(false);
  const [mediaTab, setMediaTab] = useState<'google' | 'uploaded' | 'category' | 'ai'>('google');
  const [googlePhotos, setGooglePhotos] = useState<Array<{ url: string; title: string }>>([]);
  const [uploadedPhotos, setUploadedPhotos] = useState<Array<{ id: string; url: string; title: string }>>([]);
  const [categoryPhotos, setCategoryPhotos] = useState<Array<{ url: string; title: string }>>([]);
  const [aiQuota, setAiQuota] = useState<{ used: number; limit: number; remaining: number; isTrial: boolean }>({
    used: 0,
    limit: 5,
    remaining: 5,
    isTrial: false,
  });
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [heroLoading, setHeroLoading] = useState(false);
  const [isGeneratingAiPhoto, setIsGeneratingAiPhoto] = useState(false);
  const [isUpdatingPhoto, setIsUpdatingPhoto] = useState(false);

  const [editTitle, setEditTitle] = useState('');
  const [editIntro, setEditIntro] = useState('');
  const [editBullets, setEditBullets] = useState('');
  const [editConclusion, setEditConclusion] = useState('');
  const [editCta, setEditCta] = useState('CALL');
  const [editHashtags, setEditHashtags] = useState('');

  const [selectedCta, setSelectedCta] = useState<'CALL' | 'BOOK' | 'LEARN_MORE' | 'ORDER'>('CALL');
  const [ctaUrl, setCtaUrl] = useState('');
  const { accounts: connectedChannels, reload: reloadChannels } = useConnectedSocialChannels(visible);
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(['googlebusiness']);

  useEffect(() => {
    if (post) {
      setCurrentMediaUrl(post.mediaUrls?.[0] || null);
      const p = parsePostStructure(post.content || '', post.title || (post.designJson as any)?.headline || 'Standard Post');
      setEditTitle(p.title);
      setEditIntro(p.intro);
      setEditBullets(p.bullets.join('\n'));
      setEditConclusion(p.conclusion);
      setEditCta(p.ctaText || 'CALL');
      setEditHashtags(p.hashtags.join(' '));
      setIsEditing(false);
      setMenuVisible(false);

      const rawAction = (post.ctaAction || p.ctaText || 'CALL').toUpperCase();
      if (['CALL', 'BOOK', 'LEARN_MORE', 'ORDER'].includes(rawAction)) {
        setSelectedCta(rawAction as any);
      } else {
        setSelectedCta('CALL');
      }
      setCtaUrl(post.ctaUrl || defaultBookingUrl || defaultWebsiteUrl || '');

      const dedupedTargets = dedupePublishTargets(post.publishTargets).map((t) =>
        t.platform.trim().toLowerCase(),
      );
      if (dedupedTargets.length > 0) {
        setSelectedPlatforms(dedupedTargets);
      } else {
        setSelectedPlatforms(['googlebusiness']);
      }
    }
  }, [post, defaultBookingUrl, defaultWebsiteUrl]);

  useEffect(() => {
    if (!visible || !post || connectedChannels.length === 0) return;
    const connectedSet = new Set(connectedChannels.map((c) => c.platform.trim().toLowerCase()));
    const dedupedTargets = dedupePublishTargets(post.publishTargets)
      .map((t) => t.platform.trim().toLowerCase())
      .filter((p) => connectedSet.has(p));
    if (dedupedTargets.length > 0) {
      setSelectedPlatforms(dedupedTargets);
    } else if (!post.publishTargets || post.publishTargets.length === 0) {
      setSelectedPlatforms(Array.from(connectedSet));
    }
  }, [visible, post?.id, connectedChannels]);

  const fetchMediaLibrary = useCallback(async () => {
    try {
      setIsLoadingMedia(true);
      const res = await apiRequest<{
        googlePhotos: Array<{ url: string; title: string }>;
        uploadedPhotos: Array<{ id: string; url: string; title: string }>;
        categoryPhotos: Array<{ url: string; title: string }>;
        aiQuota: { used: number; limit: number; remaining: number; isTrial: boolean };
      }>('/api/social/media-library');

      if (res) {
        setGooglePhotos(res.googlePhotos || []);
        setUploadedPhotos(res.uploadedPhotos || []);
        setCategoryPhotos(res.categoryPhotos || []);
        if (res.aiQuota) setAiQuota(res.aiQuota);
      }
    } catch (err) {
      console.warn('[PostDetailModal] Error fetching media library:', err);
    } finally {
      setIsLoadingMedia(false);
    }
  }, []);

  const openPhotoSwitcher = () => {
    setPhotoSwitcherVisible(true);
    setMenuVisible(false);
    void fetchMediaLibrary();
  };

  const handleSelectNewPhoto = async (newUrl: string) => {
    if (!post || !newUrl) return;
    try {
      setIsUpdatingPhoto(true);
      if (post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-')) {
        await apiRequest(`/api/social/posts/${post.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ mediaUrls: [newUrl] }),
        });
      }

      const updatedPost: SocialPostRow = {
        ...post,
        mediaUrls: [newUrl],
      };

      setCurrentMediaUrl(newUrl);
      setPhotoSwitcherVisible(false);

      if (onEditSave) {
        onEditSave(updatedPost);
      }

      Alert.alert('Photo Updated! 📸', 'The post image has been updated.');
    } catch (err: unknown) {
      Alert.alert('Photo Update Failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setIsUpdatingPhoto(false);
    }
  };

  const handlePickFromDevice = async (fromCamera: boolean) => {
    try {
      let result;
      if (fromCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Camera Permission Required', 'Please enable camera access in your device settings.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.85,
        });
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Gallery Permission Required', 'Please enable photo library access in your device settings.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.85,
        });
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const pending = normalizePendingUpload({
          uri: asset.uri,
          name: asset.fileName || 'post_photo.jpg',
          mimeType: asset.mimeType || 'image/jpeg',
          fileSize: asset.fileSize,
        });

        setIsLoadingMedia(true);
        const uploadedUrl = await uploadFileToStorage(pending, { folder: 'campaign-photos' });
        if (uploadedUrl) {
          await handleSelectNewPhoto(uploadedUrl);
        }
      }
    } catch (err: unknown) {
      Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setIsLoadingMedia(false);
    }
  };

  const handleGenerateAiPhoto = async () => {
    if (aiQuota.remaining <= 0) {
      Alert.alert('Daily Limit Reached', 'You have used all 5 AI photo generations today. Quota resets tomorrow at midnight!');
      return;
    }

    try {
      setIsGeneratingAiPhoto(true);
      const res = await apiRequest<{
        success: boolean;
        url: string;
        quota: { used: number; remaining: number };
      }>('/api/social/media-library', {
        method: 'POST',
        body: JSON.stringify({
          title: post?.title || editTitle || 'Business Commercial Photo',
          prompt: post?.content || editIntro || '',
        }),
      });

      if (res?.success && res.url) {
        setAiQuota((prev) => ({
          ...prev,
          used: res.quota?.used ?? prev.used + 1,
          remaining: res.quota?.remaining ?? Math.max(0, prev.remaining - 1),
        }));
        await handleSelectNewPhoto(res.url);
      }
    } catch (err: unknown) {
      Alert.alert('AI Generation Failed', err instanceof Error ? err.message : 'Could not generate photo.');
    } finally {
      setIsGeneratingAiPhoto(false);
    }
  };

  if (!post || !visible) return null;

  const badge = statusBadge(post);
  const media = post.mediaUrls?.[0];
  const googlePostUrl = getGooglePostUrl(post);
  const parsed = parsePostStructure(post.content || '', post.title || (post.designJson as any)?.headline || 'Standard Post');

  const handleCopyCaption = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(post.content || '');
        Alert.alert('Copied', 'Post text copied to clipboard!');
      } else {
        await Share.share({ message: post.content || '' });
      }
    } catch {
      Alert.alert('Notice', 'Could not copy post text.');
    }
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `${parsed.title}\n\n${post.content || ''}`,
        url: media || undefined,
      });
    } catch {}
  };

  const handleDeletePost = () => {
    setMenuVisible(false);
    const isPublished = post.status === 'published' || post.status === 'partial';
    Alert.alert(
      'Delete Post',
      isPublished
        ? 'Are you sure you want to delete this post? It will also be removed from your Google Business Profile listing.'
        : 'Are you sure you want to delete this post? This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-')) {
                await apiRequest(`/api/social/posts/${post.id}`, { method: 'DELETE' });
              }
              if (onDelete) {
                onDelete(post);
              }
              onClose();
              Alert.alert('Deleted', 'Post deleted successfully.');
            } catch (err: unknown) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Could not delete post.');
            }
          },
        },
      ]
    );
  };

  const handleSaveEdit = async () => {
    setSavingEdit(true);
    try {
      const bulletLines = editBullets
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean)
        .map((b) => (b.startsWith('✓') ? b : `✓ ${b}`))
        .join('\n');

      const reconstructed = [
        editTitle.trim(),
        editIntro.trim(),
        bulletLines,
        editConclusion.trim(),
        editHashtags.trim(),
      ]
        .filter(Boolean)
        .join('\n\n');

      const updatedRow: SocialPostRow = {
        ...post,
        content: reconstructed,
        ctaAction: editCta.trim().toUpperCase() || selectedCta,
      };

      if (onEditSave) {
        onEditSave(updatedRow);
      }
      if (post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-')) {
        await apiRequest(`/api/social/posts/${post.id}`, {
          method: 'PATCH',
          body: {
            content: reconstructed,
            gbpCta: {
              actionType: (editCta.trim().toUpperCase() || selectedCta) as any,
              url: selectedCta !== 'CALL' ? (ctaUrl.trim() || defaultWebsiteUrl || undefined) : undefined,
            },
          },
        });
      }

      setIsEditing(false);
      Alert.alert('Saved', 'Post updated successfully!');
    } catch (err: unknown) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to save post changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const buildCleanPostContent = () => {
    const cleanedOriginal = stripRawCtaLines(post.content || '');
    if (cleanedOriginal && cleanedOriginal.includes('✓')) {
      return cleanedOriginal;
    }
    return [
      parsed.title,
      parsed.intro,
      parsed.bullets.map((b) => (b.startsWith('✓') ? b : `✓ ${b}`)).join('\n'),
      parsed.conclusion,
      parsed.hashtags.join(' '),
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  const resolveGbpPostType = () =>
    post.gbpPostType ||
    (post.title?.toLowerCase().includes('offer')
      ? 'offer'
      : post.title?.toLowerCase().includes('event')
        ? 'event'
        : 'standard');

  const handlePublishToChannels = async () => {
    if (selectedPlatforms.length === 0) {
      Alert.alert('Select a Channel', 'Please check at least one social platform before publishing.');
      return;
    }
    setIsPublishing(true);
    try {
      const fullContent = buildCleanPostContent();
      const gbpType = resolveGbpPostType();
      const mediaPayload = currentMediaUrl ? [currentMediaUrl] : post.mediaUrls || [];
      const ctaPayload = selectedPlatforms.includes('googlebusiness')
        ? {
            actionType: selectedCta,
            url: selectedCta !== 'CALL' ? (ctaUrl.trim() || defaultWebsiteUrl || undefined) : undefined,
          }
        : undefined;

      const isPersistedPost = Boolean(
        post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-'),
      );

      if (isPersistedPost) {
        await apiRequest(`/api/social/posts/${post.id}`, {
          method: 'PATCH',
          body: {
            content: fullContent,
            mediaUrls: mediaPayload,
            platforms: selectedPlatforms,
            gbpPostType: gbpType,
            ...(ctaPayload ? { gbpCta: ctaPayload } : {}),
          },
        });
        await apiRequest('/api/social/publish', {
          method: 'POST',
          body: { postId: post.id },
        });
      } else {
        const res = await apiRequest<{ success?: boolean; error?: string; message?: string }>('/api/social/posts', {
          method: 'POST',
          body: {
            content: fullContent,
            mediaUrls: mediaPayload,
            platforms: selectedPlatforms,
            status: 'published',
            gbpPostType: gbpType,
            ...(ctaPayload ? { gbpCta: ctaPayload } : {}),
          },
        });
        if (res?.error) throw new Error(res.error);
      }

      const channelNames = selectedPlatforms.map((p) => getPlatformMeta(p).shortLabel).join(', ');
      Alert.alert('Publishing Started', `Your post is being published to ${channelNames}.`, [
        {
          text: 'Done',
          onPress: () => {
            onClose();
            if (onPublished) onPublished();
          },
        },
      ]);
    } catch (err: unknown) {
      Alert.alert('Publish Notice', err instanceof Error ? err.message : 'Could not publish to selected channels.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleSchedulePost = async () => {
    if (selectedPlatforms.length === 0) {
      Alert.alert('Select a Channel', 'Please check at least one social platform before scheduling.');
      return;
    }
    setIsScheduling(true);
    try {
      const fullContent = buildCleanPostContent();
      const gbpType = resolveGbpPostType();
      const mediaPayload = currentMediaUrl ? [currentMediaUrl] : post.mediaUrls || [];
      const ctaPayload = selectedPlatforms.includes('googlebusiness')
        ? {
            actionType: selectedCta,
            url: selectedCta !== 'CALL' ? (ctaUrl.trim() || defaultWebsiteUrl || undefined) : undefined,
          }
        : undefined;

      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(10, 0, 0, 0);

      const isPersistedPost = Boolean(
        post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-'),
      );

      if (isPersistedPost) {
        await apiRequest(`/api/social/posts/${post.id}`, {
          method: 'PATCH',
          body: {
            content: fullContent,
            mediaUrls: mediaPayload,
            platforms: selectedPlatforms,
            status: 'scheduled',
            scheduledAt: tomorrow.toISOString(),
            gbpPostType: gbpType,
            ...(ctaPayload ? { gbpCta: ctaPayload } : {}),
          },
        });
        if (post.approvalStatus === 'pending') {
          await apiRequest(`/api/social/posts/${post.id}/approval`, {
            method: 'POST',
            body: { approvalStatus: 'approved' },
          });
        }
      } else {
        const res = await apiRequest<{ success?: boolean; error?: string }>('/api/social/posts', {
          method: 'POST',
          body: {
            content: fullContent,
            mediaUrls: mediaPayload,
            platforms: selectedPlatforms,
            status: 'scheduled',
            approvalStatus: 'pending',
            scheduledAt: tomorrow.toISOString(),
            gbpPostType: gbpType,
            ...(ctaPayload ? { gbpCta: ctaPayload } : {}),
          },
        });
        if (res?.error) throw new Error(res.error);
      }

      const needsApproval = !isPersistedPost || post.approvalStatus !== 'approved';
      const channelNames = selectedPlatforms.map((p) => getPlatformMeta(p).shortLabel).join(', ');
      Alert.alert(
        needsApproval ? 'Scheduled in Pending Approval' : 'Post Scheduled',
        needsApproval
          ? `Scheduled for ${tomorrow.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} across ${channelNames}. Tap Approve in Posts before it publishes.`
          : `Scheduled for ${tomorrow.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} across ${channelNames}.`,
        [
          {
            text: 'Done',
            onPress: () => {
              onClose();
              if (onPublished) onPublished();
            },
          },
        ],
      );
    } catch (err: unknown) {
      Alert.alert('Schedule Notice', err instanceof Error ? err.message : 'Could not schedule post.');
    } finally {
      setIsScheduling(false);
    }
  };

  const insets = useSafeAreaInsets();
  const headerPaddingTop = Math.max(insets.top, 14);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        {/* ── App Bar Header (Back Arrow, Title "Post", 3-dots Menu) ── */}
        <View style={[styles.postNavHeader, { paddingTop: headerPaddingTop, height: 52 + headerPaddingTop }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Pressable
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              onPress={onClose}
              style={styles.navIconBtn}
              accessibilityLabel="Back"
              accessibilityRole="button"
            >
              <MaterialIcons name="arrow-back" size={24} color="#0F172A" />
            </Pressable>

            <Text style={styles.navTitle}>Post</Text>
          </View>

          <Pressable
            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
            onPress={() => setMenuVisible(!menuVisible)}
            style={styles.navIconBtn}
            accessibilityLabel="Post options"
            accessibilityRole="button"
          >
            <MaterialIcons name="more-vert" size={24} color="#0F172A" />
          </Pressable>
        </View>

        {/* ── 3-Dots Dropdown Menu ── */}
        {menuVisible && (
          <View style={[styles.dropdownMenu, { top: 54 + headerPaddingTop }]}>
            <Pressable
              onPress={() => {
                setMenuVisible(false);
                setIsEditing(true);
              }}
              style={styles.menuItem}
            >
              <MaterialIcons name="edit" size={18} color="#0F172A" />
              <Text style={styles.menuItemText}>Edit Post</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setMenuVisible(false);
                openPhotoSwitcher();
              }}
              style={styles.menuItem}
            >
              <MaterialIcons name="photo-camera" size={18} color="#009F50" />
              <Text style={[styles.menuItemText, { color: '#009F50', fontWeight: '700' }]}>Change Photo</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setMenuVisible(false);
                void handleCopyCaption();
              }}
              style={styles.menuItem}
            >
              <MaterialIcons name="content-copy" size={18} color="#0F172A" />
              <Text style={styles.menuItemText}>Copy Caption</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setMenuVisible(false);
                void handleShare();
              }}
              style={styles.menuItem}
            >
              <MaterialIcons name="share" size={18} color="#0F172A" />
              <Text style={styles.menuItemText}>Share Post</Text>
            </Pressable>

            <View style={{ height: 1, backgroundColor: '#F1F5F9', marginVertical: 4 }} />

            <Pressable onPress={handleDeletePost} style={styles.menuItem}>
              <MaterialIcons name="delete-outline" size={18} color="#DC2626" />
              <Text style={[styles.menuItemText, { color: '#DC2626' }]}>Delete Post</Text>
            </Pressable>
          </View>
        )}

        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
          {isEditing ? (
            /* ── EDIT POST MODE ── */
            <View style={{ padding: 18, gap: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#0F172A' }}>Edit Post Content</Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
                {currentMediaUrl || media ? (
                  <Image source={{ uri: currentMediaUrl || media }} style={{ width: 64, height: 64, borderRadius: 10 }} resizeMode="cover" />
                ) : (
                  <View style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name="image" size={28} color="#94A3B8" />
                  </View>
                )}
                <Pressable
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: '#F0FDF4',
                    borderWidth: 1,
                    borderColor: '#BBF7D0',
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderRadius: 10,
                  }}
                  onPress={openPhotoSwitcher}
                >
                  <MaterialIcons name="photo-camera" size={17} color="#009F50" />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#166534' }}>Change Image</Text>
                </Pressable>
              </View>

              <View>
                <Text style={styles.editLabel}>Headline (H1)</Text>
                <TextInput
                  value={editTitle}
                  onChangeText={setEditTitle}
                  style={styles.editInput}
                  placeholder="Catchy local SEO headline..."
                />
              </View>

              <View>
                <Text style={styles.editLabel}>Intro Paragraph</Text>
                <TextInput
                  value={editIntro}
                  onChangeText={setEditIntro}
                  style={[styles.editInput, { height: 90, textAlignVertical: 'top' }]}
                  multiline
                  placeholder="Engaging local intro with keywords..."
                />
              </View>

              <View>
                <Text style={styles.editLabel}>Feature Bullets (1 per line)</Text>
                <TextInput
                  value={editBullets}
                  onChangeText={setEditBullets}
                  style={[styles.editInput, { height: 120, textAlignVertical: 'top' }]}
                  multiline
                  placeholder="One feature per line..."
                />
              </View>

              <View>
                <Text style={styles.editLabel}>Conclusion Paragraph</Text>
                <TextInput
                  value={editConclusion}
                  onChangeText={setEditConclusion}
                  style={[styles.editInput, { height: 75, textAlignVertical: 'top' }]}
                  multiline
                  placeholder="Closing call to action paragraph..."
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editLabel}>Call-to-Action Text</Text>
                  <TextInput
                    value={editCta}
                    onChangeText={setEditCta}
                    style={styles.editInput}
                    placeholder="CALL, BOOK NOW, etc."
                  />
                </View>
              </View>

              <View>
                <Text style={styles.editLabel}>Hashtags</Text>
                <TextInput
                  value={editHashtags}
                  onChangeText={setEditHashtags}
                  style={styles.editInput}
                  placeholder="#LocalSEO #Business #City"
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                <Pressable
                  onPress={() => setIsEditing(false)}
                  style={[styles.editActionBtn, { backgroundColor: '#F1F5F9' }]}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#64748B' }}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={handleSaveEdit}
                  disabled={savingEdit}
                  style={[styles.editActionBtn, { backgroundColor: '#009F50' }]}
                >
                  {savingEdit ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>Save Changes</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : (
            /* ── VIEW POST MODE (Matching Screenshots 1 & 3) ── */
            <>
              {/* Full Hero Image (instant cached 360px underlay + high-res overlay) */}
              {currentMediaUrl || media ? (
                <View style={styles.heroImageWrap}>
                  {(() => {
                    const activeRaw = currentMediaUrl || media;
                    const cachedLow = optimizeThumbnailUrl(activeRaw, 360) || activeRaw;
                    const highRes = optimizeThumbnailUrl(activeRaw, 960) || activeRaw;
                    return (
                      <>
                        {cachedLow && cachedLow !== highRes ? (
                          <Image
                            source={{ uri: cachedLow }}
                            style={[styles.heroImage, { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }]}
                            resizeMode="cover"
                          />
                        ) : null}
                        <Image
                          source={{ uri: highRes }}
                          style={styles.heroImage}
                          resizeMode="cover"
                          onLoadStart={() => setHeroLoading(true)}
                          onLoadEnd={() => setHeroLoading(false)}
                        />
                        {heroLoading ? (
                          <View
                            pointerEvents="none"
                            style={{
                              position: 'absolute',
                              top: 12,
                              right: 12,
                              backgroundColor: 'rgba(15, 23, 42, 0.55)',
                              borderRadius: 14,
                              padding: 6,
                            }}
                          >
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          </View>
                        ) : null}
                      </>
                    );
                  })()}
                  <Pressable
                    style={styles.changePhotoFloatingBtn}
                    onPress={openPhotoSwitcher}
                    accessibilityLabel="Change post image"
                  >
                    <MaterialIcons name="photo-camera" size={14} color="#FFFFFF" />
                    <Text style={styles.changePhotoFloatingText}>Change Photo</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.heroImageWrap, { alignItems: 'center', justifyContent: 'center' }]}>
                  <Pressable style={styles.addPhotoPromptWrap} onPress={openPhotoSwitcher}>
                    <MaterialIcons name="add-a-photo" size={26} color="#009F50" />
                    <Text style={styles.addPhotoPromptText}>Add Photo to Post</Text>
                  </Pressable>
                </View>
              )}

              <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 16 }}>
                {/* Standard Post / Offer / Event Badge */}
                <View style={styles.standardPostBadge}>
                  <MaterialIcons
                    name={
                      post.gbpPostType === 'offer' || post.title?.toLowerCase().includes('offer')
                        ? 'local-offer'
                        : post.gbpPostType === 'event' || post.title?.toLowerCase().includes('event')
                          ? 'event'
                          : 'article'
                    }
                    size={14}
                    color="#9A3412"
                  />
                  <Text style={styles.standardPostBadgeText}>
                    {post.gbpPostType === 'offer' || post.title?.toLowerCase().includes('offer')
                      ? 'Offer Post'
                      : post.gbpPostType === 'event' || post.title?.toLowerCase().includes('event')
                        ? 'Event Post'
                        : 'Standard Post'}
                  </Text>
                </View>

                {/* Publishing Failure Notice Banner (if post failed to publish) */}
                {(post.status === 'failed' || post.failureReason) && (
                  <View style={styles.modalFailureCard}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <MaterialIcons name="error" size={18} color="#DC2626" />
                      <Text style={styles.modalFailureTitle}>Publishing Notice</Text>
                    </View>
                    <Text style={styles.modalFailureReason}>
                      {post.failureReason || 'Could not publish to one or more selected channels. Check connections and retry.'}
                    </Text>
                    <Pressable
                      onPress={handlePublishToChannels}
                      disabled={isPublishing}
                      style={styles.modalRetryBtn}
                    >
                      {isPublishing ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <MaterialIcons name="refresh" size={16} color="#FFFFFF" />
                          <Text style={styles.modalRetryBtnText}>Retry Publish</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}

                {/* Bold SEO Headline (H1) */}
                <Text style={styles.postHeadline}>{parsed.title}</Text>

                {/* Engaging Intro Paragraph */}
                {parsed.intro ? <Text style={styles.postParagraph}>{parsed.intro}</Text> : null}

                {/* Bullet Points with Checkmarks */}
                {parsed.bullets.length > 0 && (
                  <View style={{ gap: 12, marginVertical: 4 }}>
                    {parsed.bullets.map((bullet, idx) => (
                      <View key={`bullet-${idx}`} style={styles.bulletRow}>
                        <Text style={styles.checkIcon}>✓</Text>
                        <Text style={styles.bulletText}>{bullet}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Concluding Paragraph */}
                {parsed.conclusion ? (
                  <Text style={styles.postParagraph}>{parsed.conclusion}</Text>
                ) : null}

                {/* Hashtag Chips */}
                {parsed.hashtags.length > 0 && (
                  <View style={styles.hashtagWrap}>
                    {parsed.hashtags.map((tag, idx) => (
                      <View key={`tag-${idx}`} style={styles.hashtagChip}>
                        <Text style={styles.hashtagText}>{tag}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Live links or Publish & Channel Settings */}
                {googlePostUrl || post.status === 'published' ? (
                  <View style={{ gap: 8, marginTop: 4, paddingBottom: 16 }}>
                    {googlePostUrl ? (
                      <Pressable
                        onPress={() => void openGooglePostLink(googlePostUrl)}
                        style={styles.liveGoogleBar}
                      >
                        <MaterialIcons name="open-in-new" size={16} color="#009F50" />
                        <Text style={styles.liveGoogleBarText}>View Live on Google Business</Text>
                      </Pressable>
                    ) : null}
                    {dedupePublishTargets(post.publishTargets)
                      .filter((t) => t.platform !== 'googlebusiness' && t.permalink)
                      .map((t) => {
                        const meta = getPlatformMeta(t.platform);
                        return (
                          <Pressable
                            key={t.platform}
                            onPress={() => void openGooglePostLink(t.permalink!, t.platform)}
                            style={[styles.liveGoogleBar, { backgroundColor: meta.bg, borderColor: meta.border }]}
                          >
                            <MaterialIcons name={meta.icon} size={16} color={meta.color} />
                            <Text style={[styles.liveGoogleBarText, { color: meta.color }]}>
                              View Live on {meta.fullLabel}
                            </Text>
                          </Pressable>
                        );
                      })}
                  </View>
                ) : (
                  <View style={{ gap: 12, marginTop: 6, paddingBottom: 24 }}>
                    {/* Channel Selection (Google Business Profile, Facebook, Instagram, LinkedIn) */}
                    <ChannelSelectorSection
                      selectedPlatforms={selectedPlatforms}
                      onChange={setSelectedPlatforms}
                      accounts={connectedChannels}
                      onAccountsChanged={reloadChannels}
                      title="Publish To Platforms"
                      subtitle="Check the channels where this post should go live"
                    />

                    {/* Google Maps CTA Configuration (only relevant when Google Business is checked) */}
                    {selectedPlatforms.includes('googlebusiness') && (
                      <View style={styles.ctaSelectorCard}>
                        <Text style={styles.ctaSelectorTitle}>GOOGLE MAPS BUTTON ACTION</Text>
                        <View style={styles.ctaPillsRow}>
                          {(
                            [
                              { id: 'CALL', label: 'Call', icon: 'call' },
                              { id: 'BOOK', label: 'Book', icon: 'event-available' },
                              { id: 'LEARN_MORE', label: 'Learn More', icon: 'open-in-browser' },
                              { id: 'ORDER', label: 'Order', icon: 'shopping-bag' },
                            ] as const
                          ).map((btn) => {
                            const isActive = selectedCta === btn.id;
                            return (
                              <Pressable
                                key={btn.id}
                                onPress={() => setSelectedCta(btn.id)}
                                style={[styles.ctaPill, isActive && styles.ctaPillActive]}
                              >
                                <MaterialIcons
                                  name={btn.icon as any}
                                  size={14}
                                  color={isActive ? '#009F50' : '#64748B'}
                                />
                                <Text style={[styles.ctaPillText, isActive && styles.ctaPillTextActive]}>
                                  {btn.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        {selectedCta !== 'CALL' && (
                          <View style={{ marginTop: 8 }}>
                            <Text style={styles.ctaUrlLabel}>
                              {selectedCta === 'BOOK' ? 'Booking / Appointment Link' : 'Destination URL Link'}
                            </Text>
                            <TextInput
                              value={ctaUrl}
                              onChangeText={setCtaUrl}
                              style={styles.ctaUrlInput}
                              placeholder="https://..."
                              placeholderTextColor="#94A3B8"
                              autoCapitalize="none"
                              keyboardType="url"
                            />
                          </View>
                        )}
                      </View>
                    )}

                    {/* Clean Primary Action Hierarchy */}
                    <Pressable
                      onPress={handlePublishToChannels}
                      disabled={isPublishing || isScheduling || selectedPlatforms.length === 0}
                      accessibilityRole="button"
                      accessibilityLabel={
                        selectedPlatforms.length <= 1 && selectedPlatforms[0] === 'googlebusiness'
                          ? 'Post to Google Now'
                          : `Publish to ${selectedPlatforms.length} channels now`
                      }
                      style={[
                        styles.postToGoogleBtn,
                        selectedPlatforms.length === 0 && { opacity: 0.5 },
                      ]}
                    >
                      {isPublishing ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <MaterialIcons name="send" size={17} color="#FFFFFF" />
                          <Text style={styles.postToGoogleBtnText}>
                            {selectedPlatforms.length === 0
                              ? 'Select a Channel to Publish'
                              : selectedPlatforms.length === 1
                                ? `Publish to ${getPlatformMeta(selectedPlatforms[0]).shortLabel} Now`
                                : `Publish to ${selectedPlatforms.length} Channels Now`}
                          </Text>
                        </>
                      )}
                    </Pressable>

                    {post.approvalStatus === 'pending' ? (
                      <View style={styles.approvalBar}>
                        <Pressable
                          onPress={() => {
                            onReject?.(post);
                            onClose();
                          }}
                          style={[styles.approvalBtn, { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1 }]}
                        >
                          <MaterialIcons name="close" size={16} color="#DC2626" />
                          <Text style={{ color: '#DC2626', fontWeight: '700', fontSize: 13 }}>Reject</Text>
                        </Pressable>

                        <Pressable
                          onPress={async () => {
                            if (
                              post.id &&
                              !post.id.startsWith('ai_post_') &&
                              !post.id.startsWith('up-') &&
                              selectedPlatforms.length > 0
                            ) {
                              await apiRequest(`/api/social/posts/${post.id}`, {
                                method: 'PATCH',
                                body: { platforms: selectedPlatforms },
                              }).catch(() => {});
                            }
                            onApprove?.(post);
                            onClose();
                          }}
                          style={[styles.approvalBtn, { backgroundColor: '#0F172A' }]}
                        >
                          <MaterialIcons name="check" size={16} color="#FFFFFF" />
                          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>Approve & Schedule</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        onPress={handleSchedulePost}
                        disabled={isPublishing || isScheduling || selectedPlatforms.length === 0}
                        style={styles.secondaryActionBtn}
                      >
                        {isScheduling ? (
                          <ActivityIndicator size="small" color="#0F172A" />
                        ) : (
                          <>
                            <MaterialIcons name="schedule" size={16} color="#0F172A" />
                            <Text style={styles.secondaryActionBtnText}>Schedule for Tomorrow (10:00 AM)</Text>
                          </>
                        )}
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            </>
          )}
        </ScrollView>

        {/* ── Photo Switcher Modal ── */}
        <Modal visible={photoSwitcherVisible} animationType="slide" transparent onRequestClose={() => setPhotoSwitcherVisible(false)}>
          <View style={styles.photoModalOverlay}>
            <View style={styles.photoModalContent}>
              {/* Header */}
              <View style={styles.photoModalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MaterialIcons name="photo-camera" size={20} color="#009F50" />
                  <Text style={styles.photoModalTitle}>Change Image</Text>
                </View>
                <Pressable onPress={() => setPhotoSwitcherVisible(false)} style={styles.photoModalCloseBtn}>
                  <MaterialIcons name="close" size={22} color="#475569" />
                </Pressable>
              </View>

              {/* Quick Actions: Camera & Gallery */}
              <View style={styles.photoDeviceActionsRow}>
                <Pressable style={styles.photoDeviceBtn} onPress={() => handlePickFromDevice(true)}>
                  <MaterialIcons name="photo-camera" size={18} color="#009F50" />
                  <Text style={styles.photoDeviceBtnText}>Take Camera Photo</Text>
                </Pressable>
                <Pressable style={styles.photoDeviceBtn} onPress={() => handlePickFromDevice(false)}>
                  <MaterialIcons name="photo-library" size={18} color="#009F50" />
                  <Text style={styles.photoDeviceBtnText}>Device Gallery</Text>
                </Pressable>
              </View>

              {/* Tabs */}
              <View style={styles.photoTabRow}>
                <Pressable
                  style={[styles.photoTabBtn, mediaTab === 'google' && styles.photoTabBtnActive]}
                  onPress={() => setMediaTab('google')}
                >
                  <Text style={[styles.photoTabBtnText, mediaTab === 'google' && styles.photoTabBtnTextActive]}>
                    📍 Google ({googlePhotos.length})
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.photoTabBtn, mediaTab === 'uploaded' && styles.photoTabBtnActive]}
                  onPress={() => setMediaTab('uploaded')}
                >
                  <Text style={[styles.photoTabBtnText, mediaTab === 'uploaded' && styles.photoTabBtnTextActive]}>
                    📁 Uploaded ({uploadedPhotos.length})
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.photoTabBtn, mediaTab === 'category' && styles.photoTabBtnActive]}
                  onPress={() => setMediaTab('category')}
                >
                  <Text style={[styles.photoTabBtnText, mediaTab === 'category' && styles.photoTabBtnTextActive]}>
                    🏷️ Stock ({categoryPhotos.length})
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.photoTabBtn, mediaTab === 'ai' && styles.photoTabBtnActive]}
                  onPress={() => setMediaTab('ai')}
                >
                  <Text style={[styles.photoTabBtnText, mediaTab === 'ai' && styles.photoTabBtnTextActive]}>
                    ✨ AI Photo ({aiQuota.remaining}/5)
                  </Text>
                </Pressable>
              </View>

              {/* Tab Content */}
              {isLoadingMedia || isUpdatingPhoto ? (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <ActivityIndicator color="#009F50" size="large" />
                  <Text style={{ marginTop: 12, color: '#64748B', fontWeight: '600' }}>
                    {isUpdatingPhoto ? 'Updating image...' : 'Loading media library...'}
                  </Text>
                </View>
              ) : mediaTab === 'ai' ? (
                <View style={styles.photoAiTabWrap}>
                  <MaterialIcons name="auto-awesome" size={36} color="#009F50" />
                  <Text style={styles.photoAiTabTitle}>Generate Fresh AI Commercial Photo</Text>
                  <Text style={styles.photoAiTabSub}>
                    BGOS uses AI diffusion to create a photo tailored to this post in seconds.
                  </Text>
                  <View style={styles.photoQuotaPill}>
                    <Text style={styles.photoQuotaText}>
                      {aiQuota.remaining} of 5 daily AI photos remaining
                    </Text>
                  </View>
                  <Pressable
                    style={[styles.photoAiGenerateBtn, isGeneratingAiPhoto && { opacity: 0.7 }]}
                    onPress={handleGenerateAiPhoto}
                    disabled={isGeneratingAiPhoto || aiQuota.remaining <= 0}
                  >
                    {isGeneratingAiPhoto ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.photoAiGenerateBtnText}>Generate AI Photo (~2s)</Text>
                    )}
                  </Pressable>
                </View>
              ) : (
                <ScrollView style={styles.photoGridScroll} contentContainerStyle={styles.photoGrid}>
                  {((mediaTab === 'google' ? googlePhotos : mediaTab === 'category' ? categoryPhotos : uploadedPhotos).length === 0) ? (
                    <View style={{ padding: 30, alignItems: 'center', width: '100%' }}>
                      <Text style={{ color: '#94A3B8', fontSize: 13, textAlign: 'center' }}>
                        {mediaTab === 'google'
                          ? 'No Google Business media found. Use Camera or Gallery above!'
                          : mediaTab === 'category'
                            ? 'No stock photos found for this category.'
                            : 'No uploaded photos yet. Use Camera or Gallery above!'}
                      </Text>
                    </View>
                  ) : (
                    (mediaTab === 'google' ? googlePhotos : mediaTab === 'category' ? categoryPhotos : uploadedPhotos).map((item, idx) => (
                      <Pressable
                        key={idx}
                        style={styles.photoGridThumbWrap}
                        onPress={() => handleSelectNewPhoto(item.url)}
                      >
                        <Image source={{ uri: item.url }} style={styles.photoGridThumb} resizeMode="cover" />
                      </Pressable>
                    ))
                  )}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

/**
 * Modern Posts Board with Filter Chips & Batch Moderation
 */
export function PostsBoard({
  refreshKey = 0,
  platform,
  initialPill,
  focusedPostId,
  onClearFocusedPost,
  onNeedCompose,
}: {
  refreshKey?: number;
  platform?: string;
  initialPill?: PostPill;
  focusedPostId?: string | null;
  onClearFocusedPost?: () => void;
  onNeedCompose?: () => void;
}) {
  const [pill, setPill] = useState<PostPill>(initialPill || 'pending');
  const [selectedChannel, setSelectedChannel] = useState<string>(platform || 'all');
  const board = usePillPosts(pill, selectedChannel === 'all' ? undefined : selectedChannel);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [inspectPost, setInspectPost] = useState<SocialPostRow | null>(null);

  useEffect(() => {
    if (initialPill && initialPill !== pill) {
      setPill(initialPill);
    }
  }, [initialPill]);

  useEffect(() => {
    if (!focusedPostId) return;
    const match = board.rows?.find((r) => r.id === focusedPostId);
    if (match) {
      setInspectPost(match);
      onClearFocusedPost?.();
      return;
    }
    let cancelled = false;
    apiRequest<{ data: SocialPostRow }>(`/api/social/posts/${encodeURIComponent(focusedPostId)}`)
      .then((res) => {
        if (cancelled || !res?.data) return;
        const p = res.data;
        if (p.status === 'published' || p.status === 'partial') setPill('posted');
        else if (p.status === 'failed') setPill('failed');
        else if (p.status === 'scheduled') setPill('scheduled');
        setInspectPost(p);
        onClearFocusedPost?.();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [focusedPostId, board.rows, onClearFocusedPost]);

  useEffect(() => {
    if (refreshKey > 0) void board.reload();
  }, [refreshKey]);

  async function moderate(post: SocialPostRow, approvalStatus: 'approved' | 'rejected') {
    if (busyId) return;
    setBusyId(post.id);
    try {
      await apiRequest(`/api/social/posts/${post.id}/approval`, {
        method: 'POST',
        body: { approvalStatus },
      });
      await board.reload();
    } catch (e) {
      Alert.alert('Could not update post', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function approveAllPending() {
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      const res = await apiRequest<{
        success?: boolean;
        approvedCount?: number;
        message?: string;
      }>('/api/social/posts/batch-approve', {
        method: 'POST',
        body: { approveAll: true },
      });
      const count = res?.approvedCount ?? 0;
      Alert.alert(
        'Approved!',
        res?.message || `All ${count} posts have been approved and moved to Scheduled.`
      );
      setPill('scheduled');
      await board.reload();
    } catch (e) {
      Alert.alert('Notice', e instanceof Error ? e.message : 'Failed to approve some posts.');
    } finally {
      setBatchBusy(false);
    }
  }

  async function retry(post: SocialPostRow) {
    if (busyId) return;
    setBusyId(post.id);
    try {
      await apiRequest('/api/social/publish', {
        method: 'POST',
        body: { postId: post.id },
      });
      Alert.alert('Publish Retrying', 'Publishing retry has started. Refreshing status...');
      setTimeout(() => void board.reload(), 1500);
    } catch (e) {
      Alert.alert('Retry Failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  function deletePostFromBoard(post: SocialPostRow) {
    if (busyId) return;
    const isPublished = post.status === 'published' || post.status === 'partial';
    Alert.alert(
      'Delete Post',
      isPublished
        ? 'Are you sure you want to delete this post? It will also be removed from your Google Business Profile listing.'
        : 'Are you sure you want to delete this post? This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusyId(post.id);
            try {
              if (post.id && !post.id.startsWith('ai_post_') && !post.id.startsWith('up-')) {
                await apiRequest(`/api/social/posts/${post.id}`, { method: 'DELETE' });
              }
              board.setRows((prev) => (prev ? prev.filter((r) => r.id !== post.id) : null));
              Alert.alert('Deleted', 'Post deleted successfully.');
            } catch (e) {
              Alert.alert('Delete Failed', e instanceof Error ? e.message : 'Could not delete post.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  }

  const empty = EMPTY_COPY[pill];

  return (
    <View style={{ gap: 12 }}>
      {/* ── Sleek Modern Status Tabs ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsScroll}
      >
        {MODERN_PILLS.map((p) => {
          const active = pill === p.key;
          return (
            <Pressable
              key={p.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setPill(p.key)}
              style={[styles.statusTab, active && styles.statusTabActive]}
            >
              <MaterialIcons
                name={p.icon as any}
                size={15}
                color={active ? '#009F50' : '#64748B'}
              />
              <Text style={[styles.statusTabText, active && styles.statusTabTextActive]}>
                {p.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* ── Channel Filter Chips ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.channelScroll}
      >
        {CHANNEL_FILTERS.map((ch) => {
          const isChActive = selectedChannel === ch.id;
          return (
            <Pressable
              key={ch.id}
              onPress={() => setSelectedChannel(ch.id)}
              style={[styles.channelChipBtn, isChActive && styles.channelChipBtnActive]}
            >
              <MaterialIcons
                name={ch.icon as any}
                size={13}
                color={isChActive ? '#009F50' : '#64748B'}
              />
              <Text
                style={[styles.channelChipLabel, isChActive && styles.channelChipLabelActive]}
              >
                {ch.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* ── Batch Action Banner for Pending Reviews ── */}
      {pill === 'pending' && board.rows && board.rows.length > 1 && (
        <View style={styles.batchBanner}>
          <Text style={styles.batchBannerTitle}>
            {board.rows.length} posts pending approval
          </Text>
          <Pressable
            onPress={approveAllPending}
            disabled={batchBusy}
            style={styles.batchApproveBtn}
          >
            {batchBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.batchApproveText}>Approve All</Text>
            )}
          </Pressable>
        </View>
      )}

      <ErrorNotice message={board.error} retry={() => void board.reload()} />

      {board.loading ? (
        <ActivityIndicator
          accessibilityLabel="Loading posts"
          color="#009F50"
          style={{ padding: 26 }}
        />
      ) : !board.rows?.length ? (
        !board.error && (
          <Empty
            title={empty.title}
            detail={empty.detail}
            actionLabel={onNeedCompose ? '✨ Generate AI Poster' : undefined}
            onAction={onNeedCompose}
          />
        )
      ) : (
        board.rows.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onPress={() => setInspectPost(post)}
            showApprovalActions={pill === 'pending' || post.approvalStatus === 'pending'}
            approveBusy={busyId === post.id}
            rejectBusy={busyId === post.id}
            retryBusy={busyId === post.id}
            deleteBusy={busyId === post.id}
            onApprove={() => void moderate(post, 'approved')}
            onReject={() => void moderate(post, 'rejected')}
            onRetry={() => void retry(post)}
            onDelete={() => deletePostFromBoard(post)}
          />
        ))
      )}

      {/* Post Detail Modal */}
      {inspectPost ? (
        <PostDetailModal
          post={inspectPost}
          visible={!!inspectPost}
          onClose={() => setInspectPost(null)}
          onPublished={() => {
            void board.reload();
            setInspectPost(null);
          }}
          onApprove={(p) => void moderate(p, 'approved')}
          onReject={(p) => void moderate(p, 'rejected')}
          onRetry={(p) => void retry(p)}
          onDelete={(p) => {
            board.setRows((prev) => (prev ? prev.filter((r) => r.id !== p.id) : null));
            setInspectPost(null);
          }}
          onEditSave={(updatedPost) => {
            board.setRows((prev) =>
              prev ? prev.map((r) => (r.id === updatedPost.id ? updatedPost : r)) : null,
            );
            setInspectPost(updatedPost);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tabsScroll: {
    gap: 8,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  statusTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6.5,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statusTabActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  statusTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  statusTabTextActive: {
    color: '#047857',
    fontWeight: '700',
  },
  channelScroll: {
    gap: 6,
    paddingHorizontal: 2,
  },
  channelChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  channelChipBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  channelChipLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  channelChipLabelActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  batchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  batchBannerTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  batchApproveBtn: {
    backgroundColor: '#009F50',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  batchApproveText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  postCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardImage: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  cardImageFallback: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  cardSnippet: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  badgeWrap: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  dateText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
  },
  channelIconBadge: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 7,
  },
  channelChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  googleLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  googleLinkBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#009F50',
  },
  failureBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  moderationRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    gap: 4,
  },
  rejectBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  rejectBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  approveBtn: {
    backgroundColor: '#009F50',
  },
  approveBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 32,
    maxHeight: '90%',
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
  },
  modalImageContainer: {
    width: '100%',
    height: 240,
    borderRadius: 14,
    backgroundColor: '#070A13',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalImage: {
    width: '100%',
    height: '100%',
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: '#F0FDF4',
  },
  copyBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#009F50',
  },
  captionBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  captionText: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 18,
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  targetName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  targetStatus: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  modalActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },
  modalRejectBtn: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  modalRejectText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#DC2626',
  },
  modalApproveBtn: {
    backgroundColor: '#009F50',
  },
  modalApproveText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },

  // Full Screen Post Detail styles (matching Screenshots 1 & 3)
  postNavHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  navIconBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  navTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 54,
    right: 16,
    zIndex: 100,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
    paddingVertical: 6,
    minWidth: 160,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  heroImageWrap: {
    marginHorizontal: 16,
    marginTop: 12,
    height: 250,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#F1F5F9',
  },
  heroImage: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  standardPostBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  standardPostBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9A3412',
  },
  postHeadline: {
    fontSize: 20,
    fontWeight: '900',
    color: '#0F172A',
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  postParagraph: {
    fontSize: 14.5,
    color: '#334155',
    lineHeight: 22,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkIcon: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0F172A',
    marginTop: 1,
  },
  bulletText: {
    flex: 1,
    fontSize: 14.5,
    color: '#1E293B',
    lineHeight: 21,
  },
  hashtagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  hashtagChip: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  hashtagText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },
  liveGoogleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  liveGoogleBarText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#009F50',
  },
  approvalBar: {
    flexDirection: 'row',
    gap: 12,
  },
  approvalBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  editLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  editInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  editActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaSelectorCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 8,
  },
  ctaSelectorTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  ctaPillsRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  ctaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  ctaPillActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#009F50',
  },
  ctaPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  ctaPillTextActive: {
    color: '#009F50',
    fontWeight: '800',
  },
  ctaUrlLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  ctaUrlInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  postToGoogleBtn: {
    width: '100%',
    height: 48,
    backgroundColor: '#009F50',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#009F50',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  postToGoogleBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  secondaryActionBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  modalFailureCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  modalFailureTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#DC2626',
  },
  modalFailureReason: {
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 17,
  },
  modalRetryBtn: {
    backgroundColor: '#DC2626',
    borderRadius: 8,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  modalRetryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  changePhotoFloatingBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  changePhotoFloatingText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  addPhotoPromptWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  addPhotoPromptText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#009F50',
  },
  photoModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  photoModalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    maxHeight: '82%',
  },
  photoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  photoModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  photoModalCloseBtn: {
    padding: 4,
  },
  photoDeviceActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  photoDeviceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    paddingVertical: 10,
    borderRadius: 10,
  },
  photoDeviceBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#166534',
  },
  photoTabRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  photoTabBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
  },
  photoTabBtnActive: {
    backgroundColor: '#009F50',
  },
  photoTabBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  photoTabBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  photoAiTabWrap: {
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  photoAiTabTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  photoAiTabSub: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  photoQuotaPill: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    marginVertical: 6,
  },
  photoQuotaText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#166534',
  },
  photoAiGenerateBtn: {
    backgroundColor: '#009F50',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
    marginTop: 4,
  },
  photoAiGenerateBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  photoGridScroll: {
    maxHeight: 280,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 16,
  },
  photoGridThumbWrap: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  photoGridThumb: {
    width: '100%',
    height: '100%',
  },
});
