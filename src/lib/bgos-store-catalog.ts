import { db } from '@/lib/db';
import { sanitizePublicImageUrl } from '@/lib/bgos-business-sanitizers';
import type {
  BgosFulfillmentMode,
  BgosProduct,
  BgosProductVariant,
  BgosSocialProfiles,
  BgosStoreSettings,
} from '../../shared/bgos-contracts';

const VALID_FULFILLMENT_MODES: BgosFulfillmentMode[] = [
  'pickup',
  'delivery',
  'food_order',
  'in_store',
];

function safeObj(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...(raw as Record<string, any>) };
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export function normalizeSocialUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function normalizeBgosProductInput(
  raw: any,
  fallbackId?: string,
): BgosProduct | null {
  const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;

  const id =
    typeof raw?.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : fallbackId || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const description = typeof raw?.description === 'string' ? raw.description.trim() : '';
  const category = typeof raw?.category === 'string' && raw.category.trim() ? raw.category.trim() : 'General';
  const parsedPrice =
    raw?.price === null || raw?.price === undefined || raw?.price === ''
      ? null
      : Number(raw.price);
  const price = parsedPrice !== null && Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : null;
  const imageUrl = sanitizePublicImageUrl(raw?.imageUrl) || null;

  const parsedStock =
    raw?.stockQty === null || raw?.stockQty === undefined || raw?.stockQty === ''
      ? raw?.stock !== undefined && raw?.stock !== null && raw?.stock !== ''
        ? Number(raw.stock)
        : null
      : Number(raw.stockQty);
  const stockQty =
    parsedStock !== null && Number.isFinite(parsedStock) && parsedStock >= 0
      ? Math.round(parsedStock)
      : null;

  const parsedLow =
    raw?.lowStockAt === null || raw?.lowStockAt === undefined || raw?.lowStockAt === ''
      ? 3
      : Number(raw.lowStockAt);
  const lowStockAt =
    Number.isFinite(parsedLow) && parsedLow >= 0 ? Math.round(parsedLow) : 3;

  const unit = typeof raw?.unit === 'string' && raw.unit.trim() ? raw.unit.trim().slice(0, 24) : null;

  const rawVariants = Array.isArray(raw?.variants) ? raw.variants : [];
  const variants: BgosProductVariant[] = [];
  for (let i = 0; i < rawVariants.length; i += 1) {
    const v = rawVariants[i];
    if (!v || typeof v !== 'object') continue;
    const label = typeof v.label === 'string' ? v.label.trim() : '';
    const vPrice = Number(v.price);
    if (!label || !Number.isFinite(vPrice) || vPrice < 0) continue;
    const vStockRaw =
      v.stockQty === null || v.stockQty === undefined || v.stockQty === ''
        ? null
        : Number(v.stockQty);
    const vStockQty =
      vStockRaw !== null && Number.isFinite(vStockRaw) && vStockRaw >= 0
        ? Math.round(vStockRaw)
        : null;
    const vInStock = v.inStock !== false && (vStockQty === null || vStockQty > 0);
    variants.push({
      id: typeof v.id === 'string' && v.id.trim() ? v.id.trim() : `var_${i + 1}`,
      label: label.slice(0, 40),
      price: Math.round(vPrice * 100) / 100,
      stockQty: vStockQty,
      inStock: vInStock,
    });
  }

  let inStock = raw?.inStock !== false;
  if (variants.length > 0) {
    inStock = raw?.inStock !== false && variants.some((v) => v.inStock);
  } else if (stockQty !== null && stockQty <= 0) {
    inStock = false;
  }

  const modesRaw = Array.isArray(raw?.fulfillmentModes) ? raw.fulfillmentModes : [];
  const fulfillmentModes = modesRaw.filter(
    (m: unknown): m is BgosFulfillmentMode =>
      typeof m === 'string' && (VALID_FULFILLMENT_MODES as string[]).includes(m),
  );

  return {
    id,
    name,
    description,
    price: price ?? (variants[0]?.price ?? null),
    category,
    imageUrl,
    inStock,
    stockQty,
    lowStockAt,
    unit,
    ...(variants.length > 0 ? { variants } : {}),
    fulfillmentModes: fulfillmentModes.length > 0 ? fulfillmentModes : ['pickup', 'delivery'],
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function parseBgosProducts(settingsRaw: unknown): BgosProduct[] {
  const settings = safeObj(settingsRaw);
  const arr = Array.isArray(settings.bgosProducts) ? settings.bgosProducts : [];
  const out: BgosProduct[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < arr.length; i += 1) {
    const normalized = normalizeBgosProductInput(arr[i], `prod_${i + 1}`);
    if (!normalized) continue;
    const key = normalized.id || normalized.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

export function parseBgosStoreSettings(settingsRaw: unknown): BgosStoreSettings {
  const settings = safeObj(settingsRaw);
  const store = safeObj(settings.bgosStoreSettings);
  const minOrderRaw =
    store.minOrderAmount === null || store.minOrderAmount === undefined || store.minOrderAmount === ''
      ? null
      : Number(store.minOrderAmount);

  const offerRaw = safeObj(store.offer);
  const offerDiscountVal = Number(offerRaw.discountValue);
  const offerMinRaw =
    offerRaw.minOrderAmount === null || offerRaw.minOrderAmount === undefined || offerRaw.minOrderAmount === ''
      ? null
      : Number(offerRaw.minOrderAmount);
  const offer =
    Object.keys(offerRaw).length > 0
      ? {
          enabled: Boolean(offerRaw.enabled),
          title:
            typeof offerRaw.title === 'string' && offerRaw.title.trim()
              ? offerRaw.title.trim().slice(0, 100)
              : '10% Off Your Order',
          code:
            typeof offerRaw.code === 'string' && offerRaw.code.trim()
              ? offerRaw.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'OFFER10'
              : 'OFFER10',
          discountType: (offerRaw.discountType === 'flat' ? 'flat' : 'percent') as 'percent' | 'flat',
          discountValue:
            Number.isFinite(offerDiscountVal) && offerDiscountVal > 0
              ? Math.min(offerRaw.discountType === 'flat' ? 100000 : 90, Math.round(offerDiscountVal))
              : 10,
          minOrderAmount:
            offerMinRaw !== null && Number.isFinite(offerMinRaw) && offerMinRaw >= 0
              ? offerMinRaw
              : null,
        }
      : undefined;

  const fallbackUpi =
    typeof store.upiId === 'string' && store.upiId.trim()
      ? store.upiId.trim()
      : typeof settings?.bookingPageConfig?.paymentConfig?.upiId === 'string' &&
          settings.bookingPageConfig.paymentConfig.upiId.trim()
        ? settings.bookingPageConfig.paymentConfig.upiId.trim()
        : typeof settings?.upiId === 'string'
          ? settings.upiId.trim()
          : '';

  return {
    pickupEnabled: store.pickupEnabled !== false,
    deliveryEnabled: Boolean(store.deliveryEnabled),
    foodOrderingEnabled: Boolean(store.foodOrderingEnabled),
    inStoreShoppingEnabled: store.inStoreShoppingEnabled !== false,
    orderActionUrl: typeof store.orderActionUrl === 'string' ? store.orderActionUrl.trim() : '',
    deliveryRadius: typeof store.deliveryRadius === 'string' ? store.deliveryRadius.trim() : '',
    minOrderAmount:
      minOrderRaw !== null && Number.isFinite(minOrderRaw) && minOrderRaw >= 0
        ? minOrderRaw
        : null,
    upiId: fallbackUpi,
    ...(offer ? { offer } : {}),
  };
}

export function parseSocialProfiles(
  socialLinksJson: unknown,
  settingsRaw?: unknown,
): BgosSocialProfiles {
  const fromTenant = safeObj(socialLinksJson);
  const settings = safeObj(settingsRaw);
  const fromSettings = safeObj(settings.socialProfiles);

  const pick = (k: keyof BgosSocialProfiles) => {
    const val = fromSettings[k] ?? fromTenant[k] ?? '';
    return typeof val === 'string' && val.trim() ? val.trim() : undefined;
  };

  return {
    facebook: pick('facebook'),
    instagram: pick('instagram'),
    linkedin: pick('linkedin'),
    twitter: pick('twitter'),
    youtube: pick('youtube'),
    threads: pick('threads'),
    spotify: pick('spotify'),
    pinterest: pick('pinterest'),
  };
}

export async function persistStoreCatalogAndSync(params: {
  tenantId: string;
  settings: Record<string, any>;
  products: BgosProduct[];
  storeSettings: BgosStoreSettings;
  socialProfiles: BgosSocialProfiles;
}): Promise<void> {
  const cleanSocial: Record<string, string> = {};
  for (const key of ['facebook', 'instagram', 'linkedin', 'twitter', 'youtube', 'threads', 'spotify', 'pinterest'] as const) {
    const url = normalizeSocialUrl(params.socialProfiles[key]);
    if (url) cleanSocial[key] = url;
  }

  const cleanUpiId = typeof params.storeSettings.upiId === 'string' ? params.storeSettings.upiId.trim() : '';
  const prevBookingCfg = safeObj(params.settings.bookingPageConfig);
  const prevPaymentCfg = safeObj(prevBookingCfg.paymentConfig);

  const nextSettings: Record<string, any> = {
    ...params.settings,
    bgosProducts: params.products,
    activeGbpProducts: params.products.filter((p) => p.inStock).map((p) => p.name),
    bgosStoreSettings: params.storeSettings,
    socialProfiles: cleanSocial,
    ...(cleanUpiId
      ? {
          upiId: cleanUpiId,
          bookingPageConfig: {
            ...prevBookingCfg,
            paymentConfig: {
              ...prevPaymentCfg,
              enabled: true,
              upiId: cleanUpiId,
            },
          },
        }
      : {}),
  };

  await db.tenant.update({
    where: { id: params.tenantId },
    data: {
      settingsJson: JSON.stringify(nextSettings),
      socialLinksJson: JSON.stringify(cleanSocial),
    },
  });

  if (typeof (db as any).brandProfile?.updateMany === 'function') {
    await (db as any).brandProfile
      .updateMany({
        where: { tenantId: params.tenantId },
        data: {
          products: JSON.stringify(
            params.products.map((p) => ({
              name: p.name,
              price: p.price,
              category: p.category,
              description: p.description,
              inStock: p.inStock,
            })),
          ),
        },
      })
      .catch(() => {});
  }

  // Keep GptformCommerceConfig.catalogJson in sync so /store/[slug] & WhatsApp AI Agent
  // immediately reflect single-source price & stock updates.
  try {
    const aiBusinesses = await (db as any).aiBusiness?.findMany?.({
      where: { tenantId: params.tenantId },
      select: { id: true },
    });
    if (Array.isArray(aiBusinesses) && aiBusinesses.length > 0) {
      const bizIds = aiBusinesses.map((b: { id: string }) => b.id);
      const syncedCatalog = params.products
        .filter((p) => p.inStock !== false)
        .map((p) => ({
          id: p.id,
          name: p.name,
          title: p.name,
          description: p.description || '',
          price: p.price ?? 0,
          category: p.category || 'Store',
          imageUrl: p.imageUrl || undefined,
          inStock: p.inStock !== false,
        }));
      await (db as any).gptformCommerceConfig
        ?.updateMany?.({
          where: { businessId: { in: bizIds } },
          data: {
            catalogJson: JSON.stringify(syncedCatalog),
            ...(cleanUpiId ? { upiId: cleanUpiId } : {}),
          },
        })
        ?.catch(() => {});
    }
  } catch {
    // non-fatal commerce sync
  }

  const { ensureAndSyncBusinessChatbot } = await import('@/lib/bgos-business-chatbot');
  await ensureAndSyncBusinessChatbot(params.tenantId, {
    triggerSource: 'store_catalog_update',
  }).catch(() => {});
}

/**
 * Adjust numeric stock levels on `bgosProducts` when orders are created/cancelled
 * and immediately mark 0-qty items or variants Out of Stock + sync WhatsApp/store.
 */
export async function adjustBgosInventoryStock(params: {
  tenantId: string;
  items: Array<{ productId?: string; variantId?: string; variantLabel?: string; name: string; quantity: number }>;
  direction: 'deduct' | 'restore';
}): Promise<{ updated: number }> {
  if (!params.tenantId || !Array.isArray(params.items) || params.items.length === 0) {
    return { updated: 0 };
  }
  const tenant = await db.tenant.findUnique({
    where: { id: params.tenantId },
    select: { id: true, settingsJson: true, socialLinksJson: true },
  });
  if (!tenant) return { updated: 0 };

  const settings = safeObj(tenant.settingsJson);
  const products = parseBgosProducts(settings);
  if (products.length === 0) return { updated: 0 };

  const deltaSign = params.direction === 'deduct' ? -1 : 1;
  let updatedCount = 0;

  for (const line of params.items) {
    const qty = Math.max(1, Math.round(Number(line.quantity) || 1));
    const idx = products.findIndex(
      (p) =>
        (line.productId && p.id === line.productId) ||
        p.name.toLowerCase() === line.name.toLowerCase(),
    );
    if (idx < 0) continue;

    const prod = { ...products[idx] };
    if (Array.isArray(prod.variants) && prod.variants.length > 0) {
      const variants = prod.variants.map((v) => ({ ...v }));
      const vIdx = variants.findIndex(
        (v) =>
          (line.variantId && v.id === line.variantId) ||
          (line.variantLabel && v.label.toLowerCase() === line.variantLabel.toLowerCase()),
      );
      if (vIdx >= 0 && typeof variants[vIdx].stockQty === 'number') {
        const nextQty = Math.max(0, variants[vIdx].stockQty! + deltaSign * qty);
        variants[vIdx].stockQty = nextQty;
        variants[vIdx].inStock = nextQty > 0;
        prod.variants = variants;
        prod.inStock = variants.some((v) => v.inStock);
        prod.updatedAt = new Date().toISOString();
        products[idx] = prod;
        updatedCount += 1;
      }
    } else if (typeof prod.stockQty === 'number') {
      const nextQty = Math.max(0, prod.stockQty + deltaSign * qty);
      prod.stockQty = nextQty;
      prod.inStock = nextQty > 0;
      prod.updatedAt = new Date().toISOString();
      products[idx] = prod;
      updatedCount += 1;
    }
  }

  if (updatedCount > 0) {
    await persistStoreCatalogAndSync({
      tenantId: tenant.id,
      settings,
      products,
      storeSettings: parseBgosStoreSettings(settings),
      socialProfiles: parseSocialProfiles(tenant.socialLinksJson, settings),
    });
  }

  return { updated: updatedCount };
}
