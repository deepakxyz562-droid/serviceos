import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { computeGbpAudit } from '@/lib/gbp/audit';
import { isFoodBusinessCategory } from '@/lib/gbp/business-type';
import { countFoodMenuItems, normalizeFoodMenuDocument } from '@/lib/gbp/food-menu';
import { parseGbpProtectionState } from '@/lib/gbp/profile-protection';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { fetchGoogleBusinessPerformanceMetrics } from '@/lib/social/adapters/googlebusiness';

export type VirtualCmoActionKey =
  | 'open_geo_grid'
  | 'open_reviews'
  | 'open_protection'
  | 'open_food_menu'
  | 'open_posts'
  | 'open_settings';

export interface VirtualCmoActionLink {
  key: VirtualCmoActionKey;
  label: string;
}

export interface VirtualCmoContextSummary {
  business: {
    name: string;
    category: string;
    city: string;
    website: string;
    isRestaurant: boolean;
    foodMenuItemsCount: number;
    replyLanguage: string;
    protectionStatus: 'unconfigured' | 'protected' | 'drift_detected';
    protectionDriftCount: number;
  };
  audit: {
    score: number;
    grade: string;
    missingCount: number;
    topMissingChecks: Array<{ label: string; actionRequired: string }>;
    monthlyPace?: {
      postsLast30d: number;
      postsTarget: number;
      reviewsLast30d: number;
      reviewsTarget: number;
      photosLast30d: number;
      photosTarget: number;
    };
    suspensionRiskLevel: string;
    suspensionRiskScore: number;
    suspensionWarningsCount: number;
  };
  rankings: {
    trackedKeywordsCount: number;
    keywords: Array<{
      keyword: string;
      mapsRank: number | null;
      organicRank: number | null;
      aiOverviewCited: boolean | null;
    }>;
    recentGridScans: Array<{
      keyword: string;
      avgRank: number | null;
      top3Pct: number | null;
      gridSize: number;
      radiusKm: number | null;
    }>;
  };
  reviews: {
    sampleCount: number;
    avgRating: number | null;
    unrepliedCount: number;
    lowStarCount: number;
    recentSnippets: Array<{
      rating: number;
      comment: string;
      replied: boolean;
    }>;
  };
  performance30d: {
    totalViews: number;
    searchImpressions: number;
    mapsImpressions: number;
    callClicks: number;
    directionRequests: number;
    websiteClicks: number;
  } | null;
  suggestedPrompts: string[];
}

const ACTION_LABELS: Record<VirtualCmoActionKey, string> = {
  open_geo_grid: 'Inspect Geo-Grid & Keywords',
  open_reviews: 'Reply to Customer Reviews',
  open_protection: 'Review Profile Protection',
  open_food_menu: 'Edit Google Food Menu',
  open_posts: 'Create Google Update Post',
  open_settings: 'Optimize Business Profile',
};

function safeParseJsonObj(raw?: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

export async function buildVirtualCmoContext(tenantId: string): Promise<VirtualCmoContextSummary> {
  const loadTenantSafely = async (): Promise<any> => {
    try {
      return await db.tenant.findUnique({
        where: { id: tenantId },
        include: { brandProfile: true },
      });
    } catch {
      return await db.tenant
        .findUnique({
          where: { id: tenantId },
        })
        .catch(() => null);
    }
  };

  const [tenant, audit, rawKeywords, rawGridScans, reviews, googleAccount] = await Promise.all([
    loadTenantSafely(),
    computeGbpAudit(tenantId).catch(() => null),
    (db as any).trackedKeyword?.findMany
      ? (db as any).trackedKeyword
          .findMany({
            where: { tenantId },
            orderBy: { position: 'asc' },
            take: 10,
            select: {
              keyword: true,
              mapsRank: true,
              organicRank: true,
              aiOverviewCited: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    (db as any).rankGridScan?.findMany
      ? (db as any).rankGridScan
          .findMany({
            where: { tenantId, scanType: 'maps_grid' },
            orderBy: { createdAt: 'desc' },
            take: 6,
            select: {
              keyword: true,
              avgRank: true,
              top3Pct: true,
              gridSize: true,
              radiusKm: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    (db as any).review?.findMany
      ? (db as any).review
          .findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: 30,
            select: {
              rating: true,
              comment: true,
              responseJson: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    prepareGoogleAccount(tenantId).catch(() => null),
  ]);

  const settings = safeParseJsonObj(tenant?.settingsJson);
  const keywords =
    Array.isArray(rawKeywords) && rawKeywords.length > 0
      ? rawKeywords
      : Array.isArray(settings.trackedKeywords)
        ? settings.trackedKeywords
            .filter((k: any) => typeof k?.keyword === 'string' && k.keyword.trim())
            .slice(0, 10)
            .map((k: any) => ({
              keyword: String(k.keyword).trim(),
              mapsRank: typeof k.mapsRank === 'number' ? k.mapsRank : null,
              organicRank: typeof k.organicRank === 'number' ? k.organicRank : null,
              aiOverviewCited: typeof k.aiOverviewCited === 'boolean' ? k.aiOverviewCited : null,
            }))
        : [];
  const gridScans =
    Array.isArray(rawGridScans) && rawGridScans.length > 0
      ? rawGridScans
      : Array.isArray(settings.measuredGridScans)
        ? [...settings.measuredGridScans]
            .reverse()
            .slice(0, 6)
            .map((s: any) => ({
              keyword: String(s?.keyword || '').trim(),
              avgRank: typeof s?.avgRank === 'number' ? s.avgRank : null,
              top3Pct: typeof s?.top3Pct === 'number' ? s.top3Pct : null,
              gridSize: Number(s?.gridSize) === 5 ? 5 : 3,
              radiusKm: typeof s?.radiusKm === 'number' ? s.radiusKm : null,
            }))
            .filter((s: any) => s.keyword)
        : [];
  const category = String(
    settings.activeGbpCategory ||
      settings.category ||
      tenant?.brandProfile?.industry ||
      tenant?.industry ||
      'Local Business',
  ).trim();

  const isRestaurant = isFoodBusinessCategory({
    category,
    industry: tenant?.industry,
  });
  const foodMenuDoc = settings.foodMenu ? normalizeFoodMenuDocument(settings.foodMenu) : null;
  const foodMenuItemsCount = foodMenuDoc ? countFoodMenuItems(foodMenuDoc) : 0;
  const protection = parseGbpProtectionState(tenant?.settingsJson);

  let performance30d: VirtualCmoContextSummary['performance30d'] = null;
  if (googleAccount?.accessToken) {
    try {
      const perf = await Promise.race([
        fetchGoogleBusinessPerformanceMetrics(googleAccount),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      if (perf?.last30Days) {
        performance30d = {
          totalViews: Number(perf.last30Days.totalViews || 0),
          searchImpressions: Number(perf.last30Days.searchImpressions || 0),
          mapsImpressions: Number(perf.last30Days.mapsImpressions || 0),
          callClicks: Number(perf.last30Days.callClicks || 0),
          directionRequests: Number(perf.last30Days.directionRequests || 0),
          websiteClicks: Number(perf.last30Days.websiteClicks || 0),
        };
      }
    } catch {
      performance30d = null;
    }
  }

  let ratingSum = 0;
  let unrepliedCount = 0;
  let lowStarCount = 0;
  const recentSnippets: VirtualCmoContextSummary['reviews']['recentSnippets'] = [];

  for (const rev of reviews) {
    ratingSum += Number(rev.rating || 0);
    if (Number(rev.rating || 0) <= 3) {
      lowStarCount++;
    }
    const respObj = safeParseJsonObj(rev.responseJson);
    const hasReply = Boolean(typeof respObj.text === 'string' && respObj.text.trim());
    if (!hasReply) unrepliedCount++;
    if (recentSnippets.length < 8 && (rev.comment || '').trim()) {
      recentSnippets.push({
        rating: rev.rating,
        comment: String(rev.comment).replace(/\s+/g, ' ').trim().slice(0, 180),
        replied: hasReply,
      });
    }
  }

  const missingChecks = (audit?.checks || [])
    .filter((c) => !c.passed)
    .slice(0, 5)
    .map((c) => ({
      label: c.label,
      actionRequired: c.actionRequired,
    }));

  const suggestedPrompts: string[] = [
    'Give me my Top 3 marketing actions for this week',
    'Analyze my Geo-Grid rankings & tell me how to enter Top 3',
  ];
  if (protection.drifts.length > 0) {
    suggestedPrompts.unshift(
      `What changed on my Google Profile (${protection.drifts.length} alert) and should I revert it?`,
    );
  }
  if (unrepliedCount > 0) {
    suggestedPrompts.push(`How should I handle my ${unrepliedCount} unreplied customer reviews?`);
  } else {
    suggestedPrompts.push('Summarize my customer review sentiment & trust gaps');
  }
  if (isRestaurant) {
    suggestedPrompts.push(
      foodMenuItemsCount > 0
        ? `How can I optimize my ${foodMenuItemsCount} Google Food Menu items for local discovery?`
        : 'What should I add to my Google Food Menu to attract more diners?',
    );
  } else {
    suggestedPrompts.push('Why are my Google Maps calls or direction clicks low and how do I lift them?');
  }

  return {
    business: {
      name: String(tenant?.brandProfile?.businessName || tenant?.name || 'Your Business').trim(),
      category,
      city: String(tenant?.city || '').trim(),
      website: String(tenant?.website || '').trim(),
      isRestaurant,
      foodMenuItemsCount,
      replyLanguage: String(settings.replyLanguage || 'English').trim(),
      protectionStatus: protection.status,
      protectionDriftCount: protection.drifts.length,
    },
    audit: {
      score: audit?.score ?? 0,
      grade: audit?.grade ?? 'C',
      missingCount: audit?.missingCount ?? missingChecks.length,
      topMissingChecks: missingChecks,
      monthlyPace: audit?.monthlyPace,
      suspensionRiskLevel: audit?.suspensionShield?.riskLevel || 'unknown',
      suspensionRiskScore: audit?.suspensionShield?.safetyScore ?? 0,
      suspensionWarningsCount:
        (audit?.suspensionShield?.criticalCount ?? 0) + (audit?.suspensionShield?.warningCount ?? 0),
    },
    rankings: {
      trackedKeywordsCount: keywords.length,
      keywords,
      recentGridScans: gridScans,
    },
    reviews: {
      sampleCount: reviews.length,
      avgRating: reviews.length > 0 ? Number((ratingSum / reviews.length).toFixed(2)) : null,
      unrepliedCount,
      lowStarCount,
      recentSnippets,
    },
    performance30d,
    suggestedPrompts: suggestedPrompts.slice(0, 4),
  };
}

function buildActionLinks(keys: string[]): VirtualCmoActionLink[] {
  const valid = new Set<VirtualCmoActionKey>([
    'open_geo_grid',
    'open_reviews',
    'open_protection',
    'open_food_menu',
    'open_posts',
    'open_settings',
  ]);
  const seen = new Set<VirtualCmoActionKey>();
  const out: VirtualCmoActionLink[] = [];
  for (const raw of keys) {
    const clean = String(raw || '').trim() as VirtualCmoActionKey;
    if (!valid.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push({ key: clean, label: ACTION_LABELS[clean] });
  }
  return out.slice(0, 3);
}

export function buildDeterministicVirtualCmoFallback(
  context: VirtualCmoContextSummary,
  language: 'English' | 'Hindi',
): { reply: string; actions: VirtualCmoActionLink[] } {
  const actions: VirtualCmoActionKey[] = [];
  if (context.business.protectionDriftCount > 0) actions.push('open_protection');
  if (context.reviews.unrepliedCount > 0) actions.push('open_reviews');
  if (context.rankings.trackedKeywordsCount > 0 || context.rankings.recentGridScans.length > 0) {
    actions.push('open_geo_grid');
  }
  if (context.business.isRestaurant && context.business.foodMenuItemsCount === 0) {
    actions.push('open_food_menu');
  }
  if (actions.length < 2) actions.push('open_settings');

  if (language === 'Hindi') {
    const lines = [
      `**${context.business.name}** के लिए लाइव प्रोफ़ाइल सारांश:`,
      `• GBP हेल्थ स्कोर: **${context.audit.score}/100 (${context.audit.grade})**`,
      `• समीक्षाएँ: ${context.reviews.avgRating !== null ? `औसत ${context.reviews.avgRating}★` : 'अभी सीमित डेटा'} (${context.reviews.unrepliedCount} बिना उत्तर वाली समीक्षाएँ)`,
    ];
    if (context.business.protectionDriftCount > 0) {
      lines.push(
        `• ⚠️ Profile Protection अलर्ट: लाइव Google प्रोफ़ाइल में ${context.business.protectionDriftCount} अनधिकृत बदलाव दिखे हैं — कृपया पहले इन्हें जांचें/रिवर्ट करें।`,
      );
    }
    if (context.audit.topMissingChecks.length > 0) {
      lines.push(
        `• अगली प्राथमिकता: ${context.audit.topMissingChecks
          .slice(0, 2)
          .map((c) => c.label)
          .join(', ')} को पूरा करें।`,
      );
    }
    return {
      reply: lines.join('\n'),
      actions: buildActionLinks(actions),
    };
  }

  const lines = [
    `Here is your grounded growth plan for **${context.business.name}** (${context.business.category}):`,
    `1. **Profile Health (${context.audit.score}/100, Grade ${context.audit.grade})**: ${
      context.audit.topMissingChecks.length > 0
        ? `Fix ${context.audit.topMissingChecks
            .slice(0, 2)
            .map((c) => c.label)
            .join(' & ')}.`
        : 'Core completeness checks are passing.'
    }`,
    `2. **Reviews & Trust**: ${
      context.reviews.unrepliedCount > 0
        ? `You have **${context.reviews.unrepliedCount} unreplied review(s)** out of the latest ${context.reviews.sampleCount}. Replying within 24 hours lifts local conversion.`
        : `All ${context.reviews.sampleCount} recent reviews are answered${
            context.reviews.avgRating !== null ? ` (${context.reviews.avgRating}★ avg)` : ''
          }. Keep requesting fresh customer feedback weekly.`
    }`,
    `3. **Maps Discovery & Activity**: ${
      context.performance30d
        ? `Last 30 days recorded **${context.performance30d.totalViews} views**, **${context.performance30d.callClicks} calls**, and **${context.performance30d.directionRequests} direction requests**.`
        : 'Publish weekly Google posts and fresh photos to boost Google Maps engagement.'
    }`,
  ];
  if (context.business.protectionDriftCount > 0) {
    lines.unshift(
      `⚠️ **Immediate Security Alert**: ${context.business.protectionDriftCount} unapproved edit(s) detected on your live Google Profile. Revert them in Profile Protection first.`,
    );
  }

  return {
    reply: lines.join('\n\n'),
    actions: buildActionLinks(actions),
  };
}

export async function generateVirtualCmoReply(params: {
  tenantId: string;
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  language?: string;
}): Promise<{
  reply: string;
  actions: VirtualCmoActionLink[];
  context: VirtualCmoContextSummary;
  provider?: string;
  model?: string;
}> {
  const context = await buildVirtualCmoContext(params.tenantId);
  const cleanQuestion = String(params.message || '').trim().slice(0, 1200);
  const preferredLang: 'English' | 'Hindi' =
    String(params.language || context.business.replyLanguage || '').toLowerCase() === 'hindi'
      ? 'Hindi'
      : 'English';

  const safeHistory = (Array.isArray(params.history) ? params.history : [])
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0,
    )
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 1000),
    }));

  const systemPrompt = [
    `You are the BGOS Virtual CMO — an executive Local SEO & Google Business Profile advisor for "${context.business.name}".`,
    `Answer the business owner's question using ONLY the verified live workspace metrics below.`,
    `STRICT RULES:`,
    `1. Never fabricate metrics, rankings, review quotes, or views not present in LIVE_CONTEXT. If a metric is null/empty, state clearly that it is not measured yet.`,
    `2. Be specific, practical, and concise (under 220 words unless asked for deeper detail). Focus on highest-ROI actions for this exact business.`,
    `3. Respond in ${preferredLang === 'Hindi' ? 'clear, natural Hindi (Devanagari script)' : 'clear, direct English'}.`,
    `4. Return ONLY valid JSON with shape: { "reply": string, "actionKeys": Array<"open_geo_grid"|"open_reviews"|"open_protection"|"open_food_menu"|"open_posts"|"open_settings"> }. Pick 1-3 relevant actionKeys (never invent keys; only suggest "open_food_menu" if isRestaurant is true).`,
    ``,
    `LIVE_CONTEXT:`,
    JSON.stringify(context),
  ].join('\n');

  try {
    const aiRes = await callAI({
      messages: [
        { role: 'system', content: systemPrompt },
        ...safeHistory,
        { role: 'user', content: cleanQuestion },
      ],
      temperature: 0.35,
      maxTokens: 700,
      json: true,
      usageContext: {
        tenantId: params.tenantId,
        feature: 'virtual_cmo_chat',
      },
    });

    const parsed = safeParseJsonObj(aiRes.content);
    const replyText =
      typeof parsed.reply === 'string' && parsed.reply.trim().length > 10
        ? parsed.reply.trim()
        : aiRes.content.trim();
    const rawKeys = Array.isArray(parsed.actionKeys) ? (parsed.actionKeys as string[]) : [];
    const filteredKeys = context.business.isRestaurant
      ? rawKeys
      : rawKeys.filter((k) => k !== 'open_food_menu');

    return {
      reply: replyText,
      actions: buildActionLinks(filteredKeys.length > 0 ? filteredKeys : ['open_geo_grid', 'open_reviews']),
      context,
      provider: aiRes.provider,
      model: aiRes.model,
    };
  } catch (err) {
    console.warn('[virtual-cmo] falling back to deterministic summary:', err);
    const fallback = buildDeterministicVirtualCmoFallback(context, preferredLang);
    return {
      reply: fallback.reply,
      actions: fallback.actions,
      context,
      provider: 'deterministic-fallback',
    };
  }
}
