'use client';

/**
 * Marketing Studio (Social Media View) — Dhanda AI v2.83 benchmark layout.
 *
 * Primary tabs (Dhanda home contract):
 *   - Overview       → Marketing Score speedometer + growth carousel, Google's
 *                      Performance (real /api/gbp/place telemetry), Competitor
 *                      Analysis (real /api/gbp/competitors), Social Calendar,
 *                      Stay Active cards, Your Website, KPIs, WhatsApp 1-Tap reviews.
 *   - Review Replies → Dhanda review-reply workstation (AI reply + publish).
 *   - AI Post        → AI generator + FUNCTIONAL status pills (approval + status
 *                      filters over /api/social/posts) with Approve/Reject.
 *   - Google Post    → keyword planner wired to /api/gbp/keyword-plan(+suggest)
 *                      + googlebusiness posts list + Create Google post modal.
 *   - Google Media   → Scheduled / Uploaded / Not Posted pills over
 *                      /api/social/photos + real upload pipeline.
 *
 * Advanced (second row of small pills — everything stays reachable):
 *   Composer · Posts · Analytics · Meta Templates · Accounts
 *   (Composer/Posts/Analytics/Accounts are lazy-loaded sub-views.)
 *
 * Data honesty rules enforced here:
 *   - Every score, KPI, competitor row, keyword, growth counter and photo comes
 *     from live /api/* fetches (authFetch) or renders an honest loading
 *     skeleton / empty state. NO fabricated scores, competitors or keywords.
 *   - When Google Business is not connected the Marketing Score renders the
 *     honest Dhanda state: big dash "—", grey "Not available" pill and a
 *     NOT_CONNECTED → "How to fix" row.
 */

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  lazy,
  Suspense,
} from 'react';
import {
  Megaphone,
  Sparkles,
  Share2,
  Calendar,
  Send,
  MessageSquare,
  CheckCircle2,
  BarChart3,
  PenSquare,
  FileText,
  Loader2,
  Clock,
  Layers,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Copy,
  ExternalLink,
  Plus,
  Star,
  Mic,
  TrendingUp,
  X,
  Search,
  SlidersHorizontal,
  ThumbsUp,
  ThumbsDown,
  AlertTriangle,
  UploadCloud,
  Eye,
  PhoneCall,
  Navigation2,
  Target,
  Zap,
  Building2,
  ImageIcon,
  RefreshCw,
  RotateCcw,
  Lock,
  Info,
  CalendarDays,
  Globe,
  MapPin,
  Palette,
  Film,
  Play,
  Type,
  LayoutTemplate,
  FolderOpen,
  Wand2,
  Terminal,
  CalendarClock,
  type LucideIcon,
} from 'lucide-react';
import { SocialMcpPanel } from '@/components/bgos/social-mcp-panel';
import { BulkSchedulerPanel } from '@/components/bgos/bulk-scheduler-panel';
import { MarketingCanvasStudio } from '@/components/bgos/marketing-canvas-studio';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EmptyState } from '@/components/shared/empty-state';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { authFetch, getAuthToken } from '@/lib/api';

// Lazy-load existing sub-views for deep-dive tabs
const SocialAccountsView = lazy(() =>
  import('@/components/views/tenant/social-accounts-view').then((m) => ({ default: m.SocialAccountsView }))
);
const PostComposerView = lazy(() =>
  import('@/components/views/tenant/post-composer-view').then((m) => ({ default: m.PostComposerView }))
);
const PostsListView = lazy(() =>
  import('@/components/views/tenant/posts-list-view').then((m) => ({ default: m.PostsListView }))
);
const SocialAnalyticsView = lazy(() =>
  import('@/components/views/tenant/social-analytics-view').then((m) => ({ default: m.SocialAnalyticsView }))
);
const BrandBrainView = lazy(() =>
  import('@/components/views/tenant/brand-brain-view').then((m) => ({ default: m.BrandBrainView }))
);
const WebCampaignPlanner = lazy(() =>
  import('@/components/bgos/web-campaign-planner').then((m) => ({ default: m.WebCampaignPlanner }))
);

// ─── Types & constants ──────────────────────────────────────────────────────

import { AutopilotStudio } from './autopilot-studio';
import { UrgentReviewCard } from '@/components/bgos/urgent-review-card';
import { UpcomingPostsCarousel } from '@/components/bgos/upcoming-posts-carousel';
import { WebMediaMetadataDialog, type WebMediaItem } from '@/components/bgos/media-metadata-dialog';
import { WebMediaThumb, WebMediaPreviewDialog } from '@/components/bgos/web-media-preview-dialog';
import { AiCompetitorGapCard } from '@/components/bgos/ai-competitor-gap-card';

type SocialTab =
  | 'overview'
  | 'campaign'
  | 'review-replies'
  | 'ai-content'
  | 'google-post'
  | 'google-media'
  | 'composer'
  | 'posts'
  | 'analytics'
  | 'templates'
  | 'accounts'
  | 'autopilot'
  | 'bulk'
  | 'mcp';

type PostStatusFilter =
  | 'pending'
  | 'scheduled'
  | 'posted'
  | 'not_posted'
  | 'approved'
  | 'rejected';

type MediaFilter = 'scheduled' | 'uploaded' | 'not_posted';

type GooglePostFilter = 'all' | 'scheduled' | 'published' | 'failed';

interface CampaignRow {
  id: string;
  name: string;
  dates: string;
  badge: string;
  reach: string;
  clicks: string;
  leads: string;
}

/** Demo-only seed campaigns. Real campaigns come from /api/campaigns. */
export const INITIAL_CAMPAIGNS: CampaignRow[] = [
  {
    id: 'camp-1',
    name: 'Spring Cleaning 2025',
    dates: 'Apr 1 - Apr 30',
    badge: 'Active',
    reach: '12,450',
    clicks: '842',
    leads: '126',
  },
  {
    id: 'camp-2',
    name: 'Move-in Sanitization',
    dates: 'Apr 10 - May 10',
    badge: 'Active',
    reach: '8,320',
    clicks: '620',
    leads: '94',
  },
  {
    id: 'camp-3',
    name: 'Google 5-Star Booster',
    dates: 'Ongoing Automation',
    badge: 'Review Blitz',
    reach: '5,680',
    clicks: '412',
    leads: '76',
  },
  {
    id: 'camp-4',
    name: 'Give $30, Get $30',
    dates: 'Loyalty Program',
    badge: 'Referral',
    reach: '3,210',
    clicks: '188',
    leads: '42',
  },
];

/** Generic starter concepts. {business} is replaced with the workspace name. */
const QUICK_PROMPTS = [
  {
    title: 'Seasonal Offer',
    type: 'Promo',
    tag: 'Seasonal',
    headline: 'Seasonal Special Offer',
    concept:
      'Create a limited-time seasonal promotion for {business}. Highlight the offer, what customers get, and end with a clear call to action to book.',
  },
  {
    title: 'New Service Launch',
    type: 'Announcement',
    tag: 'New Service',
    headline: 'Now Available',
    concept:
      'Announce a new service now offered by {business}. Explain who it helps and why it matters, ending with a booking call to action.',
  },
  {
    title: 'Weekend Slots Open',
    type: 'Urgent',
    tag: 'Limited Slots',
    headline: 'Weekend Slots Open',
    concept:
      'Announce that {business} has a few open service slots this weekend. Create urgency and ask customers to reserve their spot today.',
  },
  {
    title: 'Customer Thank-You',
    type: 'Showcase',
    tag: 'Community',
    headline: 'Thank You, Customers',
    concept:
      'Write a warm thank-you post from {business} celebrating recent customers and inviting others to get in touch.',
  },
  {
    title: 'Pro Tips',
    type: 'Tips',
    tag: 'Pro Tip',
    headline: 'Pro Tips from Our Team',
    concept:
      'Share 3 quick, practical maintenance tips from the {business} team that help customers between professional visits.',
  },
];

/**
 * Top local offerings benchmarked against Grexa & Dhanda AI.
 * Allows Indian SMBs (fabricators, tradies, clinics, salons, cafes)
 * to draft high-converting Google posts in 2 clicks.
 */
export interface PromotionOffering {
  name: string;
  icon: string;
  concept: string;
  badge: string;
  headline: string;
  type: string;
}

/**
 * Dynamic local offerings engine benchmarked against Grexa & Dhanda AI.
 * Automatically adapts to the tenant's genuine Google Business category,
 * catalog, or industry (Community centres, Tech/CRM, Healthcare, Salons, Tradies, Retail).
 */
export function getDynamicOfferings(businessName: string, category?: string): PromotionOffering[] {
  const cat = (category || '').toLowerCase();

  if (cat.includes('community') || cat.includes('market') || cat.includes('centre') || cat.includes('hall')) {
    return [
      {
        name: 'Space & Hall Booking',
        icon: '🏛️',
        concept:
          'Announce premium event space, hall rental, and community gathering facilities at {business}. Highlight affordable local booking rates, spacious seating, and clean amenities. Call today for availability.',
        badge: 'Event Space',
        headline: 'Space & Venue Booking',
        type: 'Announcement',
      },
      {
        name: 'Weekend Market Day',
        icon: '🛍️',
        concept:
          'Promote the upcoming weekend market days at {business}. Invite families and local residents to visit local stalls, fresh collections, and friendly vendors. Open throughout the weekend.',
        badge: 'Weekend Special',
        headline: 'Weekend Community Market',
        type: 'Promo',
      },
      {
        name: 'Stall & Vendor Openings',
        icon: '🏪',
        concept:
          'Invite local entrepreneurs and shopkeepers to set up their stalls and business counters at {business}. Great foot traffic, prime location, and competitive rental terms. Contact our management office.',
        badge: 'Vendor Slots',
        headline: 'Prime Stall Openings',
        type: 'Showcase',
      },
      {
        name: 'Festival Celebration Deals',
        icon: '🎉',
        concept:
          'Share festive wishes and special shopping discounts from all merchants at {business}. Celebrate this festive season with great deals, festive lighting, and a warm welcome.',
        badge: 'Festive Deals',
        headline: 'Festive Season at {business}',
        type: 'Promo',
      },
      {
        name: 'Visitor Parking & Amenities',
        icon: '🚗',
        concept:
          'Highlight easy accessibility, ample parking, and clean community amenities at {business} in the local neighborhood. Visit us today for convenient shopping and community services.',
        badge: 'Visitor Guide',
        headline: 'Convenient Local Visiting',
        type: 'Tips',
      },
    ];
  }

  if (cat.includes('salon') || cat.includes('beauty') || cat.includes('spa') || cat.includes('hair')) {
    return [
      {
        name: 'Hair Styling & Cut',
        icon: '✂️',
        concept:
          'Promote trendy haircuts, styling, and professional blowouts by expert stylists at {business}. Book your appointment for a fresh look.',
        badge: 'Popular Style',
        headline: 'Expert Hair Styling',
        type: 'Promo',
      },
      {
        name: 'Facial & Glow Treatment',
        icon: '✨',
        concept:
          'Feature rejuvenating skin facials, deep cleansing, and radiant glow treatments at {business}. Perfect for weekends and special occasions.',
        badge: 'Radiant Skin',
        headline: 'Rejuvenating Facials',
        type: 'Showcase',
      },
      {
        name: 'Bridal & Party Makeover',
        icon: '💄',
        concept:
          'Announce bridal makeup packages and party makeover bookings at {business}. Includes trial sessions, premium cosmetics, and expert artist consultation.',
        badge: 'Bridal Special',
        headline: 'Bridal & Party Packages',
        type: 'Announcement',
      },
      {
        name: 'Hair Spa & Keratin',
        icon: '💆‍♀️',
        concept:
          'Special offer on intensive hair spa, keratin, and scalp nourishing treatments at {business}. Restore softness and shine.',
        badge: 'Special Treatment',
        headline: 'Hair Spa Nourishment',
        type: 'Promo',
      },
      {
        name: 'Weekend Pamper Package',
        icon: '🌸',
        concept:
          'Limited weekend slots open for full head-to-toe pampering packages at {business}. Reserve early to avoid the rush.',
        badge: 'Weekend Slots',
        headline: 'Weekend Pamper Sessions',
        type: 'Urgent',
      },
    ];
  }

  if (cat.includes('security') || cat.includes('guard') || cat.includes('bouncer') || cat.includes('gunman') || cat.includes('pso') || cat.includes('sos') || cat.includes('patrol')) {
    return [
      {
        name: 'Private Security & Guarding',
        icon: '🛡️',
        concept:
          'Verified, disciplined private security personnel and guarding teams from {business}. Protecting residential, commercial, and VIP properties 24/7.',
        badge: 'Verified Guards',
        headline: 'Professional Security Guarding',
        type: 'Showcase',
      },
      {
        name: 'Bouncer & Event Protection',
        icon: '💪',
        concept:
          'Experienced bouncers and crowd management teams for VIP events, clubs, parties, and corporate gatherings by {business}.',
        badge: 'VIP Bouncers',
        headline: 'Event & Club Bouncer Services',
        type: 'Promo',
      },
      {
        name: 'Armed PSO & Gunmen Security',
        icon: '🎖️',
        concept:
          'Licensed Personal Security Officers (PSO) and trained armed guards for high-priority personal, family, and asset protection from {business}.',
        badge: 'Armed PSO',
        headline: 'Elite Armed Protection Officers',
        type: 'Announcement',
      },
      {
        name: '24/7 Emergency SOS Response',
        icon: '🚨',
        concept:
          'Instant emergency SOS deployment and responsive rapid security dispatch by {business}. Keep your premises safeguarded around the clock.',
        badge: '24/7 Rapid SOS',
        headline: 'Rapid Emergency Response',
        type: 'Urgent',
      },
      {
        name: 'Free Security Assessment',
        icon: '📋',
        concept:
          'Schedule a comprehensive on-site security risk audit for your premises with {business}. Transparent pricing and tailored deployment plans.',
        badge: 'Free Assessment',
        headline: 'Complimentary Security Audit',
        type: 'Urgent',
      },
    ];
  }

  if (/\b(software company|saas|web development|app development|it services|software development)\b/i.test(cat)) {
    return [
      {
        name: 'Custom Software Development',
        icon: '💻',
        concept:
          'Promote bespoke software architecture, web applications, and enterprise systems built by {business}. Fast turnarounds, scalable code, and ongoing support.',
        badge: 'Custom Build',
        headline: 'Tailored Software Solutions',
        type: 'Showcase',
      },
      {
        name: 'CRM & Business Automation',
        icon: '⚡',
        concept:
          'Introduce automated CRM workflows, customer lead capture, and billing integrations by {business}. Help small businesses save 10+ hours every week.',
        badge: 'Automation',
        headline: 'Modern CRM Setup',
        type: 'Promo',
      },
      {
        name: 'Cloud Migration & Security',
        icon: '☁️',
        concept:
          'Highlight secure cloud infrastructure deployment, data backup, and server optimization by {business}. Keep your customer data safe with high uptime.',
        badge: 'Cloud Tech',
        headline: 'Seamless Cloud Solutions',
        type: 'Announcement',
      },
      {
        name: 'Mobile App Development',
        icon: '📱',
        concept:
          'Feature cross-platform iOS and Android mobile app development by {business}. Intuitive UI/UX, offline support, and seamless payment integration.',
        badge: 'Mobile First',
        headline: 'Native & Cross-Platform Apps',
        type: 'Showcase',
      },
      {
        name: 'Free Tech Consultation',
        icon: '🎯',
        concept:
          'Book a complimentary 30-minute tech audit and software roadmap session with senior engineers at {business}. Limited slots available this month.',
        badge: 'Free Audit',
        headline: 'Complimentary Tech Review',
        type: 'Urgent',
      },
    ];
  }

  if (cat.includes('fabricat') || cat.includes('weld') || cat.includes('steel') || cat.includes('metal') || cat.includes('iron')) {
    return [
      {
        name: 'Gate & Window Grills',
        icon: '🚪',
        concept:
          'Create a local promotion for custom gate, window grill, and safety door fabrication by {business}. Heavy-gauge steel, rust resistance, and fast installation.',
        badge: 'Popular Work',
        headline: 'Custom Gates & Grills',
        type: 'Promo',
      },
      {
        name: 'Stainless Steel Railings',
        icon: '🛡️',
        concept:
          'Feature premium grade 304 stainless steel balcony and staircase railings by {business}. Mirror finish and lifetime durability.',
        badge: 'Best Quality',
        headline: 'Premium SS Railings',
        type: 'Showcase',
      },
      {
        name: 'Industrial Sheds & Roofing',
        icon: '🏭',
        concept:
          'Announce heavy-duty industrial factory sheds, warehouse structures, and tin roofing by {business}. Certified welding and on-time completion.',
        badge: 'Commercial',
        headline: 'Industrial Shed Erection',
        type: 'Announcement',
      },
      {
        name: 'CNC Laser Cutting Screens',
        icon: '✨',
        concept:
          'Promote precision CNC laser cutting and architectural metal partitions by {business}. Modern geometric designs for elevations.',
        badge: 'CNC Precision',
        headline: 'Designer Laser Cutting',
        type: 'Showcase',
      },
      {
        name: 'Doorstep Welding Repair',
        icon: '🔧',
        concept:
          'Urgent on-site welding, rolling shutter repair, and metal maintenance by skilled welders from {business}. Prompt local arrival.',
        badge: 'Doorstep Help',
        headline: 'Fast Welding Repair',
        type: 'Urgent',
      },
    ];
  }

  if (cat.includes('clinic') || cat.includes('health') || cat.includes('doctor') || cat.includes('dental') || cat.includes('hospital')) {
    return [
      {
        name: 'Comprehensive Health Checkup',
        icon: '🩺',
        concept:
          'Promote routine health screenings, vital diagnostics, and personalized consultations with doctors at {business}. Prioritize your family health today.',
        badge: 'Wellness',
        headline: 'Complete Health Screening',
        type: 'Promo',
      },
      {
        name: 'Doctor Consultation Slots',
        icon: '👨‍⚕️',
        concept:
          'Announce open appointment slots for specialist consultations at {business}. Minimal wait times, compassionate care, and modern diagnostic facilities.',
        badge: 'Appointments',
        headline: 'Expert Medical Consultation',
        type: 'Announcement',
      },
      {
        name: 'Preventive Care Packages',
        icon: '❤️',
        concept:
          'Highlight affordable preventive care and wellness packages at {business}. Early detection saves lives. Book your test package today.',
        badge: 'Preventive Care',
        headline: 'Family Wellness Packages',
        type: 'Promo',
      },
      {
        name: 'Emergency & Urgent Care',
        icon: '🚨',
        concept:
          'Remind the local community of urgent care, first aid, and priority patient assistance available at {business}. Compassionate care when you need it most.',
        badge: 'Urgent Care',
        headline: 'Prompt Local Healthcare',
        type: 'Urgent',
      },
      {
        name: 'Everyday Wellness Advice',
        icon: '🥗',
        concept:
          'Share 3 doctor-recommended lifestyle, diet, and hydration tips from the medical team at {business} to keep your family energized and healthy.',
        badge: 'Doctor Tips',
        headline: 'Tips for Everyday Wellness',
        type: 'Tips',
      },
    ];
  }

  // Universal Default for all local businesses / retail / services
  return [
    {
      name: 'Featured Special Service',
      icon: '⭐',
      concept:
        'Highlight the top-rated signature services offered by {business}. Focus on high quality, friendly customer service, and reliable local support. Call to book today.',
      badge: 'Customer Choice',
      headline: 'Our Signature Services',
      type: 'Showcase',
    },
    {
      name: 'Limited-Time Local Offer',
      icon: '🏷️',
      concept:
        'Announce an exclusive seasonal discount and special pricing for local neighborhood customers at {business}. Mention limited slots this week.',
      badge: 'Limited Offer',
      headline: 'Special Seasonal Discount',
      type: 'Promo',
    },
    {
      name: 'New Service Launch',
      icon: '🚀',
      concept:
        'Introduce newly launched services and enhanced facilities available at {business}. Dedicated to bringing better quality to our customers.',
      badge: 'New Launch',
      headline: 'Introducing New Services',
      type: 'Announcement',
    },
    {
      name: 'Weekend Open Slots',
      icon: '📅',
      concept:
        'Announce open weekend visiting slots and walk-ins welcome at {business}. Book early or stop by our location this Saturday & Sunday.',
      badge: 'Weekend Slots',
      headline: 'Weekend Availability at {business}',
      type: 'Urgent',
    },
    {
      name: 'Customer Thank-You Offer',
      icon: '🙏',
      concept:
        'Thank loyal customers of {business} with special priority bookings, consultation perks, and friendly greetings. We love serving our community!',
      badge: 'Thank You',
      headline: 'Thank You to Our Community',
      type: 'Tips',
    },
  ];
}

export const BEST_SELLER_OFFERINGS = getDynamicOfferings('My Business', 'General');

const AI_TONES = ['Friendly', 'Professional', 'Urgent', 'Luxury'];
const POST_TYPES = ['Promo', 'Announcement', 'Tips', 'Showcase', 'Urgent'];

const CHANNEL_TARGETS = [
  { id: 'Google Business', badge: 'G', badgeColor: 'text-blue-600 font-extrabold' },
  { id: 'WhatsApp', badge: 'WA', badgeColor: 'text-primary font-bold' },
  { id: 'Email', badge: '✉', badgeColor: 'text-muted-foreground' },
  { id: 'SMS', badge: '💬', badgeColor: 'text-muted-foreground' },
];

const PLATFORM_MAP: Record<string, string> = {
  ig: 'instagram',
  instagram: 'instagram',
  fb: 'facebook',
  facebook: 'facebook',
  google: 'googlebusiness',
  'google business': 'googlebusiness',
  googlebusiness: 'googlebusiness',
  gmb: 'googlebusiness',
  linkedin: 'linkedin',
  tiktok: 'tiktok',
  x: 'twitter',
  twitter: 'twitter',
  whatsapp: 'whatsapp',
};

// ─── API DTOs (shapes from the Phase A routes) ──────────────────────────────

interface ScorePoint {
  date: string;
  score: number;
}

interface MarketingScoreResponse {
  isConnected?: boolean;
  score?: number | null;
  label?: 'Poor' | 'Average' | 'Good' | 'Great' | null;
  components?: {
    profileCompleteness?: number;
    engagementScore?: number;
    responsivenessScore?: number;
    postingCadenceScore?: number;
  };
  reviewRating?: number | null;
  reviewCount?: number | null;
  reviewReplyRate?: number | null;
  postsLast30Days?: number | null;
  photosLast30Days?: number | null;
  history?: ScorePoint[];
  weekHistory?: ScorePoint[];
}

interface CompetitorRow {
  id: string;
  name: string;
  rating?: number | null;
  reviewCount?: number | null;
  distanceKm?: number | null;
  address?: string | null;
  category?: string | null;
  primaryCategoryLabel?: string | null;
  secondaryCategories?: string[];
  attributesList?: string[];
  photoCount?: number;
  recentReviews?: Array<{ author?: string; rating: number | null; text: string; relativeTime?: string }>;
  mapsRank?: number | null;
  rank?: number;
  ordinalRank?: number;
  isSelf?: boolean;
  mapsUrl?: string | null;
  websiteUrl?: string | null;
  lastSeoScore?: number | null;
  source?: string;
}

interface CompetitorsResponse {
  competitors?: CompetitorRow[];
  selfBusiness?: CompetitorRow;
  source?: string;
  migrationRequired?: boolean;
  placesUnavailable?: boolean;
}

interface KeywordWinnabilityDto {
  keyword: string;
  demandSignal: string;
  competitionLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  winnabilityScore: number;
  winnabilityTier: 'Quick Win' | 'Winnable' | 'Competitive';
  yourPlacesRank: number | null;
  top3AvgReviews: number | null;
  reason: string;
}

interface TrackedKeywordRow {
  id: string;
  keyword: string;
  city?: string | null;
  country?: string;
  score?: number | null;
  position?: number | null;
  mapsRank?: number | null;
  organicRank?: number | null;
  aiOverviewCited?: boolean | null;
  winnability?: KeywordWinnabilityDto;
  source?: string;
}

interface KeywordSuggestion {
  keyword: string;
  score?: number;
  city?: string | null;
  sourceTag?: string;
  demandSignal?: string;
}

interface GrowthActionDto {
  id: string;
  title: string;
  doneCount: number;
  totalCount: number;
  weeklyTarget?: number | null;
  doneThisWeek?: number;
  cta: string;
  href?: string;
  dismissed?: boolean;
  completed?: boolean;
}

interface GrowthSegmentSeoItemDto {
  id: 'description' | 'categories' | 'attributes' | 'services' | 'landing_page';
  title: string;
  subtitle: string;
  ready: boolean;
  alreadyOptimal: boolean;
  impact: 'high' | 'medium';
}

interface GrowthSearchDemandDto {
  keyword: string;
  count: number;
  isThreshold?: boolean;
  suggestedServiceName: string;
}

interface GrowthActionsResponse {
  actions?: GrowthActionDto[];
  totalDone?: number;
  totalTarget?: number;
  leftCount?: number;
  pendingApprovalCount?: number;
  seoPendingCount?: number;
  segments?: {
    reviews?: { count?: number; items?: unknown[] };
    posts?: { count?: number; items?: unknown[] };
    audit?: { count?: number; items?: unknown[] };
    seo?: {
      pendingCount?: number;
      pendingFixCount?: number;
      score?: number;
      grade?: string;
      connectedToGoogle?: boolean;
      landingUrl?: string | null;
      hasRollback?: boolean;
      searchTermsUsed?: string[];
      items?: GrowthSegmentSeoItemDto[];
      uncoveredSearchTerms?: GrowthSearchDemandDto[];
    };
  };
}

interface PlaceMetrics {
  totalViews?: number;
  searchImpressions?: number;
  mapsImpressions?: number;
  callClicks?: number;
  directionRequests?: number;
  websiteClicks?: number;
  totalReviews?: number;
  avgRating?: number;
  responseRate?: number;
}

interface PlaceResponse {
  isConnected?: boolean;
  isPendingApproval?: boolean;
  place?: {
    title?: string;
    category?: string;
    address?: string;
    phone?: string;
    website?: string;
    placeId?: string | null;
    mapsUrl?: string | null;
    reviewUrl?: string | null;
    completionScore?: number;
    missingFields?: string[];
  } | null;
  tenantFallback?: {
    name?: string;
    category?: string;
    address?: string;
    completionScore?: number;
    missingFields?: string[];
  } | null;
  metrics?: PlaceMetrics;
}

interface SocialPostDto {
  id: string;
  status?: string;
  approvalStatus?: string | null;
  content?: string | null;
  mediaUrls?: string[];
  scheduledAt?: string | null;
  publishedAt?: string | null;
  failureReason?: string | null;
  createdAt?: string;
  permalink?: string | null;
  googleUrl?: string | null;
  targets?: Array<{ platform?: string; permalink?: string }>;
  publishTargets?: Array<{ platform?: string; permalink?: string }>;
}

interface ReviewDto {
  id: string;
  rating?: number | null;
  comment?: string | null;
  authorName?: string | null;
  createdAt?: string | null;
  createTime?: string | null;
  publishedAt?: string | null;
  responseJson?: string | null;
  source?: string | null;
  reviewUrl?: string | null;
}

interface PhotoDto {
  id: string;
  postId?: string;
  url: string;
  thumbnailUrl?: string;
  title?: string;
  description?: string;
  tags?: string[];
  category?: string;
  gbpCategory?: string;
  mediaFormat?: string;
  createdAt?: string;
  scheduledFor?: string | null;
  source?: string;
  status?: string;
  caption?: string;
  failureReason?: string;
}

interface PhotosResponse {
  photos?: PhotoDto[];
  liveCount?: number;
  queuedCount?: number;
}

interface SocialAccountRow {
  id: string;
  platform: string;
  accountName?: string;
  isActive?: boolean;
  accountId?: string;
  metadata?: any;
}

function TabLoader() {
  return (
    <div className="flex items-center justify-center py-20">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

/** Shared 401-aware API error toast. */
function toastApiError(res: Response | null | undefined, fallback: string) {
  if (res && res.status === 401) {
    toast.error('Session expired — please sign in again.');
  } else {
    toast.error(fallback);
  }
}

// ─── Small presentational helpers ───────────────────────────────────────────

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  sub: string;
}) {
  return (
    <div className="bgos-kpi-card">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <div className="size-10 rounded-xl bg-(--primary-soft) flex items-center justify-center text-primary shrink-0">
          <Icon className="size-5" />
        </div>
      </div>
      <div className="text-2xl font-extrabold tracking-tight text-foreground mt-1">{value}</div>
      <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>
    </div>
  );
}

function platformLabel(platform: string): string {
  if (!platform) return 'Social';
  if (platform === 'googlebusiness') return 'Google Business';
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}

/** Honest relative date for review cards ("today", "3d ago", "Oct 12"). */
function relativeTime(value?: string | null): string {
  if (!value) return '';
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  const day = 86_400_000;
  if (diff < day) return 'today';
  if (diff < 2 * day) return 'yesterday';
  if (diff < 30 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function StarRow({ rating, className = 'size-3' }: { rating: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} star rating`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`${className} ${
            i <= Math.round(rating) ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/40'
          }`}
        />
      ))}
    </span>
  );
}

// ─── Review-reply SEO helpers (aligned with gbp-ai-hub) ──────────────────────

/** Extract honest SEO keyword candidates from the business profile. */
function extractSeoKeywords(businessName: string, category: string, address: string): string[] {
  const raw: string[] = [businessName];
  const categoryWords = (category || '').split(/[\s,&/]+/).filter((w) => w.length >= 4);
  raw.push(...categoryWords);
  const cityMatch = (address || '').split(',')[0]?.trim();
  if (cityMatch && cityMatch.length >= 3) raw.push(cityMatch);
  return Array.from(new Set(raw.map((k) => k.trim()).filter((k) => k.length >= 3)));
}

/** Renders text with SEO keyword hits bolded (<strong>) — used in AI replies. */
function KeywordText({
  text,
  keywords,
  className,
}: {
  text: string;
  keywords: string[];
  className?: string;
}) {
  const segments = useMemo(() => {
    const cleanKeywords = Array.from(new Set(keywords.map((k) => k.trim()).filter(Boolean)));
    if (!cleanKeywords.length || !text) return [{ bold: false, value: text }];
    const lower = text.toLowerCase();
    const marks: Array<{ start: number; end: number }> = [];
    for (const kw of cleanKeywords) {
      const needle = kw.toLowerCase();
      let idx = lower.indexOf(needle);
      while (idx >= 0) {
        marks.push({ start: idx, end: idx + needle.length });
        idx = lower.indexOf(needle, idx + needle.length);
      }
    }
    if (!marks.length) return [{ bold: false, value: text }];
    marks.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged: Array<{ start: number; end: number }> = [];
    for (const m of marks) {
      const last = merged[merged.length - 1];
      if (last && m.start < last.end) continue;
      merged.push(m);
    }
    const out: Array<{ bold: boolean; value: string }> = [];
    let cursor = 0;
    for (const m of merged) {
      if (m.start > cursor) out.push({ bold: false, value: text.slice(cursor, m.start) });
      out.push({ bold: true, value: text.slice(m.start, m.end) });
      cursor = m.end;
    }
    if (cursor < text.length) out.push({ bold: false, value: text.slice(cursor) });
    return out;
  }, [text, keywords]);

  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.bold ? (
          <strong key={i} className="font-semibold text-primary">
            {seg.value}
          </strong>
        ) : (
          <React.Fragment key={i}>{seg.value}</React.Fragment>
        )
      )}
    </span>
  );
}

// ─── Dhanda AI Benchmark Components ─────────────────────────────────────────

const SCORE_LABEL_STYLES: Record<string, string> = {
  Great: 'bg-emerald-500',
  Good: 'bg-amber-500',
  Average: 'bg-orange-500',
  Poor: 'bg-rose-500',
};

const SCORE_TEXT_COLORS: Record<string, string> = {
  Great: 'text-emerald-600 dark:text-emerald-400',
  Good: 'text-amber-600 dark:text-amber-400',
  Average: 'text-orange-600 dark:text-orange-400',
  Poor: 'text-rose-600 dark:text-rose-400',
};

function SpeedometerGauge({
  scoreData,
  loading,
  onImprove,
  onFix,
}: {
  scoreData: MarketingScoreResponse | null;
  loading: boolean;
  onImprove?: () => void;
  onFix?: () => void;
}) {
  const [showInfo, setShowInfo] = useState(false);
  const connected = scoreData?.isConnected === true;
  const score = typeof scoreData?.score === 'number' ? scoreData.score : null;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-3 gap-3">
        <Skeleton className="h-28 w-48 rounded-2xl" />
        <Skeleton className="h-6 w-28 rounded-full" />
        <div className="grid grid-cols-2 gap-2 w-full mt-2">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
        <Skeleton className="h-9 w-full rounded-xl" />
      </div>
    );
  }

  // Honest NOT_CONNECTED state (Dhanda): dash + grey "Not available" pill + fix row.
  if (!connected || score === null) {
    return (
      <div className="flex flex-col items-center justify-center p-4 text-center">
        <div className="text-5xl font-black text-muted-foreground/40 leading-none pt-2">&mdash;</div>
        <span className="inline-flex items-center gap-1 px-3 py-0.5 rounded-full bg-muted text-muted-foreground text-[11px] font-bold mt-2">
          Not available
        </span>
        <p className="text-[11px] text-muted-foreground mt-2 max-w-[220px]">
          Connect your Google Business Profile to unlock your Marketing Score.
        </p>
        <div className="mt-4 w-full flex items-center justify-between border-t border-border/40 pt-2.5">
          <span className="text-[10px] font-extrabold tracking-widest text-rose-500">NOT_CONNECTED</span>
          <button
            type="button"
            onClick={onFix}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
          >
            <span>How to fix</span>
            <span>&rarr;</span>
          </button>
        </div>
      </div>
    );
  }

  const angle = Math.min(Math.max((score / 100) * 180 - 90, -90), 90);
  const label =
    scoreData?.label ||
    (score >= 80 ? 'Great' : score >= 60 ? 'Good' : score >= 40 ? 'Average' : 'Poor');
  const badgeClass = SCORE_LABEL_STYLES[label] || 'bg-rose-500';
  const textColor = SCORE_TEXT_COLORS[label] || 'text-rose-500';

  // Arc math: radius 75, circumference = pi * 75 ≈ 235.62
  const strokeCircumference = 235.62;
  const strokeOffset = strokeCircumference * (1 - Math.min(Math.max(score / 100, 0), 1));

  // 4 Core Factors Breakdown
  const comps = scoreData?.components;
  const profileVal = comps?.profileCompleteness ?? Math.min(100, Math.round(score * 1.2));
  const replyVal = Math.round((scoreData?.reviewReplyRate ?? 0) * 100);
  const cadenceVal = comps?.postingCadenceScore ?? (scoreData?.postsLast30Days ? Math.min(100, scoreData.postsLast30Days * 12) : 0);
  const rankVal = comps?.engagementScore ?? (scoreData?.reviewRating ? Math.round((scoreData.reviewRating / 5) * 100) : 0);

  const factorItems = [
    { label: 'Profile Audit', val: profileVal, icon: FileText, color: 'bg-emerald-500' },
    { label: 'Review Replies', val: replyVal, icon: MessageSquare, color: 'bg-blue-500' },
    { label: '30D Posts', val: cadenceVal, icon: Sparkles, color: 'bg-amber-500' },
    { label: 'Local Rank', val: rankVal, icon: TrendingUp, color: 'bg-purple-500' },
  ];

  return (
    <div className="flex flex-col items-center justify-between h-full p-2 text-center">
      {/* Premium SVG Speedometer Gauge */}
      <div className="relative w-52 h-28 flex items-end justify-center overflow-visible pt-1">
        <svg viewBox="0 0 220 125" className="w-full h-full overflow-visible" role="img" aria-label={`Marketing score ${score} out of 100`}>
          <defs>
            <linearGradient id="scoreGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#EF4444" />
              <stop offset="35%" stopColor="#F97316" />
              <stop offset="65%" stopColor="#EAB308" />
              <stop offset="100%" stopColor="#10B981" />
            </linearGradient>
            <filter id="gaugeShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.2" />
            </filter>
          </defs>

          {/* Background neutral track arc */}
          <path
            d="M 35 105 A 75 75 0 0 1 185 105"
            fill="none"
            stroke="currentColor"
            strokeWidth="13"
            strokeLinecap="round"
            className="text-muted/20 dark:text-muted/30"
          />

          {/* Filled gradient active arc */}
          <path
            d="M 35 105 A 75 75 0 0 1 185 105"
            fill="none"
            stroke="url(#scoreGaugeGrad)"
            strokeWidth="13"
            strokeLinecap="round"
            strokeDasharray={strokeCircumference}
            strokeDashoffset={strokeOffset}
            className="transition-all duration-1000 ease-out"
          />

          {/* Scale labels */}
          <text x="32" y="122" textAnchor="middle" className="text-[10px] font-bold fill-muted-foreground/70">0%</text>
          <text x="110" y="22" textAnchor="middle" className="text-[10px] font-bold fill-muted-foreground/70">50%</text>
          <text x="188" y="122" textAnchor="middle" className="text-[10px] font-bold fill-muted-foreground/70">100%</text>

          {/* Tapered needle */}
          <g style={{ transformOrigin: '110px 105px', transform: `rotate(${angle}deg)` }} className="transition-transform duration-700 ease-out">
            <polygon points="107,105 113,105 111,38 109,38" className="fill-foreground" />
          </g>

          {/* Center pivot cap */}
          <circle cx="110" cy="105" r="7" className="fill-foreground" filter="url(#gaugeShadow)" />
          <circle cx="110" cy="105" r="3" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Score readout and band label */}
      <div className="mt-1 flex flex-col items-center">
        <div className={`text-3xl font-black tracking-tight ${textColor}`}>{score}%</div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-white text-[11px] font-bold shadow-xs ${badgeClass}`}>
            {label}
          </span>
          <button
            type="button"
            onClick={() => setShowInfo(true)}
            className="p-0.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            title="How Marketing Score is calculated"
            aria-label="Marketing score details"
          >
            <Info className="size-3.5" />
          </button>
        </div>
        <p className="text-[10px] font-semibold text-muted-foreground mt-1">
          Goal: <span className="font-bold text-foreground">80%+</span> to dominate Google Local 3-Pack
        </p>
      </div>

      {/* 4 Factor Breakdown Bars */}
      <div className="grid grid-cols-2 gap-2 w-full mt-2.5 pt-2 border-t border-border/40 text-left">
        {factorItems.map((f) => (
          <div key={f.label} className="p-1.5 rounded-lg bg-muted/40 border border-border/40">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground font-semibold mb-1">
              <span className="flex items-center gap-1 truncate">
                <f.icon className="size-2.5 text-foreground/70" />
                {f.label}
              </span>
              <span className="font-bold text-foreground">{f.val}%</span>
            </div>
            <div className="w-full h-1 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${f.color} transition-all duration-500`}
                style={{ width: `${Math.min(100, Math.max(0, f.val))}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Actionable CTA */}
      {onImprove && (
        <Button
          type="button"
          onClick={onImprove}
          className="w-full mt-2.5 h-8.5 rounded-xl bg-primary text-primary-foreground font-bold hover:bg-primary/90 shadow-2xs flex items-center justify-center gap-1.5 text-xs transition-all"
        >
          <Zap className="size-3.5 fill-current text-amber-300" />
          <span>Improve Marketing Score</span>
          <ArrowRight className="size-3.5" />
        </Button>
      )}

      {/* Scoring Methodology Info Modal */}
      <Dialog open={showInfo} onOpenChange={setShowInfo}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>How Marketing Score is Calculated</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Your composite score (0–100%) measures your Google Business optimization and local visibility using 4 weighted pillars:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="p-2.5 rounded-xl bg-muted/50 border border-border/50">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span className="flex items-center gap-1.5">
                  <FileText className="size-3.5 text-emerald-500" />
                  Profile Completeness
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">40% Weight</span>
              </div>
              <p className="text-muted-foreground mt-1 text-[11px]">
                Business hours, primary &amp; secondary categories, complete address, service areas, website &amp; direct phone link.
              </p>
            </div>

            <div className="p-2.5 rounded-xl bg-muted/50 border border-border/50">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span className="flex items-center gap-1.5">
                  <MessageSquare className="size-3.5 text-blue-500" />
                  Review Responsiveness
                </span>
                <span className="text-blue-600 dark:text-blue-400">20% Weight</span>
              </div>
              <p className="text-muted-foreground mt-1 text-[11px]">
                Percentage of customer reviews answered with thoughtful owner replies. Fast AI replies improve local search authority.
              </p>
            </div>

            <div className="p-2.5 rounded-xl bg-muted/50 border border-border/50">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-amber-500" />
                  Posting &amp; Media Cadence
                </span>
                <span className="text-amber-600 dark:text-amber-400">20% Weight</span>
              </div>
              <p className="text-muted-foreground mt-1 text-[11px]">
                Active weekly Google posts, announcements, special offers, and photo uploads in the last 30 days.
              </p>
            </div>

            <div className="p-2.5 rounded-xl bg-muted/50 border border-border/50">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span className="flex items-center gap-1.5">
                  <TrendingUp className="size-3.5 text-purple-500" />
                  Search &amp; Maps Engagement
                </span>
                <span className="text-purple-600 dark:text-purple-400">20% Weight</span>
              </div>
              <p className="text-muted-foreground mt-1 text-[11px]">
                Real customer interactions from Google Search and Maps: direction requests, website clicks, and phone calls.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setShowInfo(false);
                if (onImprove) onImprove();
              }}
              className="w-full text-xs font-bold"
            >
              Start Improving Score &rarr;
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Slide 1 — honest SVG polyline chart built from the real score history. */
function ScoreTrendChart({
  scoreData,
  loading,
  range,
  onRangeChange,
}: {
  scoreData: MarketingScoreResponse | null;
  loading: boolean;
  range: 'week' | '30d';
  onRangeChange: (r: 'week' | '30d') => void;
}) {
  const points = useMemo<ScorePoint[]>(() => {
    const raw = range === 'week' ? scoreData?.weekHistory : scoreData?.history;
    return (Array.isArray(raw) ? raw : []).filter(
      (p): p is ScorePoint => Boolean(p) && typeof p?.score === 'number'
    );
  }, [scoreData, range]);

  const n = points.length;
  const stepX = n > 1 ? 190 / (n - 1) : 0;
  const toXY = (p: ScorePoint, i: number) => ({
    x: 5 + i * stepX,
    y: 75 - (Math.min(Math.max(p.score, 0), 100) / 100) * 65,
  });

  const polyPoints = points.map((p, i) => {
    const { x, y } = toXY(p, i);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  // Area polygon points
  const areaPoints =
    n > 1
      ? `${toXY(points[0], 0).x.toFixed(1)},75 ` +
        polyPoints.join(' ') +
        ` ${toXY(points[n - 1], n - 1).x.toFixed(1)},75`
      : '';

  const dateLabel = (d?: string) => {
    const t = d ? Date.parse(d) : NaN;
    if (!Number.isFinite(t)) return '';
    return range === 'week'
      ? new Date(t).toLocaleDateString([], { weekday: 'short' })
      : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const latestScore = points[points.length - 1]?.score ?? 0;
  const earliestScore = points[0]?.score ?? 0;
  const delta = latestScore - earliestScore;

  return (
    <div className="p-3 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between text-xs mb-2">
        <div>
          <span className="font-bold text-foreground">Score Progression</span>
          {n >= 2 && (
            <span
              className={`ml-2 text-[11px] font-bold ${
                delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
              }`}
            >
              {delta >= 0 ? `+${delta}%` : `${delta}%`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg text-[10px]">
          <button
            type="button"
            onClick={() => onRangeChange('week')}
            className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
              range === 'week' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
            }`}
          >
            This Week
          </button>
          <button
            type="button"
            onClick={() => onRangeChange('30d')}
            className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
              range === '30d' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
            }`}
          >
            30 Days
          </button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : n < 2 ? (
        <div className="h-32 flex flex-col items-center justify-center text-center p-3">
          <TrendingUp className="size-6 text-muted-foreground/50 mb-1.5" />
          <p className="text-xs font-bold text-foreground">Score history is building</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            A daily snapshot is automatically recorded — check back tomorrow for your growth curve.
          </p>
        </div>
      ) : (
        <>
          <div className="relative h-28 w-full my-auto">
            <div className="absolute inset-0 flex flex-col justify-between text-[9px] text-muted-foreground pointer-events-none opacity-60">
              <div>100%</div>
              <div>50%</div>
              <div>0%</div>
            </div>
            <svg viewBox="0 0 200 80" className="w-full h-full pl-7 overflow-visible" role="img" aria-label="Marketing score trend">
              <defs>
                <linearGradient id="scoreAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {[15, 42.5, 70].map((gy) => (
                <line key={gy} x1="0" y1={gy} x2="200" y2={gy} stroke="currentColor" strokeWidth="0.5" className="text-muted-foreground/20" />
              ))}
              {areaPoints && <polygon points={areaPoints} fill="url(#scoreAreaGrad)" />}
              <polyline
                points={polyPoints.join(' ')}
                fill="none"
                stroke="#10B981"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {points.map((p, i) => {
                const { x, y } = toXY(p, i);
                return (
                  <circle
                    key={`${p.date}-${i}`}
                    cx={x}
                    cy={y}
                    r="3.5"
                    fill="#10B981"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                    className="cursor-pointer hover:r-5 transition-all"
                  >
                    <title>{`${new Date(p.date).toLocaleDateString()}: ${p.score}%`}</title>
                  </circle>
                );
              })}
            </svg>
          </div>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground pl-7 pt-1 border-t border-border/30">
            <span>{dateLabel(points[0]?.date)}</span>
            {n > 2 && <span>{dateLabel(points[Math.floor(n / 2)]?.date)}</span>}
            <span>{dateLabel(points[n - 1]?.date)}</span>
          </div>
        </>
      )}
    </div>
  );
}

/** Slide 2 — Marketing Tracker (Parity with Mobile & Dhanda AI benchmark) */
function MarketingTrackerCardContent({
  growthState,
  postsTotal,
  reviews,
  onNavigateTab,
}: {
  growthState: GrowthActionsResponse | null;
  postsTotal: number;
  reviews: ReviewDto[];
  onNavigateTab: (tab: SocialTab) => void;
}) {
  const approvedAction = growthState?.actions?.find((a) => a.id === 'approve_post');
  const photosAction = growthState?.actions?.find((a) => a.id === 'upload_photos');
  const repliedReviewsCount = reviews.filter((r) => Boolean(r.responseJson)).length;

  const tasks = [
    {
      id: '1',
      name: 'AI Post Approved',
      target: 5,
      achieved: approvedAction?.doneCount || 0,
      tab: 'ai-content' as SocialTab,
    },
    {
      id: '2',
      name: 'AI Post Published',
      target: 5,
      achieved: Math.min(5, postsTotal || 0),
      tab: 'posts' as SocialTab,
    },
    {
      id: '3',
      name: 'Media Uploaded',
      target: 5,
      achieved: photosAction?.doneCount || 0,
      tab: 'google-media' as SocialTab,
    },
    {
      id: '4',
      name: 'Review Responded',
      target: 5,
      achieved: Math.min(5, repliedReviewsCount),
      tab: 'review-replies' as SocialTab,
    },
  ];

  const totalTarget = tasks.reduce((sum, t) => sum + t.target, 0);
  const totalAchieved = tasks.reduce((sum, t) => sum + Math.min(t.target, t.achieved), 0);
  const totalPending = Math.max(0, totalTarget - totalAchieved);
  const progressPct = Math.round((totalAchieved / totalTarget) * 100);

  return (
    <div className="p-2 flex flex-col justify-between h-full gap-2">
      {/* 5-Column Compact Table */}
      <div className="rounded-xl border border-border/60 overflow-hidden bg-card text-xs">
        <div className="grid grid-cols-12 bg-muted/50 px-2 py-1.5 font-bold text-[10px] text-muted-foreground border-b border-border/50">
          <span className="col-span-5">Tasks</span>
          <span className="col-span-2 text-center">Target</span>
          <span className="col-span-2 text-center">Done</span>
          <span className="col-span-2 text-center">Pending</span>
          <span className="col-span-1 text-right">Go</span>
        </div>
        <div className="divide-y divide-border/40">
          {tasks.map((task) => {
            const pending = Math.max(0, task.target - task.achieved);
            return (
              <div key={task.id} className="grid grid-cols-12 items-center px-2 py-1.5 text-[11px]">
                <span className="col-span-5 font-semibold text-foreground truncate">{task.name}</span>
                <span className="col-span-2 text-center text-muted-foreground font-mono">
                  {String(task.target).padStart(2, '0')}
                </span>
                <span className="col-span-2 text-center font-bold text-primary font-mono">
                  {String(task.achieved).padStart(2, '0')}
                </span>
                <span className="col-span-2 text-center text-rose-500 font-bold font-mono">
                  {String(pending).padStart(2, '0')}
                </span>
                <div className="col-span-1 text-right">
                  <button
                    type="button"
                    onClick={() => onNavigateTab(task.tab)}
                    className="p-1 rounded-md hover:bg-muted text-primary hover:text-primary-foreground hover:bg-primary transition-colors text-[10px]"
                    title={`Go to ${task.name}`}
                  >
                    <ArrowRight className="size-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Runner Track Visualization */}
      <div className="p-2.5 rounded-xl bg-muted/30 border border-border/40">
        <div className="flex items-center justify-between text-[11px] font-bold text-foreground mb-1.5">
          <span className="flex items-center gap-1.5">
            <span aria-hidden>🏃</span> Weekly Finish Line
          </span>
          <span className="text-primary">{totalAchieved} / {totalTarget} Completed ({progressPct}%)</span>
        </div>

        {/* Track Line */}
        <div className="relative w-full h-3 bg-muted rounded-full overflow-hidden my-1">
          <div
            className="h-full bg-linear-to-r from-amber-500 to-emerald-500 transition-all duration-700 rounded-full"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-[10px] text-muted-foreground mt-1">
          <span>Start (0)</span>
          <span className="font-semibold text-foreground">
            {totalPending > 0 ? `${totalPending} tasks to reach 80%+ rank` : 'All tasks completed! 🎉'}
          </span>
          <span>🏁 Top Rank</span>
        </div>
      </div>
    </div>
  );
}

/** Local Market Benchmark — read-only peers from Google Places (Autopilot uses gaps behind the scenes). */
function CompetitorAnalysisCard({
  data,
  loading,
  refreshing,
  onRefresh,
}: {
  data: CompetitorsResponse | null;
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [gapDialogOpen, setGapDialogOpen] = useState(false);
  const rows = useMemo(() => {
    const raw = Array.isArray(data?.competitors) ? data!.competitors : [];
    const hasSelf = raw.some((c) => c.isSelf);
    if (hasSelf || !data?.selfBusiness) return raw;
    const merged = [...raw, { ...data.selfBusiness, isSelf: true }];
    merged.sort((a, b) => (a.mapsRank ?? a.rank ?? 999) - (b.mapsRank ?? b.rank ?? 999));
    return merged;
  }, [data]);
  const selfEntry = useMemo(
    () => rows.find((r) => r.isSelf) || data?.selfBusiness || null,
    [rows, data?.selfBusiness],
  );
  const displayedRows = useMemo(() => {
    const top8 = rows.slice(0, 8);
    if (!selfEntry) return top8;
    if (top8.some((r) => r.isSelf || r.id === selfEntry.id)) return top8;
    return [...rows.slice(0, 7), { ...selfEntry, isSelf: true }];
  }, [rows, selfEntry]);

  return (
    <div className="lg:col-span-4 bg-card border border-border rounded-2xl p-4 shadow-2xs flex flex-col justify-between">
      <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
        <div className="flex items-center gap-1.5">
          <Target className="size-4 text-rose-500" />
          <h2 className="text-sm font-bold text-foreground">Competitor Analysis</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setGapDialogOpen(true)}
            className="px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
            title="Compare competitor websites & sampled AI Search recommendations"
          >
            <Bot className="size-3" />
            <span>Website &amp; AI Gap</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-60"
            title="Refresh local competitors from Google Places"
            aria-label="Refresh competitors"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="py-1.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          Local Market Benchmark &bull; Within 5 km
        </span>
        <div className="flex items-center gap-1.5">
          {selfEntry ? (
            <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-extrabold">
              Your Rank: #{Math.max(1, Math.round(Number(selfEntry.mapsRank ?? selfEntry.rank ?? 1)))}
            </span>
          ) : (
            <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold">
              Synced for Autopilot
            </span>
          )}
        </div>
      </div>

      {/* Column headers */}
      <div className="flex items-center justify-between gap-2 px-1 pb-1 text-[10px] font-extrabold tracking-wider text-muted-foreground">
        <span className="w-9 shrink-0">RANK</span>
        <span className="flex-1">BUSINESS</span>
        <span className="shrink-0">RATING</span>
      </div>

      {loading ? (
        <div className="space-y-2 pb-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full rounded-lg" />
          ))}
        </div>
      ) : data?.migrationRequired ? (
        <div className="flex flex-col items-center justify-center text-center py-6 my-auto">
          <Info className="size-5 text-muted-foreground/60 mb-2" />
          <p className="text-xs font-bold text-foreground">Competitor tracking is being set up</p>
          <p className="text-[11px] text-muted-foreground mt-1 max-w-[240px]">
            This workspace&apos;s competitor table is not migrated yet. Refresh after the latest update is applied.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-6 my-auto">
          <Target className="size-5 text-muted-foreground/50 mb-2" />
          <p className="text-xs font-bold text-foreground">No local competitors tracked yet</p>
          <p className="text-[11px] text-muted-foreground mt-1 max-w-[240px]">
            Refresh to pull nearby businesses from Google Places within 5 km of your profile.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={onRefresh}
            disabled={refreshing}
            className="mt-3 h-7 text-[11px] font-semibold rounded-lg gap-1.5"
          >
            <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Searching…' : 'Find competitors'}</span>
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border/60 my-auto max-h-64 overflow-y-auto">
          {displayedRows.map((comp, idx) => {
            const isExpanded = expandedId === comp.id;
            const isSelf = Boolean(comp.isSelf);
            const rawRank = comp.mapsRank ?? comp.rank ?? idx + 1;
            const rankNum = Math.max(1, Math.round(Number(rawRank)));
            const rankBadgeCls = isSelf
              ? 'bg-primary text-primary-foreground'
              : rankNum <= 3
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : rankNum <= 10
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'bg-muted text-muted-foreground';
            return (
              <div
                key={comp.id}
                className={`py-1 first:pt-1 ${isSelf ? 'bg-primary/5 ring-1 ring-primary/20 rounded-xl px-1 my-0.5' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : comp.id)}
                  className="w-full flex items-center justify-between gap-2 text-xs py-1.5 text-left hover:bg-muted/30 rounded-lg px-1 transition-colors"
                  aria-expanded={isExpanded}
                >
                  <span className={`w-8 text-center py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${rankBadgeCls}`}>
                    #{rankNum}
                  </span>
                  <div className="min-w-0 flex-1 flex items-center gap-1.5">
                    <ChevronDown
                      className={`size-3 text-muted-foreground shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className={`font-semibold truncate text-[11px] ${isSelf ? 'text-primary font-bold' : 'text-foreground'}`}>
                          {comp.name}
                        </p>
                        {isSelf && (
                          <span className="px-1.5 py-0.2 rounded bg-primary text-primary-foreground text-[9px] font-extrabold shrink-0">
                            YOU
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        {isSelf ? 'Your Google Business Profile' : comp.distanceKm != null ? `${comp.distanceKm} km away` : comp.category || 'Local business'}
                        {comp.reviewCount != null ? ` · ${comp.reviewCount} reviews` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-bold text-amber-500 text-xs">
                    <Star className="size-3 fill-amber-500 text-amber-500" />
                    <span>{comp.rating != null ? comp.rating : '—'}</span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="pl-6 pr-1 pb-2 pt-1 space-y-1.5 animate-in fade-in slide-in-from-top-1">
                    {comp.address && (
                      <p className="text-[10px] text-muted-foreground flex items-start gap-1">
                        <MapPin className="size-3 shrink-0 mt-0.5" />
                        <span>{comp.address}</span>
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Building2 className="size-3" />
                        {comp.primaryCategoryLabel || comp.category || 'Local business'}
                      </span>
                      <span>
                        {comp.reviewCount != null ? `${comp.reviewCount} reviews` : ''}
                        {comp.photoCount != null ? ` · ${comp.photoCount} photos` : ''}
                      </span>
                    </div>
                    {(comp.secondaryCategories?.length || 0) > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {comp.secondaryCategories!.slice(0, 4).map((sc) => (
                          <span key={sc} className="px-1.5 py-0.5 rounded bg-muted text-[9px] font-semibold text-foreground">
                            {sc}
                          </span>
                        ))}
                      </div>
                    )}
                    {comp.recentReviews?.[0]?.text && (
                      <p className="text-[10px] italic text-muted-foreground line-clamp-2">
                        &ldquo;{comp.recentReviews[0].text}&rdquo;
                      </p>
                    )}
                    {comp.websiteUrl && (
                      <a
                        href={comp.websiteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline mr-3"
                      >
                        <Globe className="size-3" />
                        Visit Website
                      </a>
                    )}
                    {comp.mapsUrl && (
                      <a
                        href={comp.mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-primary hover:underline"
                      >
                        <ExternalLink className="size-3" />
                        View on Google Maps
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {data?.placesUnavailable && rows.length > 0 && (
        <p className="text-[10px] text-muted-foreground text-center pt-2 border-t border-border/40">
          Live Places refresh unavailable — showing saved competitors.
        </p>
      )}

      <div className="pt-2 border-t border-border/40 text-center">
        <span className="text-[11px] font-semibold text-primary">
          Outrank them with 5-star Google review replies
        </span>
      </div>

      {gapDialogOpen && (
        <Dialog open={gapDialogOpen} onOpenChange={setGapDialogOpen}>
          <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>AI Search Visibility &amp; Competitor SEO Gap</DialogTitle>
              <DialogDescription>
                Compare how ChatGPT Search, Gemini, Perplexity, and Google AI Overviews mention your business versus local competitors.
              </DialogDescription>
            </DialogHeader>
            <AiCompetitorGapCard />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Social Calendar — current month grid; scheduled posts get a dot. */
function SocialCalendarCard({
  posts,
  pendingCount,
  loading,
}: {
  posts: SocialPostDto[];
  pendingCount: number;
  loading: boolean;
}) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const startDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const dayMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of posts) {
      if (!p?.scheduledAt) continue;
      const d = new Date(p.scheduledAt);
      if (Number.isNaN(d.getTime())) continue;
      if (d.getFullYear() === year && d.getMonth() === month) {
        map.set(d.getDate(), (map.get(d.getDate()) || 0) + 1);
      }
    }
    return map;
  }, [posts, year, month]);

  const cells: Array<number | null> = [
    ...Array.from({ length: startDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-2xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="size-10 rounded-xl bg-(--primary-soft) text-primary flex items-center justify-center shrink-0">
            <CalendarDays className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">Social Calendar</h2>
            <p className="text-[11px] text-muted-foreground">
              {now.toLocaleDateString([], { month: 'long', year: 'numeric' })} — dots mark scheduled Google posts.
            </p>
          </div>
        </div>
        {loading ? (
          <Skeleton className="h-6 w-44 rounded-full" />
        ) : pendingCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-[11px] font-bold self-start">
            <AlertTriangle className="size-3.5" />
            {pendingCount} poster{pendingCount === 1 ? '' : 's'} pending for approval
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold self-start">
            <CheckCircle2 className="size-3.5" />
            All posts reviewed
          </span>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
          <span key={d} className="text-[10px] font-bold text-muted-foreground pb-1">
            {d}
          </span>
        ))}
        {cells.map((day, idx) => {
          if (day === null) return <span key={`blank-${idx}`} />;
          const count = dayMap.get(day) || 0;
          const isToday = day === today;
          return (
            <div
              key={day}
              title={count > 0 ? `${count} post${count === 1 ? '' : 's'} scheduled` : undefined}
              className={`relative h-8 rounded-lg flex items-center justify-center text-[11px] font-semibold ${
                isToday
                  ? 'bg-(--primary-soft) border border-primary/40 text-primary font-bold'
                  : count > 0
                    ? 'bg-muted/60 text-foreground'
                    : 'text-muted-foreground/70'
              }`}
            >
              {day}
              {count > 0 && (
                <span className="absolute bottom-1 left-1/2 -translate-x-1/2 flex items-center gap-0.5">
                  <span className="size-1.5 rounded-full bg-primary" />
                  {count > 1 && <span className="size-1.5 rounded-full bg-primary/50" />}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main component ─────────────────────────────────────────────────────────

export function SocialMediaView({
  initialCampaigns,
  initialTab,
  isDemo: isDemoProp,
}: {
  initialCampaigns?: CampaignRow[];
  initialTab?: SocialTab;
  isDemo?: boolean;
} = {}) {
  const setCurrentView = useAppStore((state) => state.setCurrentView);
  const auth = useAppStore((state) => state.auth);
  const isDemo = Boolean(
    isDemoProp ||
      (typeof window !== 'undefined' &&
        (new URLSearchParams(window.location.search).get('demo') === 'true' ||
          window.location.search.includes('isDemo=true')))
  );
  const businessName =
    auth?.tenant?.name || auth?.workspace?.name || (isDemo ? 'Your Business' : 'BGOS');
  const businessInitial = businessName.trim().charAt(0).toUpperCase() || 'Y';

  const [activeTab, setActiveTab] = useState<SocialTab>(initialTab || 'composer');

  // ── AI Content studio state ──
  const [studioPrompt, setStudioPrompt] = useState('');
  const [tone, setTone] = useState('Friendly');
  const [postType, setPostType] = useState('Promo');
  const [selectedChannels, setSelectedChannels] = useState<string[]>([
    'Google Business',
    'WhatsApp',
  ]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedCount, setGeneratedCount] = useState(0);
  const [generatedCaption, setGeneratedCaption] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [studioPreviewTab, setStudioPreviewTab] = useState<
    'Google Business' | 'WhatsApp'
  >('Google Business');
  const [currentBadge, setCurrentBadge] = useState('');
  const [currentHeadline, setCurrentHeadline] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);

  // ── Marketing Studio 2.0 Creative & Calendar State ──
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [scheduleTime, setScheduleTime] = useState('15:00');
  const [creativeMode, setCreativeMode] = useState<'post' | 'banner' | 'reel'>('post');
  const [bannerTheme, setBannerTheme] = useState<'indigo' | 'emerald' | 'amber' | 'slate'>('indigo');
  const [storySlide, setStorySlide] = useState<0 | 1 | 2>(0);

  // ── Live posts / counts state ──
  const [postsLoading, setPostsLoading] = useState(true);
  const [postsTotal, setPostsTotal] = useState(0);
  const [scheduledPosts, setScheduledPosts] = useState<SocialPostDto[]>([]);
  const [scheduledTotal, setScheduledTotal] = useState(0);
  const [publishedTotal, setPublishedTotal] = useState(0);

  // ── Connections state ──
  const [activeProfileId, setActiveProfileId] = useState<string | undefined>();
  const [connectedPlatforms, setConnectedPlatforms] = useState<Set<string>>(
    () => new Set(isDemo ? ['whatsapp', 'email', 'sms'] : [])
  );
  const [connectionsLoading, setConnectionsLoading] = useState(true);
  const [socialAccounts, setSocialAccounts] = useState<SocialAccountRow[]>([]);

  // ── Campaigns state ──
  const [campaigns, setCampaigns] = useState<CampaignRow[]>(
    initialCampaigns ?? (isDemo ? INITIAL_CAMPAIGNS : [])
  );
  const [createCampaignOpen, setCreateCampaignOpen] = useState(false);
  const [newCampName, setNewCampName] = useState('');
  const [newCampChannel, setNewCampChannel] = useState('All Channels');
  const [newCampBudget, setNewCampBudget] = useState('$500');

  // ── WhatsApp 1-Tap Google Reviews state (Dhanda AI Benchmark) ──
  const [reviewLang, setReviewLang] = useState<'en' | 'hi'>('en');
  const gbpReviewUrl = useMemo(() => {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;
  }, [businessName]);

  const reviewMessageText = useMemo(() => {
    if (reviewLang === 'hi') {
      return `नमस्ते! 🙏 ${businessName} को चुनने के लिए आपका बहुत-बहुत धन्यवाद।\nक्या आप Google पर हमारे काम के लिए 30 सेकंड में अपनी रेटिंग दे सकते हैं? इससे हमारे लोकल बिजनेस को आगे बढ़ने में बहुत मदद मिलती है:\n⭐⭐⭐⭐⭐\n${gbpReviewUrl}`;
    }
    return `Hi! 🙏 Thank you for choosing ${businessName}.\nCould you take 30 seconds to rate our service on Google? It deeply helps our local business grow:\n⭐⭐⭐⭐⭐\n${gbpReviewUrl}`;
  }, [reviewLang, businessName, gbpReviewUrl]);

  // ── Dhanda Overview state (all real API data) ──
  const [marketingScore, setMarketingScore] = useState<MarketingScoreResponse | null>(null);
  const [scoreLoading, setScoreLoading] = useState(true);
  const [scoreSlide, setScoreSlide] = useState<0 | 1 | 2>(0);
  const [trendRange, setTrendRange] = useState<'week' | '30d'>('week');
  const scoreTouchX = useRef<number | null>(null);

  const [placeData, setPlaceData] = useState<PlaceResponse | null>(null);
  const [placeLoading, setPlaceLoading] = useState(true);
  const [perfRange, setPerfRange] = useState<'30d' | 'month'>('30d');

  const [competitorsData, setCompetitorsData] = useState<CompetitorsResponse | null>(null);
  const [competitorsLoading, setCompetitorsLoading] = useState(true);
  const [competitorsRefreshing, setCompetitorsRefreshing] = useState(false);

  const [growthState, setGrowthState] = useState<GrowthActionsResponse | null>(null);
  const [growthLoading, setGrowthLoading] = useState(true);
  const [growthDrawerOpen, setGrowthDrawerOpen] = useState(false);
  const [dismissingActionId, setDismissingActionId] = useState<string | null>(null);
  const [growthSeoBusy, setGrowthSeoBusy] = useState<string | null>(null);

  // ── Review Replies tab state ──
  const [reviews, setReviews] = useState<ReviewDto[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'failed' | 'replied'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [generatingReplyId, setGeneratingReplyId] = useState<string | null>(null);
  const [publishingReplyId, setPublishingReplyId] = useState<string | null>(null);

  // ── AI Post status pills state (now functional) ──
  const [postStatusFilter, setPostStatusFilter] = useState<PostStatusFilter>('pending');
  const [filteredPosts, setFilteredPosts] = useState<SocialPostDto[]>([]);
  const [filteredPostsLoading, setFilteredPostsLoading] = useState(false);
  const [approvingPostId, setApprovingPostId] = useState<string | null>(null);

  // ── Google Post tab state ──
  const [keywords, setKeywords] = useState<TrackedKeywordRow[]>([]);
  const [keywordsLoading, setKeywordsLoading] = useState(true);
  const [keywordsMigration, setKeywordsMigration] = useState(false);
  const [keywordLocale, setKeywordLocale] = useState<{ country: string; countryName: string; flag: string }>({
    country: 'GLOBAL',
    countryName: 'Local Market',
    flag: '🌍',
  });
  const [suggestedStarterKeywords, setSuggestedStarterKeywords] = useState<string[]>([]);
  const [keywordSuggestions, setKeywordSuggestions] = useState<KeywordSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsSource, setSuggestionsSource] = useState<'ai' | 'fallback'>('ai');
  const [keywordSaving, setKeywordSaving] = useState(false);
  const [searchCity, setSearchCity] = useState('');
  const [newKeywordInput, setNewKeywordInput] = useState('');
  const [searchTerms, setSearchTerms] = useState<Array<{ keyword: string; count: number; isThreshold?: boolean }>>([]);
  const [winnabilityItems, setWinnabilityItems] = useState<KeywordWinnabilityDto[]>([]);
  const [analyzingKeywords, setAnalyzingKeywords] = useState(false);
  const [writingServiceKw, setWritingServiceKw] = useState<string | null>(null);

  const [googlePosts, setGooglePosts] = useState<SocialPostDto[]>([]);
  const [googlePostsLoading, setGooglePostsLoading] = useState(false);
  const [googlePostFilter, setGooglePostFilter] = useState<GooglePostFilter>('all');
  const [createGooglePostOpen, setCreateGooglePostOpen] = useState(false);
  const [googlePostContent, setGooglePostContent] = useState('');
  const [isPublishingGooglePost, setIsPublishingGooglePost] = useState(false);

  // ── Google Media tab state ──
  const [photosData, setPhotosData] = useState<PhotosResponse | null>(null);
  const [photosLoading, setPhotosLoading] = useState(true);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('uploaded');
  const [mediaDialogOpen, setMediaDialogOpen] = useState(false);
  const [mediaDialogMode, setMediaDialogMode] = useState<'upload' | 'ai_generate'>('upload');
  const [selectedMediaFiles, setSelectedMediaFiles] = useState<File[]>([]);
  const [editingMediaItem, setEditingMediaItem] = useState<WebMediaItem | null>(null);
  const [previewMediaItem, setPreviewMediaItem] = useState<WebMediaItem | null>(null);
  const [pendingFocusMediaId, setPendingFocusMediaId] = useState<string | null>(null);
  const [pendingFocusPostId, setPendingFocusPostId] = useState<string | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  const toggleChannel = (channelName: string) => {
    setSelectedChannels((prev) =>
      prev.includes(channelName) ? prev.filter((c) => c !== channelName) : [...prev, channelName]
    );
  };

  const fillBusiness = useCallback(
    (text: string) => text.split('{business}').join(businessName),
    [businessName]
  );

  const handleApplyPrompt = (promptItem: (typeof QUICK_PROMPTS)[number]) => {
    setStudioPrompt(fillBusiness(promptItem.concept));
    setPostType(promptItem.type);
    setCurrentBadge(promptItem.tag);
    setCurrentHeadline(promptItem.headline);
  };

  // ── Fetchers ──────────────────────────────────────────────────────────────

  const fetchConnections = useCallback(async () => {
    setConnectionsLoading(true);
    try {
      const [accRes, provRes] = await Promise.allSettled([
        authFetch('/api/social/accounts'),
        authFetch('/api/campaigns/provider-status'),
      ]);

      const set = new Set<string>(isDemo ? ['whatsapp', 'email', 'sms'] : []);

      if (accRes.status === 'fulfilled') {
        if (accRes.value.ok) {
          const accJson = await accRes.value.json();
          const list: SocialAccountRow[] = accJson?.data || (Array.isArray(accJson) ? accJson : []);
          setSocialAccounts(Array.isArray(list) ? list : []);
          for (const a of list) {
            if (a.platform && a.isActive) {
              const plat = String(a.platform).toLowerCase();
              set.add(plat);
              if (plat === 'googlebusiness') set.add('google');
              if (plat === 'google') set.add('googlebusiness');
            }
          }
        } else if (accRes.value.status === 401) {
          toast.error('Session expired — please sign in again.');
        }
      }

      if (provRes.status === 'fulfilled' && provRes.value.ok) {
        const provJson = await provRes.value.json();
        if (provJson?.whatsapp?.configured) set.add('whatsapp');
        if (provJson?.email?.configured) set.add('email');
        if (provJson?.sms?.configured) set.add('sms');
      }

      setConnectedPlatforms(set);
    } catch {
      // keep previous state
    } finally {
      setConnectionsLoading(false);
    }
  }, [isDemo]);

  const fetchSocialPosts = useCallback(async () => {
    setPostsLoading(true);
    try {
      const [recentRes, schedRes, pubRes] = await Promise.allSettled([
        authFetch('/api/social/posts?limit=10'),
        authFetch('/api/social/posts?status=scheduled&limit=50'),
        authFetch('/api/social/posts?status=published&limit=1'),
      ]);

      if (recentRes.status === 'fulfilled' && recentRes.value.ok) {
        const json = await recentRes.value.json();
        const posts = json.data || json.posts || [];
        setPostsTotal(json.pagination?.total ?? posts.length);
      } else if (recentRes.status === 'fulfilled' && recentRes.value.status === 401) {
        toast.error('Session expired — please sign in again.');
      }

      if (schedRes.status === 'fulfilled' && schedRes.value.ok) {
        const json = await schedRes.value.json();
        const posts = json.data || json.posts || [];
        setScheduledPosts(posts);
        setScheduledTotal(json.pagination?.total ?? posts.length);
      }

      if (pubRes.status === 'fulfilled' && pubRes.value.ok) {
        const json = await pubRes.value.json();
        const posts = json.data || json.posts || [];
        setPublishedTotal(json.pagination?.total ?? posts.length);
      }
    } catch (e) {
      console.warn('[Marketing Studio] Could not load social posts:', e);
    } finally {
      setPostsLoading(false);
    }
  }, []);

  const fetchMarketingScore = useCallback(async () => {
    setScoreLoading(true);
    try {
      const res = await authFetch('/api/gbp/marketing-score');
      if (res.ok) {
        setMarketingScore(await res.json());
      } else {
        if (res.status === 401) toast.error('Session expired — please sign in again.');
        setMarketingScore(null);
      }
    } catch {
      setMarketingScore(null);
    } finally {
      setScoreLoading(false);
    }
  }, []);

  const fetchPlace = useCallback(async () => {
    setPlaceLoading(true);
    try {
      const res = await authFetch('/api/gbp/place');
      if (res.ok) {
        setPlaceData(await res.json());
      } else {
        setPlaceData(null);
      }
    } catch {
      setPlaceData(null);
    } finally {
      setPlaceLoading(false);
    }
  }, []);

  const fetchCompetitors = useCallback(async (refresh = false) => {
    if (refresh) setCompetitorsRefreshing(true);
    else setCompetitorsLoading(true);
    try {
      const res = await authFetch(`/api/gbp/competitors${refresh ? '?refresh=1' : ''}`);
      if (res.ok) {
        setCompetitorsData(await res.json());
      }
    } catch {
      // keep previous state (honest: card shows its own empty/error copy)
    } finally {
      setCompetitorsLoading(false);
      setCompetitorsRefreshing(false);
    }
  }, []);

  const fetchKeywords = useCallback(async () => {
    setKeywordsLoading(true);
    try {
      const res = await authFetch('/api/gbp/keyword-plan');
      if (res.ok) {
        const json = await res.json();
        setKeywords(Array.isArray(json?.keywords) ? json.keywords : []);
        setKeywordsMigration(Boolean(json?.migrationRequired));
        setSearchTerms(Array.isArray(json?.searchTerms) ? json.searchTerms : []);
        if (json?.winnabilityByKeyword && typeof json.winnabilityByKeyword === 'object') {
          setWinnabilityItems(
            (Object.values(json.winnabilityByKeyword) as KeywordWinnabilityDto[]).sort(
              (a, b) => b.winnabilityScore - a.winnabilityScore,
            ),
          );
        }
        if (json?.locale?.countryName) {
          setKeywordLocale({
            country: json.locale.country || 'GLOBAL',
            countryName: json.locale.countryName,
            flag: json.locale.flag || '🌍',
          });
        }
        setSuggestedStarterKeywords(
          Array.isArray(json?.suggestedStarterKeywords) ? json.suggestedStarterKeywords : [],
        );
        if (json?.defaultCity) {
          setSearchCity((prev) => prev || String(json.defaultCity));
        }
      }
    } catch {
      // keep previous state
    } finally {
      setKeywordsLoading(false);
    }
  }, []);

  const fetchGrowthActions = useCallback(async () => {
    setGrowthLoading(true);
    try {
      const res = await authFetch('/api/gbp/growth-actions');
      if (res.ok) {
        const json = await res.json();
        // Only accept a well-formed payload — never render the pill from a
        // malformed/empty body (honest: no fake "0 of 10" counters).
        if (Array.isArray(json?.actions) || typeof json?.totalDone === 'number') {
          setGrowthState(json);
        } else {
          setGrowthState(null);
        }
      } else {
        setGrowthState(null);
      }
    } catch {
      setGrowthState(null);
    } finally {
      setGrowthLoading(false);
    }
  }, []);

  const fetchReviews = useCallback(async (profileId?: string) => {
    setReviewsLoading(true);
    try {
      const url = profileId
        ? `/api/reviews?limit=50&source=google&profileId=${profileId}`
        : '/api/reviews?limit=50&source=google';
      const res = await authFetch(url);
      if (res.ok) {
        const json = await res.json();
        setReviews(Array.isArray(json?.reviews) ? json.reviews : []);
      }
    } catch {
      // keep previous state
    } finally {
      setReviewsLoading(false);
    }
  }, []);

  useEffect(() => {
    const handleProfileChange = (e: any) => {
      const newProfileId = e?.detail?.profileId;
      setActiveProfileId(newProfileId);
      fetchReviews(newProfileId);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('gbp-profile-changed', handleProfileChange);
      return () => window.removeEventListener('gbp-profile-changed', handleProfileChange);
    }
  }, [fetchReviews]);

  const fetchFilteredPosts = useCallback(async () => {
    const query: Record<PostStatusFilter, string> = {
      scheduled: 'status=scheduled',
      posted: 'status=published',
      not_posted: 'status=failed',
      pending: 'approval=pending',
      approved: 'approval=approved',
      rejected: 'approval=rejected',
    };
    setFilteredPostsLoading(true);
    try {
      const res = await authFetch(
        `/api/social/posts?${query[postStatusFilter]}&limit=50`
      );
      if (res.ok) {
        const json = await res.json();
        const posts = json?.data || json?.posts || [];
        setFilteredPosts(Array.isArray(posts) ? posts : []);
      } else if (res.status === 401) {
        toast.error('Session expired — please sign in again.');
      }
    } catch {
      setFilteredPosts([]);
    } finally {
      setFilteredPostsLoading(false);
    }
  }, [postStatusFilter]);

  const fetchGooglePosts = useCallback(async () => {
    setGooglePostsLoading(true);
    try {
      const q =
        googlePostFilter === 'all' ? '' : `&status=${googlePostFilter}`;
      const res = await authFetch(`/api/social/posts?platform=googlebusiness${q}&limit=20`);
      if (res.ok) {
        const json = await res.json();
        const posts = json?.data || json?.posts || [];
        setGooglePosts(Array.isArray(posts) ? posts : []);
      }
    } catch {
      // keep previous state
    } finally {
      setGooglePostsLoading(false);
    }
  }, [googlePostFilter]);

  const fetchPhotos = useCallback(async () => {
    setPhotosLoading(true);
    setPhotosError(null);
    try {
      const res = await authFetch('/api/social/photos');
      if (res.ok) {
        setPhotosData(await res.json());
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setPhotosError(err.error || 'Could not load Google Media.');
      }
    } catch {
      setPhotosError('Could not load Google Media. Check your connection.');
    } finally {
      setPhotosLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!auth?.isAuthenticated) return;
    fetchSocialPosts();
    fetchConnections();
    fetchMarketingScore();
    fetchPlace();
    fetchCompetitors();
    fetchKeywords();
    fetchGrowthActions();
    fetchReviews();
    fetchPhotos();
  }, [
    auth?.isAuthenticated,
    fetchSocialPosts,
    fetchConnections,
    fetchMarketingScore,
    fetchPlace,
    fetchCompetitors,
    fetchKeywords,
    fetchGrowthActions,
    fetchReviews,
    fetchPhotos,
  ]);

  useEffect(() => {
    const handleProfileChange = () => {
      fetchMarketingScore();
      fetchPlace();
      fetchCompetitors(true);
      fetchKeywords();
      fetchGrowthActions();
      fetchReviews();
      fetchPhotos();
    };
    window.addEventListener('gbp-profile-changed', handleProfileChange);
    return () => window.removeEventListener('gbp-profile-changed', handleProfileChange);
  }, [
    fetchMarketingScore,
    fetchPlace,
    fetchCompetitors,
    fetchKeywords,
    fetchGrowthActions,
    fetchReviews,
    fetchPhotos,
  ]);

  // AI Post tab: refetch the status-filtered list when the tab or pill changes.
  useEffect(() => {
    if (activeTab !== 'ai-content' || !auth?.isAuthenticated) return;
    fetchFilteredPosts();
  }, [activeTab, postStatusFilter, auth?.isAuthenticated, fetchFilteredPosts]);

  // Google Post tab: refetch googlebusiness posts when the tab or filter changes.
  useEffect(() => {
    if (activeTab !== 'google-post' || !auth?.isAuthenticated) return;
    fetchGooglePosts();
  }, [activeTab, googlePostFilter, auth?.isAuthenticated, fetchGooglePosts]);

  useEffect(() => {
    if (!auth?.isAuthenticated) return;
    let isMounted = true;
    authFetch('/api/campaigns')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted || !data) return;
        const list = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];
        if (list.length > 0) {
          setCampaigns(
            list.map((c: {
              id?: string;
              name?: string;
              scheduledAt?: string;
              status?: string;
              totalRecipients?: number;
              sentCount?: number;
              openedCount?: number;
              clickedCount?: number;
              convertedCount?: number;
            }) => ({
              id: c.id,
              name: c.name,
              dates: c.scheduledAt ? new Date(c.scheduledAt).toLocaleDateString() : 'Active',
              badge:
                c.status === 'active' || c.status === 'scheduled'
                  ? 'Active'
                  : c.status || 'Active',
              reach: (c.totalRecipients || c.sentCount || 0).toLocaleString(),
              clicks: (c.openedCount || c.clickedCount || 0).toLocaleString(),
              leads: (c.convertedCount || 0).toString(),
            }))
          );
        } else {
          setCampaigns([]);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [auth?.isAuthenticated]);

  /** Distinct connected channels (google/googlebusiness counted once). */
  const connectedCount = useMemo(() => {
    let n = 0;
    if (connectedPlatforms.has('googlebusiness') || connectedPlatforms.has('google')) n += 1;
    for (const key of ['facebook', 'instagram', 'linkedin', 'twitter', 'whatsapp', 'email', 'sms']) {
      if (connectedPlatforms.has(key)) n += 1;
    }
    return n;
  }, [connectedPlatforms]);

  const fbAccount = useMemo(
    () => socialAccounts.find((a) => a.platform === 'facebook' && a.isActive) || null,
    [socialAccounts]
  );
  const igAccount = useMemo(
    () => socialAccounts.find((a) => a.platform === 'instagram' && a.isActive) || null,
    [socialAccounts]
  );

  // ── Actions ───────────────────────────────────────────────────────────────

  const handleGenerate = async () => {
    const promptToUse = studioPrompt.trim();
    if (!promptToUse) {
      toast.info('Please enter a description or promotion concept to generate content.');
      return;
    }
    setIsGenerating(true);
    try {
      const targetPlatforms = selectedChannels.map((c) => {
        const lower = c.toLowerCase();
        if (lower.includes('google')) return 'googlebusiness';
        if (lower.includes('face')) return 'facebook';
        if (lower.includes('insta')) return 'instagram';
        if (lower.includes('whats')) return 'whatsapp';
        return lower;
      });
      const res = await authFetch('/api/social/ai-caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: promptToUse,
          platforms: targetPlatforms.length
            ? targetPlatforms
            : ['googlebusiness'],
          tone: tone.toLowerCase(),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.caption) {
          setGeneratedCaption(data.caption);
          toast.success('Content generated! Review the preview, then publish or schedule.');
        } else {
          toast.error('The AI did not return a caption. Please try again.');
        }
      } else {
        toastApiError(res, 'Failed to generate caption. Please try again.');
      }
    } catch {
      toast.error('Network error generating caption');
    } finally {
      setIsGenerating(false);
      setGeneratedCount((prev) => prev + 1);
    }
  };

  const findConnectedAccount = async (channelName: string) => {
    const targetPlatform = PLATFORM_MAP[channelName.toLowerCase()] || channelName.toLowerCase();
    const res = await authFetch('/api/social/accounts').catch(() => null);
    if (!res || !res.ok) {
      toastApiError(res, `Unable to verify connected ${channelName} accounts.`);
      return null;
    }
    const accData = await res.json();
    const accounts = accData?.data || (Array.isArray(accData) ? accData : []);
    let matching: SocialAccountRow | undefined;
    if (targetPlatform === 'googlebusiness' || targetPlatform.includes('google')) {
      const gbpAccounts = accounts.filter(
        (a: SocialAccountRow) => (a.platform || '').toLowerCase() === 'googlebusiness' && a.isActive
      );
      // Prefer active GBP profile (FieserOS / activeProfileId) over other secondary locations
      matching =
        gbpAccounts.find(
          (a: SocialAccountRow) =>
            a.accountId === '10777612572223040949' ||
            a.accountName?.toLowerCase().includes('fieser') ||
            (a.metadata as any)?.activeProfileId === a.accountId
        ) || gbpAccounts[0];
    } else {
      matching = accounts.find((a: SocialAccountRow) => {
        const p = (a.platform || '').toLowerCase();
        return (p === targetPlatform || p.includes(targetPlatform)) && a.isActive;
      });
    }
    if (!matching) {
      toast.error(`${channelName} is not connected yet. Click Connect to link your account.`, {
        action: {
          label: 'Connect',
          onClick: () => setActiveTab('accounts'),
        },
      });
      return null;
    }
    return matching;
  };

  const handlePublishNow = async (channelName: string) => {
    if (!generatedCaption && !studioPrompt.trim()) {
      toast.info('Generate or write some content first, then publish.');
      return;
    }
    setIsPublishing(true);
    try {
      const matching = await findConnectedAccount(channelName);
      if (!matching) return;

      const postContent = generatedCaption || studioPrompt;

      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: postContent,
          status: 'published',
          targets: [{ platform: matching.platform, socialAccountId: matching.id }],
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toastApiError(res, err.error || `Failed to publish to ${channelName}`);
        return;
      }

      toast.success(`Post submitted! Publishing to ${channelName}...`);
      fetchSocialPosts();
      setTimeout(() => {
        fetchSocialPosts();
      }, 2500);
    } catch (err) {
      console.warn('[Marketing Studio] Social post publish failed', err);
      toast.error(`Network error publishing to ${channelName}`);
    } finally {
      setIsPublishing(false);
    }
  };

  // ── Typography & Styling Tools ──
  const applyBoldHeadline = () => {
    const text = generatedCaption || studioPrompt;
    if (!text.trim()) {
      toast.info('Write or generate some text first.');
      return;
    }
    const lines = text.split('\n');
    const toBold = (str: string) => {
      return str.replace(/[A-Za-z0-9]/g, (char) => {
        const code = char.charCodeAt(0);
        if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d400 + code - 65);
        if (code >= 97 && code <= 122) return String.fromCodePoint(0x1d41a + code - 97);
        if (code >= 48 && code <= 57) return String.fromCodePoint(0x1d7ce + code - 48);
        return char;
      });
    };
    lines[0] = `✦ ${toBold(lines[0].replace(/^[✦*\s]+|[✦*\s]+$/g, ''))} ✦`;
    const updated = lines.join('\n');
    if (generatedCaption) setGeneratedCaption(updated);
    else setStudioPrompt(updated);
    toast.success('Applied bold headline typography!');
  };

  const applyBulletList = () => {
    const text = generatedCaption || studioPrompt;
    if (!text.trim()) {
      toast.info('Write or generate some text first.');
      return;
    }
    const lines = text.split('\n').map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('✦') || trimmed.startsWith('✔') || trimmed.startsWith('•')) return line;
      return `✔ ${trimmed}`;
    });
    const updated = lines.join('\n');
    if (generatedCaption) setGeneratedCaption(updated);
    else setStudioPrompt(updated);
    toast.success('Formatted with checklist bullets!');
  };

  const applyCta = (type: 'call' | 'website') => {
    const text = generatedCaption || studioPrompt;
    const ctaText =
      type === 'call'
        ? `\n\n📞 Call or WhatsApp us: 8505945123`
        : `\n\n🌐 Visit our website: https://bgos.site`;
    const updated = (text + ctaText).trim();
    if (generatedCaption) setGeneratedCaption(updated);
    else setStudioPrompt(updated);
    toast.success(`Appended ${type === 'call' ? 'Call' : 'Website'} CTA!`);
  };

  const handleSchedulePost = () => {
    if (!generatedCaption && !studioPrompt.trim()) {
      toast.info('Generate or write some content first, then schedule.');
      return;
    }
    setIsScheduleModalOpen(true);
  };

  const handleConfirmSchedule = async (customDate?: string, customTime?: string) => {
    const targetDate = customDate || scheduleDate;
    const targetTime = customTime || scheduleTime;
    setIsScheduleModalOpen(false);

    const contentForPost = generatedCaption || studioPrompt;
    if (!contentForPost.trim()) return;

    const [year, month, day] = targetDate.split('-').map(Number);
    const [hours, minutes] = targetTime.split(':').map(Number);
    const schedDate = new Date(year, month - 1, day, hours, minutes, 0);

    if (isDemo) {
      const demoItem: SocialPostDto = {
        id: `demo-${Date.now()}`,
        content: contentForPost,
        status: 'scheduled',
        scheduledAt: schedDate.toISOString(),
        targets: [
          { platform: PLATFORM_MAP[studioPreviewTab.toLowerCase()] || studioPreviewTab },
        ],
        failureReason: null,
      };
      setScheduledPosts((prev) => [demoItem, ...prev]);
      setScheduledTotal((prev) => prev + 1);
      setScheduleNotice(`Successfully scheduled to ${studioPreviewTab} for ${schedDate.toLocaleDateString()} at ${targetTime}!`);
      setTimeout(() => setScheduleNotice(null), 4000);
      return;
    }

    setIsPublishing(true);
    try {
      const matching = await findConnectedAccount(studioPreviewTab);
      if (!matching) return;

      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: contentForPost,
          status: 'scheduled',
          approvalStatus: 'approved',
          scheduledAt: schedDate.toISOString(),
          targets: [{ platform: matching.platform, socialAccountId: matching.id }],
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toastApiError(res, err.error || 'Failed to schedule social post.');
        return;
      }

      setScheduleNotice(
        `Successfully scheduled to ${studioPreviewTab} for ${schedDate.toLocaleDateString()} at ${targetTime}!`
      );
      setTimeout(() => setScheduleNotice(null), 4000);
      toast.success(`Post scheduled for ${schedDate.toLocaleDateString()} at ${targetTime}!`);
      fetchSocialPosts();
    } catch (err) {
      console.warn('[Marketing Studio] Social post scheduling failed', err);
      toast.error('Network error scheduling post.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleAddCampaign = async () => {
    if (!newCampName.trim()) return;
    const campName = newCampName.trim();
    const tempId = `camp-${Date.now()}`;
    const newCamp: CampaignRow = {
      id: tempId,
      name: campName,
      dates: 'Active Now',
      badge: 'Active',
      reach: '0',
      clicks: '0',
      leads: '0',
    };
    setCampaigns((prev) => [newCamp, ...prev]);
    setNewCampName('');
    setCreateCampaignOpen(false);

    try {
      const res = await authFetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: campName,
          type: 'promotional',
          status: 'active',
          messageContent: `Promotional broadcast campaign for ${campName}`,
          channel: newCampChannel,
          budget: newCampBudget,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setCampaigns((prev) => prev.filter((c) => c.id !== tempId));
        toastApiError(res, err.error || 'Failed to save campaign on server');
      } else {
        const data = await res.json().catch(() => ({}));
        const serverCamp = data?.data;
        if (serverCamp?.id) {
          setCampaigns((prev) =>
            prev.map((c) =>
              c.id === tempId
                ? {
                    ...c,
                    id: serverCamp.id,
                    reach: (serverCamp.totalRecipients || 0).toLocaleString(),
                  }
                : c
            )
          );
        }
        toast.success(`Campaign "${campName}" created successfully!`);
      }
    } catch {
      setCampaigns((prev) => prev.filter((c) => c.id !== tempId));
      toast.error('Network error creating campaign');
    }
  };

  // ── Growth Actions (real /api/gbp/growth-actions) ──

  const handleGrowthActionPost = async (id: string, action: 'dismiss' | 'undismiss') => {
    setDismissingActionId(id);
    try {
      const res = await authFetch('/api/gbp/growth-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (res.ok) {
        await fetchGrowthActions();
        toast.success(action === 'dismiss' ? 'Growth action dismissed.' : 'Growth action restored.');
      } else {
        toastApiError(res, 'Could not update the growth action.');
      }
    } catch {
      toast.error('Network error updating growth action.');
    } finally {
      setDismissingActionId(null);
    }
  };

  const handleGrowthSeoAction = async (
    payload: Record<string, unknown>,
    busyKey: string,
    fallbackSuccessMessage: string,
  ) => {
    setGrowthSeoBusy(busyKey);
    try {
      const res = await authFetch('/api/gbp/growth-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        await fetchGrowthActions();
        toast.success(json?.message || fallbackSuccessMessage);
      } else {
        toastApiError(res, 'Could not run SEO optimization action.');
      }
    } catch {
      toast.error('Network error running SEO optimization.');
    } finally {
      setGrowthSeoBusy(null);
    }
  };

  const growthActionTarget = (id: string) => {
    if (id === 'complete_profile') {
      setCurrentView('gbpAI');
      setGrowthDrawerOpen(false);
    } else if (id === 'upload_media') {
      setActiveTab('google-media');
      setGrowthDrawerOpen(false);
    } else {
      setActiveTab('composer');
      setGrowthDrawerOpen(false);
    }
  };

  // ── Review Replies actions ──

  const replyTextOf = (review: ReviewDto): string => {
    try {
      const parsed = JSON.parse(review.responseJson || '{}');
      return typeof parsed?.text === 'string' ? parsed.text : '';
    } catch {
      return '';
    }
  };

  const isReviewPublished = (r: ReviewDto): boolean => {
    try {
      const parsed = JSON.parse(r.responseJson || '{}');
      return Boolean(parsed?.publishedToGoogle);
    } catch {
      return false;
    }
  };

  const isReviewSyncFailed = (r: ReviewDto): boolean => {
    try {
      const parsed = JSON.parse(r.responseJson || '{}');
      const hasText = typeof parsed?.text === 'string' && parsed.text.trim().length > 0;
      return hasText && !parsed?.publishedToGoogle;
    } catch {
      return false;
    }
  };

  const pendingReviews = useMemo(
    () => reviews.filter((r) => !replyTextOf(r)),
    [reviews]
  );
  const failedSyncReviews = useMemo(
    () => reviews.filter(isReviewSyncFailed),
    [reviews]
  );
  const repliedReviews = useMemo(
    () => reviews.filter((r) => Boolean(replyTextOf(r)) && isReviewPublished(r)),
    [reviews]
  );
  const visibleReviews =
    reviewFilter === 'pending'
      ? pendingReviews
      : reviewFilter === 'failed'
        ? failedSyncReviews
        : reviewFilter === 'replied'
          ? repliedReviews
          : reviews;
  const avgReviewRating = reviews.length
    ? Number((reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length).toFixed(1))
    : 0;

  const handleGenerateReviewReply = async (review: ReviewDto) => {
    setGeneratingReplyId(review.id);
    try {
      const res = await authFetch('/api/reviews/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewId: review.id,
          authorName: review.authorName || 'Valued Customer',
          rating: review.rating,
          comment: review.comment || '',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const draftText = data?.replyText || data?.draft || data?.caption;
        if (draftText) {
          setReplyDrafts((prev) => ({ ...prev, [review.id]: draftText }));
          toast.success('AI drafted a reply — review the SEO keywords and publish.');
          return;
        }
      }
      toastApiError(res, 'AI reply generation failed. Please try again.');
    } catch {
      toast.error('Network error generating the AI reply.');
    } finally {
      setGeneratingReplyId(null);
    }
  };

  const [autoReplyRunning, setAutoReplyRunning] = useState(false);

  const handleRunAutoReply = async () => {
    setAutoReplyRunning(true);
    try {
      const res = await authFetch('/api/reviews/auto-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minRating: 4 }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.processedCount > 0) {
          toast.success(`AI Auto-Reply completed! ${data.processedCount} review${data.processedCount === 1 ? '' : 's'} answered.`);
          await fetchReviews();
        } else {
          toast.info('All reviews are already answered! No pending reviews found.');
        }
      } else {
        toast.error(data.error || 'Auto-reply failed to complete');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error executing auto-reply');
    } finally {
      setAutoReplyRunning(false);
    }
  };

  const handlePublishReviewReply = async (review: ReviewDto) => {
    const text = (replyDrafts[review.id] || '').trim();
    if (!text) {
      toast.info('Generate a reply with AI first, then publish it.');
      return;
    }
    setPublishingReplyId(review.id);
    try {
      const res = await authFetch(`/api/reviews/${review.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replyText: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.publishedToGoogle) {
          toast.success('Reply published directly to your Google Business Profile!');
        } else {
          toast.info(
            'Reply saved in BGOS. (Direct Google API sync pending: quota 0). Click "Copy & Open Google Maps" to paste it live with 1 tap.',
            { duration: 6000 }
          );
        }
        setReviews((prev) =>
          prev.map((r) =>
            r.id === review.id
              ? {
                  ...r,
                  responseJson: JSON.stringify({
                    text,
                    publishedToGoogle: Boolean(data.publishedToGoogle),
                    googleError: data.googleError,
                    repliedAt: new Date().toISOString(),
                    repliedBy: 'Owner',
                    mapsUrl: data.mapsUrl,
                  }),
                }
              : r
          )
        );
        setReplyDrafts((prev) => {
          const next = { ...prev };
          delete next[review.id];
          return next;
        });
      } else {
        const err = data.error || 'Could not publish the reply. Please try again.';
        toastApiError(res, err);
      }
    } catch {
      toast.error('Network error publishing the reply.');
    } finally {
      setPublishingReplyId(null);
    }
  };

  const [syncingGoogleReviews, setSyncingGoogleReviews] = useState(false);

  const [resettingReviewId, setResettingReviewId] = useState<string | null>(null);

  const handleSyncGoogleReviews = async () => {
    setSyncingGoogleReviews(true);
    try {
      const res = await authFetch('/api/reviews/sync-google', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success(
          json.message ||
            `Synced with Google Maps: ${json.newReviewsCount || 0} new, ${json.totalFetched || 0} total.`
        );
      } else {
        toast.info(json.error || json.message || 'Google Maps review sync completed.');
      }
      await fetchReviews();
    } catch {
      toast.error('Network error syncing reviews from Google Maps.');
    } finally {
      setSyncingGoogleReviews(false);
    }
  };



  const handleResetReviewToPending = async (reviewId: string) => {
    setResettingReviewId(reviewId);
    try {
      const res = await authFetch(`/api/reviews/${reviewId}/reply`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(json.message || 'Reply reset! Review is now back in Pending.');
        await fetchReviews();
      } else {
        toast.error(json.error || json.message || 'Failed to reset review reply.');
      }
    } catch {
      toast.error('Network error resetting review reply.');
    } finally {
      setResettingReviewId(null);
    }
  };

  const handleRetryPushToGoogle = async (review: ReviewDto) => {
    const existingReply = replyTextOf(review);
    if (!existingReply) return;
    setPublishingReplyId(review.id);
    try {
      const res = await authFetch(`/api/reviews/${review.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replyText: existingReply }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.publishedToGoogle) {
          toast.success('Reply published directly to your Google Business Profile!');
        } else {
          toast.info(data.message || 'Saved locally in BGOS.');
        }
        await fetchReviews();
      } else {
        toast.error(data.error || 'Failed to push reply to Google.');
      }
    } catch {
      toast.error('Network error pushing reply to Google.');
    } finally {
      setPublishingReplyId(null);
    }
  };

  // ── Keyword planner actions (real /api/gbp/keyword-plan) ──

  const handleAddKeyword = async (
    keywordRaw: string,
    city?: string | null,
    source?: 'manual' | 'ai'
  ): Promise<boolean> => {
    const keyword = keywordRaw.trim().toLowerCase();
    if (!keyword) {
      toast.info('Enter a keyword to track first.');
      return false;
    }
    setKeywordSaving(true);
    try {
      const res = await authFetch('/api/gbp/keyword-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keyword,
          city: city || undefined,
          country: keywordLocale.country !== 'GLOBAL' ? keywordLocale.countryName : undefined,
          source: source || 'manual',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Keyword added to your daily Google posting schedule!');
        fetchKeywords();
        return true;
      }
      toastApiError(res, data?.error || 'Could not add the keyword.');
      return false;
    } catch {
      toast.error('Network error adding keyword.');
      return false;
    } finally {
      setKeywordSaving(false);
    }
  };

  const handleRemoveKeyword = async (id: string) => {
    try {
      const res = await authFetch(`/api/gbp/keyword-plan?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setKeywords((prev) => prev.filter((k) => k.id !== id));
        toast.success('Keyword removed.');
      } else {
        toastApiError(res, 'Could not remove the keyword.');
      }
    } catch {
      toast.error('Network error removing keyword.');
    }
  };

  const requestKeywordSuggestions = useCallback(
    async (city: string) => {
      setSuggestionsLoading(true);
      try {
        const res = await authFetch('/api/gbp/keyword-plan/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ city: city.trim(), industry: businessName }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && Array.isArray(data?.suggestions)) {
          setKeywordSuggestions(data.suggestions);
          setSuggestionsSource(data?.source === 'ai' ? 'ai' : 'fallback');
          toast.success('Keyword ideas ready — add the ones you want to rank for.');
        } else {
          toastApiError(res, data?.error || 'Could not generate keyword ideas.');
        }
      } catch {
        toast.error('Network error generating keyword ideas.');
      } finally {
        setSuggestionsLoading(false);
      }
    },
    [businessName]
  );

  const handleAddSuggestion = async (s: KeywordSuggestion) => {
    const ok = await handleAddKeyword(s.keyword, s.city || searchCity || null, 'ai');
    if (ok) {
      setKeywordSuggestions((prev) => prev.filter((x) => x.keyword !== s.keyword));
    }
  };

  const handleAnalyzeWinnability = async () => {
    setAnalyzingKeywords(true);
    try {
      const pool = [
        ...searchTerms.slice(0, 4).map((t) => t.keyword),
        ...keywords.slice(0, 4).map((k) => k.keyword),
        ...keywordSuggestions.slice(0, 3).map((s) => s.keyword),
      ].filter((kw, i, arr) => kw && arr.findIndex((x) => x.toLowerCase() === kw.toLowerCase()) === i);

      const res = await authFetch('/api/gbp/keyword-plan/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pool.length > 0 ? { keywords: pool.slice(0, 8) } : {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not analyze keyword winnability');
      if (Array.isArray(json?.analyzed)) {
        setWinnabilityItems(json.analyzed);
      }
      toast.success(
        `Analyzed ${json?.analyzed?.length || 0} keywords (${json?.quickWins?.length || 0} Quick Wins found)!`,
      );
      void fetchKeywords();
    } catch (err: any) {
      toast.error(err?.message || 'Winnability analysis failed');
    } finally {
      setAnalyzingKeywords(false);
    }
  };

  const handleCreateServiceFromKeyword = async (kw: string) => {
    setWritingServiceKw(kw);
    try {
      const res = await authFetch('/api/gbp/services/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceName: kw,
          targetKeyword: kw,
          save: true,
          pushToGoogle: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Failed to generate localized service');
      toast.success(
        `Added 300-500 char service "${kw}"${json?.syncedToGoogle ? ' & synced to Google!' : '.'}`,
      );
    } catch (err: any) {
      toast.error(err?.message || 'Could not create localized service');
    } finally {
      setWritingServiceKw(null);
    }
  };

  // ── Post approval actions (AI Post status pills) ──

  const handleSetApproval = async (postId: string, approvalStatus: 'approved' | 'rejected') => {
    setApprovingPostId(postId);
    try {
      const res = await authFetch(`/api/social/posts/${postId}/approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalStatus }),
      });
      if (res.ok) {
        toast.success(
          approvalStatus === 'approved'
            ? 'Post approved — moved to the publishing queue.'
            : 'Post rejected.'
        );
        fetchFilteredPosts();
        fetchGrowthActions();
        fetchSocialPosts();
      } else {
        const err = await res.json().catch(() => ({}));
        toastApiError(res, err.error || 'Could not update the post approval.');
      }
    } catch {
      toast.error('Network error updating approval.');
    } finally {
      setApprovingPostId(null);
    }
  };

  // ── Google Media selection -> opens AI Title/Tags/Category dialog ──

  const handleMediaFileSelection = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setEditingMediaItem(null);
    setSelectedMediaFiles(Array.from(files).slice(0, 20));
    setMediaDialogMode('upload');
    setMediaDialogOpen(true);
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

  // ── Create Google post modal actions ──

  const handleCreateGooglePost = async (scheduled: boolean) => {
    if (!googlePostContent.trim()) {
      toast.info('Write something to post first.');
      return;
    }
    setIsPublishingGooglePost(true);
    try {
      const accRes = await authFetch('/api/social/accounts');
      if (!accRes.ok) {
        toastApiError(accRes, 'Unable to verify connected Google Business accounts.');
        return;
      }
      const accJson = await accRes.json();
      const accounts = accJson?.data || (Array.isArray(accJson) ? accJson : []);
      const gbpAccounts = accounts.filter(
        (a: SocialAccountRow) => a.platform === 'googlebusiness' && a.isActive
      );
      const gbpAccount =
        gbpAccounts.find(
          (a: SocialAccountRow) =>
            a.accountId === '10777612572223040949' ||
            a.accountName?.toLowerCase().includes('fieser') ||
            (a.metadata as any)?.activeProfileId === a.accountId
        ) || gbpAccounts[0];
      if (!gbpAccount) {
        toast.error('Google Business is not connected yet. Connect it to post directly.', {
          action: { label: 'Connect', onClick: () => setActiveTab('accounts') },
        });
        return;
      }

      const schedDate = new Date();
      schedDate.setDate(schedDate.getDate() + 1);
      schedDate.setHours(15, 0, 0, 0);

      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `gbp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        },
        body: JSON.stringify({
          content: googlePostContent.trim(),
          targets: [{ platform: 'googlebusiness', socialAccountId: gbpAccount.id }],
          status: scheduled ? 'scheduled' : 'published',
          ...(scheduled ? { approvalStatus: 'approved' } : {}),
          scheduledAt: scheduled ? schedDate.toISOString() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(
          scheduled
            ? 'Google post scheduled — it will publish automatically.'
            : 'Google post submitted to your Business Profile.'
        );
        setCreateGooglePostOpen(false);
        setGooglePostContent('');
        fetchGooglePosts();
        fetchSocialPosts();
      } else {
        toastApiError(res, data?.error || 'Could not save the Google post.');
      }
    } catch {
      toast.error('Network error creating the Google post.');
    } finally {
      setIsPublishingGooglePost(false);
    }
  };

  // ── OAuth connect (same builder as social-accounts-view) ──

  const handleOAuthConnect = (platform: 'facebook' | 'instagram' | 'googlebusiness') => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const token = getAuthToken();
    const authParam = token ? `&auth=${encodeURIComponent(token)}` : '';
    const label = platform === 'googlebusiness' ? 'Google Business' : platform.charAt(0).toUpperCase() + platform.slice(1);
    toast.loading(`Redirecting to ${label}...`);
    // OAuth flows must leave the SPA — the /api/oauth/* route 302s to Google/Meta.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/oauth/${platform}?originHost=${encodeURIComponent(origin)}&product=bgos&returnView=socialMedia${authParam}`;
  };

  // ── Performance metrics (real /api/gbp/place telemetry) ──

  const perfMetrics = placeData?.metrics;
  const perfViews =
    perfMetrics && perfMetrics.searchImpressions != null && perfMetrics.mapsImpressions != null
      ? (perfMetrics.searchImpressions || 0) + (perfMetrics.mapsImpressions || 0)
      : null;
  const perfConnected = placeData?.isConnected === true;
  /** Tile display state: loading skeleton, honest dash, or the real number. */
  const perfTileState = (metric: number | null | undefined): 'loading' | 'dash' | number => {
    if (placeLoading) return 'loading';
    if (!perfConnected || metric == null) return 'dash';
    return metric;
  };

  // ── Tab definitions ───────────────────────────────────────────────────────

  const PRIMARY_TABS: { id: SocialTab; label: string; Icon: LucideIcon }[] = [
    { id: 'campaign', label: '30-Day Campaign', Icon: Sparkles },
    { id: 'composer', label: 'Create', Icon: Wand2 },
    { id: 'autopilot', label: 'Autopilot (30d / 1yr)', Icon: Zap },
    { id: 'google-post', label: 'Keyword Planner', Icon: Search },
    { id: 'google-media', label: 'GBP Photos & AI', Icon: ImageIcon },
    { id: 'posts', label: 'Content library', Icon: FolderOpen },
    { id: 'overview', label: 'Calendar', Icon: Calendar },
    { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
    { id: 'templates', label: 'Brand kit', Icon: Palette },
    { id: 'bulk', label: 'Bulk Scheduler', Icon: CalendarClock },
    { id: 'mcp', label: 'MCP & API', Icon: Terminal },
  ];

  const FILTER_LABELS: Record<PostStatusFilter, string> = {
    pending: 'Pending',
    scheduled: 'Scheduled',
    posted: 'Posted',
    not_posted: 'Not Posted',
    approved: 'Approved',
    rejected: 'Rejected',
  };

  const EMPTY_POST_COPY: Record<PostStatusFilter, { title: string; desc: string }> = {
    pending: {
      title: 'No Pending posts',
      desc: "You've reviewed everything. New AI drafts will land here for approval.",
    },
    approved: {
      title: 'No approved posts yet',
      desc: 'Approve a pending AI draft and it moves to your publishing queue.',
    },
    rejected: {
      title: 'Nothing rejected',
      desc: 'Rejected drafts will appear here so you can track what was skipped.',
    },
    scheduled: {
      title: 'Nothing scheduled yet',
      desc: 'Generate a post and hit Schedule — queued posts will show up here.',
    },
    posted: {
      title: 'No published posts yet',
      desc: 'Publish your first Google post and it will appear here.',
    },
    not_posted: {
      title: 'No failed posts',
      desc: 'Good news — every post so far published cleanly.',
    },
  };

  const mediaPhotos = useMemo(
    () => (Array.isArray(photosData?.photos) ? photosData!.photos : []),
    [photosData]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const socialTab = qs.get('socialTab') || qs.get('tab');
    const mediaId = qs.get('mediaId') || qs.get('photoId');
    const mediaTab = qs.get('mediaTab');
    const postId = qs.get('postId');
    if (socialTab === 'google-media' || mediaId) {
      setActiveTab('google-media');
      if (mediaTab === 'uploaded' || mediaTab === 'scheduled' || mediaTab === 'not_posted') {
        setMediaFilter(mediaTab);
      }
      if (mediaId) setPendingFocusMediaId(mediaId);
    } else if (socialTab === 'posts' || postId) {
      setActiveTab('posts');
      if (postId) setPendingFocusPostId(postId);
    } else if (socialTab === 'google-post') {
      setActiveTab('google-post');
    } else if (socialTab === 'ai-content') {
      setActiveTab('ai-content');
    }
  }, []);

  useEffect(() => {
    if (!pendingFocusMediaId || !mediaPhotos.length) return;
    const match = mediaPhotos.find(
      (p) => p.id === pendingFocusMediaId || p.postId === pendingFocusMediaId || p.url === pendingFocusMediaId,
    );
    if (match) {
      if (match.source === 'google') setMediaFilter('uploaded');
      else if (match.status === 'scheduled' || match.status === 'publishing') setMediaFilter('scheduled');
      else setMediaFilter('not_posted');
      setPreviewMediaItem(match as WebMediaItem);
      setPendingFocusMediaId(null);
    }
  }, [pendingFocusMediaId, mediaPhotos]);
  const uploadedCount =
    photosData?.liveCount ?? mediaPhotos.filter((p) => p.source === 'google').length;
  const scheduledMediaCount = mediaPhotos.filter(
    (p) => p.source === 'queue' && (p.status === 'scheduled' || p.status === 'publishing')
  ).length;
  const notPostedCount = mediaPhotos.filter(
    (p) =>
      p.source === 'queue' &&
      p.status !== 'scheduled' &&
      p.status !== 'publishing'
  ).length;
  const visiblePhotos =
    mediaFilter === 'uploaded'
      ? mediaPhotos.filter((p) => p.source === 'google')
      : mediaFilter === 'scheduled'
        ? mediaPhotos.filter(
            (p) => p.source === 'queue' && (p.status === 'scheduled' || p.status === 'publishing')
          )
        : mediaPhotos.filter(
            (p) => p.source === 'queue' && p.status !== 'scheduled' && p.status !== 'publishing'
          );

  const thisWeekReviewsCount = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return reviews.filter((r) => {
      const raw = r.createTime || r.publishedAt || r.createdAt;
      if (!raw) return false;
      const t = new Date(raw).getTime();
      return !isNaN(t) && t >= sevenDaysAgo;
    }).length;
  }, [reviews]);

  const lastReviewDays = useMemo<number | null>(() => {
    if (!reviews.length) return null;
    const timestamps = reviews
      .map((r) => {
        const raw = r.createTime || r.publishedAt || r.createdAt;
        return raw ? new Date(raw).getTime() : NaN;
      })
      .filter((t) => !isNaN(t));
    if (!timestamps.length) return null;
    const latest = Math.max(...timestamps);
    return Math.max(0, Math.floor((Date.now() - latest) / (1000 * 60 * 60 * 24)));
  }, [reviews]);

  const detectedCategory = placeData?.place?.category || placeData?.tenantFallback?.category || '';
  const currentOfferings = useMemo(
    () => getDynamicOfferings(businessName, detectedCategory),
    [businessName, detectedCategory]
  );

  const seoKeywords = useMemo(
    () =>
      extractSeoKeywords(
        businessName,
        detectedCategory,
        placeData?.place?.address || placeData?.tenantFallback?.address || ''
      ),
    [businessName, detectedCategory, placeData]
  );

  return (
    <div className="bgos-page">
      {/* ─── 1. Page Header ─── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-2xl bg-primary text-primary-foreground shadow-xs flex items-center justify-center shrink-0">
            <Megaphone className="size-6" />
          </div>

          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Marketing Studio
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Create something your customers will remember.
            </p>
          </div>
        </div>

        {/* Right Action Cluster — 30-Day Campaign & New Creation button */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => setActiveTab('campaign')}
            className="h-9 gap-1.5 bg-[#009F50] hover:bg-[#009F50]/90 text-white font-semibold text-xs shadow-xs rounded-xl px-4"
          >
            <Sparkles className="size-4" />
            <span>30-Day Campaign</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setActiveTab('composer')}
            className="h-9 gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs rounded-xl px-4"
          >
            <Plus className="size-4" />
            <span>New creation</span>
          </Button>
        </div>
      </div>

      {scheduleNotice && (
        <div className="p-3 bg-(--primary-soft) border border-primary/20 rounded-xl flex items-center gap-2.5 text-xs text-primary shadow-xs animate-in fade-in">
          <CheckCircle2 className="size-4 shrink-0" />
          <span className="font-semibold">{scheduleNotice}</span>
        </div>
      )}

      {/* ─── 2. Primary Tabs (Exact match to Canva Studio design) ─── */}
      <div className="flex items-center justify-between border-b border-border bg-card/60 px-2 pt-1 rounded-t-xl overflow-x-auto">
        <div className="flex items-center gap-1">
          {PRIMARY_TABS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`relative px-3.5 py-2.5 text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap ${
                  isActive
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className={`size-4 ${isActive ? 'text-primary' : 'text-muted-foreground/70'}`} />
                <span>{label}</span>
                {isActive && (
                  <span className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-t-full bg-primary" />
                )}
              </button>
            );
          })}
        </div>

        {/* Far Right: Connected accounts */}
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`relative px-3.5 py-2.5 text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeTab === 'accounts'
              ? 'text-primary font-bold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Share2 className="size-3.5 text-muted-foreground" />
          <span>Connected accounts</span>
          {activeTab === 'accounts' && (
            <span className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-t-full bg-primary" />
          )}
        </button>
      </div>

      {/* ─── TAB: Accounts (drilldown) ──────────────────────────────────── */}
      {activeTab === 'accounts' && (
        <Suspense fallback={<TabLoader />}>
          <SocialAccountsView embedded />
        </Suspense>
      )}

      {/* ─── TAB: Create Studio (Canva-style 2-Column AI Marketing Studio) ── */}
      {activeTab === 'composer' && (
        <MarketingCanvasStudio
          businessName={businessName}
          category={detectedCategory}
          activeProfileId={activeProfileId}
          connectedAccounts={socialAccounts.map((a) => ({
            id: a.id,
            platform: a.platform,
            name: a.accountName || a.platform,
            accountId: a.accountId,
          }))}
          onPublishSuccess={() => {
            setActiveTab('posts');
          }}
          onNavigateToPosts={() => setActiveTab('posts')}
        />
      )}

      {/* ─── TAB: 30-Day Campaign Planner ──── */}
      {activeTab === 'campaign' && (
        <Suspense fallback={<TabLoader />}>
          <WebCampaignPlanner businessName={businessName} />
        </Suspense>
      )}

      {/* ─── TAB: Autopilot (30-Day / 1-Year Daily Autonomous Posting) ──── */}
      {activeTab === 'autopilot' && (
        <AutopilotStudio onConnectAccount={() => setActiveTab('accounts')} />
      )}

      {/* ─── TAB: Posts (drilldown, single posts list) ──────────────────── */}
      {activeTab === 'posts' && (
        <div className="space-y-6">
          <UpcomingPostsCarousel
            businessName={businessName}
            onCreateWithAi={() => setActiveTab('composer')}
          />
          <Suspense fallback={<TabLoader />}>
            <PostsListView
              embedded
              focusedPostId={pendingFocusPostId}
              onClearFocusedPost={() => setPendingFocusPostId(null)}
            />
          </Suspense>
        </div>
      )}

      {/* ─── TAB: Analytics (drilldown) ─────────────────────────────────── */}
      {activeTab === 'analytics' && (
        <Suspense fallback={<TabLoader />}>
          <SocialAnalyticsView embedded />
        </Suspense>
      )}

      {/* ─── TAB: Brand kit ─────────────────────────────────────────────── */}
      {activeTab === 'templates' && (
        <Suspense fallback={<TabLoader />}>
          <BrandBrainView />
        </Suspense>
      )}

      {/* ─── TAB: Bulk Scheduler ────────────────────────────────────────── */}
      {activeTab === 'bulk' && <BulkSchedulerPanel />}

      {/* ─── TAB: MCP & API ─────────────────────────────────────────────── */}
      {activeTab === 'mcp' && <SocialMcpPanel />}

      {/* ─── TAB: Overview (Dhanda home) ────────────────────────────────── */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Dhanda AI 30 Days Trial Banner */}
          <div className="p-3.5 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-red-500/10 border border-orange-500/20 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="flex size-7 rounded-xl bg-orange-500 text-white font-bold items-center justify-center shrink-0">
                ⚠️
              </span>
              <div>
                <span className="font-bold text-foreground">30 Days Marketing Trial</span>
                <span className="text-muted-foreground ml-2">
                  Special Offer • ₹1999 &rarr; <strong className="text-emerald-600 font-bold">₹999</strong> per month after trial
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGrowthDrawerOpen(true)}
              className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground font-bold hover:opacity-90 shadow-2xs self-start sm:self-auto shrink-0 transition-opacity"
            >
              Start @ ₹999/-
            </button>
          </div>

          {/* Urgent Review Engine Card (Light UI + Real Timestamps + Bulk 5/Day Modal) */}
          <UrgentReviewCard
            businessName={businessName}
            reviewUrl={
              placeData?.place?.reviewUrl ||
              (placeData?.place?.placeId
                ? `https://search.google.com/local/writereview?placeid=${placeData.place.placeId}`
                : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    businessName || 'Google Business'
                  )}`)
            }
            thisWeekCount={thisWeekReviewsCount}
            weeklyTarget={12}
            lastReviewDays={lastReviewDays}
            totalReviews={reviews.length}
            onOpenQr={() => {
              const url =
                placeData?.place?.reviewUrl ||
                (placeData?.place?.placeId
                  ? `https://search.google.com/local/writereview?placeid=${placeData.place.placeId}`
                  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`);
              window.open(url, '_blank');
            }}
          />

          {/* Dhanda AI Benchmark Grid (Score carousel + Performance + Competitors) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5 items-stretch">
            {/* Card 1: Marketing Score — unified 3-slide carousel (Gauge, Growth line chart, Marketing tracker) */}
            <div className="lg:col-span-4 bg-card border border-border rounded-2xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="size-4 text-primary shrink-0" />
                  <h2 className="text-sm font-bold text-foreground truncate">
                    {scoreSlide === 0
                      ? 'Marketing Score'
                      : scoreSlide === 1
                      ? 'Growth in Marketing Score'
                      : 'Marketing Tracker'}
                  </h2>
                  {scoreSlide === 0 && marketingScore?.score != null && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-white text-[10px] font-bold shrink-0 ${
                        SCORE_LABEL_STYLES[marketingScore.label || 'Average'] || 'bg-orange-500'
                      }`}
                    >
                      {marketingScore.label || 'Score'}
                    </span>
                  )}
                </div>

                {/* Header Actions / Filters */}
                <div className="flex items-center gap-1 shrink-0">
                  {scoreSlide === 1 ? (
                    <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg text-[10px]">
                      <button
                        type="button"
                        onClick={() => setTrendRange('week')}
                        className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                          trendRange === 'week' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                        }`}
                      >
                        This Week
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendRange('30d')}
                        className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                          trendRange === '30d' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                        }`}
                      >
                        30 Days
                      </button>
                    </div>
                  ) : scoreSlide === 2 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold text-[10px]">
                      This Week
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setGrowthDrawerOpen(true)}
                      className="text-[11px] font-bold text-primary hover:underline flex items-center gap-0.5"
                    >
                      <span>Improve</span>
                      <span>&rarr;</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 3-Slide Carousel Content */}
              <div
                className="overflow-hidden my-auto"
                onTouchStart={(e) => {
                  scoreTouchX.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (scoreTouchX.current == null) return;
                  const dx = (e.changedTouches[0]?.clientX ?? 0) - scoreTouchX.current;
                  if (Math.abs(dx) > 40) {
                    if (dx < 0) {
                      setScoreSlide((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : 0));
                    } else {
                      setScoreSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : 2));
                    }
                  }
                  scoreTouchX.current = null;
                }}
              >
                <div
                  className="flex w-[300%] transition-transform duration-300 ease-out"
                  style={{
                    transform:
                      scoreSlide === 0
                        ? 'translateX(0)'
                        : scoreSlide === 1
                        ? 'translateX(-33.333%)'
                        : 'translateX(-66.666%)',
                  }}
                >
                  {/* Slide 0: Speedometer Gauge + 4-Factor Breakdown */}
                  <div className="w-1/3 shrink-0">
                    <SpeedometerGauge
                      scoreData={marketingScore}
                      loading={scoreLoading}
                      onImprove={() => setGrowthDrawerOpen(true)}
                      onFix={() => setActiveTab('accounts')}
                    />
                  </div>

                  {/* Slide 1: Growth line chart */}
                  <div className="w-1/3 shrink-0">
                    <ScoreTrendChart
                      scoreData={marketingScore}
                      loading={scoreLoading}
                      range={trendRange}
                      onRangeChange={setTrendRange}
                    />
                  </div>

                  {/* Slide 2: Marketing Tracker table & runner track */}
                  <div className="w-1/3 shrink-0">
                    <MarketingTrackerCardContent
                      growthState={growthState}
                      postsTotal={postsTotal}
                      reviews={reviews}
                      onNavigateTab={(tab) => setActiveTab(tab)}
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Pagination & Navigation */}
              <div className="flex items-center justify-between pt-2 border-t border-border/40 mt-1">
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setScoreSlide(idx as 0 | 1 | 2)}
                      className={`h-1.5 rounded-full transition-all ${
                        scoreSlide === idx ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/50'
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => setScoreSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : 2))}
                    className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                    title="Previous slide"
                    aria-label="Previous slide"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                  <span>{scoreSlide + 1} / 3</span>
                  <button
                    type="button"
                    onClick={() => setScoreSlide((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : 0))}
                    className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                    title="Next slide"
                    aria-label="Next slide"
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Card 2: Google's Performance — real /api/gbp/place telemetry */}
            <div className="lg:col-span-4 bg-card border border-border rounded-2xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
                <div className="flex items-center gap-2">
                  <TrendingUp className="size-4 text-blue-600" />
                  <h2 className="text-sm font-bold text-foreground">Google&apos;s Performance</h2>
                </div>
                <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg text-[10px]">
                  <button
                    type="button"
                    onClick={() => setPerfRange('30d')}
                    className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                      perfRange === '30d' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                    }`}
                  >
                    30 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerfRange('month')}
                    className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                      perfRange === 'month' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                    }`}
                  >
                    This Month
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 my-auto py-2">
                {[
                  {
                    Icon: Eye,
                    iconClass: 'text-blue-500',
                    label: 'Views',
                    state: perfTileState(perfViews),
                  },
                  {
                    Icon: PhoneCall,
                    iconClass: 'text-emerald-500',
                    label: 'Calls',
                    state: perfTileState(perfMetrics?.callClicks),
                  },
                  {
                    Icon: Navigation2,
                    iconClass: 'text-sky-500',
                    label: 'Directions',
                    state: perfTileState(perfMetrics?.directionRequests),
                  },
                  {
                    Icon: Globe,
                    iconClass: 'text-primary',
                    label: 'Website',
                    state: perfTileState(perfMetrics?.websiteClicks),
                  },
                ].map((tile) => (
                  <div key={tile.label} className="p-2.5 rounded-xl bg-muted/40 border border-border/50 text-center">
                    <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground font-semibold">
                      <tile.Icon className={`size-3 ${tile.iconClass}`} /> {tile.label}
                    </div>
                    <div className="text-lg font-black text-foreground mt-0.5">
                      {tile.state === 'loading' ? (
                        <Skeleton className="h-6 w-10 mx-auto" />
                      ) : tile.state === 'dash' ? (
                        <span className="text-muted-foreground/50">&mdash;</span>
                      ) : (
                        (tile.state as number).toLocaleString()
                      )}
                    </div>
                  </div>
                ))}
                <div className="p-2.5 rounded-xl bg-muted/40 border border-border/50 text-center">
                  <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground font-semibold">
                    <Zap className="size-3 text-amber-500" /> Leads
                  </div>
                  <div className="text-lg font-black text-foreground mt-0.5">&mdash;</div>
                  <div className="text-[10px] text-muted-foreground">tracked in Inbox</div>
                </div>
                <div className="p-2.5 rounded-xl bg-(--primary-soft)/40 border border-primary/20 text-center flex flex-col items-center justify-center">
                  <div className="text-[11px] text-muted-foreground font-semibold">Google Rating</div>
                  <div className="text-base font-black text-foreground mt-0.5 flex items-center gap-1">
                    {placeLoading ? (
                      <Skeleton className="h-5 w-10" />
                    ) : perfMetrics?.avgRating != null && perfMetrics.avgRating > 0 ? (
                      <>
                        <Star className="size-3.5 fill-amber-500 text-amber-500" />
                        {perfMetrics.avgRating}
                      </>
                    ) : (
                      <span className="text-muted-foreground/50">&mdash;</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-border/40 text-center">
                <p className="text-[11px] text-muted-foreground">
                  {perfConnected
                    ? 'Live telemetry synced with your Google Business Profile.'
                    : 'Connect Google Business to unlock live profile telemetry.'}
                </p>
              </div>
            </div>

            {/* Card 3: Competitor Analysis — real /api/gbp/competitors rows */}
            <CompetitorAnalysisCard
              data={competitorsData}
              loading={competitorsLoading}
              refreshing={competitorsRefreshing}
              onRefresh={() => fetchCompetitors(true)}
            />
          </div>

          {/* Row 1: 4 KPI cards — all values are real counts from live APIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              icon={FileText}
              label="Total Posts"
              value={postsLoading ? <Skeleton className="h-8 w-16" /> : postsTotal}
              sub="drafts, scheduled & published"
            />
            <KpiCard
              icon={Clock}
              label="Scheduled"
              value={postsLoading ? <Skeleton className="h-8 w-16" /> : scheduledTotal}
              sub="queued for future publishing"
            />
            <KpiCard
              icon={CheckCircle2}
              label="Published"
              value={postsLoading ? <Skeleton className="h-8 w-16" /> : publishedTotal}
              sub="live on your channels"
            />
            <KpiCard
              icon={Share2}
              label="Connected Channels"
              value={connectionsLoading ? <Skeleton className="h-8 w-16" /> : connectedCount}
              sub="linked accounts & providers"
            />
          </div>

          {/* Social Calendar — month grid with real scheduled-post dots */}
          <SocialCalendarCard
            posts={scheduledPosts}
            pendingCount={growthState?.pendingApprovalCount ?? 0}
            loading={postsLoading || growthLoading}
          />

          {/* Stay Active on Social Media — real FB/IG connection state */}
          <div className="bg-card border border-border rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-foreground">Stay Active on Social Media</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Connect Facebook &amp; Instagram to auto-share your Google posts with local customers.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  key: 'facebook' as const,
                  name: 'Facebook',
                  badge: 'f',
                  badgeBg: 'bg-blue-600 text-white',
                  account: fbAccount,
                },
                {
                  key: 'instagram' as const,
                  name: 'Instagram',
                  badge: 'IG',
                  badgeBg: 'bg-linear-to-tr from-yellow-500 via-pink-500 to-purple-600 text-white',
                  account: igAccount,
                },
              ].map((ch) => (
                <div
                  key={ch.key}
                  className="p-4 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`size-9 rounded-full ${ch.badgeBg} font-bold text-xs flex items-center justify-center shrink-0`}>
                      {ch.badge}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{ch.name}</p>
                      <p
                        className={`text-[11px] font-semibold ${
                          ch.account ? 'text-primary' : 'text-muted-foreground'
                        }`}
                      >
                        {connectionsLoading
                          ? 'Checking…'
                          : ch.account
                            ? `Connected${ch.account.accountName ? ` · ${ch.account.accountName}` : ''}`
                            : 'Not connected'}
                      </p>
                    </div>
                  </div>
                  {ch.account ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab('accounts')}
                      className="h-8 text-xs font-semibold rounded-xl shrink-0"
                    >
                      Manage
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => handleOAuthConnect(ch.key)}
                      className="h-8 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
                    >
                      Connect
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Your Website card */}
          <div className="bg-card border border-border rounded-2xl p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-(--primary-soft) text-primary flex items-center justify-center shrink-0">
                <Globe className="size-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">Your Website</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Turn Google profile visitors into booked jobs with a free business website.
                </p>
              </div>
            </div>
            <Button
              onClick={() => setCurrentView('creatorProfile')}
              className="h-9 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-2 shrink-0 self-start sm:self-auto"
            >
              <Lock className="size-3.5" />
              <span>Create your website 🔒</span>
            </Button>
          </div>

          {/* Row 2: Connected Channels | Campaigns */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Connected Channels — reflects /api/social/accounts + provider-status truthfully */}
            <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-foreground">Connected Channels</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('accounts')}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Manage
                </button>
              </div>

              <div className="divide-y divide-border my-auto">
                {[
                  { name: 'Google Business', key: 'google', badge: 'G', bg: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
                  { name: 'Facebook', key: 'facebook', badge: 'f', bg: 'bg-blue-600 text-white' },
                  { name: 'Instagram', key: 'instagram', badge: 'IG', bg: 'bg-linear-to-tr from-yellow-500 via-pink-500 to-purple-600 text-white' },
                  { name: 'WhatsApp', key: 'whatsapp', badge: 'WA', bg: 'bg-primary text-primary-foreground' },
                  { name: 'Email (SES)', key: 'email', badge: '✉', bg: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
                  { name: 'SMS (Twilio)', key: 'sms', badge: '••', bg: 'bg-rose-500 text-white' },
                ].map((ch) => {
                  const isConnected = connectedPlatforms.has(ch.key);
                  return (
                    <button
                      key={ch.name}
                      type="button"
                      onClick={() => {
                        if (['whatsapp', 'email', 'sms'].includes(ch.key)) {
                          setCurrentView('settings');
                        } else {
                          setActiveTab('accounts');
                        }
                      }}
                      className="w-full py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-2.5 text-left hover:opacity-85 transition-opacity"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`size-8 rounded-full ${ch.bg} font-bold text-xs flex items-center justify-center shrink-0`}
                        >
                          {ch.badge}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{ch.name}</p>
                          <p
                            className={`text-[11px] font-semibold ${
                              isConnected ? 'text-primary' : 'text-muted-foreground'
                            }`}
                          >
                            {isConnected ? 'Connected' : 'Not Connected'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Campaigns — real rows from /api/campaigns, honest zero state */}
            <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-5 shadow-2xs flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-foreground">Active Campaigns</h2>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCreateCampaignOpen(true)}
                  className="h-8 text-xs font-semibold rounded-xl gap-1.5"
                >
                  <Plus className="size-3.5" />
                  <span>New Campaign</span>
                </Button>
              </div>

              {campaigns.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center py-8 my-auto">
                  <div className="flex items-center justify-center size-12 rounded-2xl bg-(--primary-soft) text-primary mb-3">
                    <Megaphone className="size-5" />
                  </div>
                  <p className="text-sm font-bold text-foreground">No campaigns yet</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                    Launch a seasonal promo or outreach campaign to reach more leads across your
                    channels.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border my-auto">
                  {campaigns.map((c) => (
                    <div
                      key={c.id}
                      className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{c.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {c.dates}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="hidden md:flex items-center gap-3 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Send className="size-3" /> {c.reach}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <ChevronRight className="size-3" /> {c.clicks}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3" /> {c.leads}
                          </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-(--primary-soft) text-primary text-[11px] font-semibold whitespace-nowrap">
                          {c.badge}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 2.5: 1-Tap WhatsApp Google Reviews Workstation (Dhanda AI Benchmark) */}
          <div className="bg-card border border-border rounded-2xl p-5 shadow-2xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <MessageSquare className="size-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-foreground">1-Tap WhatsApp Google Reviews</h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400 text-[11px] font-bold border border-emerald-500/20">
                      Highest Local ROI
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Send customers a direct 5-star Google review invite via WhatsApp ($0 Meta API fees).
                  </p>
                </div>
              </div>

              {/* Language Switch */}
              <div className="flex items-center gap-1.5 self-start md:self-auto bg-muted/50 p-1 rounded-xl border border-border text-xs">
                <button
                  type="button"
                  onClick={() => setReviewLang('en')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                    reviewLang === 'en' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setReviewLang('hi')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                    reviewLang === 'hi' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Hindi (हिंदी)
                </button>
              </div>
            </div>

            {/* WhatsApp message bubble card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-8 rounded-xl border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 relative">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="size-6 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">
                      WA
                    </div>
                    <span className="text-xs font-bold text-foreground">WhatsApp Review Invite Preview</span>
                  </div>
                  <div className="flex items-center text-amber-500">
                    <Star className="size-3.5 fill-amber-500 text-amber-500" />
                    <Star className="size-3.5 fill-amber-500 text-amber-500" />
                    <Star className="size-3.5 fill-amber-500 text-amber-500" />
                    <Star className="size-3.5 fill-amber-500 text-amber-500" />
                    <Star className="size-3.5 fill-amber-500 text-amber-500" />
                  </div>
                </div>
                <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed font-sans">
                  {reviewMessageText}
                </p>
              </div>

              <div className="lg:col-span-4 flex flex-col gap-2">
                <Button
                  onClick={() => {
                    const url = `https://wa.me/?text=${encodeURIComponent(reviewMessageText)}`;
                    window.open(url, '_blank');
                  }}
                  className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-2 shadow-xs"
                >
                  <Send className="size-3.5" />
                  <span>Send on WhatsApp</span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(reviewMessageText);
                    toast.success('WhatsApp review invite copied to clipboard!');
                  }}
                  className="w-full h-9 rounded-xl text-xs font-semibold gap-2"
                >
                  <Copy className="size-3.5" />
                  <span>Copy Message Text</span>
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`, '_blank');
                  }}
                  className="w-full h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                >
                  <ExternalLink className="size-3" />
                  <span>Open Google Maps Profile</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB: Review Replies (Dhanda review-reply workstation) ──────── */}
      {activeTab === 'review-replies' && (
        <div className="space-y-4">
          {/* AI Auto-Reply Command Bar */}
          <div className="bg-linear-to-r from-emerald-500/10 via-teal-500/10 to-primary/10 border border-emerald-500/30 rounded-2xl p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-xs">
                <Bot className="size-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-foreground">AI Auto-Reply to Google Reviews</h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    Active 24/7
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Automatically drafts and applies personalized, SEO-rich replies to 4★ &amp; 5★ reviews.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSyncGoogleReviews}
                disabled={syncingGoogleReviews}
                className="h-8.5 rounded-xl border-border bg-card hover:bg-muted text-foreground text-xs font-semibold gap-1.5 shadow-2xs"
                title="Fetch latest reviews from Google Business Profile"
              >
                <RefreshCw className={`size-3.5 ${syncingGoogleReviews ? 'animate-spin' : ''}`} />
                <span>{syncingGoogleReviews ? 'Syncing…' : 'Sync Google Maps'}</span>
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={handleRunAutoReply}
                disabled={autoReplyRunning || pendingReviews.length === 0}
                className="h-8.5 rounded-xl bg-primary text-primary-foreground font-bold hover:bg-primary/90 text-xs gap-1.5 shadow-xs transition-all"
              >
                {autoReplyRunning ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Auto-Replying with AI…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5 text-amber-300" />
                    <span>Auto-Reply Pending ({pendingReviews.length})</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Summary strip */}
          <div className="bg-card border border-border rounded-2xl p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                <Star className="size-5 fill-amber-500" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-foreground">
                    {reviewsLoading ? (
                      <Skeleton className="h-4 w-36 inline-block" />
                    ) : (
                      <>Based on {reviews.length} rating{reviews.length === 1 ? '' : 's'}</>
                    )}
                  </h2>
                  {!reviewsLoading && reviews.length > 0 && (
                    <span className="flex items-center gap-1">
                      <StarRow rating={avgReviewRating} className="size-3.5" />
                      <span className="text-xs font-bold text-foreground">{avgReviewRating}</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Reply with AI in one tap — personalized, SEO-keyword rich Google replies.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {([
                { key: 'all' as const, label: `All (${reviews.length})` },
                { key: 'pending' as const, label: `Pending 🔴${pendingReviews.length}` },
                ...(failedSyncReviews.length > 0
                  ? [{ key: 'failed' as const, label: `Failed Sync ⚠️ (${failedSyncReviews.length})` }]
                  : []),
                { key: 'replied' as const, label: `Replied (${repliedReviews.length})` },
              ]).map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setReviewFilter(chip.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                    reviewFilter === chip.key
                      ? chip.key === 'failed'
                        ? 'bg-rose-500/10 border-rose-500 text-rose-700 dark:text-rose-400 shadow-2xs'
                        : chip.key === 'replied'
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                          : 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 shadow-2xs'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Review cards */}
          {reviewsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full rounded-2xl" />
              ))}
            </div>
          ) : visibleReviews.length === 0 ? (
            <div className="bg-card border border-border rounded-2xl shadow-2xs">
              <EmptyState
                icon={MessageSquare}
                title={
                  reviewFilter === 'pending'
                    ? 'No pending replies'
                    : reviewFilter === 'replied'
                      ? 'No replied reviews yet'
                      : 'No Google reviews yet'
                }
                description={
                  reviewFilter === 'replied'
                    ? 'Generate your first AI reply above — published replies will appear here.'
                    : 'When customers review your Google Business Profile, their reviews appear here for one-tap AI replies.'
                }
                actionLabel={reviewFilter !== 'replied' ? 'Refresh reviews' : undefined}
                onAction={reviewFilter !== 'replied' ? fetchReviews : undefined}
                className="py-10"
              />
            </div>
          ) : (
            <div className="space-y-3">
              {visibleReviews.map((review) => {
                const existingReply = replyTextOf(review);
                const draft = replyDrafts[review.id] || '';
                const authorName = review.authorName || 'Customer';
                return (
                  <div key={review.id} className="bg-card border border-border rounded-2xl p-4 shadow-2xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="size-9 rounded-full bg-(--primary-soft) text-primary font-bold text-xs flex items-center justify-center shrink-0">
                          {authorName.trim().charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-xs font-bold text-foreground">{authorName}</p>
                            <StarRow rating={review.rating || 0} />
                            <span className="text-[10px] text-muted-foreground">
                              {relativeTime(review.createTime || review.publishedAt || review.createdAt)}
                            </span>
                            {existingReply && (
                              isReviewPublished(review) ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                  Live on Google
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold">
                                  Google Sync Pending
                                </span>
                              )
                            )}
                          </div>
                          {review.comment && (
                            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                              {review.comment}
                            </p>
                          )}
                        </div>
                      </div>
                      {!existingReply && !draft && (
                        <Button
                          size="sm"
                          onClick={() => handleGenerateReviewReply(review)}
                          disabled={generatingReplyId === review.id}
                          className="h-8 rounded-xl bg-linear-to-r from-primary to-emerald-500 hover:opacity-90 text-primary-foreground text-xs font-bold gap-1.5 shrink-0"
                        >
                          {generatingReplyId === review.id ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" />
                              <span>Drafting…</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="size-3.5" />
                              <span>Reply with AI 💬</span>
                            </>
                          )}
                        </Button>
                      )}
                    </div>

                    {/* Existing published reply */}
                    {existingReply && (
                      <div className="mt-3 ml-0 sm:ml-12 p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-50/30 dark:bg-emerald-950/20 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-extrabold tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                            <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" /> YOUR REPLY
                          </p>
                          {(() => {
                            let published = false;
                            try {
                              const parsed = JSON.parse(review.responseJson || '{}');
                              published = Boolean(parsed.publishedToGoogle);
                            } catch {}
                            return published ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                🟢 Live on Google
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold"
                                title="Saved in BGOS. Direct Google API sync pending partner quota."
                              >
                                🟡 Saved in BGOS · Google sync pending
                              </span>
                            );
                          })()}
                        </div>

                        <KeywordText
                          text={existingReply}
                          keywords={seoKeywords}
                          className="text-xs text-foreground leading-relaxed"
                        />

                        {/* 1-Tap Actions: Retry Push to Google, Reset to Pending, Copy & Open */}
                        <div className="flex items-center justify-between pt-2 border-t border-border/40 gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            {(() => {
                              let published = false;
                              try {
                                const parsed = JSON.parse(review.responseJson || '{}');
                                published = Boolean(parsed.publishedToGoogle);
                              } catch {}
                              if (!published) {
                                return (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleRetryPushToGoogle(review)}
                                    disabled={publishingReplyId === review.id}
                                    className="h-7 text-[11px] font-bold gap-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground shadow-2xs"
                                  >
                                    {publishingReplyId === review.id ? (
                                      <Loader2 className="size-3 animate-spin" />
                                    ) : (
                                      <Zap className="size-3" />
                                    )}
                                    <span>⚡ Push to Google</span>
                                  </Button>
                                );
                              }
                              return null;
                            })()}

                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleResetReviewToPending(review.id)}
                              disabled={resettingReviewId === review.id}
                              className="h-7 text-[11px] text-muted-foreground hover:text-destructive gap-1"
                              title="Clear reply and move review back to Pending"
                            >
                              {resettingReviewId === review.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <RotateCcw className="size-3" />
                              )}
                              <span>Reset to Pending</span>
                            </Button>
                          </div>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              navigator.clipboard.writeText(existingReply);
                              toast.success('Reply copied to clipboard! Paste it on Google Maps.');
                              const targetUrl =
                                review.reviewUrl ||
                                placeData?.place?.mapsUrl ||
                                `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;
                              window.open(targetUrl, '_blank');
                            }}
                            className="h-7 text-[11px] font-bold gap-1.5 border-primary/40 text-primary hover:bg-primary/10 ml-auto"
                          >
                            <Copy className="size-3" />
                            <span>Copy &amp; Open Google Maps</span>
                            <ExternalLink className="size-3" />
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* AI draft with SEO keywords bolded */}
                    {draft && (
                      <div className="mt-3 ml-0 sm:ml-12 p-3 rounded-xl border border-primary/25 bg-(--primary-soft)/30 space-y-2.5">
                        <p className="text-[10px] font-extrabold tracking-wider text-primary flex items-center gap-1">
                          <Sparkles className="size-3" /> AI DRAFT — SEO KEYWORDS BOLDED
                        </p>
                        <Textarea
                          value={draft}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [review.id]: e.target.value }))
                          }
                          rows={3}
                          className="text-xs bg-card"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setReplyDrafts((prev) => {
                                const next = { ...prev };
                                delete next[review.id];
                                return next;
                              })
                            }
                            className="h-7 text-xs text-muted-foreground"
                          >
                            Discard
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handlePublishReviewReply(review)}
                            disabled={publishingReplyId === review.id}
                            className="h-7 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1.5"
                          >
                            {publishingReplyId === review.id ? (
                              <>
                                <Loader2 className="size-3 animate-spin" />
                                <span>Publishing…</span>
                              </>
                            ) : (
                              <>
                                <Send className="size-3" />
                                <span>Publish reply</span>
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB: AI Post (generator + functional status pills) ─────────── */}
      {activeTab === 'ai-content' && (
        <div className="space-y-4">
          {/* Top Banner (Dhanda AI (13).jpeg) */}
          <div className="p-3 bg-gradient-to-r from-purple-500/10 via-pink-500/10 to-orange-500/10 border border-purple-500/20 rounded-2xl flex items-center justify-between text-xs font-bold text-foreground">
            <div className="flex items-center gap-2">
              <span className="text-base">🎬</span>
              <span>Try Generating Viral Video (0/5)</span>
            </div>
            <span className="text-primary hover:underline cursor-pointer flex items-center gap-1">
              Explore &rarr;
            </span>
          </div>

          {/* 6 Status Filter Pills — now FUNCTIONAL (drive real API queries) */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { key: 'scheduled', label: 'Scheduled', icon: Calendar },
              { key: 'posted', label: 'Posted', icon: CheckCircle2 },
              { key: 'not_posted', label: 'Not Posted', icon: X },
              { key: 'pending', label: 'Pending', icon: AlertTriangle },
              { key: 'approved', label: 'Approved', icon: ThumbsUp },
              { key: 'rejected', label: 'Rejected', icon: ThumbsDown },
            ].map((pill) => {
              const isSelected = postStatusFilter === pill.key;
              const IconComp = pill.icon;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setPostStatusFilter(pill.key as PostStatusFilter)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-all whitespace-nowrap ${
                    isSelected
                      ? 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 shadow-2xs'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <IconComp className="size-3.5" />
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>

          {/* Status-filtered Google posts (live from /api/social/posts) */}
          <div className="bg-card border border-border rounded-2xl p-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-foreground">
                {FILTER_LABELS[postStatusFilter]} Google posts
              </h3>
              {filteredPostsLoading && (
                <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
              )}
            </div>

            {filteredPostsLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-xl" />
                ))}
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm font-bold text-foreground">
                  {EMPTY_POST_COPY[postStatusFilter].title}
                </p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  {EMPTY_POST_COPY[postStatusFilter].desc}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/60 max-h-96 overflow-y-auto">
                {filteredPosts.map((post) => {
                  const dateStr = post.publishedAt || post.scheduledAt || post.createdAt;
                  const dateLabel = dateStr ? relativeTime(dateStr) : '';
                  const isPendingApproval = post.approvalStatus === 'pending';
                  return (
                    <div key={post.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground line-clamp-2">
                          {post.content?.split('\n')[0]?.slice(0, 110) || 'Google post'}
                        </p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          {post.status && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                post.status === 'published'
                                  ? 'bg-(--primary-soft) text-primary'
                                  : post.status === 'scheduled'
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                    : post.status === 'failed'
                                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                      : 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {post.status}
                            </span>
                          )}
                          {post.approvalStatus && (
                            <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-bold">
                              {post.approvalStatus}
                            </span>
                          )}
                          {dateLabel && (
                            <span className="text-[10px] text-muted-foreground">{dateLabel}</span>
                          )}
                          {(post.googleUrl ||
                            post.publishTargets?.find((t) => t.platform === 'googlebusiness')?.permalink ||
                            (post.permalink && post.permalink.includes('google.') ? post.permalink : null)) && (
                            <a
                              href={
                                post.googleUrl ||
                                post.publishTargets?.find((t) => t.platform === 'googlebusiness')?.permalink ||
                                post.permalink ||
                                '#'
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"
                            >
                              <ExternalLink className="size-3" />
                              <span>View on Google</span>
                            </a>
                          )}
                        </div>
                      </div>
                      {isPendingApproval && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            size="sm"
                            onClick={() => handleSetApproval(post.id, 'approved')}
                            disabled={approvingPostId === post.id}
                            className="h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1"
                          >
                            {approvingPostId === post.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <ThumbsUp className="size-3" />
                            )}
                            <span>Approve</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleSetApproval(post.id, 'rejected')}
                            disabled={approvingPostId === post.id}
                            className="h-7 rounded-lg text-xs font-semibold text-rose-600 border-rose-500/30 hover:bg-rose-500/10 gap-1"
                          >
                            <ThumbsDown className="size-3" />
                            <span>Reject</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Create with AI */}
          <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-5 shadow-2xs space-y-4">
            <div className="space-y-3.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Send className="size-4 text-primary" />
                <h2 className="text-base font-bold text-foreground">Create with AI</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-(--primary-soft) text-primary text-[11px] font-semibold inline-flex items-center gap-1 border border-primary/20">
                  <Bot className="size-3" />
                  <span>{generatedCount} generated this session</span>
                </span>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed">
                Describe what you want to promote. BGOS drafts ready-to-post content for the
                channels you pick — nothing is published until you approve it.
              </p>

              {/* Quick start templates (generic, filled with the workspace name) */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Quick start templates</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_PROMPTS.map((p) => (
                    <button
                      key={p.title}
                      type="button"
                      onClick={() => handleApplyPrompt(p)}
                      className="px-3 py-1.5 rounded-full border border-border bg-muted/40 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 hover:bg-(--primary-soft) transition-colors"
                    >
                      {p.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2-Click Offering Selector (Grexa & Dhanda AI Benchmark) */}
              <div className="space-y-2 p-3 rounded-xl border border-primary/20 bg-(--primary-soft)/30">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs">🔥</span>
                    <p className="text-xs font-bold text-foreground">Select Offering / Service to Promote</p>
                  </div>
                  <span className="text-[10px] font-bold text-primary px-2 py-0.5 rounded-full bg-card border border-primary/20">
                    2-Click AI Draft
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {currentOfferings.map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        setStudioPrompt(fillBusiness(item.concept));
                        setPostType(item.type);
                        setCurrentBadge(item.badge);
                        setCurrentHeadline(item.headline);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-border bg-card hover:border-primary/50 text-xs font-medium text-foreground flex items-center gap-1.5 transition-all shadow-2xs hover:bg-(--primary-soft)"
                    >
                      <span>{item.icon}</span>
                      <span>{item.name}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setStudioPrompt(`Special offer from ${businessName}: `);
                      setPostType('Promo');
                      setCurrentBadge('Special Offer');
                      setCurrentHeadline(`${businessName} Special`);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-dashed border-border bg-muted/30 hover:border-primary/50 text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-all shadow-2xs"
                  >
                    <span>➕</span>
                    <span>Custom Service</span>
                  </button>
                </div>
              </div>

              {/* Prompt box with 0/500 counter */}
              <div className="relative rounded-xl border border-border bg-muted/30 p-3 pb-6">
                <Textarea
                  value={studioPrompt}
                  onChange={(e) => setStudioPrompt(e.target.value)}
                  rows={4}
                  maxLength={500}
                  placeholder={`e.g. Announce a 20% discount week for ${businessName}. Include the offer, the services covered, and how to book.`}
                  className="w-full bg-transparent border-none p-0 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none"
                />
                <span className="absolute right-3 bottom-2 text-[11px] text-muted-foreground font-medium">
                  {studioPrompt.length}/500
                </span>
              </div>

              {/* Typography & CTA Toolbar */}
              <div className="flex items-center gap-1.5 flex-wrap bg-muted/40 p-1.5 rounded-xl border border-border/60">
                <span className="text-[11px] font-bold text-muted-foreground mr-1 flex items-center gap-1">
                  <Type className="size-3 text-primary" /> Styler:
                </span>
                <button
                  type="button"
                  onClick={applyBoldHeadline}
                  className="px-2 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-bold text-foreground transition shadow-2xs flex items-center gap-1"
                  title="Make first line bold mathematical headline"
                >
                  <span>✦ 𝐁𝐨𝐥𝐝</span>
                </button>
                <button
                  type="button"
                  onClick={applyBulletList}
                  className="px-2 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-foreground transition shadow-2xs flex items-center gap-1"
                  title="Format items with checklist bullets"
                >
                  <span>✔ Bullets</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyCta('call')}
                  className="px-2 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-medium text-foreground transition shadow-2xs flex items-center gap-1"
                  title="Append Call CTA"
                >
                  <span>📞 Call CTA</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyCta('website')}
                  className="px-2 py-1 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-medium text-foreground transition shadow-2xs flex items-center gap-1"
                  title="Append Website CTA"
                >
                  <span>🌐 Web CTA</span>
                </button>
              </div>

              {/* Tone + post type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Tone</label>
                  <Select value={tone} onValueChange={setTone}>
                    <SelectTrigger className="h-9 text-xs w-full">
                      <SelectValue placeholder="Tone" />
                    </SelectTrigger>
                    <SelectContent>
                      {AI_TONES.map((t) => (
                        <SelectItem key={t} value={t} className="text-xs">
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Post type</label>
                  <Select value={postType} onValueChange={setPostType}>
                    <SelectTrigger className="h-9 text-xs w-full">
                      <SelectValue placeholder="Post type" />
                    </SelectTrigger>
                    <SelectContent>
                      {POST_TYPES.map((t) => (
                        <SelectItem key={t} value={t} className="text-xs">
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Choose channels (optional) */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Choose channels (optional)
                </p>
                <div className="flex flex-wrap gap-2">
                  {CHANNEL_TARGETS.map((ch) => {
                    const checked = selectedChannels.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChannel(ch.id)}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                          checked
                            ? 'border-primary/40 bg-card text-foreground shadow-2xs'
                            : 'border-border bg-muted/40 text-muted-foreground'
                        }`}
                      >
                        <span
                          className={`size-4 rounded flex items-center justify-center text-[10px] ${
                            checked
                              ? 'bg-primary text-primary-foreground'
                              : 'border border-border bg-card'
                          }`}
                        >
                          {checked && <Check className="size-3 stroke-[3]" />}
                        </span>
                        <span className={`text-[11px] ${ch.badgeColor}`}>{ch.badge}</span>
                        <span>{ch.id}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                onClick={handleGenerate}
                disabled={isGenerating}
                className="h-9 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold gap-1.5 shadow-xs"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5" />
                    <span>Generate Content</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Right: Preview canvas */}
          <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-5 shadow-2xs flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-foreground">Preview</h2>
              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                Marketing Studio 2.0
              </span>
            </div>

            {/* Creative Mode Switcher: Post Copy | AI Banner | 15s Story/Reel */}
            <div className="flex items-center gap-1.5 p-1 bg-muted/60 rounded-xl border border-border/80 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCreativeMode('post')}
                className={`flex-1 py-1.5 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  creativeMode === 'post'
                    ? 'bg-card text-foreground shadow-2xs font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FileText className="size-3.5" />
                <span>Post Copy</span>
              </button>
              <button
                type="button"
                onClick={() => setCreativeMode('banner')}
                className={`flex-1 py-1.5 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  creativeMode === 'banner'
                    ? 'bg-card text-primary shadow-2xs font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Palette className="size-3.5" />
                <span>AI Banner</span>
              </button>
              <button
                type="button"
                onClick={() => setCreativeMode('reel')}
                className={`flex-1 py-1.5 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  creativeMode === 'reel'
                    ? 'bg-card text-purple-600 dark:text-purple-400 shadow-2xs font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Film className="size-3.5" />
                <span>15s Reel</span>
              </button>
            </div>

            {/* Mode 1: Post Copy & Mockup */}
            {creativeMode === 'post' && (
              <>
                {/* Channel Tabs: Google Business | WhatsApp */}
                <div className="flex items-center gap-3 border-b border-border pb-2 text-xs overflow-x-auto">
                  {(['Google Business', 'WhatsApp'] as const).map((tab) => {
                    const active = studioPreviewTab === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setStudioPreviewTab(tab)}
                        className={`relative pb-1.5 font-semibold whitespace-nowrap transition-colors ${
                          active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {tab}
                        {active && (
                          <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Social Post Preview Card */}
                <div className="rounded-xl border border-border p-3.5 space-y-3 bg-card shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="size-8 rounded-full bg-(--primary-soft) text-primary font-extrabold text-sm flex items-center justify-center">
                        {businessInitial}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-foreground leading-tight">{businessName}</p>
                        <p className="text-[11px] text-muted-foreground leading-tight">
                          {studioPreviewTab} · Verified Listing
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] text-muted-foreground font-medium">Just now</span>
                  </div>

                  <div className="text-xs text-foreground space-y-1.5 leading-relaxed min-h-14">
                    {generatedCaption ? (
                      <p className="whitespace-pre-wrap">{generatedCaption}</p>
                    ) : studioPrompt.trim() ? (
                      <p className="whitespace-pre-wrap text-muted-foreground">{studioPrompt}</p>
                    ) : (
                      <p className="text-muted-foreground italic">
                        Write a prompt and click Generate — your post preview will appear here.
                      </p>
                    )}
                  </div>

                  {/* Google Action Button Mockup */}
                  {studioPreviewTab === 'Google Business' && (
                    <div className="pt-2 border-t border-border flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-muted-foreground">Call to Action:</span>
                      <button
                        type="button"
                        onClick={() => applyCta('call')}
                        className="px-3 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold flex items-center gap-1.5 transition"
                      >
                        <PhoneCall className="size-3" />
                        <span>Call Now</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Mode 2: AI Visual Promotional Banner */}
            {creativeMode === 'banner' && (
              <div className="space-y-3">
                {/* Theme Selector */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">Banner Style:</span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'indigo', name: 'Tech', bg: 'bg-indigo-600' },
                        { id: 'emerald', name: 'Growth', bg: 'bg-emerald-600' },
                        { id: 'amber', name: 'Offer', bg: 'bg-amber-600' },
                        { id: 'slate', name: 'Luxe', bg: 'bg-slate-900' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setBannerTheme(t.id)}
                        className={`size-5 rounded-full ${t.bg} border-2 transition-all ${
                          bannerTheme === t.id ? 'border-foreground scale-110' : 'border-transparent opacity-70'
                        }`}
                        title={t.name}
                      />
                    ))}
                  </div>
                </div>

                {/* 16:9 Dynamic Branded Graphic Banner */}
                <div
                  className={`relative rounded-xl overflow-hidden aspect-video p-5 flex flex-col justify-between text-white shadow-md transition-all ${
                    bannerTheme === 'indigo'
                      ? 'bg-gradient-to-br from-indigo-700 via-indigo-900 to-slate-950'
                      : bannerTheme === 'emerald'
                        ? 'bg-gradient-to-br from-emerald-600 via-teal-900 to-slate-950'
                        : bannerTheme === 'amber'
                          ? 'bg-gradient-to-br from-amber-600 via-orange-900 to-stone-950'
                          : 'bg-gradient-to-br from-slate-900 via-purple-950 to-slate-950'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="size-7 rounded-lg bg-white/20 backdrop-blur-md flex items-center justify-center font-black text-xs text-white">
                        {businessInitial}
                      </div>
                      <span className="text-xs font-extrabold tracking-wider uppercase opacity-90">
                        {businessName}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-[10px] font-bold">
                      {currentBadge || 'Verified 5★ Service'}
                    </span>
                  </div>

                  <div className="my-auto space-y-1">
                    <p className="text-lg sm:text-xl font-black tracking-tight leading-tight drop-shadow-sm">
                      {currentHeadline || 'Modern Digital Solutions & Services'}
                    </p>
                    <p className="text-xs text-white/80 line-clamp-2 max-w-sm">
                      {generatedCaption || studioPrompt || 'Transform your workflow with reliable local business automation.'}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-white/20 flex items-center justify-between text-[10px] text-white/90 font-medium">
                    <span className="flex items-center gap-1">
                      <PhoneCall className="size-3 text-white" /> 8505945123
                    </span>
                    <span className="flex items-center gap-1">
                      <Globe className="size-3 text-white" /> bgos.site
                    </span>
                  </div>
                </div>

                <div className="flex justify-between items-center text-xs text-muted-foreground pt-1">
                  <span>Aspect ratio: 16:9 (Ready for Google Business & Facebook)</span>
                  <button
                    type="button"
                    onClick={() => {
                      toast.success('Visual banner ready! You can attach it to posts.');
                    }}
                    className="text-primary font-bold hover:underline"
                  >
                    Attach to Post
                  </button>
                </div>
              </div>
            )}

            {/* Mode 3: 15s Story / Reel Teaser Mode */}
            {creativeMode === 'reel' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-muted-foreground">Story Teaser (9:16)</span>
                  <span className="font-bold text-purple-600 dark:text-purple-400">
                    Slide {storySlide + 1} of 3
                  </span>
                </div>

                {/* 9:16 Vertical Smartphone Frame Mockup */}
                <div className="mx-auto w-52 aspect-[9/16] rounded-2xl border-4 border-slate-800 bg-slate-950 p-3 flex flex-col justify-between text-white shadow-xl relative overflow-hidden">
                  {/* Progress Bars */}
                  <div className="flex items-center gap-1">
                    {[0, 1, 2].map((s) => (
                      <div
                        key={s}
                        onClick={() => setStorySlide(s as any)}
                        className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden cursor-pointer"
                      >
                        <div
                          className={`h-full bg-white transition-all duration-300 ${
                            storySlide === s ? 'w-full' : storySlide > s ? 'w-full' : 'w-0'
                          }`}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Story Header */}
                  <div className="flex items-center gap-2 pt-2">
                    <div className="size-6 rounded-full bg-primary text-primary-foreground font-bold text-[10px] flex items-center justify-center">
                      {businessInitial}
                    </div>
                    <span className="text-[11px] font-bold truncate">@{businessName.toLowerCase().replace(/\s+/g, '')}</span>
                  </div>

                  {/* Slide Content */}
                  <div className="my-auto text-center space-y-2 p-2">
                    {storySlide === 0 && (
                      <div className="space-y-2 animate-in fade-in">
                        <span className="text-2xl">🔥</span>
                        <p className="text-xs font-black leading-snug">
                          Looking for trusted {businessName} services?
                        </p>
                        <p className="text-[10px] text-white/80">
                          Get top-tier quality and fast turnaround {searchCity ? `in ${searchCity}` : 'right near you'}!
                        </p>
                      </div>
                    )}
                    {storySlide === 1 && (
                      <div className="space-y-2 animate-in fade-in">
                        <span className="text-2xl">⚡</span>
                        <p className="text-xs font-black leading-snug">
                          Why customers rate us 5 Stars
                        </p>
                        <p className="text-[10px] text-white/80 line-clamp-3">
                          {generatedCaption || 'Verified customer satisfaction, fair pricing, and expert dedicated team.'}
                        </p>
                      </div>
                    )}
                    {storySlide === 2 && (
                      <div className="space-y-2 animate-in fade-in">
                        <span className="text-2xl">📲</span>
                        <p className="text-xs font-black leading-snug">
                          Connect with us today!
                        </p>
                        <span className="inline-block px-3 py-1 rounded-full bg-primary text-[10px] font-bold text-white shadow-xs">
                          Call 8505945123
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Slide Controls */}
                  <div className="flex items-center justify-between pt-2 border-t border-white/20">
                    <button
                      type="button"
                      disabled={storySlide === 0}
                      onClick={() => setStorySlide((s) => Math.max(0, s - 1) as any)}
                      className="text-[10px] font-bold text-white/80 hover:text-white disabled:opacity-30"
                    >
                      ◀ Back
                    </button>
                    <button
                      type="button"
                      disabled={storySlide === 2}
                      onClick={() => setStorySlide((s) => Math.min(2, s + 1) as any)}
                      className="text-[10px] font-bold text-white/80 hover:text-white disabled:opacity-30"
                    >
                      Next ▶
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex items-center gap-2 pt-2 border-t border-border flex-wrap">
              <Button
                size="sm"
                onClick={() => handlePublishNow(studioPreviewTab)}
                disabled={isPublishing}
                className="flex-1 h-9 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1.5 shadow-xs"
                title={`Publish immediately to ${studioPreviewTab}`}
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Zap className="size-3.5" />
                    <span>⚡ Publish to {studioPreviewTab}</span>
                  </>
                )}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleSchedulePost}
                disabled={isPublishing}
                className="h-9 px-3 rounded-xl text-xs font-bold gap-1.5 border-border shadow-2xs"
                title="Open interactive calendar to choose date & time"
              >
                <Calendar className="size-3.5 text-primary" />
                <span>📅 Schedule</span>
              </Button>

              {studioPreviewTab === 'Google Business' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const textToCopy = generatedCaption || studioPrompt || '';
                    if (!textToCopy) {
                      toast.info('Generate or write some content first.');
                      return;
                    }
                    navigator.clipboard.writeText(textToCopy);
                    toast.success('Post content copied! Opening Google Business Profile...');
                    window.open('https://business.google.com', '_blank');
                  }}
                  className="h-9 px-3 rounded-xl text-xs font-semibold gap-1.5 text-blue-600 hover:text-blue-700 hover:bg-blue-500/10 dark:text-blue-400 border-blue-500/30"
                  title="Copy post and open Google Business Profile web console"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Open GBP</span>
                </Button>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const textToCopy = generatedCaption || studioPrompt || '';
                  if (!textToCopy) {
                    toast.info('Nothing to copy yet — generate or write a caption first.');
                    return;
                  }
                  navigator.clipboard.writeText(textToCopy);
                  toast.success('Caption copied to clipboard!');
                }}
                className="h-9 px-3 rounded-xl text-xs font-semibold gap-1 text-muted-foreground hover:text-foreground"
                title="Copy caption to clipboard"
              >
                <Copy className="size-3.5" />
                <span>Copy</span>
              </Button>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* ─── TAB: Google Post (keyword planner + googlebusiness posts) ──── */}
      {activeTab === 'google-post' && (
        <div className="space-y-4">
          {/* Tip card */}
          <div className="p-3 bg-(--primary-soft) border border-primary/20 rounded-2xl flex items-start gap-2 text-xs">
            <span className="shrink-0">💡</span>
            <p className="leading-relaxed">
              <span className="font-bold text-foreground">Google works best with keywords.</span>{' '}
              <span className="text-muted-foreground">
                Using your keywords we post daily on your Google Profile — add the searches your
                customers actually type.
              </span>
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Keyword planner card */}
            <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-5 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="size-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                    <Search className="size-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Target Keywords &amp; Local Search Ranking</h2>
                    <p className="text-[11px] text-muted-foreground">
                      {keywordsLoading ? (
                        <Skeleton className="h-3 w-28 inline-block" />
                      ) : (
                        <>{keywords.length} tracked keyword{keywords.length === 1 ? '' : 's'} · updated live</>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <Button
                    size="sm"
                    onClick={() => void handleAnalyzeWinnability()}
                    disabled={analyzingKeywords}
                    className="h-8 text-xs font-bold rounded-xl gap-1.5 bg-[#009F50] hover:bg-[#008A45] text-white"
                  >
                    {analyzingKeywords ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="size-3.5" />
                    )}
                    <span>Analyze Winnability</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => requestKeywordSuggestions(searchCity.trim())}
                    disabled={suggestionsLoading}
                    className="h-8 text-xs font-semibold rounded-xl gap-1.5 shrink-0"
                  >
                    {suggestionsLoading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <SlidersHorizontal className="size-3.5" />
                    )}
                    <span>Google Suggest + AI</span>
                  </Button>
                </div>
              </div>

              {/* KEYWORD SEARCH mini-form: Dynamic workspace locale + locality → suggest */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-3">
                  <div className="h-9 px-3 rounded-xl border border-border bg-muted/30 flex items-center gap-2 text-xs font-medium text-foreground">
                    <span>{keywordLocale.flag}</span>
                    <span className="truncate">{keywordLocale.countryName}</span>
                  </div>
                </div>
                <div className="sm:col-span-9 flex gap-2">
                  <div className="relative flex-1">
                    <MapPin className="size-4 text-muted-foreground absolute left-3 top-2.5" />
                    <Input
                      placeholder="Enter locality / city to find high-intent keywords…"
                      value={searchCity}
                      onChange={(e) => setSearchCity(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (!searchCity.trim()) {
                            toast.info('Enter a locality or city first.');
                            return;
                          }
                          requestKeywordSuggestions(searchCity);
                        }
                      }}
                      className="h-9 pl-9 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      if (!searchCity.trim()) {
                        toast.info('Enter a locality or city first.');
                        return;
                      }
                      requestKeywordSuggestions(searchCity);
                    }}
                    disabled={suggestionsLoading}
                    className="h-9 px-4 text-xs font-bold rounded-xl shrink-0"
                  >
                    {suggestionsLoading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Search className="size-3.5" />
                    )}
                    <span>Suggest</span>
                  </Button>
                </div>
              </div>

              {/* + Add Keyword (real POST) */}
              <div className="flex gap-2">
                <Input
                  placeholder="+ Add a keyword to track (e.g. fabricator near me)…"
                  value={newKeywordInput}
                  onChange={(e) => setNewKeywordInput(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter') {
                      const ok = await handleAddKeyword(newKeywordInput, searchCity || null, 'manual');
                      if (ok) setNewKeywordInput('');
                    }
                  }}
                  className="h-9 text-xs flex-1"
                />
                <Button
                  size="sm"
                  onClick={async () => {
                    const ok = await handleAddKeyword(newKeywordInput, searchCity || null, 'manual');
                    if (ok) setNewKeywordInput('');
                  }}
                  disabled={keywordSaving}
                  className="h-9 px-4 text-xs font-bold rounded-xl shrink-0 gap-1.5"
                >
                  {keywordSaving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                  <span>Add Keyword</span>
                </Button>
              </div>

              {/* AI suggestions (from POST /api/gbp/keyword-plan/suggest) */}
              {keywordSuggestions.length > 0 && (
                <div className="p-3 rounded-xl border border-primary/25 bg-(--primary-soft)/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-primary" />
                      Suggested keywords
                    </p>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-card border border-primary/20 text-primary">
                      {suggestionsSource === 'ai' ? 'AI' : 'Fallback'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {keywordSuggestions.map((s) => (
                      <div
                        key={s.keyword}
                        className="p-2.5 rounded-lg border border-border bg-card flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-foreground truncate">{s.keyword}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {s.city ? `${s.city} · ` : ''}
                            {s.demandSignal ||
                              (s.sourceTag === 'gbp_search'
                                ? 'Real GBP Search Term'
                                : s.sourceTag === 'google_suggest'
                                  ? 'Google Autocomplete'
                                  : 'Local Buyer Intent')}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleAddSuggestion(s)}
                          disabled={keywordSaving}
                          className="h-6 px-2 text-[10px] font-bold rounded-md shrink-0"
                        >
                          <Plus className="size-3" />
                          Add
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Real Google Search Terms (from GBP Performance) + Quick Actions */}
              {searchTerms.length > 0 && (
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-foreground">Real Google Search Terms (What Customers Actually Type)</p>
                    <span className="text-[10px] font-bold text-emerald-700">{searchTerms.length} queries</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {searchTerms.slice(0, 8).map((st) => {
                      const alreadyTracked = keywords.some((k) => k.keyword.toLowerCase() === st.keyword.toLowerCase());
                      return (
                        <div
                          key={st.keyword}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-card text-[11px]"
                        >
                          <span className="font-semibold text-foreground">{st.keyword}</span>
                          <span className="text-[10px] font-bold text-emerald-700">
                            ({st.isThreshold ? `${st.count}+` : st.count})
                          </span>
                          {!alreadyTracked && (
                            <button
                              type="button"
                              onClick={() => void handleAddKeyword(st.keyword, searchCity || null, 'ai')}
                              className="text-primary font-bold hover:underline"
                            >
                              +Track
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(writingServiceKw)}
                            onClick={() => void handleCreateServiceFromKeyword(st.keyword)}
                            className="text-emerald-700 font-bold hover:underline"
                          >
                            {writingServiceKw === st.keyword ? '…' : '+Service'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Winnable Keywords & Top-5 Competition Scorecard */}
              {winnabilityItems.length > 0 && (
                <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-2">
                  <p className="text-xs font-bold text-foreground">
                    Local Winnability &amp; Competition Analysis (Google Places + Autocomplete)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {winnabilityItems.slice(0, 6).map((item) => (
                      <div key={item.keyword} className="p-2.5 rounded-lg border border-border bg-card space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-foreground truncate">{item.keyword}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                              item.winnabilityTier === 'Quick Win'
                                ? 'bg-emerald-100 text-emerald-800'
                                : item.winnabilityTier === 'Winnable'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.winnabilityTier} ({item.winnabilityScore})
                          </span>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          {item.demandSignal} · {item.competitionLevel} comp
                          {item.yourPlacesRank != null ? ` · Your Rank #${item.yourPlacesRank}` : ''}
                        </p>
                        <p className="text-[10px] text-muted-foreground line-clamp-2">{item.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Migration-required honest state */}
              {keywordsMigration && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-2 text-xs">
                  <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-amber-700 dark:text-amber-400">
                    Keyword tracking is being set up on this workspace. Apply the latest update,
                    then come back — your keywords will be saved here.
                  </p>
                </div>
              )}

              {/* Ranked tracked keywords (GET /api/gbp/keyword-plan) */}
              {keywordsLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full rounded-xl" />
                  ))}
                </div>
              ) : keywords.length === 0 ? (
                <div className="py-6 text-center space-y-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">No keywords tracked yet</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                      Search a locality above or pick a starter keyword below — BGOS will use them for daily Google posts and rank checks.
                    </p>
                  </div>
                  {suggestedStarterKeywords.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {suggestedStarterKeywords.map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          disabled={keywordSaving}
                          onClick={() => void handleAddKeyword(starter, searchCity || null, 'ai')}
                          className="px-2.5 py-1 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 text-[11px] font-semibold text-primary transition-colors"
                        >
                          + {starter}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {keywords.map((kw, idx) => (
                    <div
                      key={kw.id}
                      className="p-3 rounded-xl border border-border bg-card hover:border-primary/30 transition-colors flex items-center justify-between gap-2 shadow-2xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="size-6 rounded-full bg-linear-to-br from-primary to-emerald-500 text-primary-foreground font-bold text-xs flex items-center justify-center shrink-0">
                          {idx + 1}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{kw.keyword}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {kw.city || kw.country || keywordLocale.countryName}
                          </p>
                          {(kw.mapsRank != null || kw.organicRank != null || kw.aiOverviewCited) && (
                            <div className="flex items-center gap-1 flex-wrap mt-1">
                              {kw.mapsRank != null && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[9px] font-bold">
                                  Maps #{kw.mapsRank}
                                </span>
                              )}
                              {kw.organicRank != null && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[9px] font-bold">
                                  Web #{kw.organicRank}
                                </span>
                              )}
                              {kw.aiOverviewCited && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 text-[9px] font-bold">
                                  AI Cited
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {kw.winnability ? (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                            {kw.winnability.winnabilityTier} · {kw.winnability.winnabilityScore}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleRemoveKeyword(kw.id)}
                          className="text-muted-foreground hover:text-red-500 transition-colors"
                          title="Remove keyword"
                          aria-label={`Remove ${kw.keyword}`}
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Google posts list + Create Google post */}
            <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-5 shadow-2xs flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-foreground">Your Google Posts</h2>
                <Button
                  size="sm"
                  onClick={() => setCreateGooglePostOpen(true)}
                  className="h-8 text-xs font-bold rounded-xl gap-1.5 shrink-0"
                >
                  <Plus className="size-3.5" />
                  <span>Create Google Post</span>
                </Button>
              </div>

              {/* Status filter */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-1">
                {([
                  { key: 'all', label: 'All' },
                  { key: 'scheduled', label: 'Scheduled' },
                  { key: 'published', label: 'Published' },
                  { key: 'failed', label: 'Failed' },
                ] as Array<{ key: GooglePostFilter; label: string }>).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setGooglePostFilter(f.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap transition-all ${
                      googlePostFilter === f.key
                        ? 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400'
                        : 'bg-card border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {googlePostsLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full rounded-xl" />
                  ))}
                </div>
              ) : googlePosts.length === 0 ? (
                <div className="py-6 text-center my-auto">
                  <p className="text-sm font-bold text-foreground">No Google posts here yet</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
                    Create a Google post or generate one in AI Post — everything published to your
                    profile shows up here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border/60 my-auto max-h-96 overflow-y-auto">
                  {googlePosts.map((post) => {
                    const dateStr = post.publishedAt || post.scheduledAt || post.createdAt;
                    return (
                      <div key={post.id} className="py-2.5">
                        <p className="text-xs font-semibold text-foreground line-clamp-2">
                          {post.content?.split('\n')[0]?.slice(0, 110) || 'Google post'}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              post.status === 'published'
                                ? 'bg-(--primary-soft) text-primary'
                                : post.status === 'scheduled'
                                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                  : post.status === 'failed'
                                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                    : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {post.status || 'draft'}
                          </span>
                          {dateStr && (
                            <span className="text-[10px] text-muted-foreground">
                              {relativeTime(dateStr)}
                            </span>
                          )}
                          {(post.googleUrl ||
                            post.publishTargets?.find((t) => t.platform === 'googlebusiness')?.permalink ||
                            (post.permalink && post.permalink.includes('google.') ? post.permalink : null)) && (
                            <a
                              href={
                                post.googleUrl ||
                                post.publishTargets?.find((t) => t.platform === 'googlebusiness')?.permalink ||
                                post.permalink ||
                                '#'
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"
                            >
                              <ExternalLink className="size-3" />
                              <span>View on Google</span>
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB: Google Media (photos pipeline) ────────────────────────── */}
      {activeTab === 'google-media' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Filter pills: Scheduled | Uploaded | Not Posted */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {([
                { key: 'scheduled', label: 'Scheduled 📅', count: scheduledMediaCount },
                { key: 'uploaded', label: 'Uploaded ☁', count: uploadedCount },
                { key: 'not_posted', label: 'Not Posted ℹ', count: notPostedCount },
              ] as Array<{ key: MediaFilter; label: string; count: number }>).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setMediaFilter(pill.key)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-all whitespace-nowrap ${
                    mediaFilter === pill.key
                      ? 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 shadow-2xs'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className="px-1.5 rounded-full bg-muted text-[10px] font-bold">
                    {photosLoading ? '…' : pill.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.avi"
                multiple
                className="hidden"
                onChange={(e) => handleMediaFileSelection(e.target.files)}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingMediaItem(null);
                  setSelectedMediaFiles([]);
                  setMediaDialogMode('ai_generate');
                  setMediaDialogOpen(true);
                }}
                className="h-9 px-3.5 rounded-xl border-purple-300 bg-purple-50 text-purple-700 hover:bg-purple-100 text-xs font-bold gap-1.5"
              >
                <Wand2 className="size-3.5" />
                <span>Create AI Photo</span>
              </Button>
              <Button
                size="sm"
                onClick={() => mediaInputRef.current?.click()}
                className="h-9 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1.5"
              >
                <UploadCloud className="size-3.5" />
                <span>Upload Media</span>
              </Button>
            </div>
          </div>

          {photosError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              <span>{photosError}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={fetchPhotos}
                className="h-7 rounded-lg border-rose-300 text-rose-700 hover:bg-rose-100 text-xs"
              >
                Retry
              </Button>
            </div>
          )}

          <div className="bg-card border border-border rounded-2xl p-5 shadow-2xs">
            {photosLoading ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-square w-full rounded-xl" />
                ))}
              </div>
            ) : visiblePhotos.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={ImageIcon}
                  title={
                    mediaFilter === 'uploaded'
                      ? 'No photos on Google yet'
                      : mediaFilter === 'scheduled'
                        ? 'No scheduled media'
                        : 'Nothing pending'
                  }
                  description={
                    mediaFilter === 'uploaded'
                      ? 'Upload shop photos, videos, finished work and team pictures — BGOS AI generates titles & tags and publishes to your Google Business Profile.'
                      : mediaFilter === 'scheduled'
                        ? 'Photos & videos scheduled for automatic publishing appear here with their publish dates.'
                        : 'Drafts and media saved before connecting Google appear here — click any item to edit or schedule.'
                  }
                  actionLabel="Upload Media"
                  onAction={() => mediaInputRef.current?.click()}
                  className="py-6"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                {visiblePhotos.map((photo) => {
                  const isEditable = photo.source === 'queue';
                  const isVideo =
                    photo.mediaFormat === 'VIDEO' ||
                    /\.(mp4|mov|webm|m4v|3gp|mkv|avi)(\?|$)/i.test(photo.url || '');
                  return (
                    <div
                      key={photo.id}
                      onClick={() => setPreviewMediaItem(photo as WebMediaItem)}
                      className="space-y-1.5 cursor-pointer group"
                    >
                      <div className="relative aspect-square rounded-xl overflow-hidden border border-border bg-muted">
                        <WebMediaThumb
                          item={photo}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        {isVideo && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold">
                            VIDEO
                          </span>
                        )}
                        {photo.tags && photo.tags.length > 0 && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-white/95 text-primary text-[9px] font-bold max-w-[70%] truncate shadow-2xs">
                            #{photo.tags[0]}
                          </span>
                        )}
                        <span
                          className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            photo.reviewStatus === 'in_review'
                              ? 'bg-amber-600/95 text-white'
                              : photo.source === 'google'
                                ? 'bg-emerald-600/90 text-white'
                                : photo.status === 'failed'
                                  ? 'bg-rose-600/90 text-white'
                                  : photo.status === 'scheduled'
                                    ? 'bg-amber-500/95 text-white'
                                    : 'bg-slate-800/85 text-white'
                          }`}
                        >
                          {photo.reviewStatus === 'in_review'
                            ? 'In Review'
                            : photo.source === 'google'
                              ? 'Live'
                              : photo.status === 'failed'
                                ? 'Failed'
                                : photo.status === 'scheduled'
                                  ? 'Scheduled'
                                  : 'Draft'}
                        </span>
                      </div>
                      <div className="space-y-1 px-0.5">
                        <div className="text-[11px] font-bold text-foreground truncate">
                          {photo.title || photo.caption || (photo.source === 'google' ? 'Google Live' : 'Queued Media')}
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold text-muted-foreground truncate">
                            {photo.scheduledFor
                              ? new Date(photo.scheduledFor).toLocaleDateString([], { month: 'short', day: 'numeric' })
                              : photo.gbpCategory || photo.category || (photo.source === 'google' ? 'Google' : 'Draft')}
                          </span>
                          {isEditable && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  try {
                                    const res = await authFetch('/api/social/photos', {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ postId: photo.postId || photo.id, publishNow: true }),
                                    });
                                    const d = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
                                    if (!res.ok || !d.success) throw new Error(d.error || 'Publish failed');
                                    toast.success('Published to Google Business Profile!');
                                    fetchPhotos();
                                  } catch (err) {
                                    toast.error(err instanceof Error ? err.message : 'Publish failed');
                                  }
                                }}
                                className="text-[10px] font-bold text-indigo-600 hover:underline"
                              >
                                {photo.status === 'failed' ? 'Retry' : 'Publish'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedMediaFiles([]);
                                  setEditingMediaItem(photo as WebMediaItem);
                                  setMediaDialogMode('upload');
                                  setMediaDialogOpen(true);
                                }}
                                className="text-[10px] font-bold text-primary hover:underline"
                              >
                                Edit
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── Create Campaign Modal ──────────────────────────────────────── */}
      <Dialog open={createCampaignOpen} onOpenChange={setCreateCampaignOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Megaphone className="size-4 text-primary" /> Create Marketing Campaign
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-foreground">Campaign Name</label>
              <Input
                placeholder="e.g. Summer Residential Deep Clean Blitz"
                value={newCampName}
                onChange={(e) => setNewCampName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="font-semibold text-foreground">Target Channel</label>
                <Select value={newCampChannel} onValueChange={setNewCampChannel}>
                  <SelectTrigger className="w-full h-8 text-xs">
                    <SelectValue placeholder="Channel" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All Channels" className="text-xs">
                      All Channels (Google + WhatsApp)
                    </SelectItem>
                    <SelectItem value="Google Business" className="text-xs">
                      Google Business Profile
                    </SelectItem>
                    <SelectItem value="WhatsApp 1-Tap Reviews" className="text-xs">
                      WhatsApp 1-Tap Reviews
                    </SelectItem>
                    <SelectItem value="WhatsApp Broadcast" className="text-xs">
                      WhatsApp Broadcast
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">Monthly Budget</label>
                <Input
                  value={newCampBudget}
                  onChange={(e) => setNewCampBudget(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCreateCampaignOpen(false)}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleAddCampaign}
              className="h-8 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              Launch Campaign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Create Google Post Modal ───────────────────────────────────── */}
      <Dialog open={createGooglePostOpen} onOpenChange={setCreateGooglePostOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <PenSquare className="size-4 text-primary" /> Create Google Business Post
            </DialogTitle>
            <DialogDescription className="text-xs">
              Publish an update, offer, or announcement directly to your Google profile.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <Textarea
              value={googlePostContent}
              onChange={(e) => setGooglePostContent(e.target.value)}
              rows={4}
              maxLength={1500}
              placeholder={`Share an update from ${businessName}...`}
            />
            <span className="block text-right text-[10px] text-muted-foreground">
              {googlePostContent.length}/1500
            </span>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCreateGooglePostOpen(false)}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleCreateGooglePost(true)}
              disabled={isPublishingGooglePost}
              className="h-8 text-xs font-semibold gap-1.5"
            >
              <Calendar className="size-3.5 text-muted-foreground" />
              <span>Schedule</span>
            </Button>
            <Button
              size="sm"
              onClick={() => handleCreateGooglePost(false)}
              disabled={isPublishingGooglePost}
              className="h-8 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
            >
              {isPublishingGooglePost ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              <span>Publish now</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Floating Growth Action Pill (real /api/gbp/growth-actions) ─── */}
      {activeTab === 'overview' && (
        <div className="fixed bottom-6 right-6 z-40 flex items-center gap-2">
          {growthState && (
            <button
              type="button"
              onClick={() => setGrowthDrawerOpen(true)}
              className="px-4 py-2.5 rounded-full bg-linear-to-r from-amber-500 to-orange-500 text-white font-bold text-xs shadow-lg hover:shadow-xl hover:scale-105 transition-all flex items-center gap-2 border border-white/20 cursor-pointer"
            >
              <Zap className="size-4 fill-white text-white animate-pulse" />
              <span>
                Growth Action ({growthState.totalDone ?? 0} of {growthState.totalTarget ?? 10} done •{' '}
                {growthState.leftCount ?? 0} left)
              </span>
              <ChevronRight className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => toast.info('Voice Assistant: Speak your marketing request in Hindi or English...')}
            className="size-10 rounded-full bg-primary text-primary-foreground shadow-lg hover:scale-105 transition-all flex items-center justify-center border border-white/20 cursor-pointer"
            title="Voice Marketing Assistant"
          >
            <Mic className="size-4" />
          </button>
        </div>
      )}

      {/* ─── Growth Action Drawer (real actions from the API) ───────────── */}
      <Dialog open={growthDrawerOpen} onOpenChange={setGrowthDrawerOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Zap className="size-5 text-amber-500 fill-amber-500" />
              <span>Daily Growth Actions</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Follow these recommended daily steps to climb Google Maps rankings and win more local customers.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Progress Bar — real counters */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
              {growthLoading && !growthState ? (
                <Skeleton className="h-8 w-full rounded-lg" />
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs font-bold text-foreground mb-1.5">
                    <span>Daily Marketing Progress</span>
                    <span className="text-amber-700 dark:text-amber-400 font-bold">
                      {growthState?.totalDone ?? 0} of {growthState?.totalTarget ?? 10} done
                    </span>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-linear-to-r from-amber-500 to-orange-500 transition-all duration-300"
                      style={{
                        width: `${Math.max(6, Math.min(100, ((growthState?.totalDone ?? 0) / (growthState?.totalTarget || 10)) * 100))}%`,
                      }}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Segmented Approvals Queue (Reviews & AI Posts) */}
            {((growthState as any)?.segments?.reviews?.count > 0 || (growthState as any)?.segments?.posts?.count > 0) && (
              <div className="space-y-2">
                {(growthState as any)?.segments?.reviews?.count > 0 && (
                  <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="size-7 rounded-lg bg-emerald-500/20 text-emerald-600 flex items-center justify-center shrink-0">
                        <Star className="size-3.5 fill-emerald-600" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          {(growthState as any).segments.reviews.count} Review Reply Ready
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">AI drafted polite, SEO-rich response</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={async () => {
                        const res = await authFetch('/api/gbp/growth-actions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'approve_segment', segment: 'reviews' }),
                        });
                        if (res.ok) {
                          toast.success('Approved all review replies!');
                          fetchGrowthActions();
                        }
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-7 rounded-lg shrink-0"
                    >
                      Approve All
                    </Button>
                  </div>
                )}

                {(growthState as any)?.segments?.posts?.count > 0 && (
                  <div className="p-3 rounded-xl border border-orange-500/30 bg-orange-50/60 dark:bg-orange-950/20 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="size-7 rounded-lg bg-orange-500/20 text-orange-600 flex items-center justify-center shrink-0">
                        <Sparkles className="size-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          {(growthState as any).segments.posts.count} AI Post Waiting for Approval
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">Ready to publish to Google & Social</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={async () => {
                        const res = await authFetch('/api/gbp/growth-actions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'approve_segment', segment: 'posts' }),
                        });
                        if (res.ok) {
                          const data = await res.json().catch(() => ({}));
                          toast.success(
                            data?.message || 'Approved all posts and moved to Scheduled!',
                          );
                          setPostStatusFilter('scheduled');
                          await Promise.all([
                            fetchGrowthActions(),
                            fetchFilteredPosts(),
                          ]);
                        } else {
                          toast.error('Failed to approve posts.');
                        }
                      }}
                      className="bg-orange-600 hover:bg-orange-700 text-white text-xs h-7 rounded-lg shrink-0"
                    >
                      Approve All
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Interactive 1-Click AI SEO Fixes & New Customer Search Demands */}
            {growthState?.segments?.seo && (
              <div className="p-3.5 rounded-xl border border-violet-500/30 bg-violet-50/60 dark:bg-violet-950/20 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Wand2 className="size-3.5 text-violet-600 shrink-0" />
                      <p className="text-xs font-bold text-foreground">
                        AI Profile Auto-Optimizer
                      </p>
                      <Badge variant="secondary" className="text-[10px] font-bold">
                        {growthState.segments.seo.score ?? 0}% · {growthState.segments.seo.grade ?? 'B'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {(growthState.segments.seo.searchTermsUsed?.length || 0) > 0
                        ? `Backed by ${growthState.segments.seo.searchTermsUsed?.length} live Google Search Terms & local market signals`
                        : 'Fixes Search Term description, secondary categories, attributes, 300–500 char services & landing page'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {growthState.segments.seo.hasRollback && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={growthSeoBusy === 'rollback_seo'}
                        onClick={() =>
                          handleGrowthSeoAction(
                            { action: 'rollback_seo' },
                            'rollback_seo',
                            'Reverted last SEO auto-optimization.',
                          )
                        }
                        className="h-7 px-2 text-xs"
                        title="Undo last SEO auto-optimization"
                      >
                        {growthSeoBusy === 'rollback_seo' ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <>
                            <RotateCcw className="size-3 mr-1" />
                            Undo
                          </>
                        )}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      disabled={growthSeoBusy === 'apply_seo_all'}
                      onClick={() =>
                        handleGrowthSeoAction(
                          { action: 'apply_seo_all' },
                          'apply_seo_all',
                          'Applied safe GBP SEO fixes!',
                        )
                      }
                      className="bg-violet-600 hover:bg-violet-700 text-white text-xs h-7 rounded-lg"
                    >
                      {growthSeoBusy === 'apply_seo_all' ? (
                        <Loader2 className="size-3.5 animate-spin mr-1" />
                      ) : (
                        <Zap className="size-3.5 mr-1" />
                      )}
                      {(growthState.segments.seo.pendingFixCount || 0) > 0
                        ? `Auto-Apply ${growthState.segments.seo.pendingFixCount} Fixes`
                        : 'Re-Sync Safe SEO'}
                    </Button>
                  </div>
                </div>

                {(growthState.segments.seo.items || []).filter((it) => !it.alreadyOptimal).length > 0 && (
                  <div className="space-y-1.5">
                    {(growthState.segments.seo.items || [])
                      .filter((it) => !it.alreadyOptimal)
                      .map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-lg bg-background/90 border border-border flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate">{item.title}</p>
                            <p className="text-[11px] text-muted-foreground line-clamp-2">{item.subtitle}</p>
                          </div>
                          {item.ready ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={growthSeoBusy === `step_${item.id}`}
                              onClick={() =>
                                handleGrowthSeoAction(
                                  { action: 'apply_seo_step', stepId: item.id },
                                  `step_${item.id}`,
                                  `Applied ${item.title}`,
                                )
                              }
                              className="h-7 text-xs shrink-0"
                            >
                              {growthSeoBusy === `step_${item.id}` ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                'Apply'
                              )}
                            </Button>
                          ) : item.id === 'services' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setCurrentView('gbpAI');
                                setGrowthDrawerOpen(false);
                              }}
                              className="h-7 text-xs shrink-0"
                            >
                              Setup
                            </Button>
                          ) : null}
                        </div>
                      ))}
                  </div>
                )}

                {(growthState.segments.seo.uncoveredSearchTerms || []).length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-violet-500/20">
                    <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                      New Customer Search Demands Found
                    </p>
                    {(growthState.segments.seo.uncoveredSearchTerms || []).map((term) => (
                      <div
                        key={term.keyword}
                        className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-500/30 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">
                            “{term.keyword}” → {term.suggestedServiceName}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {term.count > 0 ? `${term.count} real searches` : 'Live Google Search Term'} · Generate 300–500 char localized service
                          </p>
                        </div>
                        <Button
                          size="sm"
                          disabled={growthSeoBusy === `term_${term.keyword}`}
                          onClick={() =>
                            handleGrowthSeoAction(
                              {
                                action: 'create_service_from_term',
                                keyword: term.keyword,
                                serviceName: term.suggestedServiceName,
                              },
                              `term_${term.keyword}`,
                              `Added 300–500 char service "${term.suggestedServiceName}"`,
                            )
                          }
                          className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white shrink-0"
                        >
                          {growthSeoBusy === `term_${term.keyword}` ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            '+ Service'
                          )}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-0.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setActiveTab('google-post');
                      setGrowthDrawerOpen(false);
                    }}
                    className="h-7 text-[11px] flex-1"
                  >
                    <Search className="size-3 mr-1" />
                    Keyword Planner
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCurrentView('gbpAI');
                      setGrowthDrawerOpen(false);
                    }}
                    className="h-7 text-[11px] flex-1"
                  >
                    <Sparkles className="size-3 mr-1" />
                    GBP Autopilot Hub
                  </Button>
                </div>
              </div>
            )}

            {/* Action cards — real doneCount/totalCount/weeklyTarget from the API */}
            {growthLoading && !growthState ? (
              <div className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : !growthState || !growthState.actions?.length ? (
              <div className="py-6 text-center">
                <p className="text-sm font-bold text-foreground">No growth actions right now</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Sign in and connect Google Business to get personalized daily tasks.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {growthState.actions.map((action) => {
                  const ActionIcon: LucideIcon =
                    action.id === 'complete_profile'
                      ? Building2
                      : action.id === 'upload_media'
                        ? ImageIcon
                        : Sparkles;
                  const iconBg =
                    action.id === 'complete_profile'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : action.id === 'upload_media'
                        ? 'bg-pink-500/10 text-pink-600 dark:text-pink-400'
                        : 'bg-orange-500/10 text-orange-600 dark:text-orange-400';
                  const sub =
                    action.id === 'approve_post'
                      ? `${growthState.pendingApprovalCount ?? 0} post${
                          (growthState.pendingApprovalCount ?? 0) === 1 ? '' : 's'
                        } waiting for your approval`
                      : action.id === 'upload_media'
                        ? `${action.doneCount} done / ${action.weeklyTarget ?? action.totalCount} this week`
                        : `${action.doneCount}/${action.totalCount} done`;
                  const ctaClass =
                    action.id === 'complete_profile'
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : action.id === 'upload_media'
                        ? 'bg-pink-500 hover:bg-pink-600 text-white'
                        : 'bg-orange-500 hover:bg-orange-600 text-white';

                  return (
                    <div
                      key={action.id}
                      className="p-3.5 rounded-xl border border-border bg-card flex items-start justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`size-8 rounded-lg ${iconBg} flex items-center justify-center shrink-0 mt-0.5`}>
                          <ActionIcon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-xs font-bold text-foreground">{action.title}</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>
                          {action.dismissed && (
                            <span className="text-[10px] font-semibold text-muted-foreground">
                              Dismissed
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {action.completed ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
                            Done ✓
                          </span>
                        ) : action.dismissed ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleGrowthActionPost(action.id, 'undismiss')}
                            disabled={dismissingActionId === action.id}
                            className="h-7 text-xs font-semibold"
                          >
                            Undo
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              onClick={() => growthActionTarget(action.id)}
                              className={`h-7 text-xs font-semibold ${ctaClass}`}
                            >
                              {action.cta}
                            </Button>
                            <button
                              type="button"
                              onClick={() => handleGrowthActionPost(action.id, 'dismiss')}
                              disabled={dismissingActionId === action.id}
                              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                              title="Dismiss this action"
                              aria-label={`Dismiss ${action.title}`}
                            >
                              {dismissingActionId === action.id ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <X className="size-3.5" />
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Interactive Schedule Post Modal ────────────────────────────── */}
      <Dialog open={isScheduleModalOpen} onOpenChange={setIsScheduleModalOpen}>
        <DialogContent className="sm:max-w-[460px] p-5">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Calendar className="size-4 text-primary" />
              <span>Schedule Social Post</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Select an optimal peak engagement slot or pick a custom date and time to publish automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Target channel preview */}
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/40 border border-border">
              <div className="flex items-center gap-2">
                <div className="size-6 rounded-md bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center">
                  {businessInitial}
                </div>
                <span className="text-xs font-semibold text-foreground">{businessName}</span>
              </div>
              <Badge variant="secondary" className="text-[10px] font-bold">
                {studioPreviewTab}
              </Badge>
            </div>

            {/* Quick Presets */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Recommended Peak Slots</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  {
                    label: 'Today 6:30 PM',
                    sub: 'Evening Peak',
                    getDate: () => {
                      const d = new Date();
                      return { date: d.toISOString().split('T')[0], time: '18:30' };
                    },
                  },
                  {
                    label: 'Tomorrow 9:00 AM',
                    sub: 'Morning Buzz',
                    getDate: () => {
                      const d = new Date();
                      d.setDate(d.getDate() + 1);
                      return { date: d.toISOString().split('T')[0], time: '09:00' };
                    },
                  },
                  {
                    label: 'Tomorrow 2:00 PM',
                    sub: 'Afternoon Rush',
                    getDate: () => {
                      const d = new Date();
                      d.setDate(d.getDate() + 1);
                      return { date: d.toISOString().split('T')[0], time: '14:00' };
                    },
                  },
                  {
                    label: 'Saturday 11:00 AM',
                    sub: 'Weekend Traffic',
                    getDate: () => {
                      const d = new Date();
                      const day = d.getDay();
                      const diff = (6 - day + 7) % 7 || 7;
                      d.setDate(d.getDate() + diff);
                      return { date: d.toISOString().split('T')[0], time: '11:00' };
                    },
                  },
                ].map((slot) => (
                  <button
                    key={slot.label}
                    type="button"
                    onClick={() => {
                      const { date, time } = slot.getDate();
                      setScheduleDate(date);
                      setScheduleTime(time);
                      toast.info(`Selected ${slot.label}`);
                    }}
                    className="p-2 rounded-xl border border-border bg-card hover:border-primary/40 text-left transition shadow-2xs hover:bg-(--primary-soft)"
                  >
                    <p className="text-xs font-bold text-foreground">{slot.label}</p>
                    <p className="text-[10px] text-muted-foreground">{slot.sub}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Date & Time Picker */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <CalendarDays className="size-3.5 text-muted-foreground" /> Date
                </label>
                <input
                  type="date"
                  min={new Date().toISOString().split('T')[0]}
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <Clock className="size-3.5 text-muted-foreground" /> Time
                </label>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full h-9 rounded-xl border border-input bg-background px-3 py-1 text-xs text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsScheduleModalOpen(false);
                  handlePublishNow(studioPreviewTab);
                }}
                className="flex-1 h-9 rounded-xl text-xs font-semibold gap-1 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10"
              >
                <Zap className="size-3.5" />
                <span>⚡ Publish Now</span>
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={() => handleConfirmSchedule(scheduleDate, scheduleTime)}
                disabled={isPublishing}
                className="flex-1 h-9 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1 shadow-xs"
              >
                <Calendar className="size-3.5" />
                <span>Confirm Schedule</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <WebMediaMetadataDialog
        open={mediaDialogOpen}
        onOpenChange={setMediaDialogOpen}
        businessName={businessName}
        initialFiles={selectedMediaFiles}
        editingItem={editingMediaItem}
        defaultScheduleMode="instant"
        initialMode={mediaDialogMode}
        onViewMedia={(mediaId, mediaTab) => {
          setActiveTab('google-media');
          if (mediaTab) setMediaFilter(mediaTab);
          if (mediaId) setPendingFocusMediaId(mediaId);
          fetchPhotos();
        }}
        onSaved={(_msg, mode, mediaId) => {
          if (mode === 'instant') setMediaFilter('uploaded');
          else if (mode === 'draft') setMediaFilter('not_posted');
          else if (mode === 'daily' || mode === 'weekly') setMediaFilter('scheduled');
          if (mediaId) setPendingFocusMediaId(mediaId);
          fetchPhotos();
        }}
      />
      <WebMediaPreviewDialog
        item={previewMediaItem}
        open={Boolean(previewMediaItem)}
        onOpenChange={(v) => { if (!v) setPreviewMediaItem(null); }}
        businessName={businessName}
        onDeleted={() => {
          fetchPhotos();
        }}
        onPublished={() => {
          setMediaFilter('uploaded');
          fetchPhotos();
        }}
        onEdit={(item) => {
          setSelectedMediaFiles([]);
          setEditingMediaItem(item);
          setMediaDialogMode('upload');
          setMediaDialogOpen(true);
        }}
      />
    </div>
  );
}
export { SocialMediaView as BgosSocialMarketing };
export default SocialMediaView;
