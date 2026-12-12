import type { BgosProduct } from '../../../shared/bgos-contracts';

export type FoodDietaryTag = 'VEGETARIAN' | 'VEGAN' | 'GLUTEN_FREE' | 'HALAL' | 'KOSHER';

const VALID_DIETARY = new Set<FoodDietaryTag>([
  'VEGETARIAN',
  'VEGAN',
  'GLUTEN_FREE',
  'HALAL',
  'KOSHER',
]);

export interface FoodMenuDish {
  id: string;
  name: string;
  description?: string;
  price?: number | null;
  currencyCode?: string;
  dietary?: FoodDietaryTag[];
  isSpicy?: boolean;
  isPopular?: boolean;
  available?: boolean;
}

export interface FoodMenuSection {
  id: string;
  name: string;
  description?: string;
  items: FoodMenuDish[];
}

export interface GbpFoodMenuDocument {
  menuName: string;
  currencyCode: string;
  cuisines?: string[];
  sections: FoodMenuSection[];
  syncedToGoogle?: boolean;
  lastSyncedAt?: string | null;
  publishedToBgosPage?: boolean;
  updatedAt?: string;
}

function makeSlugId(prefix: string, label: string, idx: number): string {
  const clean = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return `${prefix}_${clean || 'item'}_${idx + 1}`;
}

export function normalizeDietaryTags(raw: unknown): FoodDietaryTag[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<FoodDietaryTag>();
  for (const val of raw) {
    const upper = String(val || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (VALID_DIETARY.has(upper as FoodDietaryTag)) {
      out.add(upper as FoodDietaryTag);
    } else if (upper === 'VEG') {
      out.add('VEGETARIAN');
    }
  }
  return Array.from(out);
}

export function normalizeFoodMenuDocument(
  raw: unknown,
  fallbackCurrency = 'INR',
): GbpFoodMenuDocument {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const currencyCode =
    typeof obj.currencyCode === 'string' && /^[A-Z]{3}$/i.test(obj.currencyCode.trim())
      ? obj.currencyCode.trim().toUpperCase()
      : fallbackCurrency;

  const menuName =
    typeof obj.menuName === 'string' && obj.menuName.trim()
      ? obj.menuName.trim().slice(0, 80)
      : 'Main Menu';

  const cuisines = Array.isArray(obj.cuisines)
    ? obj.cuisines
        .map((c: unknown) => String(c || '').trim().toUpperCase().replace(/[\s-]+/g, '_'))
        .filter(Boolean)
        .slice(0, 12)
    : undefined;

  const sectionsRaw = Array.isArray(obj.sections) ? obj.sections : [];
  const sections: FoodMenuSection[] = [];

  sectionsRaw.forEach((sec: any, sIdx: number) => {
    const secName = typeof sec?.name === 'string' ? sec.name.trim().slice(0, 100) : '';
    if (!secName) return;
    const rawItems = Array.isArray(sec?.items) ? sec.items : [];
    const items: FoodMenuDish[] = [];

    rawItems.forEach((item: any, iIdx: number) => {
      const dishName = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : '';
      if (!dishName) return;
      const numericPrice =
        item?.price === null || item?.price === undefined || item?.price === ''
          ? null
          : Number(item.price);
      const price =
        numericPrice !== null && Number.isFinite(numericPrice) && numericPrice >= 0
          ? Number(numericPrice.toFixed(2))
          : null;

      items.push({
        id:
          typeof item?.id === 'string' && item.id.trim()
            ? item.id.trim()
            : makeSlugId('dish', dishName, sIdx * 100 + iIdx),
        name: dishName,
        description:
          typeof item?.description === 'string' && item.description.trim()
            ? item.description.trim().slice(0, 500)
            : undefined,
        price,
        currencyCode:
          typeof item?.currencyCode === 'string' && /^[A-Z]{3}$/i.test(item.currencyCode.trim())
            ? item.currencyCode.trim().toUpperCase()
            : currencyCode,
        dietary: normalizeDietaryTags(item?.dietary),
        isSpicy: Boolean(item?.isSpicy),
        isPopular: Boolean(item?.isPopular),
        available: item?.available !== false,
      });
    });

    sections.push({
      id:
        typeof sec?.id === 'string' && sec.id.trim()
          ? sec.id.trim()
          : makeSlugId('sec', secName, sIdx),
      name: secName,
      description:
        typeof sec?.description === 'string' && sec.description.trim()
          ? sec.description.trim().slice(0, 300)
          : undefined,
      items,
    });
  });

  return {
    menuName,
    currencyCode,
    cuisines,
    sections,
    syncedToGoogle: Boolean(obj.syncedToGoogle),
    lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : null,
    publishedToBgosPage: Boolean(obj.publishedToBgosPage),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

function parseGoogleMoney(priceObj: any): { price: number | null; currencyCode?: string } {
  if (!priceObj || typeof priceObj !== 'object') return { price: null };
  const units = Number(priceObj.units ?? 0);
  const nanos = Number(priceObj.nanos ?? 0);
  if (!Number.isFinite(units) && !Number.isFinite(nanos)) return { price: null };
  const total = (Number.isFinite(units) ? units : 0) + (Number.isFinite(nanos) ? nanos / 1_000_000_000 : 0);
  return {
    price: total > 0 ? Number(total.toFixed(2)) : 0,
    currencyCode: typeof priceObj.currencyCode === 'string' ? priceObj.currencyCode.toUpperCase() : undefined,
  };
}

function toGoogleMoney(amount: number, currencyCode: string): { currencyCode: string; units: string; nanos: number } {
  const safe = Math.max(0, amount);
  const units = Math.floor(safe);
  const nanos = Math.round((safe - units) * 1_000_000_000);
  return {
    currencyCode: (currencyCode || 'INR').toUpperCase(),
    units: String(units),
    nanos,
  };
}

/**
 * Converts a Google Business Information API v1 `FoodMenus` resource
 * into BGOS's normalized `GbpFoodMenuDocument`.
 */
export function fromGoogleFoodMenusResponse(
  rawGoogle: any,
  fallbackCurrency = 'INR',
): GbpFoodMenuDocument {
  const menusArr = Array.isArray(rawGoogle?.menus) ? rawGoogle.menus : [];
  const primaryMenu = menusArr[0] || {};
  const menuLabel = primaryMenu?.labels?.[0]?.displayName || 'Main Menu';
  const rawSections = Array.isArray(primaryMenu?.sections) ? primaryMenu.sections : [];

  let detectedCurrency = fallbackCurrency;
  const sections: FoodMenuSection[] = rawSections.map((sec: any, sIdx: number) => {
    const secName = sec?.labels?.[0]?.displayName || `Section ${sIdx + 1}`;
    const secDesc = sec?.labels?.[0]?.description || undefined;
    const rawItems = Array.isArray(sec?.items) ? sec.items : [];

    const items: FoodMenuDish[] = rawItems.map((it: any, iIdx: number) => {
      const name = it?.labels?.[0]?.displayName || `Dish ${iIdx + 1}`;
      const description = it?.labels?.[0]?.description || undefined;
      const money = parseGoogleMoney(it?.attributes?.price);
      if (money.currencyCode) detectedCurrency = money.currencyCode;
      const dietary = normalizeDietaryTags(it?.attributes?.dietaryRestriction);

      return {
        id: makeSlugId('dish', name, sIdx * 100 + iIdx),
        name,
        description,
        price: money.price,
        currencyCode: money.currencyCode || detectedCurrency,
        dietary,
        available: true,
      };
    });

    return {
      id: makeSlugId('sec', secName, sIdx),
      name: secName,
      description: secDesc,
      items,
    };
  });

  return {
    menuName: menuLabel,
    currencyCode: detectedCurrency,
    cuisines: Array.isArray(primaryMenu?.cuisines) ? primaryMenu.cuisines : undefined,
    sections,
    syncedToGoogle: menusArr.length > 0,
    lastSyncedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Converts BGOS's `GbpFoodMenuDocument` into Google Business Information API v1
 * `FoodMenus` request payload (`PATCH /v1/locations/{id}/foodMenus?updateMask=menus`).
 */
export function toGoogleFoodMenusPayload(
  locationId: string,
  doc: GbpFoodMenuDocument,
): Record<string, unknown> {
  const cleanCurrency = (doc.currencyCode || 'INR').toUpperCase();
  const normalizedSections = doc.sections
    .filter((sec) => sec.name.trim().length > 0 && sec.items.some((it) => it.name.trim().length > 0))
    .map((sec) => ({
      labels: [
        {
          displayName: sec.name.trim().slice(0, 100),
          ...(sec.description?.trim() ? { description: sec.description.trim().slice(0, 300) } : {}),
        },
      ],
      items: sec.items
        .filter((it) => it.name.trim().length > 0 && it.available !== false)
        .map((it) => {
          const attrs: Record<string, unknown> = {};
          if (typeof it.price === 'number' && Number.isFinite(it.price) && it.price >= 0) {
            attrs.price = toGoogleMoney(it.price, it.currencyCode || cleanCurrency);
          }
          const dietary = normalizeDietaryTags(it.dietary);
          if (dietary.length > 0) {
            attrs.dietaryRestriction = dietary;
          }
          return {
            labels: [
              {
                displayName: it.name.trim().slice(0, 120),
                ...(it.description?.trim() ? { description: it.description.trim().slice(0, 500) } : {}),
              },
            ],
            ...(Object.keys(attrs).length > 0 ? { attributes: attrs } : {}),
          };
        }),
    }));

  const cleanLocationId = locationId.replace(/^locations\//, '').trim();
  return {
    name: `locations/${cleanLocationId}/foodMenus`,
    menus: [
      {
        labels: [{ displayName: (doc.menuName || 'Main Menu').trim() }],
        ...(Array.isArray(doc.cuisines) && doc.cuisines.length > 0 ? { cuisines: doc.cuisines } : {}),
        sections: normalizedSections,
      },
    ],
  };
}

/**
 * Maps Food Menu dishes into `BgosProduct[]` entries so the restaurant's
 * hosted `bgos.site/<slug>` QR Digital Menu & ordering bag stay synced cleanly.
 */
export function mapFoodMenuToBgosProducts(
  doc: GbpFoodMenuDocument,
  existingProducts: BgosProduct[] = [],
): BgosProduct[] {
  const preservedNonMenu = existingProducts.filter(
    (p) => !p.id.startsWith('menu_') && !p.id.startsWith('dish_'),
  );
  const nowIso = new Date().toISOString();
  const menuProducts: BgosProduct[] = [];

  for (const sec of doc.sections) {
    for (const item of sec.items) {
      if (!item.name.trim()) continue;
      const tags: string[] = [];
      if (item.dietary?.includes('VEGAN')) tags.push('Vegan');
      else if (item.dietary?.includes('VEGETARIAN')) tags.push('Veg');
      if (item.isSpicy) tags.push('Spicy');

      const tagPrefix = tags.length > 0 ? `[${tags.join(' · ')}] ` : '';
      menuProducts.push({
        id: item.id.startsWith('menu_') ? item.id : `menu_${item.id}`,
        name: item.name.trim(),
        description: `${tagPrefix}${item.description || sec.name}`.trim(),
        price: typeof item.price === 'number' && Number.isFinite(item.price) ? item.price : null,
        category: sec.name.trim() || 'Menu',
        imageUrl: null,
        inStock: item.available !== false,
        fulfillmentModes: ['food_order', 'pickup', 'delivery'],
        updatedAt: nowIso,
      });
    }
  }

  return [...menuProducts, ...preservedNonMenu];
}

export function countFoodMenuItems(doc: GbpFoodMenuDocument | null | undefined): number {
  if (!doc || !Array.isArray(doc.sections)) return 0;
  return doc.sections.reduce(
    (sum, sec) => sum + (Array.isArray(sec.items) ? sec.items.filter((i) => i?.name?.trim()).length : 0),
    0,
  );
}
