import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { canAccessConversation, canUseInbox } from '@/lib/conversation-access';

const DEFAULT_CUSTOM_FIELDS = [
  { id: 'source', name: 'Source', type: 'text' },
  { id: 'interestedIn', name: 'Interested In', type: 'text' },
  { id: 'preferredDate', name: 'Preferred Date', type: 'text' },
  { id: 'address', name: 'Address', type: 'text' },
  { id: 'notes', name: 'Notes', type: 'text' },
];

async function findOrCreateContactForConversation(conv: {
  tenantId: string | null;
  workspaceId: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  customerName: string | null;
}, createIfMissing: boolean) {
  if (!conv.tenantId) return null;
  const digits = (conv.customerPhone || '').replace(/\D/g, '');
  const tail = digits.length >= 10 ? digits.slice(-10) : digits;

  let contact = await db.contact.findFirst({
    where: {
      tenantId: conv.tenantId,
      OR: [
        ...(conv.customerPhone ? [{ phone: conv.customerPhone }] : []),
        ...(tail.length >= 8 ? [{ phone: { endsWith: tail } }] : []),
        ...(conv.customerEmail ? [{ email: conv.customerEmail }] : []),
      ],
    },
  }).catch(() => null);

  if (!contact && createIfMissing) {
    const parts = (conv.customerName || conv.customerPhone || 'Customer').trim().split(/\s+/);
    contact = await db.contact.create({
      data: {
        tenantId: conv.tenantId,
        workspaceId: conv.workspaceId || null,
        firstName: parts[0] || 'Customer',
        lastName: parts.slice(1).join(' ') || null,
        phone: conv.customerPhone || null,
        email: conv.customerEmail || null,
        source: 'inbox',
      },
    }).catch(() => null);
  }
  return contact;
}

/**
 * GET /api/omnichannel/conversations/[id]/crm
 * Returns persisted contact tags, custom field definitions & values, and recent timeline events.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await getAuthUser();
  if (!canUseInbox(auth)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;

  const conv = await db.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      conversationId: true,
      tenantId: true,
      workspaceId: true,
      customerPhone: true,
      customerEmail: true,
      customerName: true,
      customerId: true,
    },
  });
  if (!conv || !canAccessConversation(auth, conv)) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
  }

  const [contact, tenant, events] = await Promise.all([
    findOrCreateContactForConversation(conv, false),
    conv.tenantId
      ? db.tenant.findUnique({ where: { id: conv.tenantId }, select: { settingsJson: true } })
      : null,
    conv.tenantId
      ? db.timelineEvent.findMany({
          where: {
            tenantId: conv.tenantId,
            ...(conv.customerPhone ? { customerId: conv.customerPhone } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
        }).catch(() => [])
      : [],
  ]);

  let fieldDefs = DEFAULT_CUSTOM_FIELDS;
  try {
    const settings = JSON.parse(tenant?.settingsJson || '{}');
    if (Array.isArray(settings?.preferences?.customFields) && settings.preferences.customFields.length > 0) {
      const merged = [...DEFAULT_CUSTOM_FIELDS];
      for (const f of settings.preferences.customFields) {
        if (f?.name && !merged.some((m) => m.name.toLowerCase() === String(f.name).toLowerCase())) {
          merged.push({
            id: String(f.id || f.name).replace(/[^a-z0-9_]/gi, '_'),
            name: String(f.name),
            type: String(f.type || 'text'),
          });
        }
      }
      fieldDefs = merged;
    }
  } catch {}

  let customFields: Record<string, string> = {};
  try {
    customFields = JSON.parse(contact?.customFieldsJson || '{}');
  } catch {}

  let tags: string[] = [];
  if (contact) {
    const contactTags = await db.contactTag.findMany({
      where: { contactId: contact.id },
      select: { tagId: true },
    }).catch(() => []);
    if (contactTags.length > 0) {
      const tagRows = await db.tag.findMany({
        where: { id: { in: contactTags.map((ct) => ct.tagId) } },
        select: { name: true },
      }).catch(() => []);
      tags = tagRows.map((t) => t.name);
    }
  }

  return NextResponse.json({
    contactId: contact?.id || null,
    tags,
    fieldDefs,
    customFields,
    events,
  });
}

/**
 * PATCH /api/omnichannel/conversations/[id]/crm
 * Persists tags and/or customFields for this conversation's Contact in DB.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await getAuthUser();
  if (!canUseInbox(auth)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;

  const conv = await db.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      conversationId: true,
      tenantId: true,
      workspaceId: true,
      customerPhone: true,
      customerEmail: true,
      customerName: true,
    },
  });
  if (!conv || !canAccessConversation(auth, conv)) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const contact = await findOrCreateContactForConversation(conv, true);
  if (!contact || !conv.tenantId) {
    return NextResponse.json({ error: 'Could not resolve contact record' }, { status: 400 });
  }

  if (body.customFields && typeof body.customFields === 'object') {
    let existing: Record<string, any> = {};
    try { existing = JSON.parse(contact.customFieldsJson || '{}'); } catch {}
    await db.contact.update({
      where: { id: contact.id },
      data: {
        customFieldsJson: JSON.stringify({ ...existing, ...body.customFields }),
      },
    });
  }

  if (Array.isArray(body.tags)) {
    const cleanNames = Array.from(
      new Set(body.tags.map((t: unknown) => String(t || '').trim()).filter(Boolean)),
    ).slice(0, 50);

    await db.contactTag.deleteMany({ where: { contactId: contact.id } }).catch(() => null);
    for (const tagName of cleanNames) {
      let tag = await db.tag.findFirst({
        where: { tenantId: conv.tenantId, name: tagName },
      });
      if (!tag) {
        tag = await db.tag.create({
          data: {
            tenantId: conv.tenantId,
            workspaceId: conv.workspaceId || null,
            name: tagName,
            color: '#10b981',
          },
        });
      }
      await db.contactTag.create({
        data: { contactId: contact.id, tagId: tag.id },
      }).catch(() => null);
    }
  }

  return NextResponse.json({ success: true, contactId: contact.id });
}
