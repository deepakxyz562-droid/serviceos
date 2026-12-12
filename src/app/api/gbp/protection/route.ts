import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import {
  acceptLiveGbpProtectionChanges,
  disableGbpProtectionForTenant,
  enableGbpProtectionForTenant,
  parseGbpProtectionState,
  revertGbpProtectionDrift,
  runGbpProtectionCheckForTenant,
  type GbpProtectionField,
} from '@/lib/gbp/profile-protection';

export const dynamic = 'force-dynamic';

/**
 * GET /api/gbp/protection?checkNow=true
 * Returns the workspace's Google Profile Protection Lock state and optionally runs
 * a live diff check against Google Business Profile.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const checkNow = request.nextUrl.searchParams.get('checkNow') === 'true';
    if (checkNow) {
      const state = await runGbpProtectionCheckForTenant(user.tenantId, {
        forceRefresh: true,
        notifyOnDrift: false,
      });
      return NextResponse.json({ protection: state });
    }

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true },
    });
    const protection = parseGbpProtectionState(tenant?.settingsJson);
    return NextResponse.json({ protection });
  } catch (error) {
    console.error('[api/gbp/protection] GET failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load profile protection status' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/gbp/protection
 * Body: { action: 'enable_lock' | 'disable' | 'check_now' | 'accept_live' | 'revert_drift', fields?: GbpProtectionField[] }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      fields?: GbpProtectionField[];
    };
    const action = String(body.action || '').trim();

    if (action === 'enable_lock') {
      const protection = await enableGbpProtectionForTenant(user.tenantId);
      return NextResponse.json({
        success: true,
        message: 'Google Profile Protection enabled. Verified details are locked as your baseline.',
        protection,
      });
    }

    if (action === 'disable') {
      const protection = await disableGbpProtectionForTenant(user.tenantId);
      return NextResponse.json({
        success: true,
        message: 'Google Profile Protection paused.',
        protection,
      });
    }

    if (action === 'check_now') {
      const protection = await runGbpProtectionCheckForTenant(user.tenantId, {
        forceRefresh: true,
        notifyOnDrift: false,
      });
      return NextResponse.json({
        success: true,
        message:
          protection.drifts.length > 0
            ? `Detected ${protection.drifts.length} unapproved change(s) on your live Google profile.`
            : 'No unauthorized changes detected. Live Google listing matches your protected baseline.',
        protection,
      });
    }

    if (action === 'accept_live') {
      const protection = await acceptLiveGbpProtectionChanges(user.tenantId);
      return NextResponse.json({
        success: true,
        message: 'Live Google Business Profile values saved as your new protected baseline.',
        protection,
      });
    }

    if (action === 'revert_drift') {
      const { state, appliedMasks, warnings } = await revertGbpProtectionDrift(
        user.tenantId,
        Array.isArray(body.fields) ? body.fields : undefined,
      );
      return NextResponse.json({
        success: true,
        appliedMasks,
        warnings,
        message:
          appliedMasks.length > 0
            ? 'Verified business details pushed back to Google Business Profile.'
            : warnings[0] || 'No revert changes were applied.',
        protection: state,
      });
    }

    return NextResponse.json(
      { error: 'Unsupported action. Use enable_lock, disable, check_now, accept_live, or revert_drift.' },
      { status: 400 },
    );
  } catch (error) {
    console.error('[api/gbp/protection] POST failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Profile protection update failed' },
      { status: 500 },
    );
  }
}
