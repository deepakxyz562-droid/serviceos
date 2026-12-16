import { NextRequest, NextResponse } from 'next/server';
import { hasScope, requireApiKey } from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import {
  createOrScheduleSocialPost,
  listTenantSocialPosts,
} from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** GET /api/v1/social/posts — list social posts */
export async function GET(request: NextRequest) {
  const [user, errRes] = await requireApiKey(request, 'social:read');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
  if (!gate.ok && gate.response) return gate.response;

  const { searchParams } = new URL(request.url);
  const data = await listTenantSocialPosts(user.tenantId, {
    status: searchParams.get('status') || undefined,
    platform: searchParams.get('platform') || undefined,
    limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : undefined,
    page: searchParams.get('page') ? Number(searchParams.get('page')) : undefined,
  });

  return NextResponse.json(data);
}

/** POST /api/v1/social/posts — create, schedule, or publish a social post */
export async function POST(request: NextRequest) {
  const [user, errRes] = await requireApiKey(request, 'social:write');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  try {
    const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
    if (!gate.ok && gate.response) return gate.response;

    const body = (await request.json()) as Record<string, unknown>;
    if (body.publishNow && !hasScope(user, 'social:publish')) {
      return NextResponse.json(
        { error: 'Insufficient permissions. Required scope: social:publish' },
        { status: 403 },
      );
    }

    const result = await createOrScheduleSocialPost(user.tenantId, user.userId, {
      content: String(body.content || ''),
      platforms: Array.isArray(body.platforms) ? body.platforms.map(String) : undefined,
      accountIds: Array.isArray(body.accountIds) ? body.accountIds.map(String) : undefined,
      mediaUrls: Array.isArray(body.mediaUrls) ? body.mediaUrls.map(String) : undefined,
      linkUrl: typeof body.linkUrl === 'string' ? body.linkUrl : undefined,
      scheduledAt: typeof body.scheduledAt === 'string' ? body.scheduledAt : undefined,
      publishNow: Boolean(body.publishNow),
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create post' },
      { status: 400 },
    );
  }
}
