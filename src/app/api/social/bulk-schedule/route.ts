import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { bulkScheduleSocialPosts } from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** POST /api/social/bulk-schedule — authenticated BGOS bulk post scheduler */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user || !user.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const gate = await requireBgosEntitled(user);
    if (!gate.ok && gate.response) return gate.response;

    const body = (await request.json()) as { posts?: unknown[] };
    const result = await bulkScheduleSocialPosts(
      user.tenantId,
      user.id,
      Array.isArray(body.posts) ? (body.posts as never[]) : [],
    );
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Bulk schedule failed' },
      { status: 400 },
    );
  }
}
