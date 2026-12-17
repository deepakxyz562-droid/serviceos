import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { db } from '@/lib/db';

async function resolveTenantOwnerPhone(tenantId: string): Promise<string | null> {
  try {
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { whatsappPhone: true, phone: true },
    });
    const raw = (tenant?.whatsappPhone || tenant?.phone || '').trim();
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 10 ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Send Friday Weekly Google Business Performance Report on WhatsApp.
 */
export async function sendWeeklyGbpWhatsAppReport(params: {
  tenantId: string;
  businessName: string;
  ownerPhone?: string | null;
  newReviewsCount: number;
  repliedCount: number;
  avgRating: string;
  responseRate: number;
}): Promise<{ sent: boolean }> {
  const to = (params.ownerPhone || '').trim() || (await resolveTenantOwnerPhone(params.tenantId));
  if (!to) return { sent: false };

  const lines = [
    `📊 *Weekly Google Business Report — ${params.businessName}*`,
    ``,
    `⭐ New Reviews this week: *${params.newReviewsCount}*${params.newReviewsCount > 0 ? ` (${params.avgRating}★ avg)` : ''}`,
    `💬 Replies published: *${params.repliedCount}/${params.newReviewsCount}* (${params.responseRate}% response rate)`,
    ``,
    params.newReviewsCount > params.repliedCount
      ? `Reply *"reply reviews"* here anytime to auto-reply to pending reviews.`
      : `Your Google profile is active & up to date! 🚀`,
  ];

  const res = await sendWhatsAppMessage({
    to,
    message: lines.join('\n'),
    tenantId: params.tenantId,
  }).catch(() => ({ success: false }));

  return { sent: Boolean(res?.success) };
}

/**
 * Send instant WhatsApp alert when new Google reviews are synced/auto-replied.
 */
export async function sendNewReviewWhatsAppAlert(params: {
  tenantId: string;
  businessName: string;
  newReviewsCount: number;
  autoRepliesCount: number;
}): Promise<{ sent: boolean }> {
  if (params.newReviewsCount <= 0) return { sent: false };
  const to = await resolveTenantOwnerPhone(params.tenantId);
  if (!to) return { sent: false };

  const msg =
    params.autoRepliesCount > 0
      ? `⭐ *${params.newReviewsCount} new Google review(s)* received for *${params.businessName}* and *${params.autoRepliesCount}* were auto-replied! Reply *"reply reviews"* to view or reply to any remaining.`
      : `⭐ *${params.newReviewsCount} new Google review(s)* received for *${params.businessName}*! Reply *"reply reviews"* here to post an AI reply in 1 tap.`;

  const res = await sendWhatsAppMessage({
    to,
    message: msg,
    tenantId: params.tenantId,
  }).catch(() => ({ success: false }));

  return { sent: Boolean(res?.success) };
}
