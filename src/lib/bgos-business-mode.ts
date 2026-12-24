import { normalizeCategoryContext } from '@/lib/designs/category-taxonomy';
import { isFoodBusinessCategory } from '@/lib/gbp/business-type';
import {
  getIstCurrentDayOfWeek,
  getIstCurrentTimeStr,
} from '@/lib/commerce/store-availability';
import type {
  BgosBusinessMode,
  BgosDeliveryZone,
  BgosDeskModules,
  BgosOrderDeskSettings,
} from '../../shared/bgos-contracts';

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

const RETAIL_STORE_SIGNAL_RE =
  /\b(shop|store|mart|supermarket|gift|florist|hamper|emporium|retail|boutique|pharmacy|chemist|optical|spectacles|book\s*store|stationery|nursery|aquarium|electronics|mobile|shopify|ecommerce)\b/i;

const QUOTE_DEALER_SIGNAL_RE =
  /\b(wholesale|supplier|distributor|dealer|agency|contractor|architect|interior|real\s*estate|builder|manufacturing|factory|equipment|solar|industrial|parts|spares|timber|hardware)\b/i;

/**
 * Resolves a default BGOS Desk Mode for any of the 4,000+ Google Business Profile
 * categories by reusing the codebase's universal taxonomy (`normalizeCategoryContext`)
 * and Google Place/Food classifier (`isFoodBusinessCategory`), avoiding hardcoded niche lists.
 */
export function resolveBusinessModeFromCategory(rawCategory?: string | null): BgosBusinessMode {
  const txt = (rawCategory || '').toLowerCase().trim();
  if (!txt) return 'order_desk';

  if (isFoodBusinessCategory(txt)) {
    return 'order_desk';
  }

  const ctx = normalizeCategoryContext(txt);

  switch (ctx.verticalKey) {
    case 'education_coaching':
      return 'admission_desk';

    case 'building_materials_hardware':
    case 'real_estate_interiors':
    case 'logistics_industrial':
      return 'quote_desk';

    case 'food_sweets_confectionery':
    case 'grocery_retail_fmcg':
    case 'fashion_apparel_jewellery':
      return 'order_desk';

    case 'health_medical_wellness':
      return /\b(pharmacy|chemist|medical\s*store|optical|spectacles)\b/i.test(txt)
        ? 'order_desk'
        : 'booking_desk';

    case 'automotive_vehicles':
      return /\b(dealer|parts|spares|accessories|showroom|tyre\s*shop|tire\s*shop)\b/i.test(txt)
        ? 'quote_desk'
        : 'booking_desk';

    case 'beauty_personal_care':
    case 'fitness_sports':
    case 'home_electrical_services':
    case 'security_safety_services':
    case 'it_software_digital':
    case 'professional_legal_finance':
    case 'events_hospitality':
      return QUOTE_DEALER_SIGNAL_RE.test(txt) && !/\b(cleaning|repair|salon|spa|parlour|parlor|plumber|electrician)\b/i.test(txt)
        ? 'quote_desk'
        : 'booking_desk';

    case 'specialty_local_services':
    default:
      if (RETAIL_STORE_SIGNAL_RE.test(txt)) return 'order_desk';
      if (QUOTE_DEALER_SIGNAL_RE.test(txt)) return 'quote_desk';
      return 'booking_desk';
  }
}

export function defaultModulesForMode(mode: BgosBusinessMode): BgosDeskModules {
  switch (mode) {
    case 'booking_desk':
      return {
        catalogOrdering: false,
        slotBooking: true,
        inventoryStock: false,
        deliveryZones: false,
        pauseAndPreOrder: true,
        staffEscalation: true,
      };
    case 'admission_desk':
      return {
        catalogOrdering: false,
        slotBooking: true,
        inventoryStock: false,
        deliveryZones: false,
        pauseAndPreOrder: true,
        staffEscalation: true,
      };
    case 'quote_desk':
      return {
        catalogOrdering: true,
        slotBooking: false,
        inventoryStock: true,
        deliveryZones: true,
        pauseAndPreOrder: true,
        staffEscalation: true,
      };
    case 'order_desk':
    default:
      return {
        catalogOrdering: true,
        slotBooking: false,
        inventoryStock: true,
        deliveryZones: true,
        pauseAndPreOrder: true,
        staffEscalation: true,
      };
  }
}

export interface BusinessModeUiCopy {
  mode: BgosBusinessMode;
  deskTitle: string;
  deskSubtitle: string;
  statusOpenLabel: string;
  statusPausedLabel: string;
  catalogLabel: string;
  newTabLabel: string;
  packingTabLabel: string;
  readyTabLabel: string;
  doneTabLabel: string;
  acceptBtnLabel: string;
  readyBtnLabel: string;
  doneBtnLabel: string;
  pauseBtnLabel: string;
  preOrderLabel: string;
  staffRoleLabel: string;
}

export function getBusinessModeUiCopy(mode: BgosBusinessMode): BusinessModeUiCopy {
  switch (mode) {
    case 'booking_desk':
      return {
        mode,
        deskTitle: 'Bookings Desk',
        deskSubtitle: 'WhatsApp appointments, home visits, staff dispatch & UPI payments',
        statusOpenLabel: 'Slots Open (Taking Bookings)',
        statusPausedLabel: 'Bookings Paused',
        catalogLabel: 'Services & Rates',
        newTabLabel: 'New',
        packingTabLabel: 'Confirmed',
        readyTabLabel: 'In Service',
        doneTabLabel: 'Done',
        acceptBtnLabel: 'Confirm Slot',
        readyBtnLabel: 'Start / Ready',
        doneBtnLabel: 'Complete',
        pauseBtnLabel: 'Pause Bookings',
        preOrderLabel: 'Tomorrow Slot',
        staffRoleLabel: 'Stylist / Staff',
      };
    case 'admission_desk':
      return {
        mode,
        deskTitle: 'Admissions Desk',
        deskSubtitle: 'Course enquiries, free demo classes, counselor alerts & fee tracking',
        statusOpenLabel: 'Admissions Open',
        statusPausedLabel: 'Enquiries Paused',
        catalogLabel: 'Courses & Batches',
        newTabLabel: 'Enquiries',
        packingTabLabel: 'Demo Booked',
        readyTabLabel: 'Follow-up',
        doneTabLabel: 'Enrolled',
        acceptBtnLabel: 'Accept Enquiry',
        readyBtnLabel: 'Ready / Demo',
        doneBtnLabel: 'Mark Enrolled',
        pauseBtnLabel: 'Pause Enquiries',
        preOrderLabel: 'Next-Day Callback',
        staffRoleLabel: 'Counselor',
      };
    case 'quote_desk':
      return {
        mode,
        deskTitle: 'Supply & Stock Desk',
        deskSubtitle: 'Sizes, variants, live stock, transport zone fees & UPI tracking',
        statusOpenLabel: 'Store Open (Taking Orders)',
        statusPausedLabel: 'Orders Paused',
        catalogLabel: 'Products, Sizes & Stock',
        newTabLabel: 'New',
        packingTabLabel: 'Loading',
        readyTabLabel: 'Ready',
        doneTabLabel: 'Dispatched',
        acceptBtnLabel: 'Accept Order',
        readyBtnLabel: 'Ready to Load',
        doneBtnLabel: 'Dispatched',
        pauseBtnLabel: 'Pause Orders',
        preOrderLabel: 'Next-Day Dispatch',
        staffRoleLabel: 'Counter Staff',
      };
    case 'order_desk':
    default:
      return {
        mode: 'order_desk',
        deskTitle: 'Order Desk',
        deskSubtitle: 'WhatsApp menu orders, live stock, staff 1-tap accept & UPI tracking',
        statusOpenLabel: 'Store Open (Taking Orders)',
        statusPausedLabel: 'Orders Paused (Busy)',
        catalogLabel: 'Menu & Stock',
        newTabLabel: 'New',
        packingTabLabel: 'Packing',
        readyTabLabel: 'Ready',
        doneTabLabel: 'Delivered',
        acceptBtnLabel: 'Accept Order',
        readyBtnLabel: 'Mark Ready',
        doneBtnLabel: 'Delivered',
        pauseBtnLabel: 'Pause Orders',
        preOrderLabel: 'Next-Day Pre-Order',
        staffRoleLabel: 'Kitchen / Counter Staff',
      };
  }
}

export function normalizeDeliveryZones(raw: unknown): BgosDeliveryZone[] {
  if (!Array.isArray(raw)) return [];
  const out: BgosDeliveryZone[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const feeRaw = Number(obj.fee);
    const fee = Number.isFinite(feeRaw) && feeRaw >= 0 ? Math.round(feeRaw * 100) / 100 : 0;
    const minRaw = obj.minOrder !== null && obj.minOrder !== undefined && obj.minOrder !== ''
      ? Number(obj.minOrder)
      : null;
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `zone_${i + 1}`,
      name: name.slice(0, 80),
      fee,
      minOrder: minRaw !== null && Number.isFinite(minRaw) && minRaw >= 0 ? minRaw : null,
      active: obj.active !== false,
    });
  }
  return out;
}

export function parseOrderDeskSettings(
  settingsRaw: unknown,
  industryOrCategory?: string | null,
): BgosOrderDeskSettings {
  const settings = safeObj(settingsRaw);
  const raw = safeObj(settings.bgosOrderDesk);
  const detectedMode = resolveBusinessModeFromCategory(industryOrCategory);
  const validModes: BgosBusinessMode[] = ['order_desk', 'booking_desk', 'admission_desk', 'quote_desk'];
  const mode: BgosBusinessMode = validModes.includes(raw.mode) ? raw.mode : detectedMode;
  const baseModules = defaultModulesForMode(mode);
  const modRaw = safeObj(raw.modules);

  const escalationRaw = Number(raw.escalationMinutes);
  const freeRaw =
    raw.freeDeliveryAbove !== null && raw.freeDeliveryAbove !== undefined && raw.freeDeliveryAbove !== ''
      ? Number(raw.freeDeliveryAbove)
      : null;

  return {
    mode,
    autoDetected: raw.mode ? false : true,
    isPaused: Boolean(raw.isPaused),
    pauseReason: typeof raw.pauseReason === 'string' ? raw.pauseReason.trim().slice(0, 140) : '',
    allowNextDayPreOrder: raw.allowNextDayPreOrder !== false,
    openTime: /^\d{2}:\d{2}$/.test(String(raw.openTime || '')) ? String(raw.openTime) : '09:00',
    closeTime: /^\d{2}:\d{2}$/.test(String(raw.closeTime || '')) ? String(raw.closeTime) : '22:00',
    closedDays: Array.isArray(raw.closedDays)
      ? raw.closedDays.map((d) => String(d).toLowerCase().trim()).filter(Boolean)
      : [],
    deliveryZones: normalizeDeliveryZones(raw.deliveryZones),
    freeDeliveryAbove: freeRaw !== null && Number.isFinite(freeRaw) && freeRaw >= 0 ? freeRaw : null,
    escalationMinutes:
      Number.isFinite(escalationRaw) && escalationRaw >= 1 && escalationRaw <= 60
        ? Math.round(escalationRaw)
        : 5,
    staffRoutingUserIds: Array.isArray(raw.staffRoutingUserIds)
      ? raw.staffRoutingUserIds.map((id) => String(id).trim()).filter(Boolean)
      : [],
    modules: {
      catalogOrdering:
        typeof modRaw.catalogOrdering === 'boolean' ? modRaw.catalogOrdering : baseModules.catalogOrdering,
      slotBooking: typeof modRaw.slotBooking === 'boolean' ? modRaw.slotBooking : baseModules.slotBooking,
      inventoryStock:
        typeof modRaw.inventoryStock === 'boolean' ? modRaw.inventoryStock : baseModules.inventoryStock,
      deliveryZones:
        typeof modRaw.deliveryZones === 'boolean' ? modRaw.deliveryZones : baseModules.deliveryZones,
      pauseAndPreOrder:
        typeof modRaw.pauseAndPreOrder === 'boolean'
          ? modRaw.pauseAndPreOrder
          : baseModules.pauseAndPreOrder,
      staffEscalation:
        typeof modRaw.staffEscalation === 'boolean' ? modRaw.staffEscalation : baseModules.staffEscalation,
    },
  };
}

export interface DeskAvailabilityStatus {
  canAcceptNow: boolean;
  isPaused: boolean;
  isClosedNow: boolean;
  allowNextDayPreOrder: boolean;
  scheduledFor: 'today' | 'tomorrow';
  reason?: string;
}

export function evaluateDeskAvailability(cfg: BgosOrderDeskSettings): DeskAvailabilityStatus {
  if (cfg.isPaused) {
    return {
      canAcceptNow: cfg.allowNextDayPreOrder,
      isPaused: true,
      isClosedNow: false,
      allowNextDayPreOrder: cfg.allowNextDayPreOrder,
      scheduledFor: cfg.allowNextDayPreOrder ? 'tomorrow' : 'today',
      reason: cfg.pauseReason || 'Store is currently paused due to busy hours.',
    };
  }

  const todayDay = getIstCurrentDayOfWeek();
  const timeIst = getIstCurrentTimeStr();
  const closedDay = cfg.closedDays.includes(todayDay);
  const outsideHours =
    cfg.openTime && cfg.closeTime
      ? timeIst < cfg.openTime || timeIst > cfg.closeTime
      : false;

  if (closedDay || outsideHours) {
    return {
      canAcceptNow: cfg.allowNextDayPreOrder,
      isPaused: false,
      isClosedNow: true,
      allowNextDayPreOrder: cfg.allowNextDayPreOrder,
      scheduledFor: 'tomorrow',
      reason: closedDay
        ? `Closed today (${todayDay}).`
        : `Store hours are ${cfg.openTime} – ${cfg.closeTime}.`,
    };
  }

  return {
    canAcceptNow: true,
    isPaused: false,
    isClosedNow: false,
    allowNextDayPreOrder: cfg.allowNextDayPreOrder,
    scheduledFor: 'today',
  };
}
