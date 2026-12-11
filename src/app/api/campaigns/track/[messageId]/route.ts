import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * GET /api/campaigns/track/[messageId]?to=https://...
 * Records click attribution on a CampaignMessage and increments the parent Campaign clickedCount,
 * then redirects the user safely to the destination URL.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ messageId: string }> },
) {
  const { messageId } = await params;
  const rawTo = request.nextUrl.searchParams.get('to') || 'https://bgos.site';
  let safeUrl = 'https://bgos.site';
  try {
    const parsed = new URL(rawTo);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      safeUrl = parsed.toString();
    }
  } catch { /* keep fallback */ }

  if (messageId) {
    try {
      const msg = await db.campaignMessage.findUnique({ where: { id: messageId } }).catch(() => null);
      if (msg && !msg.clickedAt) {
        await db.campaignMessage.update({
          where: { id: msg.id },
          data: { clickedAt: new Date(), status: msg.status === 'sent' || msg.status === 'delivered' || msg.status === 'read' ? 'clicked' : msg.status },
        });
        await db.campaign.update({
          where: { id: msg.campaignId },
          data: { clickedCount: { increment: 1 } },
        });
      }
    } catch (err) {
      console.warn('[campaigns/track] Non-fatal tracking error:', err);
    }
  }

  return NextResponse.redirect(safeUrl, { status: 302 });
}
