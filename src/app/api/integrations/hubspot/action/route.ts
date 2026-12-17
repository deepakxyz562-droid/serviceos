import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { syncContactToExternalCrm } from '@/lib/agent/connectors-runtime';

export const runtime = 'nodejs';

/**
 * GET /api/integrations/hubspot/action
 * Returns connection status for CRM providers (`hubspot`, `salesforce`, `shopify`, `woocommerce`)
 * without exposing raw secrets.
 */
export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rows = await db.integrationConnection
    .findMany({
      where: {
        tenantId: user.tenantId,
        provider: { in: ['hubspot', 'salesforce', 'shopify', 'woocommerce'] },
      },
      select: {
        id: true,
        provider: true,
        name: true,
        status: true,
        storeUrl: true,
        lastSyncAt: true,
        lastSyncStatus: true,
      },
    })
    .catch(() => []);

  return NextResponse.json({ connections: rows });
}

/**
 * POST /api/integrations/hubspot/action
 * Supports:
 *  - action: 'connect_crm'   { provider: 'hubspot' | 'salesforce', accessToken, instanceUrl? }
 *  - action: 'disconnect_crm' { provider: 'hubspot' | 'salesforce' }
 *  - action: 'create_contact' { name?, firstName?, lastName?, email?, phone?, notes? }
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || 'create_contact');

  if (action === 'connect_crm') {
    const provider = body.provider === 'salesforce' ? 'salesforce' : 'hubspot';
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const instanceUrl = typeof body.instanceUrl === 'string' ? body.instanceUrl.trim().replace(/\/$/, '') : '';

    if (!accessToken) {
      return NextResponse.json({ error: 'Access token is required' }, { status: 400 });
    }
    if (provider === 'salesforce' && !instanceUrl) {
      return NextResponse.json(
        { error: 'Salesforce Instance URL (e.g. https://yourorg.my.salesforce.com) is required' },
        { status: 400 },
      );
    }

    const existing = await db.integrationConnection
      .findFirst({ where: { tenantId: user.tenantId, provider } })
      .catch(() => null);

    const data = {
      provider,
      name: provider === 'hubspot' ? 'HubSpot CRM' : 'Salesforce CRM',
      status: 'connected',
      accessToken,
      storeUrl: instanceUrl || null,
      configJson: JSON.stringify(instanceUrl ? { instanceUrl } : {}),
      lastSyncAt: new Date(),
      lastSyncStatus: 'connected',
      tenantId: user.tenantId,
      workspaceId: user.workspaceId || null,
    };

    const conn = existing
      ? await db.integrationConnection.update({ where: { id: existing.id }, data })
      : await db.integrationConnection.create({ data });

    return NextResponse.json({
      success: true,
      connection: {
        id: conn.id,
        provider: conn.provider,
        name: conn.name,
        status: conn.status,
        storeUrl: conn.storeUrl,
      },
    });
  }

  if (action === 'disconnect_crm') {
    const provider = body.provider === 'salesforce' ? 'salesforce' : 'hubspot';
    await db.integrationConnection
      .updateMany({
        where: { tenantId: user.tenantId, provider },
        data: { status: 'disconnected', accessToken: null },
      })
      .catch(() => {});
    return NextResponse.json({ success: true, provider, status: 'disconnected' });
  }

  if (action === 'create_contact') {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const fullName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : [body.firstName, body.lastName].filter((v) => typeof v === 'string' && v.trim()).join(' ');
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    const res = await syncContactToExternalCrm({
      tenantId: user.tenantId,
      provider: 'hubspot',
      name: fullName || null,
      email: email || null,
      phone: phone || null,
      notes: notes || null,
    });

    if (!res.synced) {
      return NextResponse.json(
        { error: res.error || 'HubSpot sync failed' },
        { status: res.error?.includes('not connected') ? 503 : 400 },
      );
    }

    return NextResponse.json({ success: true, contactId: res.externalId });
  }

  return NextResponse.json({ error: 'Unsupported CRM action' }, { status: 400 });
}
