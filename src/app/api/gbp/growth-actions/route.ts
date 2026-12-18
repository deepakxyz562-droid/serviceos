import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { computeGbpAudit } from '@/lib/gbp/audit';
import {
  buildAutoOptimizePlan,
  executeAutoOptimize,
  rollbackAutoOptimize,
  type AutoOptimizeStepId,
} from '@/lib/gbp/auto-optimizer';
import { generateLocalizedServiceDescriptions } from '@/lib/gbp/service-optimizer';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { replyToGoogleBusinessReview } from '@/lib/social/adapters/googlebusiness';
import {
  generateReviewReplyDraft,
  resolveReviewBusinessContext,
} from '@/lib/reviews/generate-reply';
import {
  computeGoogleAiModeReadiness,
  syncGooglePlaceActionsForTenant,
  resolveTenantPublicUrls,
} from '@/lib/gbp/place-actions-sync';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';
import { invalidatePlacePayloadCacheForTenant } from '@/lib/social/google-connection-state';
import {
  getPendingGoogleUpdate,
  setPendingGoogleUpdate,
  checkAndEnforcePendingLock,
  type PendingGoogleUpdate,
} from '@/lib/gbp/pending-update';
import { sendBgosGbpUpdatePendingEmail } from '@/lib/emails/bgos/sender';
import { normalizeWhatsAppDigits, resolveCountryCode } from '@/lib/bgos-business-sanitizers';

export const dynamic = 'force-dynamic';

interface GrowthAction {
  id: string;
  title: string;
  doneCount: number;
  totalCount: number;
  weeklyTarget: number | null;
  doneThisWeek: number;
  cta: string;
  href: string;
  dismissed: boolean;
  completed: boolean;
}

interface GrowthState {
  dismissed: string[];
  done: string[];
}

function readState(settingsJson: string | null): GrowthState {
  try {
    const parsed = JSON.parse(settingsJson || '{}');
    const s = parsed?.gbpGrowthActions || {};
    return {
      dismissed: Array.isArray(s.dismissed) ? s.dismissed : [],
      done: Array.isArray(s.done) ? s.done : [],
    };
  } catch {
    return { dismissed: [], done: [] };
  }
}

function readMarketingTargets(settingsJson: string | null, industry?: string): {
  weeklyPosts: number;
  weeklyPhotos: number;
  weeklyReviews: number;
} {
  const isIndustrial = (industry || '').toLowerCase().includes('fabrication') ||
                       (industry || '').toLowerCase().includes('engineering') ||
                       (industry || '').toLowerCase().includes('manufacturing');
  const defaultPosts = isIndustrial ? 3 : 5;
  const defaultPhotos = isIndustrial ? 3 : 5;
  const defaultReviews = 5;

  try {
    const parsed = JSON.parse(settingsJson || '{}');
    const targets = parsed?.brandBrain?.marketingTargets || {};
    return {
      weeklyPosts: typeof targets.weeklyPostTarget === 'number' ? targets.weeklyPostTarget : defaultPosts,
      weeklyPhotos: typeof targets.weeklyPhotoTarget === 'number' ? targets.weeklyPhotoTarget : defaultPhotos,
      weeklyReviews: typeof targets.weeklyReviewTarget === 'number' ? targets.weeklyReviewTarget : defaultReviews,
    };
  } catch {
    return {
      weeklyPosts: defaultPosts,
      weeklyPhotos: defaultPhotos,
      weeklyReviews: defaultReviews,
    };
  }
}

/**
 * GET /api/gbp/growth-actions
 * The BGOS 2.0 Segmented Growth Action Engine:
 *   - complete_profile : passed/total GBP audit checks
 *   - upload_media     : photo posts in the last 7 days (target based on industry/settings)
 *   - approve_post     : AI posts pending approval (target based on industry/settings)
 * Returns segmented approval queues:
 *   - segments.reviews : unreplied Google reviews ready for AI review reply approval
 *   - segments.posts   : AI social posts pending approval
 *   - segments.audit   : failed audit checks with recommended fixes
 *   - segments.seo     : 1-click AI SEO fixes & uncovered Search Term service suggestions
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const tenantId = user.tenantId;

    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const geoGridCutoffMs = Date.now() - 14 * 24 * 60 * 60 * 1000;

    const [autoPlan, mediaPosts7d, allPosts, allReviews, tenant, recentGeoGridScan, ownWhatsappProvider] = await Promise.all([
      buildAutoOptimizePlan(tenantId, { syncCompetitors: false }).catch(() => null),
      db.socialPost.count({ where: { tenantId, mediaUrls: { not: '[]' }, createdAt: { gte: since7d } } }).catch(() => 0),
      db.socialPost.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }).catch(() => []),
      db.review.findMany({
        where: { tenantId, source: 'google' },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }).catch(() => []),
      db.tenant.findUnique({
        where: { id: tenantId },
        select: {
          settingsJson: true,
          name: true,
          industry: true,
          phone: true,
          whatsappPhone: true,
          whatsappConfigJson: true,
          country: true,
          address: true,
          slug: true,
          publicSlug: true,
        },
      }),
      (db as any).rankGridScan?.findFirst
        ? (db as any).rankGridScan
            .findFirst({
              where: { tenantId, scanType: 'maps_grid' },
              orderBy: { createdAt: 'desc' },
              select: { id: true, createdAt: true, keyword: true, avgRank: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
      db.communicationProvider
        .findFirst({
          where: { tenantId, type: 'whatsapp', isPlatform: false },
          orderBy: { updatedAt: 'desc' },
          select: { id: true, status: true, sendingEnabled: true },
        })
        .catch(() => null),
    ]);

    const audit = autoPlan?.audit ?? (await computeGbpAudit(tenantId).catch(() => null));

    const state = readState(tenant?.settingsJson || null);
    const targets = readMarketingTargets(tenant?.settingsJson || null, tenant?.industry || '');

    const checks = audit?.checks || [];
    const passedChecks = checks.filter((c) => c.passed).length;
    const failedChecks = checks.filter((c) => !c.passed);

    // Extract pending posts safely (in-memory to prevent Supabase column-missing errors)
    const pendingPostsList = allPosts.filter(
      (p) => (p as any).approvalStatus === 'pending' || p.status === 'draft',
    );

    // Extract unreplied reviews
    const unrepliedReviews = allReviews.filter((r) => {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        return !parsed.text && !parsed.replyText;
      } catch {
        return true;
      }
    });

    const pendingPostsCount = pendingPostsList.length;
    const pendingReviewsCount = unrepliedReviews.length;

    const actions: GrowthAction[] = [
      {
        id: 'complete_profile',
        title: 'Complete your Profile',
        doneCount: passedChecks,
        totalCount: checks.length || 8,
        weeklyTarget: null,
        doneThisWeek: 0,
        cta: 'Auto-Optimize',
        href: '/app?view=gbpAI',
        dismissed: state.dismissed.includes('complete_profile'),
        completed: passedChecks === checks.length && checks.length > 0,
      },
      {
        id: 'upload_media',
        title: 'Upload Media',
        doneCount: mediaPosts7d,
        totalCount: targets.weeklyPhotos,
        weeklyTarget: targets.weeklyPhotos,
        doneThisWeek: mediaPosts7d,
        cta: 'Upload',
        href: '/app?view=socialMedia',
        dismissed: state.dismissed.includes('upload_media'),
        completed: mediaPosts7d >= targets.weeklyPhotos,
      },
      {
        id: 'approve_post',
        title: 'Approve Post',
        doneCount: Math.max(0, targets.weeklyPosts - pendingPostsCount),
        totalCount: targets.weeklyPosts,
        weeklyTarget: targets.weeklyPosts,
        doneThisWeek: Math.max(0, targets.weeklyPosts - pendingPostsCount),
        cta: 'Approve',
        href: '/app?view=socialMedia',
        dismissed: state.dismissed.includes('approve_post'),
        completed: pendingPostsCount === 0,
      },
    ];

    const seoActions = autoPlan?.actions || [];
    const seoPendingFixes = seoActions.filter((a) => !a.alreadyOptimal && a.ready);
    const seoOptimalCount = seoActions.filter((a) => a.alreadyOptimal).length;
    const uncoveredSearchTerms = autoPlan?.uncoveredSearchTerms || [];
    const seoPendingCount = seoPendingFixes.length + uncoveredSearchTerms.length;

    // Specific audit flags for individual high-impact checks
    const hasAddress = checks.find((c) => c.id === 'business_address')?.passed ?? true;
    const hasPhone = checks.find((c) => c.id === 'phone_number')?.passed ?? true;
    const hasWebsite = checks.find((c) => c.id === 'website_url')?.passed ?? true;
    const hasHours = checks.find((c) => c.id === 'business_hours')?.passed ?? true;
    const hasBooking = checks.find((c) => c.id === 'booking_link')?.passed ?? true;
    const hasDesc = checks.find((c) => c.id === 'optimized_description')?.passed ?? true;
    const hasCategories = checks.find((c) => c.id === 'secondary_categories')?.passed ?? true;
    const hasServices = checks.find((c) => c.id === 'services_catalog')?.passed ?? true;

    let tenantSettings: Record<string, any> = {};
    try {
      tenantSettings = JSON.parse(tenant?.settingsJson || '{}');
    } catch {}

    const dbGridTime = recentGeoGridScan?.createdAt ? new Date(recentGeoGridScan.createdAt).getTime() : 0;
    const storedScans: any[] = Array.isArray(tenantSettings.measuredGridScans)
      ? tenantSettings.measuredGridScans
      : [];
    const latestStoredGridTime = storedScans.reduce((latest, scan) => {
      const ts = scan?.date || scan?.createdAt ? new Date(scan.date || scan.createdAt).getTime() : 0;
      return Number.isFinite(ts) && ts > latest ? ts : latest;
    }, 0);
    const hasRecentGeoGridScan =
      (Number.isFinite(dbGridTime) && dbGridTime >= geoGridCutoffMs) ||
      latestStoredGridTime >= geoGridCutoffMs ||
      Boolean(recentGeoGridScan?.id && !recentGeoGridScan?.createdAt) ||
      (storedScans.length > 0 && latestStoredGridTime === 0);

    let waConfigPhone = '';
    try {
      const parsedWaCfg = JSON.parse(tenant?.whatsappConfigJson || '{}');
      if (typeof parsedWaCfg?.displayPhoneNumber === 'string') {
        waConfigPhone = parsedWaCfg.displayPhoneNumber.trim();
      }
    } catch {}

    const effectivePhone = String(
      tenantSettings.communicationPhone ||
      tenantSettings.whatsappNumber ||
      tenant?.whatsappPhone ||
      waConfigPhone ||
      tenantSettings.bookingPageConfig?.whatsapp ||
      tenant?.phone ||
      ''
    ).trim();
    const resolvedCountry = resolveCountryCode({
      country: (typeof tenantSettings.country === 'string' ? tenantSettings.country : null) || tenant?.country,
      address: (typeof tenantSettings.activeGbpAddress === 'string' ? tenantSettings.activeGbpAddress : null) || tenant?.address,
      phone: effectivePhone || tenant?.phone,
    });
    const normalizedWhatsappDigits = normalizeWhatsAppDigits(effectivePhone, resolvedCountry) || '';
    const defaultWhatsappUrl = normalizedWhatsappDigits ? `https://wa.me/${normalizedWhatsappDigits}` : '';
    const activeWhatsappUrl = String(tenantSettings.googlePlaceActions?.whatsappUri || tenantSettings.whatsappChatLink || defaultWhatsappUrl).trim();
    const hasWhatsappChat = Boolean(tenantSettings.googlePlaceActions?.whatsappUri || tenantSettings.whatsappChatLink);
    const hasWhatsappCloudApi = Boolean(ownWhatsappProvider?.status === 'active' && ownWhatsappProvider?.sendingEnabled);
    const isWhatsappCloudPending = Boolean(!hasWhatsappCloudApi && ownWhatsappProvider?.status === 'pending');
    const resolvedUrls = resolveTenantPublicUrls(
      { name: tenant?.name || 'Business', slug: tenant?.slug, publicSlug: tenant?.publicSlug },
      tenantSettings,
    );
    const effectiveBookingUrl = String(
      tenantSettings.googlePlaceActions?.appointmentUri ||
      tenantSettings.bookingLink ||
      resolvedUrls.bookingUrl ||
      ''
    ).trim();

    // Build the prioritized Growth Actions matching the BGOS Growth Autopilot Spec:
    // Priority Score formula: (Impact * Confidence) / Effort
    interface AutopilotGrowthActionItem {
      id: string;
      category: 'P0_foundation' | 'P0_trust' | 'P1_content' | 'P1_seo' | 'P1_conversion';
      priorityLevel: 'P0' | 'P1' | 'P2';
      priorityScore: number;
      impact: number;
      confidence: number;
      effort: number;
      title: string;
      finding: string;
      evidence: string;
      status: 'ready_for_review' | 'awaiting_approval' | 'waiting_for_owner' | 'action_required' | 'completed';
      executionMode: 'automatic_monitoring' | 'automatic_preparation' | 'authorized_execution';
      phase: 'foundation' | 'trust' | 'visibility' | 'conversions';
      phaseDays: string;
      cta: string;
      actionType:
        | 'add_address'
        | 'add_phone'
        | 'add_website'
        | 'set_hours'
        | 'approve_reviews'
        | 'approve_posts'
        | 'auto_optimize_seo'
        | 'upload_photos'
        | 'enable_booking'
        | 'add_services'
        | 'enable_whatsapp'
        | 'open_integrations'
        | 'scan_grid'
        | 'competitor_gap'
        | 'update_menu'
        | 'apply_restaurant_hours';
      readyCount?: number;
      stepId?: string;
      whatsappUrl?: string;
      phone?: string;
      bookingUrl?: string;
    }

    const autopilotActions: AutopilotGrowthActionItem[] = [];

    // WhatsApp Chat Button on Google Maps (Video 6)
    if (!hasWhatsappChat) {
      autopilotActions.push({
        id: 'whatsapp_button',
        category: 'P1_conversion',
        priorityLevel: 'P0',
        priorityScore: (5 * 5) / 1, // 25
        impact: 5,
        confidence: 5,
        effort: 1,
        title: 'Add WhatsApp Chat Button on Google Maps',
        finding: 'No direct WhatsApp chat button linked to your Google Maps listing.',
        evidence: 'Mobile searchers convert 3x faster when they can chat with your business directly on WhatsApp from Google Maps.',
        status: 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Setup WhatsApp Button',
        actionType: 'enable_whatsapp',
        whatsappUrl: activeWhatsappUrl,
        phone: effectivePhone,
      });
    } else if (!hasWhatsappCloudApi) {
      autopilotActions.push({
        id: 'whatsapp_ai_chat',
        category: 'P1_conversion',
        priorityLevel: 'P0',
        priorityScore: (5 * 4) / 2, // 10
        impact: 5,
        confidence: 4,
        effort: 2,
        title: isWhatsappCloudPending
          ? 'Finish Meta WhatsApp Activation'
          : 'Activate 24/7 WhatsApp AI Auto-Reply',
        finding: isWhatsappCloudPending
          ? 'Your WhatsApp Business Meta onboarding is pending activation. Check status in Integrations.'
          : 'Your Google Maps WhatsApp chat link is saved, but Meta Cloud API / App Coexistence is not connected yet — incoming customer messages stay on your phone without AI auto-replies.',
        evidence: 'Connecting Meta WhatsApp Business Cloud API enables instant 24/7 AI answers, lead capture, and booking replies on your WhatsApp number.',
        status: isWhatsappCloudPending ? 'waiting_for_owner' : 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: isWhatsappCloudPending ? 'Check Status' : 'Enable AI Chat',
        actionType: 'open_integrations',
        whatsappUrl: activeWhatsappUrl,
        phone: effectivePhone,
      });
    }

    // 0. Storefront Address & GPS Location (P0 Foundation)
    if (!hasAddress) {
      autopilotActions.push({
        id: 'add_address',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (5 * 5) / 1, // 25
        impact: 5,
        confidence: 5,
        effort: 1,
        title: 'Add Storefront Address & GPS Pin',
        finding: 'No physical storefront address or location linked to your listing.',
        evidence: 'Google Maps requires an exact address to rank your listing in "Near Me" searches and calculate driving directions.',
        status: 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Add Address',
        actionType: 'add_address',
      });
    }

    // 1. Primary Phone Number
    if (!hasPhone) {
      autopilotActions.push({
        id: 'add_phone',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (5 * 5) / 1, // 25
        impact: 5,
        confidence: 5,
        effort: 1,
        title: 'Add Primary Phone Number',
        finding: 'No primary business phone number linked to your profile.',
        evidence: '60% of Google Maps mobile searchers call businesses directly before visiting.',
        status: 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Add Phone Number',
        actionType: 'add_phone',
      });
    }

    // 2. Primary Website URL
    if (!hasWebsite) {
      autopilotActions.push({
        id: 'add_website',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (5 * 5) / 1, // 25
        impact: 5,
        confidence: 5,
        effort: 1,
        title: 'Add Website or Storefront Link',
        finding: 'No website or storefront URL linked to Google Search & Maps.',
        evidence: 'Profiles with a website receive 35% more clicks and capture direct customer inquiries.',
        status: 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Add Website URL',
        actionType: 'add_website',
      });
    }

    // 3. Customer Reviews Management
    if (unrepliedReviews.length > 0) {
      autopilotActions.push({
        id: 'review_management',
        category: 'P0_trust',
        priorityLevel: 'P0',
        priorityScore: (5 * 5) / 1, // 25
        impact: 5,
        confidence: 5,
        effort: 1,
        title: 'Reply to Customer Reviews',
        finding: `${unrepliedReviews.length} personalized review response(s) prepared by AI.`,
        evidence: 'Businesses with 100% review reply rate rank higher in the Google Local 3-Pack.',
        status: 'awaiting_approval',
        executionMode: 'authorized_execution',
        phase: 'trust',
        phaseDays: 'Days 8–30',
        cta: `Approve ${unrepliedReviews.length} AI Repl${unrepliedReviews.length > 1 ? 'ies' : 'y'}`,
        actionType: 'approve_reviews',
        readyCount: unrepliedReviews.length,
      });
    }

    // 4. Business Operating Hours
    if (!hasHours) {
      autopilotActions.push({
        id: 'set_hours',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (4 * 5) / 2, // 10
        impact: 4,
        confidence: 5,
        effort: 2,
        title: 'Set Business Operating Hours',
        finding: 'Operating hours are missing or incomplete for your listing.',
        evidence: 'Accurate opening hours prevent customer bounces and get 42% more directions.',
        status: 'action_required',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Set Hours',
        actionType: 'set_hours',
      });
    }

    // 5. 750-Char Local SEO Description
    if (!hasDesc && !state.dismissed.includes('business_description') && !state.dismissed.includes('optimized_description')) {
      autopilotActions.push({
        id: 'business_description',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (4 * 4) / 1, // 16
        impact: 4,
        confidence: 4,
        effort: 1,
        title: 'Optimize 750-Char Local SEO Description',
        finding: 'Profile description is short or missing targeted city & service keywords.',
        evidence: 'Google gives up to 750 characters to showcase your local specialties and credibility.',
        status: 'ready_for_review',
        executionMode: 'automatic_preparation',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Review AI Description',
        actionType: 'auto_optimize_seo',
        stepId: 'description',
      });
    }

    // 6. Connect Booking / Place Actions Link
    if (!hasBooking) {
      autopilotActions.push({
        id: 'booking_link',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (4 * 4) / 1, // 16
        impact: 4,
        confidence: 4,
        effort: 1,
        title: 'Connect Google Maps Booking / Order Link',
        finding: 'Place Action link is inactive on Google Search and Maps.',
        evidence: 'Direct "Order Online" or "Book Appointment" buttons increase visitor conversion by 2.4x.',
        status: 'ready_for_review',
        executionMode: 'authorized_execution',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Enable Booking Link',
        actionType: 'enable_booking',
        bookingUrl: effectiveBookingUrl,
      });
    }

    // 7. Complete Service Details (140–280 char localized descriptions)
    const servicesStep = seoActions.find((a) => a.id === 'services');
    const servicesNeedingCount =
      typeof (servicesStep?.previewData as any)?.needingUpgradeCount === 'number'
        ? (servicesStep!.previewData as any).needingUpgradeCount
        : hasServices
          ? 0
          : 3;
    const isServicesOptimal = servicesStep ? servicesStep.alreadyOptimal : hasServices;

    if (!isServicesOptimal || servicesNeedingCount > 0 || !hasServices) {
      autopilotActions.push({
        id: 'categories_and_services',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (4 * 5) / 2, // 10
        impact: 4,
        confidence: 5,
        effort: 2,
        title: 'Auto-Write 140–280 Char Localized Service Descriptions',
        finding: `${servicesNeedingCount || 2} services need 140–280 char localized SEO details or Google sync.`,
        evidence: 'Targeted service descriptions with your city name index your profile for high-intent local customer searches.',
        status: 'ready_for_review',
        executionMode: 'automatic_preparation',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Auto-Write All Services',
        actionType: 'add_services',
      });
    }

    // 7b. Secondary Categories Optimization (Competitor-backed)
    const categoriesStep = seoActions.find((a) => a.id === 'categories');
    const isCategoriesOptimal = categoriesStep ? categoriesStep.alreadyOptimal : hasCategories;
    if (!isCategoriesOptimal) {
      autopilotActions.push({
        id: 'secondary_categories',
        category: 'P0_foundation',
        priorityLevel: 'P0',
        priorityScore: (4 * 4) / 1, // 16
        impact: 4,
        confidence: 4,
        effort: 1,
        title: 'Add Competitor-Backed Secondary Categories',
        finding: 'Add 2-5 secondary categories so Google indexes you for related nearby searches.',
        evidence: 'Secondary categories expand your profile discovery across adjacent high-intent search terms.',
        status: 'ready_for_review',
        executionMode: 'automatic_preparation',
        phase: 'foundation',
        phaseDays: 'Days 1–7',
        cta: 'Add Categories',
        actionType: 'auto_optimize_seo',
        stepId: 'categories',
      });
    }

    // 8. 5km Geo-Grid Rank & Competitor Spy Scan
    autopilotActions.push({
      id: 'geogrid_scan',
      category: 'P1_seo',
      priorityLevel: 'P1',
      priorityScore: (4 * 4) / 1, // 16
      impact: 4,
      confidence: 4,
      effort: 1,
      title: '5km Geo-Grid & Competitor Spy Scan',
      finding: hasRecentGeoGridScan
        ? 'Recent 5km Geo-Grid scan completed — Maps coverage and competitor ranks updated.'
        : 'Audit your local Google Maps rankings across a 5km radius to discover competitor gaps.',
      evidence: 'See exact rank positions #1-#20 across multiple GPS coordinates and analyze top competitors.',
      status: hasRecentGeoGridScan ? 'completed' : 'ready_for_review',
      executionMode: 'automatic_preparation',
      phase: 'visibility',
      phaseDays: 'Days 31–60',
      cta: 'Run Geo-Grid Scan',
      actionType: 'scan_grid',
    });

    // 8. Google Posts Publishing & Scheduling
    autopilotActions.push({
      id: 'google_posts',
      category: 'P1_content',
      priorityLevel: 'P1',
      priorityScore: (3 * 4) / 2, // 6
      impact: 3,
      confidence: 4,
      effort: 2,
      title: pendingPostsCount > 0 ? `Approve ${pendingPostsCount} Drafted Google Post(s)` : 'Publish Weekly Google Updates & Offers',
      finding: pendingPostsCount > 0
        ? `${pendingPostsCount} AI post(s) drafted and awaiting your approval.`
        : 'Keep your profile fresh with a weekly Google update, offer, or event.',
      evidence: 'Regular posts show Google your business is active and engaged with local searchers.',
      status: pendingPostsCount > 0 ? 'awaiting_approval' : 'ready_for_review',
      executionMode: 'authorized_execution',
      phase: 'trust',
      phaseDays: 'Days 8–30',
      cta: pendingPostsCount > 0 ? `Approve ${pendingPostsCount} Posts` : 'Draft AI Post',
      actionType: 'approve_posts',
      readyCount: pendingPostsCount,
    });

    // 9. Authentic Work & Storefront Photos
    autopilotActions.push({
      id: 'photo_optimization',
      category: 'P1_content',
      priorityLevel: 'P1',
      priorityScore: (4 * 4) / 3, // 5.3
      impact: 4,
      confidence: 4,
      effort: 3,
      title: 'Add Authentic Business Photos',
      finding: `Upload recent work, storefront, or interior photos (${mediaPosts7d}/${targets.weeklyPhotos} uploaded this week).`,
      evidence: 'Real photos evaluate your services for customers. Google rejects stock or synthetic images.',
      status: mediaPosts7d >= targets.weeklyPhotos ? 'completed' : 'waiting_for_owner',
      executionMode: 'authorized_execution',
      phase: 'trust',
      phaseDays: 'Days 8–30',
      cta: 'Upload Real Photos',
      actionType: 'upload_photos',
    });

    // 9b. Restaurant Food Menu Update Suggestion (for restaurants, cafes, bakeries)
    const { isRestaurantCategory } = await import('@/lib/gbp/restaurant-growth');
    const isRestaurant = isRestaurantCategory(tenant?.industry);
    if (isRestaurant) {
      let menuItemCount = 0;
      let menuUpdatedAtMs = 0;
      try {
        const parsedSettings = JSON.parse(tenant?.settingsJson || '{}');
        const sections = parsedSettings?.gbpFoodMenu?.sections;
        if (Array.isArray(sections)) {
          for (const sec of sections) {
            if (Array.isArray(sec?.items)) menuItemCount += sec.items.length;
          }
        }
        if (parsedSettings?.gbpFoodMenu?.updatedAt) {
          menuUpdatedAtMs = Date.parse(parsedSettings.gbpFoodMenu.updatedAt) || 0;
        }
      } catch {}
      const isMenuStale = !menuUpdatedAtMs || Date.now() - menuUpdatedAtMs > 30 * 86_400_000;
      autopilotActions.push({
        id: 'restaurant_menu_update',
        category: 'P1_content',
        priorityLevel: 'P1',
        priorityScore: 6.5,
        impact: 5,
        confidence: 4,
        effort: 1,
        title: menuItemCount === 0 ? 'Add Restaurant Menu to Google' : 'Refresh Restaurant Menu & Specials',
        finding:
          menuItemCount === 0
            ? 'No Google food menu items published yet — diners searching dishes skip listings without menus.'
            : `${menuItemCount} menu items saved${isMenuStale ? ' (last updated >30 days ago)' : ''}.`,
        evidence: '1-click AI menu suggestion syncs sections, prices & descriptions directly to Google.',
        status: menuItemCount > 0 && !isMenuStale ? 'completed' : 'ready_for_review',
        executionMode: 'automatic_preparation',
        phase: 'conversions',
        phaseDays: 'Days 1–30',
        cta: '1-Click Menu Update',
        actionType: 'update_menu',
      });
    }

    // 10. Local Search Demand Keywords
    autopilotActions.push({
      id: 'local_keywords',
      category: 'P1_seo',
      priorityLevel: 'P1',
      priorityScore: (4 * 4) / 2, // 8
      impact: 4,
      confidence: 4,
      effort: 2,
      title: 'Target Local Search Demand Queries',
      finding: uncoveredSearchTerms.length > 0
        ? `${uncoveredSearchTerms.length} nearby search queries detected without dedicated services.`
        : 'Discover queries nearby customers use to find businesses like yours.',
      evidence: 'Matching your services to real search queries captures nearby high-intent searches.',
      status: uncoveredSearchTerms.length > 0 ? 'ready_for_review' : 'completed',
      executionMode: 'automatic_preparation',
      phase: 'visibility',
      phaseDays: 'Days 31–60',
      cta: 'Optimize Keywords',
      actionType: 'add_services',
    });

    // Sort by priorityScore descending
    autopilotActions.sort((a, b) => b.priorityScore - a.priorityScore);

    const pendingApprovalsCount = autopilotActions.filter(
      (a) => a.status === 'awaiting_approval' || a.status === 'ready_for_review'
    ).length;

    const readinessScore = audit?.score ?? 78;

    const roadmapPhases = [
      {
        phase: 1,
        title: 'Days 1–7: Fix the Foundation',
        objective: 'Verification, primary category, contact information, hours, website, WhatsApp, and booking link.',
        status: (hasPhone && hasWebsite && hasHours && hasBooking && hasWhatsappChat) ? 'completed' : 'in_progress',
        itemsCount: 6,
        completedCount: [hasPhone, hasWebsite, hasHours, hasBooking, hasCategories, hasWhatsappChat].filter(Boolean).length,
        tasks: [
          { id: 't_cat', label: 'Primary business category configured', done: true },
          { id: 't_phone', label: 'Verified business phone number for calls', done: hasPhone, cta: 'Add Phone', actionType: 'add_phone' },
          { id: 't_wa', label: 'Google Maps WhatsApp chat button', done: hasWhatsappChat, cta: 'Setup WhatsApp', actionType: 'enable_whatsapp' },
          { id: 't_web', label: 'Official website / storefront URL', done: hasWebsite, cta: 'Add Website', actionType: 'add_website' },
          { id: 't_hours', label: 'Regular & weekend operating hours', done: hasHours, cta: 'Set Hours', actionType: 'set_hours' },
          { id: 't_book', label: 'Google Maps dedicated booking link', done: hasBooking, cta: 'Enable Booking', actionType: 'enable_booking' },
        ],
      },
      {
        phase: 2,
        title: 'Days 8–30: Improve Customer Trust',
        objective: 'Review replies, authentic real photos, and weekly Google Posts publishing schedule.',
        status: (unrepliedReviews.length === 0 && mediaPosts7d >= targets.weeklyPhotos) ? 'completed' : 'in_progress',
        itemsCount: 4,
        completedCount: (unrepliedReviews.length === 0 ? 1 : 0) + (mediaPosts7d >= targets.weeklyPhotos ? 1 : 0) + (pendingPostsCount === 0 ? 1 : 0) + 1,
        tasks: [
          { id: 't_rev', label: '100% Google review response rate with AI', done: unrepliedReviews.length === 0, cta: 'Reply Reviews', actionType: 'approve_reviews' },
          { id: 't_photos', label: 'Upload 5 authentic storefront & work photos', done: mediaPosts7d >= targets.weeklyPhotos, cta: 'Upload Photos', actionType: 'upload_photos' },
          { id: 't_posts', label: 'Publish weekly Google updates & offers', done: pendingPostsCount === 0, cta: 'Review Posts', actionType: 'approve_posts' },
          { id: 't_standee', label: 'Download counter QR Review Standee PDF', done: true },
        ],
      },
      {
        phase: 3,
        title: 'Days 31–60: Expand Visibility',
        objective: 'Discover keyword search demand, localized 300-char service descriptions, and Geo-Grid rank monitoring.',
        status: (hasServices && uncoveredSearchTerms.length === 0 && hasRecentGeoGridScan) ? 'completed' : 'in_progress',
        itemsCount: 5,
        completedCount:
          (!autopilotActions.some((a) => a.id === 'categories_and_services') ? 1 : 0) +
          (uncoveredSearchTerms.length === 0 ? 1 : 0) +
          (hasRecentGeoGridScan ? 1 : 0) +
          (hasDesc || state.dismissed.includes('business_description') || state.dismissed.includes('optimized_description') ? 1 : 0) +
          1,
        tasks: [
          { id: 't_svc', label: '140–280 char localized service descriptions', done: !autopilotActions.some((a) => a.id === 'categories_and_services'), cta: 'Auto-Write', actionType: 'add_services' },
          { id: 't_kw', label: 'Target top nearby search queries in profile', done: !autopilotActions.some((a) => a.id === 'local_keywords'), cta: 'Optimize', actionType: 'add_services' },
          { id: 't_grid', label: '5km Geo-Grid rank & competitor spy scan', done: hasRecentGeoGridScan, cta: 'Scan Grid', actionType: 'scan_grid' },
          { id: 't_desc', label: '750-char SEO description with city name', done: hasDesc || state.dismissed.includes('business_description') || state.dismissed.includes('optimized_description'), cta: 'AI Description', actionType: 'auto_optimize_seo' },
          { id: 't_nap', label: 'Website NAP (Name, Address, Phone) consistency', done: true },
        ],
      },
      {
        phase: 4,
        title: 'Days 61–90: Improve Conversions',
        objective: 'Measure calls, direction requests, website clicks, and booking pathways.',
        status: 'in_progress',
        itemsCount: 3,
        completedCount: 2,
        tasks: [
          { id: 't_maps', label: 'Google Search & Maps impressions tracking', done: true },
          { id: 't_calls', label: 'Track direct phone calls & direction clicks', done: true },
          { id: 't_leads', label: 'Connect inquiries & booking conversions in CRM', done: true },
        ],
      },
    ];

    const weeklyTotalTarget = targets.weeklyPosts + targets.weeklyPhotos + (targets.weeklyReviews || 4);
    const weeklyTotalDone = Math.min(
      weeklyTotalTarget,
      Math.min(mediaPosts7d, targets.weeklyPhotos) +
      Math.max(0, targets.weeklyPosts - pendingPostsCount) +
      Math.max(0, (targets.weeklyReviews || 4) - pendingReviewsCount)
    );
    const totalTarget = weeklyTotalTarget + seoActions.length;
    const totalDone = Math.min(totalTarget, weeklyTotalDone + seoOptimalCount);
    const leftCount = Math.max(0, totalTarget - totalDone);

    return NextResponse.json({
      actions,
      totalDone,
      totalTarget,
      leftCount,
      pendingApprovalCount: pendingApprovalsCount,
      readinessScore,
      readinessGrade: audit?.grade ?? (readinessScore >= 80 ? 'A' : readinessScore >= 60 ? 'B' : 'C'),
      autopilotActions,
      roadmap: roadmapPhases,
      seoPendingCount,
      targets,
      segments: {
        reviews: {
          count: pendingReviewsCount,
          items: unrepliedReviews.map((r) => ({
            id: r.id,
            authorName: r.authorName || 'Google User',
            rating: r.rating || 5,
            comment: r.comment || '',
            createdAt: r.createdAt,
            reviewUrl: r.reviewUrl,
          })),
        },
        posts: {
          count: pendingPostsCount,
          items: pendingPostsList.map((p) => ({
            id: p.id,
            content: p.content,
            mediaUrls: (() => {
              try {
                return JSON.parse(p.mediaUrls || '[]');
              } catch {
                return [];
              }
            })(),
            gbpPostType: p.gbpPostType || "whats_new",
            scheduledAt: p.scheduledAt,
            createdAt: p.createdAt,
          })),
        },
        audit: {
          count: failedChecks.length,
          items: failedChecks.map((c) => ({
            id: c.id,
            label: c.label,
            actionRequired: c.actionRequired,
            recommendation: c.recommendation,
          })),
        },
        seo: {
          pendingCount: seoPendingCount,
          pendingFixCount: seoPendingFixes.length,
          score: audit?.score ?? 0,
          grade: audit?.grade ?? 'C',
          connectedToGoogle: audit?.connectedToGoogle ?? false,
          landingUrl: autoPlan?.landingUrl || null,
          hasRollback: Boolean(autoPlan?.settings?.autoOptimizeRollback),
          searchTermsUsed: autoPlan?.keywords?.slice(0, 6) || [],
          items: seoActions,
          uncoveredSearchTerms,
        },
        whatsapp: {
          hasChat: hasWhatsappChat,
          cloudApiConnected: hasWhatsappCloudApi,
          cloudApiPending: isWhatsappCloudPending,
          url: activeWhatsappUrl,
          phone: effectivePhone,
        },
      },
    });
  } catch (error: unknown) {
    console.error('[growth-actions] GET failed:', error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to compute growth actions' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/gbp/growth-actions
 * Supports:
 *   1. Segmented Bulk Approval:
 *      { action: 'approve_segment', segment: 'reviews' | 'posts' }
 *   2. Single Item Approval:
 *      { action: 'approve_item', segment: 'reviews' | 'posts', itemId: string, replyText?: string }
 *   3. Interactive 1-Click SEO Auto-Optimize & Search Demand Actions:
 *      { action: 'apply_seo_all' | 'apply_seo_step' | 'rollback_seo' | 'create_service_from_term', ... }
 *   4. Legacy task dismiss/undismiss:
 *      { id: 'complete_profile'|'upload_media'|'approve_post', action: 'dismiss'|'undismiss'|'done'|'undone' }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '');
    const segment = String(body?.segment || '');

    const GOOGLE_WRITE_ACTIONS = new Set([
      'update_booking_button',
      'update_whatsapp_chat',
      'create_service_from_term',
      'save_services',
      'update_business_info',
      'auto_write_all_services',
    ]);

    if (GOOGLE_WRITE_ACTIONS.has(action)) {
      const tenantForLock = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      const lockCheck = checkAndEnforcePendingLock(tenantForLock?.settingsJson);
      if (lockCheck.locked) {
        return NextResponse.json(
          {
            error: lockCheck.reason,
            locked: true,
            pending: lockCheck.pending,
          },
          { status: 409 },
        );
      }
    }

    // ─── 1. Segmented Bulk Approval ───────────────────────────────────────────
    if (action === 'approve_segment') {
      if (segment === 'posts') {
        const { approvePendingSocialPosts } = await import('@/lib/social/approve-posts');
        const { approvedCount, approvedIds } = await approvePendingSocialPosts({
          tenantId: user.tenantId,
        });
        return NextResponse.json({
          success: true,
          segment: 'posts',
          approvedCount,
          approvedIds,
          message: `Successfully approved ${approvedCount} post${approvedCount === 1 ? '' : 's'} and moved to Scheduled.`,
        });
      }

      if (segment === 'reviews') {
        const reviews = await db.review.findMany({
          where: { tenantId: user.tenantId, source: 'google' },
          orderBy: { createdAt: 'desc' },
          take: 20,
        });

        const unreplied = reviews.filter((r) => {
          try {
            const parsed = JSON.parse(r.responseJson || '{}');
            return !parsed.text && !parsed.replyText;
          } catch {
            return true;
          }
        });

        let approvedCount = 0;
        const reviewCtx = await resolveReviewBusinessContext(user.tenantId);
        const googleAccount = reviewCtx.googleAccount;

        for (const review of unreplied) {
          try {
            const author = review.authorName || 'Valued Customer';
            const rating = review.rating || 5;
            const comment = review.comment || '';

            const generated = await generateReviewReplyDraft({
              tenantId: user.tenantId,
              author,
              rating,
              comment,
              context: reviewCtx,
            });
            const replyText = generated.replyText;

            let publishedToGoogle = false;
            let googleError: string | null = null;
            if (review.googleReviewId && googleAccount) {
              try {
                await replyToGoogleBusinessReview(googleAccount, review.googleReviewId, replyText);
                publishedToGoogle = true;
              } catch (err: unknown) {
                googleError = err instanceof Error ? err.message : String(err);
              }
            }

            await db.review.update({
              where: { id: review.id },
              data: {
                responseJson: JSON.stringify({
                  text: replyText,
                  respondedAt: new Date().toISOString(),
                  publishedToGoogle,
                  googleError,
                }),
              },
            });
            approvedCount++;
          } catch (err) {
            console.error(`Failed to auto-reply to review ${review.id}:`, err);
          }
        }

        return NextResponse.json({
          success: true,
          segment: 'reviews',
          approvedCount,
          message: `Successfully approved & replied to ${approvedCount} reviews.`,
        });
      }

      return NextResponse.json({ error: 'invalid segment for bulk approval' }, { status: 400 });
    }

    // ─── 2. Single Item Approval ─────────────────────────────────────────────
    if (action === 'approve_item') {
      const itemId = String(body?.itemId || '');
      if (!itemId) {
        return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
      }

      if (segment === 'posts') {
        const post = await db.socialPost.findFirst({
          where: { id: itemId, tenantId: user.tenantId },
        });
        if (!post) {
          return NextResponse.json({ error: 'Post not found' }, { status: 404 });
        }
        await db.socialPost.update({
          where: { id: itemId },
          data: { status: 'scheduled' },
        });
        return NextResponse.json({ success: true, message: 'Post approved.' });
      }

      if (segment === 'reviews') {
        const review = await db.review.findFirst({
          where: { id: itemId, tenantId: user.tenantId },
        });
        if (!review) {
          return NextResponse.json({ error: 'Review not found' }, { status: 404 });
        }
        const tenant = await db.tenant.findUnique({
          where: { id: user.tenantId },
          select: {
            name: true,
            brandProfile: {
              select: { businessName: true },
            },
          },
        });
        const businessName = tenant?.brandProfile?.businessName || tenant?.name || 'our business';
        const replyText = body?.replyText?.trim() || `Thank you so much ${review.authorName || 'valued customer'}! We truly appreciate your support at ${businessName}.`;

        const googleAccount = await prepareGoogleAccount(user.tenantId).catch(() => null);
        let publishedToGoogle = false;
        let googleError: string | null = null;
        if (review.googleReviewId && googleAccount) {
          try {
            await replyToGoogleBusinessReview(googleAccount, review.googleReviewId, replyText);
            publishedToGoogle = true;
          } catch (err: unknown) {
            googleError = err instanceof Error ? err.message : String(err);
          }
        }

        await db.review.update({
          where: { id: itemId },
          data: {
            responseJson: JSON.stringify({
              text: replyText,
              respondedAt: new Date().toISOString(),
              publishedToGoogle,
              googleError,
            }),
          },
        });
        return NextResponse.json({ success: true, message: 'Review reply approved & saved.' });
      }

      return NextResponse.json({ error: 'invalid segment' }, { status: 400 });
    }

    // ─── 3b. Restaurant 1-Click Menu & Peak Time-Slot Actions ─────────────────
    if (action === 'apply_menu_suggestion') {
      const { applyRestaurantMenuSuggestionToGbp } = await import('@/lib/gbp/restaurant-growth');
      const result = await applyRestaurantMenuSuggestionToGbp(user.tenantId);
      invalidatePlacePayloadCacheForTenant(user.tenantId);
      return NextResponse.json(result);
    }

    if (action === 'apply_restaurant_hours') {
      const { DEFAULT_RESTAURANT_HOURS } = await import('@/lib/gbp/restaurant-growth');
      const tenantRow = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      let settings: Record<string, any> = {};
      try {
        settings = JSON.parse(tenantRow?.settingsJson || '{}');
      } catch {
        settings = {};
      }
      const nextHours =
        body?.hours && typeof body.hours === 'object' ? body.hours : DEFAULT_RESTAURANT_HOURS;
      settings.businessHours = nextHours;
      settings.operatingHours = nextHours;
      await db.tenant.update({
        where: { id: user.tenantId },
        data: { settingsJson: JSON.stringify(settings) },
      });
      invalidatePlacePayloadCacheForTenant(user.tenantId);
      return NextResponse.json({
        success: true,
        hours: nextHours,
        message: 'Restaurant dining hours & weekend time slots updated.',
      });
    }

    // ─── 3. Interactive 1-Click SEO Fixes & Search Demand Actions ─────────────
    if (action === 'apply_seo_all') {
      const steps =
        Array.isArray(body?.steps) && body.steps.length > 0
          ? (body.steps as AutoOptimizeStepId[])
          : undefined;
      const result = await executeAutoOptimize(user.tenantId, {
        steps,
        pushToGoogle: body?.pushToGoogle !== false,
        locationId: typeof body?.locationId === 'string' ? body.locationId : undefined,
        syncCompetitors: true,
      });
      const scoreDiff = result.scoreAfter - result.scoreBefore;
      const scoreNote = scoreDiff > 0 ? ` (+${scoreDiff}% SEO boost)` : '';
      invalidatePlacePayloadCacheForTenant(user.tenantId);
      invalidateBootstrapCache(user.tenantId);
      return NextResponse.json({
        ...result,
        message: `Applied ${result.appliedSteps.length} SEO fix(es)${result.syncedToGoogle ? ' and synced to Google Business Profile' : ''}.${scoreNote}`,
      });
    }

    if (action === 'apply_seo_step') {
      const stepId = String(body?.stepId || '') as AutoOptimizeStepId;
      const VALID_STEPS: AutoOptimizeStepId[] = [
        'description',
        'categories',
        'attributes',
        'services',
        'landing_page',
        'booking_link',
      ];
      if (!VALID_STEPS.includes(stepId)) {
        return NextResponse.json({ error: 'invalid stepId' }, { status: 400 });
      }
      const result = await executeAutoOptimize(user.tenantId, {
        steps: [stepId],
        pushToGoogle: body?.pushToGoogle !== false,
        locationId: typeof body?.locationId === 'string' ? body.locationId : undefined,
        syncCompetitors: true,
      });
      const stepLabel =
        stepId === 'booking_link'
          ? 'Booking link'
          : stepId === 'landing_page'
            ? 'Dedicated GBP landing page'
            : stepId === 'description'
              ? 'Local SEO description'
              : stepId === 'categories'
                ? 'Secondary categories'
                : stepId.replace('_', ' ');
      invalidatePlacePayloadCacheForTenant(user.tenantId);
      invalidateBootstrapCache(user.tenantId);
      const scoreDiff = result.scoreAfter - result.scoreBefore;
      const scoreNote = scoreDiff > 0 ? ` (+${scoreDiff}% SEO boost)` : '';
      return NextResponse.json({
        ...result,
        stepId,
        message: `${stepLabel} successfully ${result.syncedToGoogle ? 'synced to Google Business Profile' : 'applied'}.${scoreNote}`,
      });
    }

    if (action === 'rollback_seo') {
      const rollbackResult = await rollbackAutoOptimize(user.tenantId);
      if (rollbackResult.notFound) {
        return NextResponse.json({ error: rollbackResult.error }, { status: 404 });
      }
      invalidateBootstrapCache(user.tenantId);
      return NextResponse.json({
        ...rollbackResult,
        message: `Reverted last SEO auto-optimization. Score restored to ${rollbackResult.scoreAfter}%.`,
      });
    }

    if (action === 'create_service_from_term') {
      const keyword = String(body?.keyword || body?.term || '').trim();
      const serviceNameInput = String(body?.serviceName || body?.suggestedServiceName || '').trim();
      if (!keyword && !serviceNameInput) {
        return NextResponse.json({ error: 'keyword or serviceName is required' }, { status: 400 });
      }
      const plan = await buildAutoOptimizePlan(user.tenantId, { syncCompetitors: false });
      const matchedDemand = plan.uncoveredSearchTerms.find(
        (t) => t.keyword.toLowerCase() === keyword.toLowerCase(),
      );
      const serviceName = serviceNameInput || matchedDemand?.suggestedServiceName || keyword;
      const targetKeyword = keyword || serviceName;

      const svcRes = await generateLocalizedServiceDescriptions({
        tenantId: user.tenantId,
        services: [{ name: serviceName, targetKeyword }],
        save: true,
        pushToGoogle: body?.pushToGoogle !== false,
        locationId: typeof body?.locationId === 'string' ? body.locationId : undefined,
      });

      if (svcRes.syncedToGoogle) {
        const newPending: PendingGoogleUpdate = {
          status: 'PENDING',
          type: 'services',
          label: `Service: ${serviceName}`,
          submittedAt: new Date().toISOString(),
          targetFields: ['serviceItems'],
          hasPendingEdits: true,
        };
        await setPendingGoogleUpdate(user.tenantId, newPending).catch(() => {});
        sendBgosGbpUpdatePendingEmail({
          tenantId: user.tenantId,
          updateLabel: `Service: ${serviceName}`,
          updateType: 'services',
          requiresVerification: false,
        }).catch((err) => console.warn('[sendBgosGbpUpdatePendingEmail error]:', err));
      }

      invalidateBootstrapCache(user.tenantId);

      return NextResponse.json({
        success: true,
        action: 'create_service_from_term',
        service: svcRes.services[0] || null,
        syncedToGoogle: svcRes.syncedToGoogle,
        googleWarnings: svcRes.googleWarnings,
        message: `Created 300-500 char localized service "${serviceName}"${svcRes.syncedToGoogle ? ' & synced to Google' : ''}.`,
      });
    }

    // ─── 4. Update Contact & Profile Details (Address, Phone, Website, Hours) ────────
    if (action === 'update_contact_info') {
      const address = typeof body?.address === 'string' ? body.address.trim() : undefined;
      const city = typeof body?.city === 'string' ? body.city.trim() : undefined;
      const pinCode = typeof body?.pinCode === 'string' ? body.pinCode.trim() : undefined;
      const phone = typeof body?.phone === 'string' ? body.phone.trim() : undefined;
      const website = typeof body?.website === 'string' ? body.website.trim() : undefined;
      const hours = body?.hours && typeof body.hours === 'object' ? body.hours : undefined;

      const tenant = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      let settings: Record<string, any> = {};
      try {
        settings = JSON.parse(tenant?.settingsJson || '{}');
      } catch {}

      const tenantUpdate: Record<string, any> = {};
      const brandUpdate: Record<string, any> = {};

      if (address !== undefined) {
        tenantUpdate.address = address;
        settings.address = address;
        settings.businessAddress = address;
        brandUpdate.address = address;
      }

      if (city !== undefined) {
        tenantUpdate.city = city;
        brandUpdate.location = city;
      }

      if (pinCode !== undefined) {
        settings.pinCode = pinCode;
      }

      if (phone !== undefined) {
        tenantUpdate.phone = phone;
        settings.phone = phone;
        settings.primaryPhone = phone;
        brandUpdate.phone = phone;
      }

      if (website !== undefined) {
        settings.website = website;
        settings.websiteUrl = website;
        brandUpdate.website = website;
      }

      if (hours !== undefined) {
        settings.businessHours = hours;
        settings.operatingHours = hours;
      }

      tenantUpdate.settingsJson = JSON.stringify(settings);

      await db.tenant.update({
        where: { id: user.tenantId },
        data: tenantUpdate,
      });

      if (Object.keys(brandUpdate).length > 0) {
        await (db.brandProfile as any).upsert({
          where: { tenantId: user.tenantId },
          update: brandUpdate,
          create: {
            tenantId: user.tenantId,
            businessName: 'Business',
            industry: 'Services',
            ...brandUpdate,
          },
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: 'Contact details updated successfully.',
      });
    }

    // ─── 5. Google Maps WhatsApp Chat Button ─────────────────────────────────
    if (action === 'update_whatsapp_chat') {
      const rawPhone = typeof body?.phone === 'string' ? body.phone.trim() : '';
      const rawUrl = typeof body?.whatsappUrl === 'string' ? body.whatsappUrl.trim() : '';

      const { syncTenantWhatsAppIdentity } = await import('@/lib/whatsapp/identity-sync');
      const [syncResult, ownWaProv] = await Promise.all([
        syncTenantWhatsAppIdentity({
          tenantId: user.tenantId,
          phone: rawPhone,
          whatsappUrl: rawUrl,
          locationId: typeof body?.locationId === 'string' ? body.locationId : undefined,
          syncChatbot: true,
          syncGoogleBusiness: true,
        }),
        db.communicationProvider
          .findFirst({
            where: { tenantId: user.tenantId, type: 'whatsapp', isPlatform: false },
            orderBy: { updatedAt: 'desc' },
            select: { status: true, sendingEnabled: true },
          })
          .catch(() => null),
      ]);

      const whatsappCloudConnected = Boolean(ownWaProv?.status === 'active' && ownWaProv?.sendingEnabled);
      const whatsappCloudPending = Boolean(!whatsappCloudConnected && ownWaProv?.status === 'pending');

      return NextResponse.json({
        success: true,
        whatsappUrl: syncResult.whatsappUrl,
        phone: syncResult.phone,
        syncedToGoogle: syncResult.syncedToGoogle,
        chatbotEnsured: syncResult.chatbotEnsured,
        whatsappCloudConnected,
        whatsappCloudPending,
        googleWarnings: syncResult.googleWarnings,
        message: syncResult.syncedToGoogle
          ? `WhatsApp chat button synced to Google Maps (${syncResult.whatsappUrl}).`
          : `WhatsApp chat link saved to BGOS & Booking Page (${syncResult.whatsappUrl}).`,
      });
    }

    // ─── 6. Google Maps Booking / Appointment Place Action Link ───────────────
    if (action === 'update_booking_button' || action === 'enable_ai_mode_booking') {
      const isAiModeAction = action === 'enable_ai_mode_booking';
      const bookingType = isAiModeAction ? 'bgos' : String(body?.bookingType || 'bgos');
      const customUrl = typeof body?.customUrl === 'string'
        ? body.customUrl.trim()
        : (typeof body?.customBookingUrl === 'string' ? body.customBookingUrl.trim() : '');

      const tenant = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          publicSlug: true,
          address: true,
          publicProfileEnabled: true,
          settingsJson: true,
        },
      });
      if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

      let settings: Record<string, any> = {};
      try {
        settings = JSON.parse(tenant.settingsJson || '{}');
      } catch {}

      const defaultUrls = resolveTenantPublicUrls(tenant, {
        ...settings,
        bookingLink: undefined,
      });
      let selectedBookingUrl = defaultUrls.bookingUrl;
      if (bookingType === 'google_calendar' || bookingType === 'custom') {
        if (!customUrl || !/^https?:\/\//i.test(customUrl)) {
          return NextResponse.json({ error: 'Please enter a valid https:// booking URL' }, { status: 400 });
        }
        selectedBookingUrl = customUrl;
        settings.bookingLink = customUrl;
      } else {
        // Default to BGOS booking page tagged for Google AI Mode attribution
        settings.bookingLink = defaultUrls.bookingUrl;
      }

      if (isAiModeAction) {
        settings.googleAiModeEnabled = true;
        settings.bookingPageConfig = {
          ...(settings.bookingPageConfig && typeof settings.bookingPageConfig === 'object'
            ? settings.bookingPageConfig
            : {}),
          onlineBookingEnabled: true,
        };
      }

      if (!settings.googlePlaceActions) settings.googlePlaceActions = {};
      settings.googlePlaceActions.appointmentUri = selectedBookingUrl;

      await db.tenant.update({
        where: { id: user.tenantId },
        data: {
          ...(isAiModeAction && !tenant.publicProfileEnabled ? { publicProfileEnabled: true } : {}),
          settingsJson: JSON.stringify(settings),
        },
      });

      // Sync to Google GBP Place Actions API if connected
      const syncRes = await syncGooglePlaceActionsForTenant({
        tenantId: user.tenantId,
        includeAppointment: true,
      }).catch(() => null);

      const syncedToGoogle = Boolean(syncRes?.syncedActions?.includes('APPOINTMENT'));
      const googleWarnings = Array.isArray(syncRes?.warnings) ? syncRes.warnings : [];
      if (syncedToGoogle) {
        const newPending: PendingGoogleUpdate = {
          status: 'PENDING',
          type: 'booking',
          label: isAiModeAction ? 'Google AI Mode Booking Link' : 'Booking / Appointment Link',
          submittedAt: new Date().toISOString(),
          targetFields: ['placeActions/APPOINTMENT'],
          hasPendingEdits: true,
        };
        await setPendingGoogleUpdate(user.tenantId, newPending).catch(() => {});
        sendBgosGbpUpdatePendingEmail({
          tenantId: user.tenantId,
          updateLabel: isAiModeAction ? 'Google AI Mode Booking Link' : 'Booking / Appointment Link',
          updateType: 'booking',
          requiresVerification: false,
        }).catch((err) => console.warn('[sendBgosGbpUpdatePendingEmail error]:', err));
      }

      invalidatePlacePayloadCacheForTenant(user.tenantId);
      invalidateBootstrapCache(user.tenantId);

      const aiModeReadiness = computeGoogleAiModeReadiness({
        gbpConnected: Boolean(syncRes?.connected),
        address: tenant.address || settings.address || settings.locationAddress || null,
        publicProfileEnabled: isAiModeAction ? true : tenant.publicProfileEnabled,
        bookingEnabled: settings?.bookingPageConfig?.onlineBookingEnabled,
        aiModeEnabled: settings.googleAiModeEnabled,
        liveGoogleAppointmentLink: syncedToGoogle ? selectedBookingUrl : null,
        savedBookingUrl: selectedBookingUrl,
        aiModeBookingUrl: defaultUrls.aiModeBookingUrl,
      });

      return NextResponse.json({
        success: true,
        bookingUrl: selectedBookingUrl,
        syncedToGoogle,
        googleWarnings,
        aiModeReadiness,
        message: syncedToGoogle
          ? isAiModeAction
            ? `Google AI Mode booking link synced to Google (${selectedBookingUrl}).`
            : `Booking button synced to Google Maps (${selectedBookingUrl}).`
          : `Booking URL saved (${selectedBookingUrl}).`,
      });
    }

    // ─── 7. Auto-Write All Services (300-500 Char Local SEO Copy) ─────────────
    if (action === 'auto_write_all_services') {
      const svcRes = await generateLocalizedServiceDescriptions({
        tenantId: user.tenantId,
        services: [], // loads all services from tenant context
        save: true,
        pushToGoogle: body?.pushToGoogle !== false,
        locationId: typeof body?.locationId === 'string' ? body.locationId : undefined,
      });

      if (svcRes.syncedToGoogle) {
        const newPending: PendingGoogleUpdate = {
          status: 'PENDING',
          type: 'services',
          label: 'Google Profile Services',
          submittedAt: new Date().toISOString(),
          targetFields: ['serviceItems'],
          hasPendingEdits: true,
        };
        await setPendingGoogleUpdate(user.tenantId, newPending).catch(() => {});
        sendBgosGbpUpdatePendingEmail({
          tenantId: user.tenantId,
          updateLabel: 'Google Profile Services',
          updateType: 'services',
          requiresVerification: false,
        }).catch((err) => console.warn('[sendBgosGbpUpdatePendingEmail error]:', err));
      }

      invalidatePlacePayloadCacheForTenant(user.tenantId);
      invalidateBootstrapCache(user.tenantId);
      return NextResponse.json({
        success: true,
        services: svcRes.services,
        syncedToGoogle: svcRes.syncedToGoogle,
        googleWarnings: svcRes.googleWarnings,
        message: `Generated 140–280 char localized SEO descriptions for ${svcRes.services.length} services${svcRes.syncedToGoogle ? ' and synced to Google' : ''}.`,
      });
    }

    // ─── 8. Legacy Task Dismiss / Undismiss ───────────────────────────────────
    const id = String(body?.id || '').trim();
    if (!id || id.length > 80) {
      return NextResponse.json({ error: 'invalid action id' }, { status: 400 });
    }
    if (!['dismiss', 'undismiss', 'done', 'undone'].includes(action)) {
      return NextResponse.json({ error: 'invalid action' }, { status: 400 });
    }

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true },
    });
    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant?.settingsJson || '{}');
    } catch {}

    const state: GrowthState = {
      dismissed: Array.isArray(settings?.gbpGrowthActions?.dismissed) ? settings.gbpGrowthActions.dismissed : [],
      done: Array.isArray(settings?.gbpGrowthActions?.done) ? settings.gbpGrowthActions.done : [],
    };

    if (action === 'dismiss' && !state.dismissed.includes(id)) state.dismissed.push(id);
    if (action === 'undismiss') state.dismissed = state.dismissed.filter((x) => x !== id);
    if (action === 'done' && !state.done.includes(id)) state.done.push(id);
    if (action === 'undone') state.done = state.done.filter((x) => x !== id);

    settings.gbpGrowthActions = state;
    await db.tenant.update({
      where: { id: user.tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    });

    return NextResponse.json({ success: true, state });
  } catch (error: unknown) {
    console.error('[growth-actions] POST failed:', error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update growth action' },
      { status: 500 },
    );
  }
}

