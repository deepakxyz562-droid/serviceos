import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { addContactsToGroup } from '@/lib/contact-links';
import { syncPersonToCrmGroups } from '@/lib/crm-group-sync';

type Params = { params: Promise<{ id: string }> };

// GET /api/groups/[id]/contacts — paginated list of contacts in this group
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const tenantId = user.tenantId || 'default';
    const { id } = await params;

    const group = await db.group.findFirst({ where: { id, tenantId } });
    if (!group) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50', 10)));
    const search = searchParams.get('search')?.trim().toLowerCase();

    // Flat two-step query (Supabase-adapter safe — no nested include/where)
    const links = await db.contactGroup.findMany({
      where: { groupId: id },
      orderBy: { addedAt: 'desc' },
      select: { contactId: true, addedAt: true, addedById: true },
      take: 500,
    });

    const linkMap = new Map(links.map((l) => [l.contactId, l]));
    const contactIds = Array.from(linkMap.keys());

    const contacts = contactIds.length > 0
      ? await db.contact.findMany({
          where: { id: { in: contactIds }, tenantId },
        })
      : [];

    const filtered = contacts.filter((c) => {
      if (!search) return true;
      return (
        (c.name || '').toLowerCase().includes(search) ||
        (c.phone || '').toLowerCase().includes(search) ||
        (c.email || '').toLowerCase().includes(search) ||
        (c.company || '').toLowerCase().includes(search)
      );
    });

    const total = filtered.length;
    const skip = (page - 1) * limit;
    const paged = filtered.slice(skip, skip + limit);

    const data = paged.map((c) => {
      const link = linkMap.get(c.id);
      return {
        addedAt: link?.addedAt ?? c.createdAt,
        addedById: link?.addedById ?? null,
        ...c,
      };
    });

    return NextResponse.json({
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    });
  } catch (error) {
    console.error('Error fetching group contacts:', error);
    return NextResponse.json(
      { error: 'Failed to fetch group contacts' },
      { status: 500 }
    );
  }
}

// POST /api/groups/[id]/contacts — add existing Contact IDs or Lead/Customer members to group
// Body: { contactIds?: string[], members?: Array<{ name: string; phone?: string; email?: string; source?: string }> }
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const tenantId = user.tenantId || 'default';
    const { id } = await params;

    const group = await db.group.findFirst({ where: { id, tenantId } });
    if (!group) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const body = await request.json();
    const contactIds = Array.isArray(body?.contactIds)
      ? (body.contactIds as string[]).map(String).filter(Boolean)
      : [];
    const members = Array.isArray(body?.members)
      ? (body.members as Array<{ name?: string; phone?: string | null; email?: string | null; source?: string }>)
      : [];

    let added = 0;

    if (contactIds.length > 0) {
      const validContacts = await db.contact.findMany({
        where: { id: { in: contactIds }, tenantId },
        select: { id: true },
      });
      const validIds = validContacts.map((c) => c.id);
      if (validIds.length > 0) {
        added += await addContactsToGroup(id, validIds, user.id);
      }
    }

    for (const m of members) {
      if (!m?.phone && !m?.email) continue;
      const res = await syncPersonToCrmGroups({
        tenantId,
        workspaceId: user.workspaceId || null,
        name: (m.name || '').trim() || m.phone || 'Customer',
        phone: m.phone || null,
        email: m.email || null,
        source: m.source || 'crm',
        groupIds: [id],
        userId: user.id || null,
      }).catch(() => null);
      if (res?.contactId) added += 1;
    }

    // Sync memberCount
    const actualCount = await db.contactGroup.count({
      where: { groupId: id },
    });
    await db.group.update({
      where: { id },
      data: { memberCount: actualCount },
    });

    return NextResponse.json({
      added,
      memberCount: actualCount,
      skipped: Math.max(0, contactIds.length + members.length - added),
    });
  } catch (error) {
    console.error('Error adding contacts to group:', error);
    return NextResponse.json(
      { error: 'Failed to add contacts to group' },
      { status: 500 }
    );
  }
}

// DELETE /api/groups/[id]/contacts — remove contacts from group
// Body: { contactIds: string[] }
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const tenantId = user.tenantId || 'default';
    const { id } = await params;

    const group = await db.group.findFirst({ where: { id, tenantId } });
    if (!group) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const body = await request.json();
    const contactIds = Array.isArray(body?.contactIds)
      ? (body.contactIds as string[]).map(String).filter(Boolean)
      : [];

    if (contactIds.length === 0) {
      return NextResponse.json({ removed: 0 });
    }

    const result = await db.contactGroup.deleteMany({
      where: { groupId: id, contactId: { in: contactIds } },
    });

    // Sync memberCount
    const actualCount = await db.contactGroup.count({
      where: { groupId: id },
    });
    await db.group.update({
      where: { id },
      data: { memberCount: actualCount },
    });

    return NextResponse.json({ removed: result.count });
  } catch (error) {
    console.error('Error removing contacts from group:', error);
    return NextResponse.json(
      { error: 'Failed to remove contacts from group' },
      { status: 500 }
    );
  }
}
