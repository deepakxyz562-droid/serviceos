import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { crawlSingleUrl } from '@/lib/ai-crawler';
import { ingestKnowledgeDocument } from '@/lib/ai-knowledge';
import { getBgosPublicBusinessProfileUncached } from '@/lib/bgos-public-business';
import { normalizeFoodMenuDocument } from '@/lib/gbp/food-menu';
import {
  getTenantWhatsappPlaybook,
  processBusinessPlaybookTurn,
  saveTenantWhatsappPlaybook,
  type PlaybookFlowState,
  type WhatsappBusinessPlaybook,
  type WhatsappPlaybookItem,
} from '@/lib/whatsapp/business-flow-engine';

export const dynamic = 'force-dynamic';

const PLAYBOOK_PRESET_META = [
  { key: 'restaurant', label: 'Restaurant & Cafe', hint: "Today's Menu + Tap Dish + Qty + Pickup/Delivery Confirm" },
  { key: 'salon', label: 'Salon, Spa & Clinic', hint: 'Service Rate Card + Duration + Live Slot Booking Confirm' },
  { key: 'shopify', label: 'Shopify / D2C Store', hint: 'Synced Products + Image + Qty + Address + UPI/COD' },
  { key: 'bakery', label: 'Bakery & Cakes', hint: 'Flavors & Weight + Custom Note + Order Confirm' },
  { key: 'kirana', label: 'Kirana & Grocery', hint: 'Daily Essentials Catalog + Delivery/Pickup Confirm' },
  { key: 'service', label: 'Local Service Business', hint: 'Service Packages + Transparent Price + Appointment Slot' },
];

export async function GET() {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const data = await getTenantWhatsappPlaybook(user.tenantId);
  return NextResponse.json({
    ...data,
    presets: PLAYBOOK_PRESET_META,
  });
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const tenantId = user.tenantId;
  const body = (await req.json().catch(() => ({}))) as Record<string, any>;
  const action = String(body.action || 'save');

  if (action === 'simulate') {
    const simResult = await processBusinessPlaybookTurn({
      tenantId,
      senderPhone: '919999900001',
      senderName: 'Test Customer',
      textBody: String(body.textBody || 'Hi'),
      interactiveId: typeof body.interactiveId === 'string' ? body.interactiveId : undefined,
      interactiveTitle: typeof body.interactiveTitle === 'string' ? body.interactiveTitle : undefined,
      currentState: (body.flowState as PlaybookFlowState | undefined) || null,
      playbookOverride: (body.playbook as WhatsappBusinessPlaybook | undefined) || undefined,
      simulateOnly: true,
    });
    return NextResponse.json({ ok: true, simulation: simResult });
  }

  if (action === 'apply_template') {
    const templateKey = String(body.templateKey || 'restaurant');
    const saved = await saveTenantWhatsappPlaybook({
      tenantId,
      applyTemplateKey: templateKey,
      playbook: { enabled: true },
    });
    return NextResponse.json({ ok: true, playbook: saved });
  }

  if (action === 'import_gbp') {
    const [tenant, publicProfile, current] = await Promise.all([
      db.tenant.findUnique({ where: { id: tenantId }, select: { settingsJson: true } }).catch(() => null),
      getBgosPublicBusinessProfileUncached(tenantId).catch(() => null),
      getTenantWhatsappPlaybook(tenantId),
    ]);

    const imported: WhatsappPlaybookItem[] = [];
    if (tenant?.settingsJson) {
      try {
        const s = JSON.parse(tenant.settingsJson);
        if (s?.gbpFoodMenu) {
          const menu = normalizeFoodMenuDocument(s.gbpFoodMenu);
          for (const sec of menu?.sections || []) {
            for (const dish of sec.items) {
              imported.push({
                id: dish.id || `gbp_dish_${imported.length + 1}`,
                name: dish.name,
                price: typeof dish.price === 'number' ? dish.price : 0,
                category: sec.name || 'Menu',
                description: dish.description,
                isActive: dish.available !== false,
                availableToday: dish.available !== false,
                source: 'gbp_menu',
              });
            }
          }
        }
      } catch {}
    }

    for (const svc of publicProfile?.services || []) {
      imported.push({
        id: svc.id || `gbp_svc_${imported.length + 1}`,
        name: svc.name,
        price: Number(String(svc.price || '0').replace(/[^0-9.]/g, '')) || 0,
        category: svc.category || 'Services',
        description: svc.description || undefined,
        durationMins: svc.duration || 30,
        isActive: true,
        availableToday: true,
        source: 'gbp_service' as const,
      });
    }

    if (imported.length === 0) {
      return NextResponse.json(
        { error: 'No Google Business services or menu items found yet. Add items below or load an industry template.' },
        { status: 404 },
      );
    }

    const saved = await saveTenantWhatsappPlaybook({
      tenantId,
      playbook: {
        ...current.playbook,
        enabled: true,
        items: imported,
      },
    });
    return NextResponse.json({ ok: true, importedCount: imported.length, playbook: saved });
  }

  if (action === 'import_shopify' || action === 'import_woocommerce' || action === 'import_store') {
    const providerFilter =
      action === 'import_woocommerce'
        ? 'woocommerce'
        : action === 'import_shopify'
          ? 'shopify'
          : null;

    const products = await db.ecommerceProduct
      .findMany({
        where: {
          tenantId,
          status: 'active',
          ...(providerFilter ? { integration: { provider: providerFilter } } : {}),
        },
        include: { integration: { select: { provider: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 40,
      })
      .catch(() => []);

    if (products.length === 0) {
      return NextResponse.json(
        {
          error:
            action === 'import_woocommerce'
              ? 'No synced WooCommerce products yet. Enter your WooCommerce URL & keys to sync first.'
              : 'No synced Shopify products yet. Enter your Shopify store domain above to sync first.',
        },
        { status: 404 },
      );
    }

    const items: WhatsappPlaybookItem[] = products.map((p: any) => {
      let imgs: string[] = [];
      try {
        imgs = JSON.parse(p.imagesJson || '[]');
      } catch {}
      const prov = String(p.integration?.provider || '').toLowerCase();
      return {
        id: p.externalProductId || p.id,
        name: p.title,
        price: Number(p.price || 0),
        category: p.productType || p.vendor || 'Store',
        description: p.description ? p.description.slice(0, 140) : undefined,
        stock: p.inventoryQuantity,
        imageUrl: imgs[0] || undefined,
        isActive: (p.inventoryQuantity ?? 1) > 0,
        availableToday: (p.inventoryQuantity ?? 1) > 0,
        source: prov === 'woocommerce' ? ('woocommerce' as const) : ('shopify' as const),
      };
    });

    const current = await getTenantWhatsappPlaybook(tenantId);
    const saved = await saveTenantWhatsappPlaybook({
      tenantId,
      playbook: {
        ...current.playbook,
        industry: 'shopify',
        enabled: true,
        items,
      },
    });
    return NextResponse.json({ ok: true, importedCount: items.length, playbook: saved });
  }

  if (action === 'import_website') {
    const rawUrl = String(body.url || '').trim();
    if (!rawUrl) {
      return NextResponse.json({ error: 'Website URL is required' }, { status: 400 });
    }
    const page = await crawlSingleUrl(rawUrl);
    if (!page || !page.text?.trim()) {
      return NextResponse.json({ error: 'Could not read content from that URL' }, { status: 422 });
    }
    const ingestRes = await ingestKnowledgeDocument({
      tenantId,
      title: `Website Training: ${page.title || rawUrl}`,
      text: page.text,
      sourceType: 'manual',
      userId: user.id,
    });
    return NextResponse.json({
      ok: ingestRes.ok,
      title: page.title,
      charCount: page.charCount,
      error: ingestRes.error,
    });
  }

  // Default: Save full playbook
  const playbookPayload = (body.playbook || {}) as Partial<WhatsappBusinessPlaybook>;
  const saved = await saveTenantWhatsappPlaybook({
    tenantId,
    playbook: playbookPayload,
  });
  return NextResponse.json({ ok: true, playbook: saved });
}
