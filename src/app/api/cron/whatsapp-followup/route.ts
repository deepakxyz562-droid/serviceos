import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/cron-auth';
import { processWhatsAppInactivityFollowups } from '@/lib/whatsapp/inactivity-followup';
import { processBgosConciergeDrips } from '@/lib/bgos/whatsapp-concierge-drip';
import { processDueWhatsappDripsForTenant } from '@/lib/whatsapp/drip-campaigns';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * POST /api/cron/whatsapp-followup
 * Scans quiet WhatsApp customer chats (based on tenant delay, default 2h) and sends context-aware follow-up nudges,
 * plus processes BGOS Growth Concierge timed drips and multi-day WhatsApp drip campaigns.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = verifyCronAuth(request);
    if (!auth.ok) return auth.response;

    const [result, conciergeDrip, waConfigs] = await Promise.all([
      processWhatsAppInactivityFollowups(),
      processBgosConciergeDrips(),
      db.whatsAppConfig.findMany({ where: { isActive: true }, select: { tenantId: true }, take: 200 }).catch(() => []),
    ]);

    let dripSentCount = 0;
    for (const cfg of waConfigs) {
      if (!cfg.tenantId) continue;
      const d = await processDueWhatsappDripsForTenant(cfg.tenantId).catch(() => ({ sentCount: 0 }));
      dripSentCount += d.sentCount;
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result,
      conciergeDrip,
      dripSentCount,
    });
  } catch (error: unknown) {
    console.error('[cron/whatsapp-followup] Error running inactivity cron:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Inactivity followup cron failed' },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}
