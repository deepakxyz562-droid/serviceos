import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  countFoodMenuItems,
  mapFoodMenuToBgosProducts,
  normalizeFoodMenuDocument,
  toGoogleFoodMenusPayload,
  type GbpFoodMenuDocument,
} from '@/lib/gbp/food-menu';

const RESTAURANT_PATTERN =
  /\b(restaurant|cafe|coffee|bakery|bistro|diner|pizza|burger|biryani|dhaba|kitchen|catering|food|sweet|mithai|ice\s*cream|bar|pub|grill|eatery|fast\s*food)\b/i;

export function isRestaurantCategory(industryOrCategory?: string | null): boolean {
  return RESTAURANT_PATTERN.test(String(industryOrCategory || ''));
}

export const DEFAULT_RESTAURANT_HOURS: Record<
  string,
  { open: boolean; openTime: string; closeTime: string }
> = {
  monday: { open: true, openTime: '11:00', closeTime: '22:30' },
  tuesday: { open: true, openTime: '11:00', closeTime: '22:30' },
  wednesday: { open: true, openTime: '11:00', closeTime: '22:30' },
  thursday: { open: true, openTime: '11:00', closeTime: '22:30' },
  friday: { open: true, openTime: '11:00', closeTime: '23:30' },
  saturday: { open: true, openTime: '11:00', closeTime: '23:30' },
  sunday: { open: true, openTime: '11:00', closeTime: '23:00' },
};

export type RestaurantPhotoCadence = 'smart_48h' | 'daily';

const PHOTO_PROMPTS = [
  {
    en: 'Send 1 fresh photo of today’s signature dish or chef special — I’ll upload it straight to Google!',
    hi: 'Aaj ki signature dish ya chef special ki 1 fresh photo bhejein — main seedha Google par upload kar dunga!',
  },
  {
    en: 'Send 1 photo of your dining area, storefront, or happy table setup to boost Google Maps clicks!',
    hi: 'Apne dining area ya storefront ki 1 photo bhejein — isse Google Maps calls aur directions badhte hain!',
  },
  {
    en: 'Got a combo, dessert, or drink special today? Reply with 1 photo and I’ll post it to Google & Social!',
    hi: 'Aaj koi combo, dessert ya drink special hai? 1 photo reply karein — main Google & Social par post kar dunga!',
  },
];

export function shouldPromptRestaurantPhotoToday(options: {
  isRestaurant: boolean;
  lastPhotoUploadedAt?: Date | string | null;
  cadence?: RestaurantPhotoCadence;
  now?: Date;
}): boolean {
  if (!options.isRestaurant) return false;
  const nowMs = (options.now ?? new Date()).getTime();
  const cadence = options.cadence || 'smart_48h';
  if (!options.lastPhotoUploadedAt) return true;
  const lastMs = new Date(options.lastPhotoUploadedAt).getTime();
  if (!Number.isFinite(lastMs)) return true;

  const minGapMs = cadence === 'daily' ? 20 * 60 * 60_000 : 48 * 60 * 60_000;
  return nowMs - lastMs >= minGapMs;
}

export function pickRestaurantPhotoPrompt(language: string, now = new Date()): string {
  const dayIdx = Math.floor(now.getTime() / 86_400_000) % PHOTO_PROMPTS.length;
  const entry = PHOTO_PROMPTS[dayIdx];
  return language === 'english' ? entry.en : entry.hi;
}

export async function buildRestaurantMenuSuggestion(params: {
  tenantId: string;
  businessName: string;
  category: string;
  currency?: string;
}): Promise<GbpFoodMenuDocument> {
  const currency = params.currency || 'INR';
  try {
    const aiRes = await callAI({
      tenantId: params.tenantId,
      feature: 'gbp_restaurant_menu_suggestion',
      temperature: 0.5,
      maxTokens: 700,
      messages: [
        {
          role: 'user',
          content: `Generate a concise, appealing restaurant menu for "${params.businessName}" (${params.category}). Return ONLY JSON: {"menuName":"Main Menu","sections":[{"name":"Chef's Specials","items":[{"name":"...","description":"...","price":299}]},{"name":"Popular Mains","items":[...]},{"name":"Beverages","items":[...]}]} with 2-3 items per section.`,
        },
      ],
    });
    const match = (aiRes.content || '').match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      const normalized = normalizeFoodMenuDocument(parsed, currency);
      if (countFoodMenuItems(normalized) >= 3) {
        return normalized;
      }
    }
  } catch {
    // Fallback below
  }

  return normalizeFoodMenuDocument(
    {
      menuName: 'Main Menu',
      currency,
      sections: [
        {
          name: "Chef's Specials",
          items: [
            {
              name: `${params.businessName} Signature Platter`,
              description: 'Freshly prepared house favorite with signature spices and sides.',
              price: currency === 'INR' ? 349 : 16.99,
            },
            {
              name: 'Seasonal Chef Special',
              description: 'Daily chef-curated dish made with fresh local ingredients.',
              price: currency === 'INR' ? 299 : 14.99,
            },
          ],
        },
        {
          name: 'Beverages & Sides',
          items: [
            {
              name: 'Fresh Craft Cooler',
              description: 'Chilled house-made refresher.',
              price: currency === 'INR' ? 129 : 4.99,
            },
          ],
        },
      ],
    },
    currency,
  );
}

export async function applyRestaurantMenuSuggestionToGbp(tenantId: string): Promise<{
  success: boolean;
  itemCount: number;
  syncedToGoogle: boolean;
  message: string;
}> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, industry: true, country: true, settingsJson: true },
  });
  if (!tenant) {
    throw new Error('Workspace not found');
  }

  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(tenant.settingsJson || '{}');
  } catch {
    settings = {};
  }

  const currency = tenant.country === 'US' ? 'USD' : tenant.country === 'AU' ? 'AUD' : 'INR';
  const existingDoc = settings.gbpFoodMenu
    ? normalizeFoodMenuDocument(settings.gbpFoodMenu, currency)
    : null;
  const doc =
    existingDoc && countFoodMenuItems(existingDoc) > 0
      ? existingDoc
      : await buildRestaurantMenuSuggestion({
          tenantId,
          businessName: tenant.name || 'Our Restaurant',
          category: tenant.industry || 'Restaurant',
          currency,
        });

  doc.updatedAt = new Date().toISOString();
  let syncedToGoogle = false;

  const gbpAccount = await prepareGoogleAccount(tenantId).catch(() => null);
  const locationId = (gbpAccount?.metadata as { locationId?: string } | undefined)?.locationId;
  if (gbpAccount?.accessToken && locationId) {
    const cleanLoc = locationId.replace(/^locations\//, '');
    const payload = toGoogleFoodMenusPayload(doc, cleanLoc);
    const res = await fetch(
      `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${cleanLoc}/foodMenus?updateMask=menus`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${gbpAccount.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    ).catch(() => null);

    if (res?.ok) {
      syncedToGoogle = true;
      doc.syncedToGoogle = true;
      doc.lastSyncedAt = new Date().toISOString();
    }
  }

  settings.gbpFoodMenu = doc;
  settings.bgosProducts = mapFoodMenuToBgosProducts(
    doc,
    Array.isArray(settings.bgosProducts) ? settings.bgosProducts : [],
  );

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  const itemCount = countFoodMenuItems(doc);
  return {
    success: true,
    itemCount,
    syncedToGoogle,
    message: syncedToGoogle
      ? `Updated & synced ${itemCount} menu items to Google Business Profile!`
      : `Saved ${itemCount} suggested menu items to your BGOS menu.`,
  };
}
