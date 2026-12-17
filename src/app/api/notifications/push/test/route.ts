import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isWebPushConfigured } from '@/lib/notifications';
import { sendWebPushToUserWithDiagnostics } from '@/lib/web-push-send';

export const dynamic = 'force-dynamic';

/**
 * POST /api/notifications/push/test
 *
 * Send a real test Web Push notification to all of the current user's active
 * push subscriptions. Used by the settings card / debug UI so a user can
 * confirm end-to-end that VAPID + subscription + service worker + push
 * delivery are all wired up correctly.
 *
 * No request body. The payload is hard-coded here so the endpoint can't be
 * abused to send arbitrary messages.
 *
 * Responses:
 *   200 { ok: true, result }            — push fan-out completed (check
 *                                         result.sent / result.failed for
 *                                         per-device outcome; result.devices
 *                                         has per-subscription diagnostics)
 *   401 { error: 'Authentication required' }
 *   400 { error: 'Tenant context required' }
 *   503 { error: 'Web Push is not configured...', result } — missing/bad VAPID
 *   500 { error: 'Failed to send test push' }              — unexpected error
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }
    if (!user.tenantId) {
      return NextResponse.json(
        { error: 'Tenant context required' },
        { status: 400 }
      );
    }

    const activeSubs = await db.pushSubscription.findMany({
      where: { userId: user.id, isActive: true },
      select: { endpoint: true },
    });
    const hasExpoSub = activeSubs.some((s) => s.endpoint.startsWith('expo://'));

    if (activeSubs.length === 0 && !isWebPushConfigured()) {
      return NextResponse.json(
        { error: 'Push notifications are not configured on the server (missing VAPID keys)' },
        { status: 503 }
      );
    }

    // Use the diagnostics variant so the response includes per-device
    // outcomes (endpoint preview, HTTP status, error body). This is what
    // makes "Failed to send test push" debuggable — the UI can show
    // exactly which device failed and the push service's error reason.
    const result = await sendWebPushToUserWithDiagnostics(user.id, user.tenantId, {
      title: 'Fieseros Test Notification',
      body: 'If you can see this, push notifications are working correctly!',
      url: '/',
      tag: 'fieseros-test-push',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    });

    if (result.notConfigured) {
      return NextResponse.json(
        {
          error: 'Web Push not configured',
          result,
          // configError carries the specific reason (missing key vs
          // malformed key) so the UI can show a precise message.
          configError: result.configError,
        },
        { status: 503 }
      );
    }

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error('[push/test] POST failed:', error);
    return NextResponse.json(
      { error: 'Failed to send test push' },
      { status: 500 }
    );
  }
}
