import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  BGOS_CONCIERGE_CHANNEL,
  parseConciergeState,
} from '@/lib/bgos/whatsapp-concierge-state';
import { createWhatsappGbpConnectToken } from '@/lib/bgos/whatsapp-gbp-token';

export const dynamic = 'force-dynamic';

/**
 * GET /c/[code]
 * Short 1-tap redirect from WhatsApp "Select Business" CTA button into
 * Google Business Profile OAuth (`/api/bgos/whatsapp-gbp-connect`).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const cleanCode = (code || '').replace(/[^a-zA-Z0-9_-]/g, '');

  if (!cleanCode) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  const conv = await db.conversation
    .findFirst({
      where: {
        channel: BGOS_CONCIERGE_CHANNEL,
        metadataJson: { contains: `"connectCode":"${cleanCode}"` },
      },
      select: {
        tenantId: true,
        customerPhone: true,
        customerName: true,
        metadataJson: true,
      },
    })
    .catch(() => null);

  if (!conv || !conv.customerPhone || !conv.tenantId) {
    return new NextResponse(
      `<!DOCTYPE html><html><head><title>Link Expired</title></head>
      <body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc">
        <div style="max-width:420px;padding:28px;background:#fff;border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,0.08);text-align:center">
          <h2 style="margin:0 0 8px;color:#0f172a">Link Expired</h2>
          <p style="margin:0;color:#475569;font-size:14px">Please reply <b>"hi"</b> on WhatsApp to get a fresh Select Business link.</p>
        </div>
      </body></html>`,
      { status: 404, headers: { 'Content-Type': 'text/html' } },
    );
  }

  const state = parseConciergeState(conv.metadataJson);
  if (state.connectCode !== cleanCode) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  const token = createWhatsappGbpConnectToken({
    phone: conv.customerPhone,
    name: conv.customerName || undefined,
    conciergeTenantId: conv.tenantId,
  });

  const forwardedHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const forwardedProto =
    request.headers.get('x-forwarded-proto') ||
    (forwardedHost?.startsWith('localhost') ? 'http' : 'https');
  const base = (
    process.env.BGOS_PUBLIC_URL ||
    (forwardedHost ? `${forwardedProto}://${forwardedHost}` : request.nextUrl.origin)
  ).replace(/\/+$/, '');

  return NextResponse.redirect(
    `${base}/api/bgos/whatsapp-gbp-connect?token=${encodeURIComponent(token)}`,
  );
}
