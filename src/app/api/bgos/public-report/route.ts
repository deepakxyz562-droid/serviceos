import { NextRequest, NextResponse } from 'next/server';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  loadSharedBusinessReport,
  sanitizePublicAuditReportInput,
  saveSharedBusinessReport,
} from '@/lib/bgos-public-report';

export const dynamic = 'force-dynamic';

const reportLimiter = new RateLimiter(15 * 60 * 1000, 25);

export async function GET(request: NextRequest) {
  const id = (request.nextUrl.searchParams.get('id') || '').trim();
  const loaded = await loadSharedBusinessReport(id);
  if (loaded.status === 'not_found') {
    return NextResponse.json({ error: 'Report not found.' }, { status: 404 });
  }
  if (loaded.status === 'expired') {
    return NextResponse.json({ error: 'This shared report link has expired.' }, { status: 410 });
  }
  return NextResponse.json({ report: loaded.report });
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(reportLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const sanitized = sanitizePublicAuditReportInput(body);
  if (!sanitized) {
    return NextResponse.json({ error: 'Business name is required to create a report.' }, { status: 400 });
  }

  await saveSharedBusinessReport(sanitized);

  return NextResponse.json({
    id: sanitized.id,
    reportUrl: `https://bgos.site/tools/report/${sanitized.id}`,
    path: `/tools/report/${sanitized.id}`,
    expiresAt: sanitized.expiresAt,
  });
}
