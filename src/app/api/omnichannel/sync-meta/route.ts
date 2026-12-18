import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { syncMetaInboxForTenant } from '@/lib/meta/meta-inbox-bridge';

export const dynamic = 'force-dynamic';

/**
 * POST /api/omnichannel/sync-meta
 * Pulls Facebook Messenger DMs, Instagram DMs, historical UnifiedMessage DMs,
 * and Facebook/Instagram Comments into the BGOS Unified Inbox.
 */
export async function POST() {
  try {
    const authUser = await getAuthUser();
    if (!authUser?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const summary = await syncMetaInboxForTenant(authUser.tenantId);
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    console.error('[omnichannel/sync-meta] failed:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Meta inbox sync failed' },
      { status: 500 },
    );
  }
}
