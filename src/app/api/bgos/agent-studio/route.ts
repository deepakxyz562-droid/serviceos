import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  addBgosKnowledgeItem,
  deleteBgosKnowledgeItem,
  getBgosAgentStudioConfig,
  saveBgosAgentStudioPatch,
  toggleBgosKnowledgeItem,
  type BgosAgentPersona,
  type BgosKnowledgeSourceType,
} from '@/lib/bgos/agent-studio';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const config = await getBgosAgentStudioConfig(user.tenantId);
    return NextResponse.json(config);
  } catch (err) {
    console.error('[bgos/agent-studio] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load Agent Studio config' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      persona?: Partial<BgosAgentPersona>;
      testMode?: boolean;
      toggleKnowledgeId?: string;
      enabled?: boolean;
    };

    if (body.toggleKnowledgeId && typeof body.enabled === 'boolean') {
      const item = await toggleBgosKnowledgeItem(
        user.tenantId,
        body.toggleKnowledgeId,
        body.enabled,
      );
      return NextResponse.json({ item });
    }

    const updated = await saveBgosAgentStudioPatch(user.tenantId, {
      persona: body.persona,
      testMode: body.testMode,
    });
    return NextResponse.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update Agent Studio';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      sourceType?: BgosKnowledgeSourceType;
      title?: string;
      content?: string;
      question?: string;
      url?: string;
    };

    const item = await addBgosKnowledgeItem(user.tenantId, {
      sourceType: body.sourceType || 'text',
      title: body.title || '',
      content: body.content,
      question: body.question,
      url: body.url,
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to add knowledge item';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const deleted = await deleteBgosKnowledgeItem(user.tenantId, id);
    if (!deleted) {
      return NextResponse.json({ error: 'Knowledge item not found' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error('[bgos/agent-studio] DELETE failed:', err);
    return NextResponse.json({ error: 'Failed to delete knowledge item' }, { status: 500 });
  }
}
