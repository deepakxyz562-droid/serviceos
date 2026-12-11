import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v25.0';

interface StoredFlowRecord {
  id: string;
  name: string;
  categories: string[];
  status: string;
  flowJson?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

function parseSettings(raw?: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function buildDefaultFlowJson(title: string, fields?: Array<{ label: string; name: string; type?: string; required?: boolean }>) {
  const safeFields =
    Array.isArray(fields) && fields.length > 0
      ? fields.slice(0, 6)
      : [
          { label: 'Full Name', name: 'full_name', type: 'text', required: true },
          { label: 'Phone / WhatsApp', name: 'phone', type: 'phone', required: true },
          { label: 'Service Needed', name: 'notes', type: 'text', required: false },
        ];

  return {
    version: '6.0',
    screens: [
      {
        id: 'WELCOME_SCREEN',
        title: title.slice(0, 80) || 'Quick Inquiry',
        terminal: true,
        layout: {
          type: 'SingleColumnLayout',
          children: [
            ...safeFields.map((f) => ({
              type: 'TextInput',
              name: f.name.replace(/[^a-z0-9_]/gi, '_').toLowerCase(),
              label: f.label.slice(0, 20),
              'input-type': f.type === 'phone' ? 'phone' : f.type === 'email' ? 'email' : 'text',
              required: Boolean(f.required),
            })),
            {
              type: 'Footer',
              label: 'Submit',
              'on-click-action': {
                name: 'complete',
                payload: Object.fromEntries(
                  safeFields.map((f) => {
                    const key = f.name.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
                    return [key, `\${form.${key}}`];
                  }),
                ),
              },
            },
          ],
        },
      },
    ],
  };
}

/**
 * GET /api/whatsapp/flows
 * Lists Meta WhatsApp Flows (synced from Graph /{wabaId}/flows when connected, merged with tenant saved drafts).
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [tenant, waConfig] = await Promise.all([
      db.tenant.findUnique({ where: { id: user.tenantId }, select: { settingsJson: true } }),
      resolveWhatsAppConfig(user.tenantId),
    ]);
    const settings = parseSettings(tenant?.settingsJson);
    const localFlows: StoredFlowRecord[] = Array.isArray(settings.whatsappFlows) ? settings.whatsappFlows : [];

    let metaFlows: StoredFlowRecord[] = [];
    if (waConfig.accessToken && waConfig.wabaId) {
      try {
        const res = await fetch(
          `${WHATSAPP_API_BASE}/${waConfig.wabaId}/flows?fields=id,name,status,categories`,
          { headers: { Authorization: `Bearer ${waConfig.accessToken}` } },
        );
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.data)) {
            metaFlows = json.data.map((f: any) => ({
              id: String(f.id),
              name: String(f.name || 'Untitled Flow'),
              categories: Array.isArray(f.categories) ? f.categories : ['LEAD_GENERATION'],
              status: String(f.status || 'DRAFT'),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }));
          }
        }
      } catch { /* fallback to local saved flows */ }
    }

    const byId = new Map<string, StoredFlowRecord>();
    for (const f of localFlows) byId.set(f.id, f);
    for (const f of metaFlows) {
      const prev = byId.get(f.id);
      byId.set(f.id, { ...prev, ...f });
    }

    return NextResponse.json({
      flows: Array.from(byId.values()),
      metaConnected: Boolean(waConfig.accessToken && waConfig.wabaId),
    });
  } catch (error) {
    console.error('[whatsapp/flows] GET error:', error);
    return NextResponse.json({ error: 'Failed to load WhatsApp Flows' }, { status: 500 });
  }
}

/**
 * POST /api/whatsapp/flows
 * Actions:
 *   - create: Create Flow on Meta (or local draft if WABA disconnected) + upload Flow JSON asset
 *   - publish: Publish a Flow on Meta Graph API
 *   - send: Send a Flow interactive message to a recipient phone
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const action = String(body.action || 'create');

  if (action === 'send') {
    const to = String(body.to || '').trim();
    const flowId = String(body.flowId || '').trim();
    if (!to || !flowId) {
      return NextResponse.json({ error: 'to and flowId are required' }, { status: 400 });
    }
    const res = await sendWhatsAppMessage({
      tenantId: user.tenantId,
      to,
      message: String(body.bodyText || 'Please complete this quick form:'),
      type: 'flow',
      interactiveHeader: typeof body.headerText === 'string' ? body.headerText : undefined,
      interactiveFooter: typeof body.footerText === 'string' ? body.footerText : undefined,
      flowMessage: {
        flowId,
        flowCta: String(body.flowCta || 'Open Form'),
        flowToken: String(body.flowToken || `bgos_flow_${user.tenantId}_${Date.now()}`),
        screenId: typeof body.screenId === 'string' ? body.screenId : 'WELCOME_SCREEN',
        mode: body.mode === 'draft' ? 'draft' : 'published',
      },
    });
    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  }

  const waConfig = await resolveWhatsAppConfig(user.tenantId);

  if (action === 'publish') {
    const flowId = String(body.flowId || '').trim();
    if (!flowId) {
      return NextResponse.json({ error: 'flowId is required' }, { status: 400 });
    }
    if (!waConfig.accessToken) {
      return NextResponse.json({ error: 'Connect Meta WhatsApp Business Account first' }, { status: 400 });
    }
    const res = await fetch(`${WHATSAPP_API_BASE}/${flowId}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${waConfig.accessToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message || 'Failed to publish Meta Flow', metaError: data?.error },
        { status: 400 },
      );
    }
    return NextResponse.json({ success: true, status: 'PUBLISHED', flowId });
  }

  // Default action: create
  const name = String(body.name || '').trim();
  if (!name) {
    return NextResponse.json({ error: 'Flow name is required' }, { status: 400 });
  }
  const categories = Array.isArray(body.categories) && body.categories.length > 0
    ? body.categories
    : ['LEAD_GENERATION'];
  const flowJson =
    body.flowJson && typeof body.flowJson === 'object'
      ? body.flowJson
      : buildDefaultFlowJson(name, body.fields);

  let flowId = `flow_local_${Date.now()}`;
  let status = 'DRAFT';
  let metaSynced = false;

  if (waConfig.accessToken && waConfig.wabaId) {
    const createRes = await fetch(`${WHATSAPP_API_BASE}/${waConfig.wabaId}/flows`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${waConfig.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, categories }),
    });
    const createData = await createRes.json().catch(() => ({}));
    if (!createRes.ok) {
      return NextResponse.json(
        { error: createData?.error?.message || 'Failed to create Meta Flow', metaError: createData?.error },
        { status: 400 },
      );
    }
    if (createData?.id) {
      flowId = String(createData.id);
      metaSynced = true;
      // Upload flow JSON asset best-effort
      const form = new FormData();
      form.append('name', 'flow.json');
      form.append('asset_type', 'FLOW_JSON');
      form.append('file', new Blob([JSON.stringify(flowJson)], { type: 'application/json' }), 'flow.json');
      await fetch(`${WHATSAPP_API_BASE}/${flowId}/assets`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${waConfig.accessToken}` },
        body: form,
      }).catch(() => null);

      if (body.publishImmediately === true) {
        const pubRes = await fetch(`${WHATSAPP_API_BASE}/${flowId}/publish`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${waConfig.accessToken}` },
        }).catch(() => null);
        if (pubRes?.ok) status = 'PUBLISHED';
      }
    }
  }

  const tenant = await db.tenant.findUnique({ where: { id: user.tenantId }, select: { settingsJson: true } });
  const settings = parseSettings(tenant?.settingsJson);
  const existingFlows: StoredFlowRecord[] = Array.isArray(settings.whatsappFlows) ? settings.whatsappFlows : [];
  const nextRecord: StoredFlowRecord = {
    id: flowId,
    name,
    categories,
    status,
    flowJson,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const updatedFlows = [nextRecord, ...existingFlows.filter((f) => f.id !== flowId)];
  await db.tenant.update({
    where: { id: user.tenantId },
    data: { settingsJson: JSON.stringify({ ...settings, whatsappFlows: updatedFlows }) },
  });

  return NextResponse.json({
    success: true,
    metaSynced,
    flow: nextRecord,
  }, { status: 201 });
}
