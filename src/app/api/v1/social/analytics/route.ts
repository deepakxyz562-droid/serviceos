import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { getTenantSocialAnalytics } from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** GET /api/v1/social/analytics — aggregated social analytics */
export async function GET(request: NextRequest) {
  const [user, errRes] = await requireApiKey(request, 'social:analytics');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
  if (!gate.ok && gate.response) return gate.response;

  const { searchParams } = new URL(request.url);
  const rawRange = searchParams.get('dateRange');
  const dateRange =
    rawRange === '7d' || rawRange === '30d' || rawRange === '90d' ? rawRange : '30d';
  const platform = searchParams.get('platform') || undefined;

  const data = await getTenantSocialAnalytics(user.tenantId, { dateRange, platform });
  return NextResponse.json(data);
}
