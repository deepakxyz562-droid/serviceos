import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  buildShortPublicUrl,
  createShortUrl,
  deleteShortUrl,
  listShortUrls,
  updateShortUrl,
  type BgosShortUrlType,
} from '@/lib/bgos/short-urls';

const VALID_TYPES = new Set<BgosShortUrlType>(['redirect', 'bio', 'vcard', 'review']);

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const items = await listShortUrls(user.tenantId);
    return NextResponse.json({
      shortUrls: items.map((item) => ({
        ...item,
        shortUrl: buildShortPublicUrl(item.code),
      })),
    });
  } catch (err) {
    console.error('[bgos/short-urls] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load short URLs' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      type?: BgosShortUrlType;
      code?: string;
      targetUrl?: string;
      label?: string;
    };

    const type: BgosShortUrlType =
      body.type && VALID_TYPES.has(body.type) ? body.type : 'redirect';

    const created = await createShortUrl(user.tenantId, {
      type,
      code: body.code,
      targetUrl: body.targetUrl,
      label: body.label,
    });

    return NextResponse.json(
      {
        entry: created.entry,
        shortUrl: created.shortUrl,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create short URL';
    const status = /already taken|reserved/i.test(message) ? 409 : /not found/i.test(message) ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      type?: BgosShortUrlType;
      targetUrl?: string;
      label?: string;
    };

    if (!body.id || typeof body.id !== 'string') {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const updated = await updateShortUrl(user.tenantId, body.id, {
      type: body.type,
      targetUrl: body.targetUrl,
      label: body.label,
    });

    return NextResponse.json({
      entry: updated,
      shortUrl: buildShortPublicUrl(updated.code),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update short URL';
    const status = /not found/i.test(message) ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const idParam = request.nextUrl.searchParams.get('id');
    const body = idParam ? null : ((await request.json().catch(() => ({}))) as { id?: string });
    const id = idParam || body?.id;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const deleted = await deleteShortUrl(user.tenantId, id);
    if (!deleted) {
      return NextResponse.json({ error: 'Short URL not found' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error('[bgos/short-urls] DELETE failed:', err);
    return NextResponse.json({ error: 'Failed to delete short URL' }, { status: 500 });
  }
}
