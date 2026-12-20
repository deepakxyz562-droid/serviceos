import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getMetaReplyFlowConfig,
  saveMetaReplyFlowConfig,
  type MetaCommentReplyFlowConfig,
  type MetaDmReplyFlowConfig,
} from '@/lib/meta/reply-flow-config';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const config = await getMetaReplyFlowConfig(user.tenantId);
    return NextResponse.json(config);
  } catch (err) {
    console.error('[omnichannel/reply-flows] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load reply flow settings' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      comment?: Partial<MetaCommentReplyFlowConfig>;
      dm?: Partial<MetaDmReplyFlowConfig>;
    };
    const updated = await saveMetaReplyFlowConfig(user.tenantId, body);
    return NextResponse.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save reply flow settings';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
