import { googleReviewScope } from '@/lib/social/google-review-scope';
import { db } from '@/lib/db';
import { CI } from '@/lib/db-utils';
import { getAuthUser } from '@/lib/auth';
import { hasRole } from '@/lib/auth/permissions';
import { toIsoStringSafe } from '@/lib/safe-date';
import { parseReviewFlagReport } from '@/lib/reviews/report-review';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

type ReviewCountsSummary = {
  all: number;
  fiveStars: number;
  fourStars: number;
  threeStars: number;
  critical: number;
  needsReply: number;
  replied: number;
};

const REVIEW_COUNTS_CACHE = new Map<string, { data: ReviewCountsSummary; expiresAt: number }>();
const REVIEW_COUNTS_TTL_MS = 60_000;

function getCachedReviewCounts(key: string): ReviewCountsSummary | null {
  const hit = REVIEW_COUNTS_CACHE.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    REVIEW_COUNTS_CACHE.delete(key);
    return null;
  }
  return hit.data;
}

function setCachedReviewCounts(key: string, data: ReviewCountsSummary): void {
  if (REVIEW_COUNTS_CACHE.size >= 500) {
    const oldest = REVIEW_COUNTS_CACHE.keys().next().value;
    if (oldest !== undefined) REVIEW_COUNTS_CACHE.delete(oldest);
  }
  REVIEW_COUNTS_CACHE.set(key, { data, expiresAt: Date.now() + REVIEW_COUNTS_TTL_MS });
}

// GET /api/reviews — List reviews with filters
//
// Customer sessions: scoped to the logged-in customer's own reviews
// (where.customerId = user.id). tenantId is skipped for customers — if
// Customer.workspaceId is null (broken Customer→Workspace→Tenant chain),
// tenantId can't be resolved and the review list would return empty.
//
// PERMISSION GATE (Phase 1.4): when a non-customer caller passes
// `?employeeId=X`, they must hold one of the Reviews-tab roles
// (owner/admin/manager). Without this gate, any tenant member could read
// any other employee's reviews by simply passing `?employeeId=...`.
// Self-access (an employee reading their own reviews) is allowed.
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Customers don't need a tenantId — they're scoped by customerId.
    if (user.role !== 'customer' && !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const source = searchParams.get('source');
    const employeeId = searchParams.get('employeeId');
    const customerIdParam = searchParams.get('customerId');
    const minRating = searchParams.get('minRating');
    const search = searchParams.get('search');
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1') || 1);
    const limit = Math.min(500, Math.max(1, Number.parseInt(searchParams.get('limit') || '50') || 50));
    const sortBy = ['createdAt', 'rating', 'updatedAt'].includes(searchParams.get('sortBy') || '') ? searchParams.get('sortBy')! : 'createdAt';
    const sortOrder = searchParams.get('sortOrder') || 'desc';

    const where: Record<string, unknown> = {};

    // Customers: scope by customerId (privacy + resilience).
    // Admins/employees: scope by tenantId (+ optional customerId filter).
    if (user.role === 'customer') {
      where.customerId = user.id;
    } else {
      where.tenantId = user.tenantId;
      if (customerIdParam) where.customerId = customerIdParam;

      const profileId = searchParams.get('profileId');
      if (source === 'google' || (profileId && profileId !== 'all' && !source)) {
        where.AND = [await googleReviewScope(user.tenantId!, profileId && profileId !== 'all' ? profileId : undefined)];
      }
    }

    if (status) {
      const statuses = status.split(',');
      if (statuses.length === 1) {
        where.status = statuses[0];
      } else {
        where.status = { in: statuses };
      }
    }
    const sourceList = source && source !== 'all'
      ? source.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    if (sourceList.length === 1) {
      where.source = sourceList[0];
    } else if (sourceList.length > 1) {
      where.source = { in: sourceList };
    }
    if (employeeId) where.employeeId = employeeId;
    if (minRating) where.rating = { gte: parseInt(minRating) };

    // PERMISSION GATE: cross-employee review reads require the Reviews-tab
    // role lane (owner/admin/manager). Self-access is allowed — an employee
    // reading their own reviews via ?employeeId=<their own id> is permitted.
    // Customer sessions are scoped by `where.customerId = user.id` above, so
    // they cannot read other employees' reviews regardless of this gate.
    if (
      employeeId &&
      user.role !== 'customer' &&
      employeeId !== user.employeeId &&
      !hasRole(user, ['owner', 'admin', 'manager'])
    ) {
      return NextResponse.json(
        { error: 'Forbidden — insufficient role to read other employees\' reviews' },
        { status: 403 }
      );
    }

    if (search) {
      where.OR = [
        { comment: { contains: search, ...CI } },
      ];
    }

    // A review needs a reply if:
    // 1) For Google reviews: its reply has NOT been confirmed published to Google.
    // 2) For internal/other reviews: it has no text reply at all.
    // We use a clean top-level NOT filter so both Postgres/SQLite and the Supabase REST
    // adapter evaluate it correctly without corrupting nested PostgREST operators.
    if (searchParams.get('needsReply') === 'true') {
      where.NOT = {
        responseJson: {
          contains: source === 'google' ? '"publishedToGoogle":true' : '"text":',
        },
      };
    }
    if (searchParams.get('countOnly') === 'true') {
      return NextResponse.json({ total: await db.review.count({ where }) });
    }

    // Compute rating breakdown across all reviews with a single lightweight projection
    // (avoids PostgREST PGRST123 groupBy fallback's 10+ sequential count queries).
    const skipCounts = searchParams.get('skipCounts') === 'true';
    const isNeedsReplyOnly = searchParams.get('needsReply') === 'true';
    const profileIdParam = searchParams.get('profileId') || 'all';
    let counts: ReviewCountsSummary | undefined;

    if (!skipCounts) {
      const countsCacheKey =
        user.role === 'customer'
          ? `cust:${user.id}:${source || 'all'}`
          : `t:${user.tenantId}:${source || 'all'}:${profileIdParam}`;
      const cachedCounts = getCachedReviewCounts(countsCacheKey);
      if (cachedCounts) {
        counts = cachedCounts;
      } else {
        try {
          const scopeConditions = Array.isArray(where.AND)
            ? (where.AND as Array<Record<string, unknown>>).filter((c: any) => !c.OR)
            : [];

          const baseWhere: Record<string, unknown> = user.role === 'customer'
            ? { customerId: user.id }
            : {
                tenantId: user.tenantId,
                ...(sourceList.length === 1
                  ? { source: sourceList[0] }
                  : sourceList.length > 1
                    ? { source: { in: sourceList } }
                    : {}),
                ...(scopeConditions.length > 0 ? { AND: scopeConditions } : {}),
              };

          const allRows = await db.review.findMany({
            where: baseWhere,
            select: { rating: true, responseJson: true },
            take: 2500,
          });

          const rCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
          let needsReplyTotal = 0;
          const replyMarker = source === 'google' ? '"publishedToGoogle":true' : '"text":';
          for (const row of allRows) {
            const r = Math.min(5, Math.max(1, Math.round(Number(row.rating) || 5)));
            rCounts[r] = (rCounts[r] || 0) + 1;
            const rawJson = typeof row.responseJson === 'string' ? row.responseJson : '';
            if (!rawJson.includes(replyMarker)) {
              needsReplyTotal += 1;
            }
          }
          const allTotal = allRows.length;
          counts = {
            all: allTotal,
            fiveStars: rCounts[5] || 0,
            fourStars: rCounts[4] || 0,
            threeStars: rCounts[3] || 0,
            critical: (rCounts[1] || 0) + (rCounts[2] || 0),
            needsReply: needsReplyTotal,
            replied: Math.max(0, allTotal - needsReplyTotal),
          };
          setCachedReviewCounts(countsCacheKey, counts);
        } catch (countErr) {
          console.warn('[api/reviews] Error computing rating counts summary:', countErr);
        }
      }
    }

    // When fetching page 1 of Google reviews sorted by newest date, widen the DB read
    // slightly before slicing so reviews with newer googleCreateTime are not clipped behind
    // older reviews that had a later DB createdAt timestamp.
    const shouldPreSortWiden =
      source === 'google' && sortBy === 'createdAt' && page === 1 && limit < 80;
    const dbTake = shouldPreSortWiden ? Math.min(80, Math.max(limit * 2, limit)) : limit;

    const canReuseCountsTotal =
      Boolean(counts) && !status && !employeeId && !customerIdParam && !minRating && !search;
    const [reviews, total] = await Promise.all([
      db.review.findMany({
        where,
        orderBy: { [sortBy]: sortOrder === 'desc' ? 'desc' : 'asc' },
        skip: (page - 1) * limit,
        take: dbTake,
      }),
      canReuseCountsTotal
        ? Promise.resolve(isNeedsReplyOnly ? counts!.needsReply : counts!.all)
        : db.review.count({ where }),
    ]);

    const normalizedReviews = reviews.map((review: any) => {
      const normalizedCreatedAt = toIsoStringSafe(review?.createdAt);
      const flagReport = parseReviewFlagReport(review?.responseJson);
      if (typeof review.responseJson === 'string' && review.responseJson) {
        try {
          const parsed = JSON.parse(review.responseJson);
          const createIso = toIsoStringSafe(
            review?.source === 'google' ? parsed?.googleCreateTime : parsed?.metaCreateTime,
          );
          if (createIso) {
            return {
              ...review,
              flagReport,
              createdAt: createIso,
              createTime: createIso,
              ...(review?.source === 'google'
                ? {
                    googleUpdateTime:
                      toIsoStringSafe(parsed?.googleUpdateTime) ||
                      (typeof parsed?.googleUpdateTime === 'string' ? parsed.googleUpdateTime : undefined),
                  }
                : {}),
            };
          }
        } catch {}
      }
      if (normalizedCreatedAt && normalizedCreatedAt !== review?.createdAt) {
        return {
          ...review,
          flagReport,
          createdAt: normalizedCreatedAt,
        };
      }
      return flagReport ? { ...review, flagReport } : review;
    });

    if (sortBy === 'createdAt') {
      const dir = sortOrder === 'desc' ? -1 : 1;
      normalizedReviews.sort((a: any, b: any) => {
        const ta = new Date(a?.createTime || a?.createdAt || 0).getTime() || 0;
        const tb = new Date(b?.createTime || b?.createdAt || 0).getTime() || 0;
        return (ta - tb) * dir;
      });
    }

    const needsReplyFiltered =
      searchParams.get('needsReply') === 'true'
        ? normalizedReviews.filter((review: any) => {
            try {
              const parsed =
                typeof review?.responseJson === 'string'
                  ? JSON.parse(review.responseJson || '{}')
                  : review?.responseJson || {};
              const txt = parsed?.text || parsed?.replyText;
              if (!txt || typeof txt !== 'string' || !txt.trim()) return true;
              if (review?.source === 'google') {
                return parsed?.publishedToGoogle !== true;
              }
              if ((review?.source === 'facebook' || review?.source === 'instagram') && parsed?.metaReplyTargetId) {
                return parsed?.publishedToMeta !== true;
              }
              return false;
            } catch {
              return true;
            }
          })
        : normalizedReviews;

    const finalReviews = shouldPreSortWiden ? needsReplyFiltered.slice(0, limit) : needsReplyFiltered;

    const totalFiltered =
      searchParams.get('needsReply') === 'true'
        ? Math.max(finalReviews.length, total - (normalizedReviews.length - needsReplyFiltered.length))
        : total;

    return NextResponse.json(
      {
        reviews: finalReviews,
        ...(counts ? { counts } : {}),
        pagination: {
          page,
          limit,
          total: totalFiltered,
          totalPages: Math.ceil(totalFiltered / limit),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Error fetching reviews:', error);
    return NextResponse.json(
      { error: 'Failed to fetch reviews' },
      { status: 500 }
    );
  }
}

// POST /api/reviews — Create review
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const {
      rating,
      comment,
      authorName,
      jobId,
      customerId,
      employeeId,
      source,
      status,
      npsScore,
      responseJson,
      googleReviewId,
      reviewUrl,
    } = body;

    if (source === 'google' || googleReviewId) {
      return NextResponse.json({ error: 'Google reviews must be imported through Google sync. Use manual source for customer feedback.' }, { status: 400 });
    }

    if (rating === undefined || rating === null) {
      return NextResponse.json(
        { error: 'Rating is required' },
        { status: 400 }
      );
    }

    // All fields written here exist on the Review model (see prisma/schema.prisma —
    // PHASE-1-SCHEMA added authorName, source, status, responseJson, externalUrl,
    // npsScore, googleReviewId, reviewUrl). `externalUrl` is intentionally not
    // exposed via this API — it's a schema-level alias of `reviewUrl` reserved
    // for future import-from-Google workflows.
    const review = await db.review.create({
      data: {
        rating: parseInt(String(rating)),
        comment: comment || null,
        authorName: authorName || null,
        jobId: jobId || null,
        customerId: customerId || null,
        employeeId: employeeId || null,
        source: source || 'internal',
        status: status || 'published',
        npsScore: npsScore ? parseInt(String(npsScore)) : null,
        responseJson: responseJson || '{}',
        googleReviewId: googleReviewId || null,
        reviewUrl: reviewUrl || null,
        tenantId: user.tenantId,
      },
    });

    return NextResponse.json(review, { status: 201 });
  } catch (error) {
    console.error('Error creating review:', error);
    return NextResponse.json(
      { error: 'Failed to create review' },
      { status: 500 }
    );
  }
}
