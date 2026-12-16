import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { bulkScheduleSocialPosts } from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** POST /api/v1/social/bulk-schedule — schedule up to 50 posts in one request */
export async function POST(request: NextRequest) {
  const [user, errRes] = await requireApiKey(request, 'social:write');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  try {
    const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
    if (!gate.ok && gate.response) return gate.response;

    const body = (await request.json()) as { posts?: unknown[] };
    const result = await bulkScheduleSocialPosts(
      user.tenantId,
      user.userId,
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
