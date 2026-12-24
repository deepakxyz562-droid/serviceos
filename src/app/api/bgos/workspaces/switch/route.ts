import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthUser,
  getRefreshSessionMetadata,
  setAuthCookies,
} from '@/lib/auth';
import {
  issueSessionForSwitchedWorkspace,
  listUserBgosWorkspaces,
  parseWorkspaceJson,
  switchUserBgosWorkspace,
} from '@/lib/bgos-workspaces';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.id || user.role === 'customer') {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId.trim() : '';
    if (!workspaceId) {
      return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
    }

    const switched = await switchUserBgosWorkspace(user.id, workspaceId);
    if (!switched) {
      return NextResponse.json(
        { error: 'Workspace not found or access denied' },
        { status: 404 },
      );
    }

    const metadata = await getRefreshSessionMetadata(request);
    const [session, workspaces] = await Promise.all([
      issueSessionForSwitchedWorkspace(switched.authUser, metadata),
      listUserBgosWorkspaces(
        user.id,
        switched.workspace.id,
        switched.tenant.id,
        { includeLiveActivity: false },
      ),
    ]);

    const settings = parseWorkspaceJson(switched.tenant.settingsJson);
    const hasOnboardingOrGbp = Boolean(
      settings.boundGbpLocationId ||
      settings.activeGbpLocationId ||
      settings.bgosOnboardingCompleted ||
      switched.tenant.onboardingCompleted ||
      switched.productWorkspace?.onboardingCompleted,
    );

    const response = NextResponse.json(
      {
        success: true,
        onboardingRequired: !hasOnboardingOrGbp,
        workspace: workspaces.find((w) => w.workspaceId === switched.workspace.id) || null,
        workspaces,
        ...session,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );

    setAuthCookies(response.cookies, session, request);
    return response;
  } catch (err) {
    console.error('[api/bgos/workspaces/switch POST]', err);
    return NextResponse.json({ error: 'Failed to switch business workspace' }, { status: 500 });
  }
}
