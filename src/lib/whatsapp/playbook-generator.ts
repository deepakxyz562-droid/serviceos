import { callAI, extractJson } from '@/lib/ai-client';
import {
  defaultModulesForMode,
  resolveBusinessModeFromCategory,
} from '@/lib/bgos-business-mode';
import { isFoodBusinessCategory } from '@/lib/gbp/business-type';
import { synthesizeCategoryDefinition } from '@/lib/gbp/master-category-catalog';
import type {
  BgosBusinessMode,
  BgosDeskModules,
  BgosProductVariant,
} from '../../../shared/bgos-contracts';
import type { WhatsappPlaybookItem } from './business-flow-engine';

export interface GeneratedCategoryPlaybook {
  category: string;
  mode: BgosBusinessMode;
  modules: BgosDeskModules;
  welcomeMessage: string;
  actionButtonLabel: string;
  collectAddress: boolean;
  items: WhatsappPlaybookItem[];
  source: 'ai' | 'synthesized';
}

function clampBtnLabel(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  if (!clean) return fallback;
  return clean.slice(0, 20);
}

export function deriveDefaultActionButtonLabel(params: {
  category?: string | null;
  mode?: BgosBusinessMode;
}): string {
  const cat = params.category || '';
  const mode = params.mode || resolveBusinessModeFromCategory(cat);
  if (mode === 'admission_desk') return 'View Courses';
  if (mode === 'booking_desk') return 'View Price List';
  if (mode === 'quote_desk') return 'Browse Catalog';
  if (isFoodBusinessCategory(cat)) return "Today's Menu";
  return 'Browse Catalog';
}

export function deriveDefaultWelcomeMessage(params: {
  businessName: string;
  category?: string | null;
  mode?: BgosBusinessMode;
}): string {
  const biz = (params.businessName || 'Our Business').trim();
  const cat = (params.category || 'our offerings').trim();
  const mode = params.mode || resolveBusinessModeFromCategory(cat);
  const cleanCatLabel = cat.replace(/[_-]+/g, ' ').trim();

  if (mode === 'admission_desk') {
    return `Hi! Welcome to *${biz}* 🎓\nTap below to explore *${cleanCatLabel}* batches, courses & fees, or book a free demo session:`;
  }
  if (mode === 'booking_desk') {
    return `Hi! Welcome to *${biz}* ✨\nTap below to view our *${cleanCatLabel}* price list and book your preferred time slot:`;
  }
  if (mode === 'quote_desk') {
    return `Hi! Welcome to *${biz}* 📦\nBrowse our *${cleanCatLabel}* rates, sizes & live availability or request a quick estimate:`;
  }
  if (isFoodBusinessCategory(cat)) {
    return `Hi! Welcome to *${biz}* 🍽️\nTap below to view *Today's Menu & Prices* and place your order in seconds:`;
  }
  return `Hi! Welcome to *${biz}* 🛍️\nTap below to browse our *${cleanCatLabel}* catalog with live prices & place your order:`;
}

function buildSynthesizedFallback(params: {
  businessName: string;
  category: string;
  mode: BgosBusinessMode;
  modules: BgosDeskModules;
}): GeneratedCategoryPlaybook {
  const { businessName, category, mode, modules } = params;
  const def = synthesizeCategoryDefinition(category);
  const displayCat = def.displayName || category || 'Local Business';
  const isBooking = mode === 'booking_desk' || mode === 'admission_desk';
  const defaultUnit =
    mode === 'admission_desk'
      ? 'Course'
      : mode === 'quote_desk'
        ? 'Unit / Lot'
        : isBooking
          ? undefined
          : '1 Unit';

  const starterItems: WhatsappPlaybookItem[] = [
    {
      id: `gen_${Date.now().toString(36)}_1`,
      name:
        mode === 'admission_desk'
          ? `${displayCat} — Foundation Batch`
          : mode === 'booking_desk'
            ? `${displayCat} — Standard Session`
            : `${displayCat} — Popular Pack`,
      price: mode === 'admission_desk' ? 4999 : mode === 'quote_desk' ? 1499 : 499,
      category: displayCat.slice(0, 24),
      description: `Core ${displayCat.toLowerCase()} offering from ${businessName}.`,
      ...(isBooking ? { durationMins: 45 } : { unit: defaultUnit, stock: 25 }),
      isActive: true,
      availableToday: true,
      source: 'template',
    },
    {
      id: `gen_${Date.now().toString(36)}_2`,
      name:
        mode === 'admission_desk'
          ? `${displayCat} — Pro Program`
          : mode === 'booking_desk'
            ? `${displayCat} — Premium Care`
            : `${displayCat} — Value Combo`,
      price: mode === 'admission_desk' ? 9999 : mode === 'quote_desk' ? 2999 : 899,
      category: displayCat.slice(0, 24),
      description: `Best-value ${displayCat.toLowerCase()} option tailored for regular customers.`,
      ...(isBooking ? { durationMins: 60 } : { unit: defaultUnit, stock: 15 }),
      isActive: true,
      availableToday: true,
      source: 'template',
    },
  ];

  return {
    category: displayCat,
    mode,
    modules,
    welcomeMessage: deriveDefaultWelcomeMessage({ businessName, category: displayCat, mode }),
    actionButtonLabel: deriveDefaultActionButtonLabel({ category: displayCat, mode }),
    collectAddress: mode === 'order_desk' || mode === 'quote_desk',
    items: starterItems,
    source: 'synthesized',
  };
}

/**
 * Dynamically generates a complete WhatsApp Sales/Booking Playbook & starter
 * catalog for ANY of the 4,000+ Google Business Profile categories using AI,
 * with algorithmic taxonomy fallback when offline.
 */
export async function generatePlaybookForCategory(params: {
  tenantId?: string;
  businessName: string;
  category: string;
  city?: string;
  currencySymbol?: string;
}): Promise<GeneratedCategoryPlaybook> {
  const cleanCategory = (params.category || 'Local Business').trim();
  const resolvedMode = resolveBusinessModeFromCategory(cleanCategory);
  const resolvedModules = defaultModulesForMode(resolvedMode);
  const currency = params.currencySymbol || '₹';

  const fallback = buildSynthesizedFallback({
    businessName: params.businessName || 'Our Business',
    category: cleanCategory,
    mode: resolvedMode,
    modules: resolvedModules,
  });

  try {
    const prompt = `You are configuring a WhatsApp automated catalog & order/booking desk for a real local business.
Business Name: "${params.businessName}"
Google Business Category: "${cleanCategory}"
City: "${params.city || 'India'}"
Currency Symbol: "${currency}"
Suggested Desk Mode: "${resolvedMode}" (valid options: "order_desk", "booking_desk", "admission_desk", "quote_desk")

Create a practical starter WhatsApp playbook tailored specifically to the category "${cleanCategory}".
Return ONLY valid JSON matching this schema:
{
  "mode": "order_desk" | "booking_desk" | "admission_desk" | "quote_desk",
  "actionButtonLabel": "string (max 18 chars, e.g. Today's Menu, View Services, View Courses, Browse Catalog)",
  "welcomeMessage": "string (short friendly WhatsApp welcome for ${params.businessName} inviting customer to tap below)",
  "collectAddress": boolean,
  "items": [
    {
      "name": "string (clear product/service/course name, max 40 chars)",
      "price": number,
      "category": "string (short group label, max 22 chars)",
      "unit": "string or null (e.g. 500g, Sheet, Session, Batch)",
      "durationMins": number or null (only if appointment/session based),
      "stock": number or null (only if physical/inventory item),
      "description": "string (1 concise sentence, max 70 chars)",
      "variants": [
        { "label": "string (e.g. Small / 500g / Basic)", "price": number, "stockQty": number or null }
      ]
    }
  ]
}
Include 4 to 6 realistic starter items in local pricing (${currency}). Omit variants if not needed or include 2 options on 1-2 items.`;

    const aiRes = await callAI({
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      usageContext: params.tenantId
        ? { tenantId: params.tenantId, feature: 'whatsapp_category_playbook' }
        : undefined,
    });

    const parsed = extractJson<Record<string, any>>(aiRes?.content || '');
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    if (rawItems.length === 0) return fallback;

    const validModes: BgosBusinessMode[] = [
      'order_desk',
      'booking_desk',
      'admission_desk',
      'quote_desk',
    ];
    const aiMode: BgosBusinessMode = validModes.includes(parsed.mode)
      ? parsed.mode
      : resolvedMode;
    const aiModules = defaultModulesForMode(aiMode);

    const items: WhatsappPlaybookItem[] = rawItems
      .slice(0, 8)
      .map((row: any, idx: number): WhatsappPlaybookItem | null => {
        const name = String(row?.name || '').trim();
        if (!name) return null;
        const priceNum = Number(row?.price);
        const price = Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum) : 0;
        const rawVars = Array.isArray(row?.variants) ? row.variants : [];
        const variants: BgosProductVariant[] | undefined =
          rawVars.length > 0
            ? rawVars
                .slice(0, 4)
                .map((v: any, vIdx: number): BgosProductVariant | null => {
                  const vLabel = String(v?.label || '').trim();
                  if (!vLabel) return null;
                  const vPrice = Number(v?.price);
                  const vStock =
                    typeof v?.stockQty === 'number' && Number.isFinite(v.stockQty)
                      ? Math.max(0, Math.round(v.stockQty))
                      : null;
                  return {
                    id: `v_${idx + 1}_${vIdx + 1}`,
                    label: vLabel.slice(0, 24),
                    price: Number.isFinite(vPrice) && vPrice >= 0 ? Math.round(vPrice) : price,
                    stockQty: vStock,
                    inStock: vStock === null || vStock > 0,
                  };
                })
                .filter((v): v is BgosProductVariant => Boolean(v))
            : undefined;

        return {
          id: `cat_${Date.now().toString(36)}_${idx + 1}`,
          name: name.slice(0, 60),
          price,
          category: String(row?.category || cleanCategory).trim().slice(0, 24) || 'Catalog',
          description: row?.description ? String(row.description).trim().slice(0, 120) : undefined,
          unit: row?.unit ? String(row.unit).trim().slice(0, 24) : undefined,
          durationMins:
            typeof row?.durationMins === 'number' && row.durationMins > 0
              ? Math.round(row.durationMins)
              : undefined,
          stock:
            typeof row?.stock === 'number' && row.stock >= 0 ? Math.round(row.stock) : undefined,
          variants: variants && variants.length > 0 ? variants : undefined,
          isActive: true,
          availableToday: true,
          source: 'template',
        };
      })
      .filter((it): it is WhatsappPlaybookItem => Boolean(it));

    if (items.length === 0) return fallback;

    return {
      category: cleanCategory,
      mode: aiMode,
      modules: aiModules,
      welcomeMessage:
        typeof parsed.welcomeMessage === 'string' && parsed.welcomeMessage.trim()
          ? parsed.welcomeMessage.trim()
          : deriveDefaultWelcomeMessage({
              businessName: params.businessName,
              category: cleanCategory,
              mode: aiMode,
            }),
      actionButtonLabel: clampBtnLabel(
        parsed.actionButtonLabel,
        deriveDefaultActionButtonLabel({ category: cleanCategory, mode: aiMode }),
      ),
      collectAddress:
        typeof parsed.collectAddress === 'boolean'
          ? parsed.collectAddress
          : aiMode === 'order_desk' || aiMode === 'quote_desk',
      items,
      source: 'ai',
    };
  } catch {
    return fallback;
  }
}
