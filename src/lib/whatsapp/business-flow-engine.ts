import { db } from '@/lib/db';
import { INDUSTRY_TEMPLATES, type IndustryTemplate } from '@/lib/commerce-templates';
import { sendWhatsAppMessage, type SendWhatsAppOptions } from '@/lib/whatsapp-send';
import { checkAvailability } from '@/lib/scheduling/ai-tools';
import { createAppointmentBooking } from '@/lib/scheduling/booking-service';
import { getBgosPublicBusinessProfileUncached } from '@/lib/bgos-public-business';
import { normalizeFoodMenuDocument } from '@/lib/gbp/food-menu';
import { upsertManagedKnowledgeDocument } from '@/lib/ai-knowledge';
import { persistCapturedAgentOrder } from '@/lib/agent/away-and-order';
import { getLocalDateParts, resolveTenantLocale } from '@/lib/locale-timezone';
import {
  buildBusinessLocationReply,
  getWhatsappGrowthControls,
  saveQualifiedLeadAnswers,
} from '@/lib/whatsapp/lead-qualifier';
import { randomBytes } from 'crypto';

export type WhatsappPlaybookIndustry =
  | 'restaurant'
  | 'salon'
  | 'shopify'
  | 'bakery'
  | 'kirana'
  | 'service';

export interface WhatsappPlaybookItem {
  id: string;
  name: string;
  price: number;
  category: string;
  description?: string;
  unit?: string;
  durationMins?: number;
  stock?: number;
  imageUrl?: string;
  isActive: boolean;
  availableToday?: boolean;
  source?: 'manual' | 'template' | 'shopify' | 'woocommerce' | 'gbp_menu' | 'gbp_service';
}

export interface WhatsappBusinessPlaybook {
  enabled: boolean;
  industry: WhatsappPlaybookIndustry;
  businessName?: string;
  welcomeMessage?: string;
  upiId?: string;
  currencySymbol: string;
  collectAddress?: boolean;
  items: WhatsappPlaybookItem[];
  updatedAt?: string;
}

export interface PlaybookCartItem {
  itemId: string;
  name: string;
  price: number;
  qty: number;
  durationMins?: number;
  imageUrl?: string;
}

export interface PlaybookFlowState {
  stage:
    | 'idle'
    | 'qualifying_requirement'
    | 'qualifying_budget'
    | 'browsing'
    | 'awaiting_qty'
    | 'awaiting_slot'
    | 'awaiting_fulfillment'
    | 'awaiting_address'
    | 'confirming'
    | 'awaiting_payment';
  cart: PlaybookCartItem[];
  qualification?: {
    requirement?: string;
    budget?: string;
  };
  activeItemId?: string;
  selectedSlot?: {
    dateStr: string;
    timeStr: string;
    label: string;
  };
  fulfillment?: 'delivery' | 'pickup' | 'dine_in';
  paymentMethod?: 'cod' | 'upi';
  address?: string;
  customerName?: string;
  lastOrderRef?: string;
  updatedAt?: string;
}

export interface PlaybookTurnMessage {
  type: 'text' | 'image' | 'interactive' | 'interactive_list';
  message: string;
  mediaUrl?: string;
  interactiveButtons?: Array<{ id: string; title: string }>;
  interactiveHeader?: string;
  interactiveFooter?: string;
  interactiveList?: SendWhatsAppOptions['interactiveList'];
}

export interface PlaybookTurnResult {
  handled: boolean;
  state: PlaybookFlowState;
  outbound: PlaybookTurnMessage[];
  orderRef?: string;
  bookingId?: string;
}

const DEFAULT_PLAYBOOK_STATE: PlaybookFlowState = {
  stage: 'idle',
  cart: [],
};

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizePlaybookIndustry(raw?: string | null): WhatsappPlaybookIndustry {
  const val = (raw || '').toLowerCase().trim();
  if (val === 'restaurant' || val === 'food' || val === 'cafe' || val === 'cloud_kitchen') return 'restaurant';
  if (val === 'salon' || val === 'spa' || val === 'clinic' || val === 'beauty') return 'salon';
  if (val === 'shopify' || val === 'ecommerce' || val === 'fashion' || val === 'store') return 'shopify';
  if (val === 'bakery') return 'bakery';
  if (val === 'kirana' || val === 'grocery') return 'kirana';
  return 'service';
}

function defaultWelcomeForIndustry(industry: WhatsappPlaybookIndustry, businessName: string): string {
  switch (industry) {
    case 'restaurant':
      return `Hi! Welcome to *${businessName}* 🍽️\nTap below to explore *Today's Menu & Prices* and place your order in seconds:`;
    case 'bakery':
      return `Hi! Welcome to *${businessName}* 🎂\nBrowse today's fresh cakes & bakes with prices and order directly here:`;
    case 'salon':
      return `Hi! Welcome to *${businessName}* 💇\nTap below to view our *Services & Price List* and book your preferred time slot:`;
    case 'shopify':
      return `Hi! Welcome to *${businessName}* 🛍️\nTap below to browse our live product catalog with prices and place your order:`;
    case 'kirana':
      return `Hi! Welcome to *${businessName}* 🛒\nCheck today's available products & prices and order for quick delivery or pickup:`;
    default:
      return `Hi! Welcome to *${businessName}* ✨\nTap below to see our services & transparent pricing and book a slot:`;
  }
}

export function isBookingIndustry(industry: WhatsappPlaybookIndustry): boolean {
  return industry === 'salon' || industry === 'service';
}

/**
 * Resolve linked QuoteFlowBusiness IDs + Tenant Commerce Config cleanly across both
 * Tenant ID and QuoteFlowBusiness ID (fixing historical mismatch).
 */
export async function resolveTenantCommerceConfigRow(tenantId: string) {
  const qfBusinesses = await (db as any).quoteFlowBusiness
    ?.findMany?.({
      where: { tenantId },
      select: { id: true, name: true, currency: true, currencySymbol: true },
      take: 5,
    })
    .catch(() => []);

  const businessIds = Array.from(
    new Set([tenantId, ...(Array.isArray(qfBusinesses) ? qfBusinesses.map((b: any) => b.id) : [])].filter(Boolean)),
  );

  const config = await (db as any).gptformCommerceConfig
    ?.findFirst?.({
      where: { businessId: { in: businessIds }, isActive: true },
      orderBy: { updatedAt: 'desc' },
    })
    ?.catch(() => null) ?? null;

  return { config, businessIds, qfBusiness: Array.isArray(qfBusinesses) ? qfBusinesses[0] || null : null };
}

/**
 * Load unified Playbook for a tenant by merging:
 * 1) `Tenant.settingsJson.whatsappPlaybook`
 * 2) `GptformCommerceConfig.catalogJson` (Shopify/BOS store items)
 * 3) Live `EcommerceProduct` (Shopify) if present
 */
export async function getTenantWhatsappPlaybook(tenantId: string): Promise<{
  playbook: WhatsappBusinessPlaybook;
  counts: {
    shopifyProducts: number;
    woocommerceProducts: number;
    gbpServices: number;
    gbpMenuItems: number;
  };
}> {
  const [tenant, commerceRes, shopifyRows, publicProfile] = await Promise.all([
    db.tenant
      .findUnique({
        where: { id: tenantId },
        select: { name: true, settingsJson: true },
      })
      .catch(() => null),
    resolveTenantCommerceConfigRow(tenantId),
    (db as any).ecommerceProduct
      ?.findMany?.({
        where: { tenantId, status: 'active' },
        include: { integration: { select: { provider: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 40,
      })
      ?.catch(() => []) ?? Promise.resolve([]),
    getBgosPublicBusinessProfileUncached(tenantId).catch(() => null),
  ]);

  const settings = parseJsonSafe<Record<string, any>>(tenant?.settingsJson, {});
  const stored = settings.whatsappPlaybook as Partial<WhatsappBusinessPlaybook> | undefined;
  const businessName = stored?.businessName || publicProfile?.businessName || tenant?.name || 'Our Business';

  let gbpMenuItems: WhatsappPlaybookItem[] = [];
  if (settings.gbpFoodMenu) {
    const normalizedMenu = normalizeFoodMenuDocument(settings.gbpFoodMenu);
    if (normalizedMenu?.sections?.length) {
      for (const sec of normalizedMenu.sections) {
        for (const dish of sec.items) {
          if (typeof dish.price === 'number' && dish.price >= 0) {
            gbpMenuItems.push({
              id: dish.id || `dish_${gbpMenuItems.length + 1}`,
              name: dish.name,
              price: dish.price,
              category: sec.name || 'Menu',
              description: dish.description,
              isActive: dish.available !== false,
              availableToday: dish.available !== false,
              source: 'gbp_menu',
            });
          }
        }
      }
    }
  }

  const gbpServiceItems: WhatsappPlaybookItem[] = (publicProfile?.services || []).map((svc, idx) => ({
    id: svc.id || `svc_${idx + 1}`,
    name: svc.name,
    price: Number(String(svc.price || '0').replace(/[^0-9.]/g, '')) || 0,
    category: svc.category || 'Services',
    description: svc.description || undefined,
    durationMins: svc.duration || 30,
    isActive: true,
    availableToday: true,
    source: 'gbp_service' as const,
  }));

  const commerceCatalog = parseJsonSafe<any[]>(commerceRes.config?.catalogJson, []);
  const commerceItems: WhatsappPlaybookItem[] = commerceCatalog.map((it, idx) => ({
    id: String(it.id || `cat_${idx + 1}`),
    name: String(it.name || 'Item'),
    price: Number(it.price || 0),
    category: String(it.category || 'Catalog'),
    description: it.description ? String(it.description) : undefined,
    unit: it.unit ? String(it.unit) : undefined,
    durationMins: typeof it.durationMins === 'number' ? it.durationMins : undefined,
    stock: typeof it.stock === 'number' ? it.stock : undefined,
    imageUrl: it.imageUrl ? String(it.imageUrl) : undefined,
    isActive: it.isActive !== false,
    availableToday: it.availableToday !== undefined ? Boolean(it.availableToday) : it.isActive !== false,
    source: it.source === 'shopify' || it.source === 'woocommerce' ? it.source : 'manual',
  }));

  const storeItems: WhatsappPlaybookItem[] = shopifyRows.map((p: any) => {
    const imgs = parseJsonSafe<string[]>(p.imagesJson, []);
    const providerKey = String(p.integration?.provider || '').toLowerCase();
    const itemSource: 'shopify' | 'woocommerce' =
      providerKey === 'woocommerce' ? 'woocommerce' : 'shopify';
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
      source: itemSource,
    };
  });

  const inferredIndustry: WhatsappPlaybookIndustry = stored?.industry
    ? normalizePlaybookIndustry(stored.industry)
    : storeItems.length > 0
      ? 'shopify'
      : gbpMenuItems.length > 0
        ? 'restaurant'
        : gbpServiceItems.length > 0
          ? 'salon'
          : 'restaurant';

  const items =
    Array.isArray(stored?.items) && stored.items.length > 0
      ? stored.items
      : commerceItems.length > 0
        ? commerceItems
        : storeItems.length > 0
          ? storeItems
          : gbpMenuItems.length > 0
            ? gbpMenuItems
            : gbpServiceItems;

  return {
    playbook: {
      enabled: Boolean(stored?.enabled),
      industry: inferredIndustry,
      businessName,
      welcomeMessage: stored?.welcomeMessage || defaultWelcomeForIndustry(inferredIndustry, businessName),
      upiId: stored?.upiId || commerceRes.config?.upiId || undefined,
      currencySymbol: stored?.currencySymbol || commerceRes.config?.currencySymbol || '₹',
      collectAddress: stored?.collectAddress ?? (inferredIndustry === 'shopify' || inferredIndustry === 'kirana'),
      items,
      updatedAt: stored?.updatedAt,
    },
    counts: {
      shopifyProducts: storeItems.filter((i) => i.source === 'shopify').length,
      woocommerceProducts: storeItems.filter((i) => i.source === 'woocommerce').length,
      gbpServices: gbpServiceItems.length,
      gbpMenuItems: gbpMenuItems.length,
    },
  };
}

/**
 * Save & train a tenant's WhatsApp Business Playbook:
 * - Persists `settingsJson.whatsappPlaybook` on Tenant
 * - Upserts & activates `GptformCommerceConfig` under tenantId (synced catalog)
 * - Syncs a readable Rate Card / Menu document into Knowledge Base for AI Q&A
 */
export async function saveTenantWhatsappPlaybook(params: {
  tenantId: string;
  playbook: Partial<WhatsappBusinessPlaybook>;
  applyTemplateKey?: string;
}): Promise<WhatsappBusinessPlaybook> {
  const { tenantId, playbook, applyTemplateKey } = params;
  const current = await getTenantWhatsappPlaybook(tenantId);
  const industry = normalizePlaybookIndustry(applyTemplateKey || playbook.industry || current.playbook.industry);
  const businessName = playbook.businessName || current.playbook.businessName || 'Our Business';

  let nextItems: WhatsappPlaybookItem[] = Array.isArray(playbook.items)
    ? playbook.items
    : current.playbook.items;

  if (applyTemplateKey && INDUSTRY_TEMPLATES[applyTemplateKey]) {
    const tpl: IndustryTemplate = INDUSTRY_TEMPLATES[applyTemplateKey];
    nextItems = tpl.products.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      category: p.category,
      description: p.description,
      unit: p.unit,
      durationMins: p.durationMins,
      stock: p.stock,
      imageUrl: p.imageUrl,
      isActive: p.isActive,
      availableToday: p.isActive,
      source: 'template',
    }));
  }

  const normalizedItems: WhatsappPlaybookItem[] = nextItems.map((it, idx) => ({
    id: String(it.id || `item_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
    name: String(it.name || 'Item').trim(),
    price: Math.max(0, Number(it.price || 0)),
    category: String(it.category || 'Menu').trim(),
    description: it.description ? String(it.description).trim() : undefined,
    unit: it.unit ? String(it.unit).trim() : undefined,
    durationMins: typeof it.durationMins === 'number' ? it.durationMins : undefined,
    stock: typeof it.stock === 'number' ? it.stock : undefined,
    imageUrl: it.imageUrl ? String(it.imageUrl).trim() : undefined,
    isActive: it.isActive !== false,
    availableToday: it.availableToday !== undefined ? Boolean(it.availableToday) : true,
    source: it.source || 'manual',
  }));

  const finalPlaybook: WhatsappBusinessPlaybook = {
    enabled: playbook.enabled !== undefined ? Boolean(playbook.enabled) : true,
    industry,
    businessName,
    welcomeMessage: playbook.welcomeMessage?.trim() || defaultWelcomeForIndustry(industry, businessName),
    upiId: playbook.upiId !== undefined ? playbook.upiId.trim() || undefined : current.playbook.upiId,
    currencySymbol: playbook.currencySymbol || current.playbook.currencySymbol || '₹',
    collectAddress:
      playbook.collectAddress !== undefined
        ? Boolean(playbook.collectAddress)
        : industry === 'shopify' || industry === 'kirana',
    items: normalizedItems,
    updatedAt: new Date().toISOString(),
  };

  // 1. Update Tenant.settingsJson.whatsappPlaybook
  const tenant = await db.tenant
    .findUnique({ where: { id: tenantId }, select: { settingsJson: true } })
    .catch(() => null);
  const settings = parseJsonSafe<Record<string, any>>(tenant?.settingsJson, {});
  settings.whatsappPlaybook = finalPlaybook;

  await db.tenant
    .update({
      where: { id: tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    })
    .catch(() => {});

  // 2. Sync GptformCommerceConfig catalog & UPI for tenantId
  const catalogJson = JSON.stringify(
    normalizedItems.map((it) => ({
      id: it.id,
      name: it.name,
      price: it.price,
      category: it.category,
      description: it.description || '',
      unit: it.unit || undefined,
      durationMins: it.durationMins,
      stock: it.stock,
      imageUrl: it.imageUrl || undefined,
      isActive: it.isActive && it.availableToday !== false,
      availableToday: it.availableToday !== false,
      source: it.source || 'manual',
    })),
  );

  const existingCfg = await db.gptformCommerceConfig
    .findFirst({ where: { businessId: tenantId } })
    .catch(() => null);

  if (existingCfg) {
    await db.gptformCommerceConfig
      .update({
        where: { id: existingCfg.id },
        data: {
          catalogJson,
          greetingMessage: finalPlaybook.welcomeMessage,
          currencySymbol: finalPlaybook.currencySymbol,
          ...(finalPlaybook.upiId ? { upiId: finalPlaybook.upiId } : {}),
          isActive: finalPlaybook.enabled,
        },
      })
      .catch(() => {});
  } else {
    await db.gptformCommerceConfig
      .create({
        data: {
          businessId: tenantId,
          catalogJson,
          fieldsJson: JSON.stringify([]),
          greetingMessage: finalPlaybook.welcomeMessage,
          currency: 'INR',
          currencySymbol: finalPlaybook.currencySymbol,
          upiId: finalPlaybook.upiId || null,
          isActive: finalPlaybook.enabled,
        },
      })
      .catch(() => {});
  }

  // 3. Sync human-readable Menu / Price Card into Knowledge Base so AI Q&A always knows live prices
  const availableItems = normalizedItems.filter((it) => it.isActive && it.availableToday !== false);
  if (availableItems.length > 0) {
    const kbText = [
      `${businessName} — Active ${industry.toUpperCase()} Catalog & Price List (Updated ${new Date().toLocaleDateString('en-IN')})`,
      ...availableItems.map(
        (it) =>
          `- ${it.name} [${it.category}]: ${finalPlaybook.currencySymbol}${it.price}${
            it.durationMins ? ` (${it.durationMins} mins)` : ''
          }${it.description ? ` — ${it.description}` : ''}`,
      ),
    ].join('\n');

    await upsertManagedKnowledgeDocument({
      tenantId,
      title: `WhatsApp Bot Trained Catalog (${industry})`,
      text: kbText,
      sourceType: 'auto_business_profile',
    }).catch(() => {});
  }

  return finalPlaybook;
}

function buildCatalogInteractiveList(params: {
  playbook: WhatsappBusinessPlaybook;
  items: WhatsappPlaybookItem[];
  headerMessage: string;
}): PlaybookTurnMessage {
  const { playbook, items, headerMessage } = params;
  const active = items.filter((i) => i.isActive && i.availableToday !== false).slice(0, 10);
  const byCategory = new Map<string, WhatsappPlaybookItem[]>();
  for (const item of active) {
    const cat = (item.category || 'Menu').slice(0, 24);
    const list = byCategory.get(cat) || [];
    list.push(item);
    byCategory.set(cat, list);
  }

  const currency = playbook.currencySymbol || '₹';
  const buttonText =
    playbook.industry === 'salon' || playbook.industry === 'service'
      ? 'View Price List'
      : playbook.industry === 'shopify'
        ? 'Browse Products'
        : "Today's Menu";

  return {
    type: 'interactive_list',
    message: headerMessage,
    interactiveList: {
      buttonText,
      sections: Array.from(byCategory.entries()).map(([cat, rows]) => ({
        title: cat,
        rows: rows.map((r) => ({
          id: `flow_item_${r.id}`,
          title: `${r.name}`.slice(0, 24),
          description: `${currency}${r.price}${r.durationMins ? ` · ${r.durationMins}m` : r.unit ? ` · ${r.unit}` : ''}${
            r.description ? ` — ${r.description}` : ''
          }`.slice(0, 72),
        })),
      })),
    },
  };
}

function formatCartLines(cart: PlaybookCartItem[], currency: string): { lines: string; total: number } {
  let total = 0;
  const lines = cart
    .map((c) => {
      const lineTotal = c.price * c.qty;
      total += lineTotal;
      return `• *${c.name}* × ${c.qty} = ${currency}${lineTotal.toFixed(0)}`;
    })
    .join('\n');
  return { lines, total };
}

function isGreetingOrBrowseTrigger(text: string, interactiveId?: string): boolean {
  if (interactiveId === 'flow_browse' || interactiveId === 'flow_start') return true;
  const clean = text.trim().toLowerCase();
  if (/^(hi+|hello+|hey+|hlo+|namaste|start|menu|catalog|catalogue|products?|shop|rates?|price\s*list|services?)\b/i.test(clean)) {
    return true;
  }
  return /\b(today'?s?\s*menu|show\s*(menu|products?|items?|services?|prices?)|rate\s*card|kya\s*(hai|rate|price)|book\s*(appointment|slot|salon))\b/i.test(
    clean,
  );
}

function isInformationalQuestion(text: string): boolean {
  const lower = text.toLowerCase().trim();
  if (lower.includes('?')) return true;
  return /\b(timing|hours|open|close|location|address|map|parking|refund|return\s*policy|eggless|halal|jain)\b/i.test(
    lower,
  );
}

/**
 * Deterministic Turn Processor (works both on live WhatsApp webhooks AND in the UI Simulator).
 */
export async function processBusinessPlaybookTurn(params: {
  tenantId: string;
  senderPhone: string;
  senderName?: string;
  textBody: string;
  interactiveId?: string;
  interactiveTitle?: string;
  currentState?: PlaybookFlowState | null;
  playbookOverride?: WhatsappBusinessPlaybook;
  simulateOnly?: boolean;
}): Promise<PlaybookTurnResult> {
  const {
    tenantId,
    senderPhone,
    senderName,
    textBody,
    interactiveId,
    interactiveTitle,
    currentState,
    playbookOverride,
    simulateOnly = false,
  } = params;

  const { playbook } = playbookOverride
    ? { playbook: playbookOverride }
    : await getTenantWhatsappPlaybook(tenantId);

  if (!playbook.enabled && !playbookOverride) {
    return {
      handled: false,
      state: currentState || { ...DEFAULT_PLAYBOOK_STATE },
      outbound: [],
    };
  }

  const activeItems = playbook.items.filter((it) => it.isActive && it.availableToday !== false);
  if (activeItems.length === 0) {
    return {
      handled: false,
      state: currentState || { ...DEFAULT_PLAYBOOK_STATE },
      outbound: [],
    };
  }

  const currency = playbook.currencySymbol || '₹';
  const bizName = playbook.businessName || 'Our Business';
  let state: PlaybookFlowState = {
    stage: currentState?.stage || 'idle',
    cart: Array.isArray(currentState?.cart) ? [...currentState.cart] : [],
    activeItemId: currentState?.activeItemId,
    selectedSlot: currentState?.selectedSlot,
    fulfillment: currentState?.fulfillment,
    address: currentState?.address,
    customerName: senderName || currentState?.customerName,
    lastOrderRef: currentState?.lastOrderRef,
    qualification: currentState?.qualification ? { ...currentState.qualification } : undefined,
  };

  const cleanText = (textBody || interactiveTitle || '').trim();
  const cleanLower = cleanText.toLowerCase();

  // 1. Explicit Cancel anytime
  if (interactiveId === 'flow_cancel' || /^(cancel|stop|band karo)\b/i.test(cleanLower)) {
    return {
      handled: true,
      state: { stage: 'idle', cart: [] },
      outbound: [
        {
          type: 'interactive',
          message: `No problem! Your request has been cleared. Tap below anytime to view *${bizName}*'s options again.`,
          interactiveButtons: [{ id: 'flow_browse', title: isBookingIndustry(playbook.industry) ? 'View Services' : 'View Menu' }],
        },
      ],
    };
  }

  // 1B. Exact Business Location & Google Maps Directions
  if (
    interactiveId === 'flow_location' ||
    interactiveId === 'bgos_get_location' ||
    /\b(location|address|directions?|google maps?|where are you)\b/i.test(cleanLower)
  ) {
    const locationMsg = await buildBusinessLocationReply(tenantId, bizName);
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message: locationMsg,
          interactiveButtons: [
            { id: 'flow_browse', title: isBookingIndustry(playbook.industry) ? 'View Services' : 'View Menu' },
            { id: 'flow_qualify', title: 'Get a Quote' },
          ],
        },
      ],
    };
  }

  // 1C. Smart Lead Filter Questions (Requirement -> Budget -> Save & Route)
  if (state.stage === 'qualifying_requirement' && cleanText) {
    const growth = await getWhatsappGrowthControls(tenantId).catch(() => null);
    const qualCfg = growth?.qualification;
    state.qualification = { ...(state.qualification || {}), requirement: cleanText };

    if (qualCfg?.askBudget) {
      state.stage = 'qualifying_budget';
      return {
        handled: true,
        state,
        outbound: [
          {
            type: 'interactive',
            message: qualCfg.budgetPrompt,
            interactiveButtons: qualCfg.budgetOptions.slice(0, 3).map((opt, idx) => ({
              id: `flow_qual_budget_${idx}`,
              title: opt.slice(0, 20),
            })),
          },
        ],
      };
    }

    if (!simulateOnly) {
      await saveQualifiedLeadAnswers({
        tenantId,
        senderPhone,
        senderName: state.customerName,
        requirement: cleanText,
      });
    }
    state.stage = 'browsing';
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message: `Thanks! We noted your requirement (*${cleanText}*). How would you like to proceed?`,
          interactiveButtons: [
            { id: 'flow_browse', title: isBookingIndustry(playbook.industry) ? 'Book a Slot' : 'View Catalog' },
            { id: 'flow_location', title: 'Get Location' },
          ],
        },
      ],
    };
  }

  if (state.stage === 'qualifying_budget' && cleanText) {
    const requirement = state.qualification?.requirement || null;
    state.qualification = { ...(state.qualification || {}), budget: cleanText };
    if (!simulateOnly) {
      await saveQualifiedLeadAnswers({
        tenantId,
        senderPhone,
        senderName: state.customerName,
        requirement,
        budget: cleanText,
      });
    }
    state.stage = 'browsing';
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message: `Got it! ✅\n• *Requirement:* ${requirement || 'Inquiry'}\n• *Budget:* ${cleanText}\n\nOur team has received your details. Tap below to view options, book a slot, or get directions:`,
          interactiveButtons: [
            { id: 'flow_browse', title: isBookingIndustry(playbook.industry) ? 'View Services' : 'View Catalog' },
            { id: 'flow_location', title: 'Get Location' },
          ],
        },
      ],
    };
  }

  if (
    interactiveId === 'flow_qualify' ||
    (state.stage === 'idle' &&
      !interactiveId &&
      isGreetingOrBrowseTrigger(cleanText, interactiveId))
  ) {
    const growth = await getWhatsappGrowthControls(tenantId).catch(() => null);
    const qualCfg = growth?.qualification;
    if (qualCfg?.enabled && (qualCfg.askRequirement || qualCfg.askBudget)) {
      if (qualCfg.askRequirement) {
        state.stage = 'qualifying_requirement';
        return {
          handled: true,
          state,
          outbound: [
            {
              type: 'interactive',
              message: `Hi! 👋 Welcome to *${bizName}*.\n\n${qualCfg.requirementPrompt}`,
              interactiveButtons: qualCfg.requirementOptions.slice(0, 3).map((opt, idx) => ({
                id: `flow_qual_req_${idx}`,
                title: opt.slice(0, 20),
              })),
            },
          ],
        };
      }
      state.stage = 'qualifying_budget';
      return {
        handled: true,
        state,
        outbound: [
          {
            type: 'interactive',
            message: `Hi! 👋 Welcome to *${bizName}*.\n\n${qualCfg.budgetPrompt}`,
            interactiveButtons: qualCfg.budgetOptions.slice(0, 3).map((opt, idx) => ({
              id: `flow_qual_budget_${idx}`,
              title: opt.slice(0, 20),
            })),
          },
        ],
      };
    }
  }

  // 1D. Budget-Based Top-3 Product / Service Recommender (e.g. "budget 4000", "under 2500")
  const budgetMatch =
    state.stage === 'idle' || state.stage === 'browsing'
      ? cleanText.match(/(?:budget|under|below|within|upto|up\s+to|max)\s*(?:₹|rs\.?|inr|\$)?\s*([\d,]{2,7})/i)
      : null;
  if (budgetMatch && !interactiveId) {
    const budgetAmt = Number(budgetMatch[1].replace(/,/g, ''));
    if (Number.isFinite(budgetAmt) && budgetAmt > 0) {
      const topMatches = activeItems
        .filter((it) => typeof it.price === 'number' && it.price > 0 && it.price <= budgetAmt)
        .sort((a, b) => b.price - a.price)
        .slice(0, 3);
      state.stage = 'browsing';
      if (topMatches.length > 0) {
        const lines = topMatches.map(
          (it, idx) =>
            `${idx + 1}. *${it.name}* — ${currency}${it.price}${it.description ? `\n   _${it.description.slice(0, 70)}_` : ''}`,
        );
        return {
          handled: true,
          state,
          outbound: [
            {
              type: 'interactive',
              message: `✨ Top ${topMatches.length} picks within *${currency}${budgetAmt}* at *${bizName}*:\n\n${lines.join('\n\n')}\n\nTap any option below to select or order:`,
              interactiveButtons: topMatches.map((it) => ({
                id: `flow_item_${it.id}`,
                title: `${it.name}`.slice(0, 20),
              })),
            },
          ],
        };
      }
      return {
        handled: true,
        state,
        outbound: [
          {
            type: 'interactive',
            message: `We couldn't find items priced under *${currency}${budgetAmt}* right now. Tap below to browse our full catalog:`,
            interactiveButtons: [
              { id: 'flow_browse', title: isBookingIndustry(playbook.industry) ? 'View Services' : 'View Catalog' },
            ],
          },
        ],
      };
    }
  }

  // 2. Greeting / Browse Catalog / "Today's Menu"
  if (isGreetingOrBrowseTrigger(cleanText, interactiveId) && state.stage !== 'awaiting_address') {
    const headerMsg =
      playbook.welcomeMessage || defaultWelcomeForIndustry(playbook.industry, bizName);
    state.stage = 'browsing';
    return {
      handled: true,
      state,
      outbound: [
        buildCatalogInteractiveList({
          playbook,
          items: activeItems,
          headerMessage: headerMsg,
        }),
      ],
    };
  }

  // 3. Item Selected (by interactive `flow_item_<id>` OR direct text match)
  let matchedItem: WhatsappPlaybookItem | undefined;
  if (interactiveId?.startsWith('flow_item_')) {
    const idTarget = interactiveId.replace('flow_item_', '');
    matchedItem = activeItems.find((i) => i.id === idTarget);
  } else if (state.stage === 'browsing' || state.stage === 'idle') {
    matchedItem = activeItems.find(
      (i) =>
        cleanLower === i.name.toLowerCase() ||
        (cleanLower.length >= 3 && i.name.toLowerCase().includes(cleanLower)),
    );
  }

  if (matchedItem) {
    state.activeItemId = matchedItem.id;

    // 3A. Booking / Salon / Service vertical -> show full service price details + live slots
    if (isBookingIndustry(playbook.industry)) {
      state.cart = [
        {
          itemId: matchedItem.id,
          name: matchedItem.name,
          price: matchedItem.price,
          qty: 1,
          durationMins: matchedItem.durationMins || 30,
        },
      ];
      state.stage = 'awaiting_slot';

      const tenantRow = await db.tenant
        .findUnique({ where: { id: tenantId }, select: { country: true, settingsJson: true } })
        .catch(() => null);
      const tz = resolveTenantLocale({
        tenantCountry: tenantRow?.country,
        settingsJson: tenantRow?.settingsJson,
      }).timeZone;
      const nowParts = getLocalDateParts(new Date(), tz);
      const tomorrowStr = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 1))
        .toISOString()
        .split('T')[0];

      const avail = !simulateOnly
        ? await checkAvailability({ tenantId, date: tomorrowStr, timezone: tz }).catch(() => null)
        : null;

      const slots = avail?.slots?.length
        ? avail.slots.slice(0, 2).map((s) => ({
            dateStr: tomorrowStr,
            timeStr: s.startTime || '11:00',
            label: `Tomorrow ${s.label}`,
          }))
        : [
            { dateStr: tomorrowStr, timeStr: '11:00', label: 'Tomorrow 11:00 AM' },
            { dateStr: tomorrowStr, timeStr: '16:00', label: 'Tomorrow 4:00 PM' },
          ];

      const detailLines = [
        `✨ *${matchedItem.name}*`,
        `💰 *Price:* ${currency}${matchedItem.price}`,
        matchedItem.durationMins ? `⏱️ *Duration:* ${matchedItem.durationMins} mins` : '',
        matchedItem.description ? `📝 ${matchedItem.description}` : '',
        '',
        `Which slot would you like to book? (Tap a time or reply with your date & time):`,
      ]
        .filter((l) => l !== '')
        .join('\n');

      return {
        handled: true,
        state,
        outbound: [
          {
            type: 'interactive',
            message: detailLines,
            interactiveButtons: [
              ...slots.map((s) => ({
                id: `flow_slot_${s.dateStr}|${s.timeStr}`,
                title: s.label.slice(0, 20),
              })),
              { id: 'flow_browse', title: 'Other Services' },
            ],
          },
        ],
      };
    }

    // 3B. Restaurant / Bakery / Shopify / Kirana -> show product details (+ image if any) & ask quantity
    state.stage = 'awaiting_qty';
    const outbound: PlaybookTurnMessage[] = [];
    if (matchedItem.imageUrl) {
      outbound.push({
        type: 'image',
        mediaUrl: matchedItem.imageUrl,
        message: `${matchedItem.name} — ${currency}${matchedItem.price}`,
      });
    }

    const detailMsg = [
      `🛍️ *${matchedItem.name}*`,
      `💰 *Price:* ${currency}${matchedItem.price}${matchedItem.unit ? ` / ${matchedItem.unit}` : ''}`,
      matchedItem.description ? `${matchedItem.description}` : '',
      typeof matchedItem.stock === 'number' ? `📦 In Stock: ${matchedItem.stock}` : '',
      '',
      `How many would you like? (Tap below or type any quantity):`,
    ]
      .filter((l) => l !== '')
      .join('\n');

    outbound.push({
      type: 'interactive',
      message: detailMsg,
      interactiveButtons: [
        { id: 'flow_qty_1', title: `Qty: 1 (${currency}${matchedItem.price})` },
        { id: 'flow_qty_2', title: `Qty: 2 (${currency}${matchedItem.price * 2})` },
        { id: 'flow_browse', title: 'Back to List' },
      ],
    });

    return { handled: true, state, outbound };
  }

  // 4. Booking Slot Selected (by button OR typed time/date)
  if (state.stage === 'awaiting_slot' && (interactiveId?.startsWith('flow_slot_') || cleanText.length >= 3)) {
    let dateStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    let timeStr = '11:00';
    let label = cleanText;

    if (interactiveId?.startsWith('flow_slot_')) {
      const parts = interactiveId.replace('flow_slot_', '').split('|');
      dateStr = parts[0] || dateStr;
      timeStr = parts[1] || timeStr;
      label = interactiveTitle || `${dateStr} ${timeStr}`;
    }

    state.selectedSlot = { dateStr, timeStr, label };
    state.stage = 'confirming';
    const service = state.cart[0];
    const total = service ? service.price * service.qty : 0;

    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message:
            `📋 *Booking Summary — ${bizName}*\n\n` +
            `• *Service:* ${service?.name || 'Appointment'}\n` +
            `• *Price:* ${currency}${total}\n` +
            (service?.durationMins ? `• *Duration:* ${service.durationMins} mins\n` : '') +
            `• *Slot:* ${label}\n\n` +
            `Confirm this appointment now?`,
          interactiveButtons: [
            { id: 'flow_confirm', title: 'Confirm Booking' },
            { id: 'flow_browse', title: 'Change Service' },
            { id: 'flow_cancel', title: 'Cancel' },
          ],
        },
      ],
    };
  }

  // 5. Quantity Selected (`flow_qty_1` / `flow_qty_2` / numeric reply)
  const qtyMatch =
    interactiveId?.startsWith('flow_qty_')
      ? Number(interactiveId.replace('flow_qty_', ''))
      : state.stage === 'awaiting_qty' && /^\d{1,2}$/.test(cleanText)
        ? Number(cleanText)
        : NaN;

  if (state.stage === 'awaiting_qty' && Number.isFinite(qtyMatch) && qtyMatch >= 1 && qtyMatch <= 50) {
    const item = activeItems.find((i) => i.id === state.activeItemId) || activeItems[0];
    const existingIdx = state.cart.findIndex((c) => c.itemId === item.id);
    if (existingIdx >= 0) {
      state.cart[existingIdx] = { ...state.cart[existingIdx], qty: state.cart[existingIdx].qty + qtyMatch };
    } else {
      state.cart.push({
        itemId: item.id,
        name: item.name,
        price: item.price,
        qty: qtyMatch,
        imageUrl: item.imageUrl,
      });
    }
    state.activeItemId = undefined;

    const { lines, total } = formatCartLines(state.cart, currency);
    state.stage = 'awaiting_fulfillment';
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message:
            `🧺 *Your Order So Far*\n${lines}\n\n*Total: ${currency}${total.toFixed(0)}*\n\n` +
            `How would you like to proceed?`,
          interactiveButtons: [
            {
              id: 'flow_mode_pickup',
              title: playbook.industry === 'restaurant' ? 'Pickup / Dine-in' : 'Store Pickup',
            },
            { id: 'flow_mode_delivery', title: 'Home Delivery' },
            { id: 'flow_browse', title: 'Add More Items' },
          ],
        },
      ],
    };
  }

  // 6. Fulfillment Mode Selected (`flow_mode_pickup` / `flow_mode_delivery`)
  if (
    state.stage === 'awaiting_fulfillment' &&
    (interactiveId === 'flow_mode_pickup' ||
      interactiveId === 'flow_mode_delivery' ||
      /\b(pickup|dine|takeaway|delivery|deliver)\b/i.test(cleanLower))
  ) {
    const isDelivery =
      interactiveId === 'flow_mode_delivery' || /\b(delivery|deliver)\b/i.test(cleanLower);
    state.fulfillment = isDelivery ? 'delivery' : 'pickup';

    if (isDelivery && !state.address) {
      state.stage = 'awaiting_address';
      return {
        handled: true,
        state,
        outbound: [
          {
            type: 'text',
            message: `📍 Please share your *delivery address* (with landmark or pin code) so we can calculate your final confirmation:`,
          },
        ],
      };
    }

    state.stage = 'confirming';
    const { lines, total } = formatCartLines(state.cart, currency);
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message:
            `🧾 *Order Summary — ${bizName}*\n\n` +
            `${lines}\n` +
            `• *Mode:* ${state.fulfillment === 'delivery' ? 'Home Delivery' : 'Pickup / Counter'}\n` +
            `\n*Payable Total: ${currency}${total.toFixed(0)}*\n\n` +
            `Choose how you'd like to pay & confirm:`,
          interactiveButtons: [
            { id: 'flow_confirm_cod', title: 'Cash on Delivery' },
            { id: 'flow_confirm_upi', title: 'Pay Online / UPI' },
            { id: 'flow_browse', title: 'Add More Items' },
          ],
        },
      ],
    };
  }

  // 7. Address Captured
  if (state.stage === 'awaiting_address' && cleanText.length >= 4) {
    state.address = cleanText.slice(0, 260);
    state.stage = 'confirming';
    const { lines, total } = formatCartLines(state.cart, currency);
    return {
      handled: true,
      state,
      outbound: [
        {
          type: 'interactive',
          message:
            `🧾 *Order Summary — ${bizName}*\n\n` +
            `${lines}\n` +
            `• *Delivery To:* ${state.address}\n` +
            `\n*Payable Total: ${currency}${total.toFixed(0)}*\n\n` +
            `Choose your payment method to place the order:`,
          interactiveButtons: [
            { id: 'flow_confirm_cod', title: 'Cash on Delivery' },
            { id: 'flow_confirm_upi', title: 'Pay Online / UPI' },
            { id: 'flow_browse', title: 'Add More Items' },
          ],
        },
      ],
    };
  }

  // 8. Final Order / Booking Confirmation (`flow_confirm*` / "yes" / "confirm" / "cod" / "upi")
  if (
    state.stage === 'confirming' &&
    (interactiveId === 'flow_confirm' ||
      interactiveId === 'flow_confirm_cod' ||
      interactiveId === 'flow_confirm_upi' ||
      /^(yes|y|confirm|ok|book|order|cod|cash|upi|online|haan|ha|ji)\b/i.test(cleanLower))
  ) {
    const chosenPaymentMethod: 'cod' | 'upi' =
      interactiveId === 'flow_confirm_upi' || /\b(upi|online|pay\s*now)\b/i.test(cleanLower)
        ? 'upi'
        : 'cod';
    state.paymentMethod = chosenPaymentMethod;
    // 8A. Booking Confirmation (Salon / Service)
    if (isBookingIndustry(playbook.industry)) {
      const service = state.cart[0];
      const total = service ? service.price * service.qty : 0;
      const slot = state.selectedSlot;
      let bookingId = `sim_bk_${randomBytes(3).toString('hex')}`;

      if (!simulateOnly) {
        const bookingRes = await createAppointmentBooking({
          tenantId,
          serviceName: service?.name || 'Appointment',
          date: slot?.dateStr || new Date(Date.now() + 86400000).toISOString().split('T')[0],
          time: slot?.timeStr || '11:00',
          durationMinutes: service?.durationMins || 30,
          customer: {
            name: state.customerName || senderName || 'WhatsApp Customer',
            phone: senderPhone,
          },
          notes: `Booked via WhatsApp Flow · ${service?.name || 'Service'} (${currency}${total})`,
          source: 'ai_chat_widget',
          bypassAvailabilityCheck: true,
        }).catch(() => null);
        if (bookingRes?.booking?.id) {
          bookingId = bookingRes.booking.id;
        }
      }

      const refCode = bookingId.slice(-6).toUpperCase();
      return {
        handled: true,
        bookingId,
        orderRef: `BK-${refCode}`,
        state: { stage: 'idle', cart: [], lastOrderRef: `BK-${refCode}` },
        outbound: [
          {
            type: 'text',
            message:
              `✅ *Appointment Confirmed — ${bizName}!*\n\n` +
              `• *Booking ID:* #${refCode}\n` +
              `• *Service:* ${service?.name || 'Service'} (${currency}${total})\n` +
              `• *Time:* ${slot?.label || 'Scheduled'}\n\n` +
              `We look forward to seeing you! Reply *"Menu"* anytime to view other services.`,
          },
        ],
      };
    }

    // 8B. Order Confirmation (Restaurant / Bakery / Shopify / Kirana)
    const { lines, total } = formatCartLines(state.cart, currency);
    let orderId = `sim_ord_${randomBytes(3).toString('hex')}`;
    if (!simulateOnly) {
      const cfgRes = await resolveTenantCommerceConfigRow(tenantId);
      if (cfgRes.config) {
        const orderRow = await db.gptformCommerceOrder
          .create({
            data: {
              configId: cfgRes.config.id,
              businessId: cfgRes.config.businessId,
              customerPhone: senderPhone,
              customerName: state.customerName || senderName || null,
              status: 'CONFIRMED',
              itemsJson: JSON.stringify(
                state.cart.map((c) => ({
                  productId: c.itemId,
                  name: c.name,
                  qty: c.qty,
                  price: c.price,
                  amount: c.price * c.qty,
                })),
              ),
              total,
              deliveryAddress: state.address || null,
              deliveryType: state.fulfillment || 'pickup',
              paymentStatus: 'UNPAID',
            },
            select: { id: true },
          })
          .catch(() => null);
        if (orderRow?.id) orderId = orderRow.id;
      }
      // Always sync to Inbox / Orders Lead so the team sees the ready-to-pack order immediately
      const paymentLabel = chosenPaymentMethod === 'upi' ? 'Online / UPI' : 'Cash on Delivery (COD)';
      const leadRes = await persistCapturedAgentOrder({
        tenantId,
        businessName: bizName,
        channel: 'whatsapp',
        order: {
          item: state.cart.map((c) => `${c.name} x${c.qty}`).join(', '),
          quantity: state.cart.reduce((s, c) => s + c.qty, 0),
          notes: `Total ${currency}${total} · Payment: ${paymentLabel}${state.address ? ` · Address: ${state.address}` : ''}`,
          fulfillment: state.fulfillment === 'delivery' ? 'delivery' : 'pickup',
        },
        fallbackCustomerName: senderName,
        fallbackCustomerPhone: senderPhone,
      }).catch(() => null);
      if (!cfgRes.config && leadRes?.leadId) orderId = leadRes.leadId;
    }

    const orderNum = `ORD-${orderId.slice(-6).toUpperCase()}`;
    const paymentLinkUrl =
      !simulateOnly && total > 0 && chosenPaymentMethod === 'upi'
        ? await createWhatsappOrderPaymentLink({
            tenantId,
            orderId,
            orderNum,
            total,
            currencySymbol: currency,
            businessName: bizName,
            customerPhone: senderPhone,
            customerName: state.customerName || senderName,
          })
        : null;

    const paymentSection =
      chosenPaymentMethod === 'cod'
        ? `\n\n💵 *Payment:* Cash on ${state.fulfillment === 'delivery' ? 'Delivery (COD)' : 'Pickup'} — ${currency}${total.toFixed(0)}`
        : paymentLinkUrl
          ? `\n\n💳 *Pay Online (Card / UPI / NetBanking):*\n${paymentLinkUrl}`
          : playbook.upiId
            ? `\n\n💳 *Pay via UPI:* upi://pay?pa=${playbook.upiId}&pn=${encodeURIComponent(bizName)}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(orderNum)}`
            : `\n\n💵 *Payment:* Pay ${currency}${total.toFixed(0)} on ${state.fulfillment === 'delivery' ? 'delivery' : 'pickup'}.`;

    return {
      handled: true,
      orderRef: orderNum,
      state: { stage: 'idle', cart: [], lastOrderRef: orderNum },
      outbound: [
        {
          type: 'text',
          message:
            `✅ *Order Confirmed — ${bizName}!*\n\n` +
            `*Order ID:* #${orderNum}\n` +
            `${lines}\n` +
            (state.address ? `📍 *Delivery:* ${state.address}\n` : '') +
            `*Total:* ${currency}${total.toFixed(0)}${paymentSection}\n\n` +
            `Thank you! Our team has received your order.`,
        },
      ],
    };
  }

  // 9. Keyword search match in `idle` / `browsing` (e.g. "show me paneer dishes" or "shoes")
  if (!isInformationalQuestion(cleanText) && cleanLower.length >= 3) {
    const queryWords = cleanLower.split(/\s+/).filter((w) => w.length >= 3);
    const matches = activeItems.filter((it) => {
      const hay = `${it.name} ${it.category} ${it.description || ''}`.toLowerCase();
      return queryWords.some((w) => hay.includes(w));
    });
    if (matches.length > 0 && state.stage === 'idle') {
      state.stage = 'browsing';
      return {
        handled: true,
        state,
        outbound: [
          buildCatalogInteractiveList({
            playbook,
            items: matches,
            headerMessage: `Here are matching options from *${bizName}* — tap any item to see price & order:`,
          }),
        ],
      };
    }
  }

  // Let informational questions fall through to FormAgent AI / Knowledge Base
  return {
    handled: false,
    state,
    outbound: [],
  };
}

/**
 * Live Webhook wrapper invoked from `/api/whatsapp/callback` for any tenant
 * with an active WhatsApp Business Playbook or `flow_` interactive tap.
 */
export async function handleBusinessPlaybookInbound(params: {
  tenantId: string;
  conversationId: string;
  senderPhone: string;
  senderName?: string;
  textBody: string;
  interactiveId?: string;
  interactiveTitle?: string;
}): Promise<{ handled: boolean }> {
  const { tenantId, conversationId, senderPhone, senderName, textBody, interactiveId, interactiveTitle } =
    params;

  const conv = await db.conversation
    .findFirst({
      where: { tenantId, OR: [{ conversationId }, { id: conversationId }] },
      select: { id: true, metadataJson: true, aiPaused: true },
    })
    .catch(() => null);

  if (conv?.aiPaused) {
    return { handled: false };
  }

  const meta = parseJsonSafe<Record<string, any>>(conv?.metadataJson, {});
  const currentState = (meta.businessFlowState as PlaybookFlowState | undefined) || null;

  const result = await processBusinessPlaybookTurn({
    tenantId,
    senderPhone,
    senderName,
    textBody,
    interactiveId,
    interactiveTitle,
    currentState,
  });

  if (!result.handled) {
    return { handled: false };
  }

  for (const msg of result.outbound) {
    await sendWhatsAppMessage({
      tenantId,
      to: senderPhone,
      type: msg.type,
      message: msg.message,
      mediaUrl: msg.mediaUrl,
      interactiveButtons: msg.interactiveButtons,
      interactiveHeader: msg.interactiveHeader,
      interactiveFooter: msg.interactiveFooter,
      interactiveList: msg.interactiveList,
    }).catch(() => null);
  }

  const lastMsgText = result.outbound.at(-1)?.message || '';
  if (conv?.id) {
    meta.businessFlowState = { ...result.state, updatedAt: new Date().toISOString() };
    await db.conversation
      .update({
        where: { id: conv.id },
        data: {
          metadataJson: JSON.stringify(meta),
          ...(lastMsgText
            ? {
                lastMessageAt: new Date(),
                lastMessageBody: lastMsgText.slice(0, 200),
                lastDirection: 'outbound',
              }
            : {}),
        },
      })
      .catch(() => {});
  }

  if (lastMsgText) {
    await db.inboxMessage
      .create({
        data: {
          tenantId,
          conversationId,
          channel: 'whatsapp',
          senderId: 'ai',
          senderName: 'WhatsApp Sales Flow',
          senderType: 'bot',
          direction: 'outbound',
          content: lastMsgText,
          messageType: 'text',
          status: 'sent',
          metadataJson: JSON.stringify({
            feature: 'whatsapp_business_playbook',
            stage: result.state.stage,
            orderRef: result.orderRef || null,
            bookingId: result.bookingId || null,
          }),
        },
      })
      .catch(() => {});
  }

  return { handled: true };
}

/**
 * Create a tenant-scoped Razorpay Payment Link for a confirmed WhatsApp order
 * when the tenant has Razorpay configured in `settingsJson.paymentIntegrations.razorpay`.
 */
export async function createWhatsappOrderPaymentLink(params: {
  tenantId: string;
  orderId: string;
  orderNum: string;
  total: number;
  currencySymbol?: string;
  businessName?: string;
  customerPhone: string;
  customerName?: string;
}): Promise<string | null> {
  if (!params.total || params.total <= 0) return null;
  try {
    const tenant = await db.tenant
      .findUnique({
        where: { id: params.tenantId },
        select: { settingsJson: true },
      })
      .catch(() => null);
    const settings = parseJsonSafe<Record<string, any>>(tenant?.settingsJson, {});
    const rzp = settings?.paymentIntegrations?.razorpay;
    if (!rzp?.enabled || !rzp?.keyId || !rzp?.keySecret) return null;

    const currency = params.currencySymbol === '$' ? 'USD' : 'INR';
    const amountMinor = Math.round(params.total * 100);
    if (amountMinor < 100) return null;

    const auth = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
    const cleanPhone = params.customerPhone.replace(/[^\d+]/g, '');
    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountMinor,
        currency,
        description: `Order #${params.orderNum}${params.businessName ? ` — ${params.businessName}` : ''}`,
        customer: {
          name: params.customerName || 'WhatsApp Customer',
          ...(cleanPhone.length >= 10 ? { contact: cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone}` } : {}),
        },
        notes: {
          tenantId: params.tenantId,
          commerceOrderId: params.orderId,
          orderNum: params.orderNum,
          customerPhone: params.customerPhone,
          source: 'whatsapp_playbook',
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { short_url?: string };
    return data?.short_url || null;
  } catch {
    return null;
  }
}

export interface MetaCatalogOrderItem {
  product_retailer_id: string;
  quantity: number;
  item_price: number;
  currency?: string;
}

/**
 * Handle native Meta WhatsApp Catalog Cart submissions (`message.type === 'order'`).
 * Maps cart items against the tenant's playbook / synced store catalog, persists
 * `GptformCommerceOrder` (or fallback Lead order), and sends confirmation + payment link.
 */
export async function handleMetaCatalogOrderInbound(params: {
  tenantId: string;
  conversationId: string;
  senderPhone: string;
  senderName?: string;
  order: {
    catalog_id?: string;
    text?: string;
    product_items?: MetaCatalogOrderItem[];
  };
}): Promise<{ handled: boolean; orderRef?: string }> {
  const { tenantId, conversationId, senderPhone, senderName, order } = params;
  const rawItems = Array.isArray(order?.product_items) ? order.product_items : [];
  if (rawItems.length === 0) {
    return { handled: false };
  }

  const { playbook } = await getTenantWhatsappPlaybook(tenantId);
  const bizName = playbook.businessName || 'Our Business';
  const currency = playbook.currencySymbol || '₹';

  const cartItems: PlaybookCartItem[] = rawItems.map((pi) => {
    const rid = String(pi.product_retailer_id || '').trim();
    const matched = playbook.items.find(
      (it) => it.id === rid || it.id.toLowerCase() === rid.toLowerCase(),
    );
    const qty = Math.max(1, Number(pi.quantity || 1));
    const price = Number(pi.item_price ?? matched?.price ?? 0);
    return {
      itemId: rid || matched?.id || 'catalog_item',
      name: matched?.name || rid || 'Catalog Product',
      price: Number.isFinite(price) ? price : 0,
      qty,
      imageUrl: matched?.imageUrl,
    };
  });

  const { lines, total } = formatCartLines(cartItems, currency);
  const cfgRes = await resolveTenantCommerceConfigRow(tenantId);
  let orderId = `cat_ord_${randomBytes(3).toString('hex')}`;

  if (cfgRes.config) {
    const created = await db.gptformCommerceOrder
      .create({
        data: {
          configId: cfgRes.config.id,
          businessId: cfgRes.config.businessId,
          customerPhone: senderPhone,
          customerName: senderName || null,
          status: 'CONFIRMED',
          itemsJson: JSON.stringify(
            cartItems.map((c) => ({
              productId: c.itemId,
              name: c.name,
              qty: c.qty,
              price: c.price,
              amount: c.price * c.qty,
            })),
          ),
          total,
          deliveryType: 'delivery',
          notes: order.text ? String(order.text).slice(0, 240) : 'Meta WhatsApp Catalog Cart Order',
          paymentStatus: 'UNPAID',
        },
        select: { id: true },
      })
      .catch(() => null);
    if (created?.id) orderId = created.id;
  } else {
    const leadRes = await persistCapturedAgentOrder({
      tenantId,
      businessName: bizName,
      channel: 'whatsapp',
      order: {
        item: cartItems.map((c) => `${c.name} x${c.qty}`).join(', '),
        quantity: cartItems.reduce((s, c) => s + c.qty, 0),
        notes: `Meta Catalog Cart · Total ${currency}${total}`,
        fulfillment: 'delivery',
      },
      fallbackCustomerName: senderName,
      fallbackCustomerPhone: senderPhone,
    }).catch(() => null);
    if (leadRes?.leadId) orderId = leadRes.leadId;
  }

  const orderNum = `ORD-${orderId.slice(-6).toUpperCase()}`;
  const paymentLinkUrl =
    total > 0
      ? await createWhatsappOrderPaymentLink({
          tenantId,
          orderId,
          orderNum,
          total,
          currencySymbol: currency,
          businessName: bizName,
          customerPhone: senderPhone,
          customerName: senderName,
        })
      : null;

  const paymentLine = paymentLinkUrl
    ? `\n\n💳 *Pay Online:* ${paymentLinkUrl}`
    : playbook.upiId
      ? `\n\n💳 *Pay via UPI:* upi://pay?pa=${playbook.upiId}&pn=${encodeURIComponent(bizName)}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(orderNum)}`
      : `\n\n💵 *Payment:* Pay ${currency}${total.toFixed(0)} on delivery.`;

  const replyText =
    `✅ *Catalog Order Received — ${bizName}!*\n\n` +
    `*Order ID:* #${orderNum}\n` +
    `${lines}\n` +
    `*Total:* ${currency}${total.toFixed(0)}${paymentLine}\n\n` +
    `Thank you for shopping with us!`;

  await sendWhatsAppMessage({
    tenantId,
    to: senderPhone,
    type: 'text',
    message: replyText,
  }).catch(() => null);

  await db.inboxMessage
    .create({
      data: {
        tenantId,
        conversationId,
        channel: 'whatsapp',
        senderId: 'ai',
        senderName: 'WhatsApp Catalog Order',
        senderType: 'bot',
        direction: 'outbound',
        content: replyText,
        messageType: 'text',
        status: 'sent',
        metadataJson: JSON.stringify({
          feature: 'whatsapp_meta_catalog_order',
          catalogId: order.catalog_id || null,
          orderRef: orderNum,
          orderId,
        }),
      },
    })
    .catch(() => {});

  return { handled: true, orderRef: orderNum };
}
