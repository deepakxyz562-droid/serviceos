import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { db } from '@/lib/db';

/**
 * POST /api/v1/whatsapp/send
 * Public API endpoint authenticated via `x-api-key` header (scope: `whatsapp:send` or `*`).
 * Sends text, approved Meta templates, interactive lists/buttons, catalogs, or Meta Flows.
 */
export async function POST(request: NextRequest) {
  const [apiUser, errorRes] = await requireApiKey(request, 'whatsapp:send');
  if (errorRes || !apiUser) return errorRes!;
  if (!apiUser.tenantId) {
    return NextResponse.json({ error: 'API key has no associated tenant' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const to = String(body.to || '').trim();
  const message = String(body.message || body.templateName || '').trim();
  if (!to || !message) {
    return NextResponse.json({ error: 'to and message (or templateName) are required' }, { status: 400 });
  }

  const result = await sendWhatsAppMessage({
    tenantId: apiUser.tenantId,
    to,
    message,
    type: body.type || (body.templateName ? 'template' : 'text'),
    templateName: typeof body.templateName === 'string' ? body.templateName : undefined,
    templateLanguage: typeof body.templateLanguage === 'string' ? body.templateLanguage : 'en_US',
    templateComponents: Array.isArray(body.templateComponents) ? body.templateComponents : undefined,
    mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
    mediaFilename: typeof body.mediaFilename === 'string' ? body.mediaFilename : undefined,
    interactiveButtons: Array.isArray(body.interactiveButtons) ? body.interactiveButtons : undefined,
    interactiveHeader: typeof body.interactiveHeader === 'string' ? body.interactiveHeader : undefined,
    interactiveFooter: typeof body.interactiveFooter === 'string' ? body.interactiveFooter : undefined,
    interactiveList: body.interactiveList && typeof body.interactiveList === 'object' ? body.interactiveList : undefined,
    catalogMessage: body.catalogMessage && typeof body.catalogMessage === 'object' ? body.catalogMessage : undefined,
    flowMessage: body.flowMessage && typeof body.flowMessage === 'object' ? body.flowMessage : undefined,
    orderDetails: body.orderDetails && typeof body.orderDetails === 'object' ? body.orderDetails : undefined,
  });

  if (result.success) {
    await db.timelineEvent.create({
      data: {
        tenantId: apiUser.tenantId,
        customerId: to,
        eventType: 'message',
        title: 'Public API WhatsApp Message Sent',
        description: message.slice(0, 200),
        actorId: apiUser.userId,
        actorType: 'api',
        metadataJson: JSON.stringify({ apiKeyId: apiUser.apiKeyId, messageId: result.messageId }),
      },
    }).catch(() => null);
  }

  return NextResponse.json(result, { status: result.success ? 200 : 400 });
}
