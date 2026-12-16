import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { publishTenantSocialPost } from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** POST /api/v1/social/posts/[id]/publish — publish a post immediately */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const [user, errRes] = await requireApiKey(request, 'social:publish');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  try {
    const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
    if (!gate.ok && gate.response) return gate.response;

    const { id } = await context.params;
    const result = await publishTenantSocialPost(user.tenantId, id);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to publish post' },
      { status: 400 },
    );
  }
}
