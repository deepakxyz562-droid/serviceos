import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { listTenantSocialAccounts } from '@/lib/social/social-service';

export const dynamic = 'force-dynamic';

/** GET /api/v1/social/accounts — list connected social accounts & platform availability */
export async function GET(request: NextRequest) {
  const [user, errRes] = await requireApiKey(request, 'social:read');
  if (errRes || !user) return errRes!;
  if (!user.tenantId) {
    return NextResponse.json({ error: 'API key has no associated workspace.' }, { status: 400 });
  }

  const gate = await requireBgosEntitled({ id: user.userId, tenantId: user.tenantId });
  if (!gate.ok && gate.response) return gate.response;

  const data = await listTenantSocialAccounts(user.tenantId);
  return NextResponse.json(data);
}
