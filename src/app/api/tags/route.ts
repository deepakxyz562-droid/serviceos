import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';

// GET /api/tags — list tags for current tenant with contactCount
//
// NOTE: We compute `contactCount` via an explicit `ContactTag` query instead
// of Prisma's `_count: { select: { contacts: true } }`. The Supabase REST
// adapter doesn't support `_count` for many-to-many relations (it assumes a
// direct FK and queries the wrong table), which meant contactCount was always
// 0 in production. Doing it explicitly works on both SQLite and Supabase.
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const tenantId = user.tenantId || 'default';

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim();

    const where: Record<string, unknown> = { tenantId };
    if (search) {
      where.name = { contains: search };
    }

    const tags = await db.tag.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    // Compute contactCount per tag via a single grouped query on ContactTag.
    const tagIds = tags.map((t) => t.id);
    const counts = tagIds.length > 0
      ? await db.contactTag.findMany({
          where: { tagId: { in: tagIds } },
          select: { tagId: true },
        })
      : [];
    const countByTag = new Map<string, number>();
    for (const c of counts) {
      countByTag.set(c.tagId, (countByTag.get(c.tagId) || 0) + 1);
    }

    const data = tags.map((t) => ({
      ...t,
      contactCount: countByTag.get(t.id) || 0,
    }));

    return NextResponse.json({ data });
  } catch (error) {
    console.error('Error fetching tags:', error);
    return NextResponse.json({ error: 'Failed to fetch tags' }, { status: 500 });
  }
}

// POST /api/tags — create a tag (409 if name exists for tenant)
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const tenantId = user.tenantId || 'default';

    const body = await request.json();
    const { name, color, description } = body as Record<string, unknown>;

    if (!name || !String(name).trim()) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const trimmedName = String(name).trim();

    // Enforce plan-based tag limit
    const [existingTagCount, tenantRow] = await Promise.all([
      db.tag.count({ where: { tenantId } }),
      db.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } }).catch(() => null),
    ]);
    const planKey = String(tenantRow?.plan || 'starter').toLowerCase();
    const maxTagsByPlan: Record<string, number> = {
      free: 10,
      trial: 15,
      starter: 15,
      growth: 30,
      business: 45,
      enterprise: 10000,
    };
    const tagLimit = maxTagsByPlan[planKey] ?? 30;
    if (existingTagCount >= tagLimit) {
      return NextResponse.json(
        { error: `Tag limit reached (${tagLimit}) for your current plan. Upgrade to create more custom tags.` },
        { status: 403 },
      );
    }

    // Check for existing tag with same name in tenant
    const existing = await db.tag.findFirst({
      where: { tenantId, name: trimmedName },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'A tag with this name already exists' },
        { status: 409 }
      );
    }

    const tag = await db.tag.create({
      data: {
        name: trimmedName,
        color: color ? String(color) : '#10b981',
        description: description ? String(description) : null,
        tenantId,
        workspaceId: user.workspaceId || null,
      },
    });

    return NextResponse.json(
      { data: { ...tag, contactCount: 0 } },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error creating tag:', error);
    return NextResponse.json({ error: 'Failed to create tag' }, { status: 500 });
  }
}
