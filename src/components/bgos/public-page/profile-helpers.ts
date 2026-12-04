import { normalizeWhatsAppDigits } from '@/lib/bgos-business-sanitizers';
import { formatCurrency } from '@/lib/currency';
import type {
  BgosPublicBusinessProfile,
  BgosPublicGalleryItem,
} from '@/lib/bgos-public-business';

export function getSafeAccent(raw?: string | null): string {
  const value = String(raw || '').trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : '#059669';
}

/**
 * Returns crisp accessible foreground text color (`#ffffff` or `#0f172a`)
 * for buttons/pills filled with `accentHex`.
 */
export function getAccentContrastColor(accentHex: string): '#ffffff' | '#0f172a' {
  const hex = accentHex.replace('#', '');
  const full =
    hex.length === 3
      ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`
      : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return '#ffffff';
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.68 ? '#0f172a' : '#ffffff';
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'B';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function toPlainParagraphs(text: string): string[] {
  if (!text) return [];
  const cleaned = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
  return cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function formatReadableTime(hhmm: string): string {
  const [hRaw, mRaw] = (hhmm || '').split(':');
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getTodayIsoInTz(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getTodayWeekday(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone,
    }).format(now);
  } catch {
    return '';
  }
}

function getCurrentMinutesInTz(timeZone: string, now = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    const m = Number(parts.find((p) => p.type === 'minute')?.value);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  } catch {
    return null;
  }
}

function parseHhmmMinutes(hhmm: string): number | null {
  const [hRaw, mRaw] = (hhmm || '').split(':');
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

const WEEK_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export interface TodayHoursSummary {
  isOpen: boolean | null;
  statusLabel: string | null;
  detailLabel: string | null;
  todayRangeLabel: string | null;
}

export function getTodayHoursSummary(
  hours: BgosPublicBusinessProfile['hours'],
  openNow: boolean | null,
  timeZone: string,
  now = new Date(),
): TodayHoursSummary {
  const todayName = getTodayWeekday(timeZone, now).toLowerCase();
  const todayRow = hours.find((h) => h.day.toLowerCase() === todayName) ?? null;
  const todayRangeLabel = todayRow
    ? todayRow.open
      ? `${formatReadableTime(todayRow.openTime)} – ${formatReadableTime(todayRow.closeTime)}`
      : 'Closed today'
    : null;

  if (openNow === true) {
    const detailLabel = todayRow?.open
      ? todayRow.closeTime === '23:59'
        ? 'Open 24 hours'
        : `Closes ${formatReadableTime(todayRow.closeTime)}`
      : null;
    return {
      isOpen: true,
      statusLabel: 'Open Now',
      detailLabel,
      todayRangeLabel,
    };
  }

  if (openNow === false) {
    let nextOpening: string | null = null;
    const nowMins = getCurrentMinutesInTz(timeZone, now);
    const todayOpenMins = todayRow?.open ? parseHhmmMinutes(todayRow.openTime) : null;
    if (todayRow?.open && nowMins !== null && todayOpenMins !== null && nowMins < todayOpenMins) {
      nextOpening = `Opens ${formatReadableTime(todayRow.openTime)}`;
    } else if (todayName && hours.length > 0) {
      const idx = WEEK_ORDER.findIndex((d) => d.toLowerCase() === todayName);
      if (idx >= 0) {
        for (let offset = 1; offset <= 7; offset++) {
          const nextDay = WEEK_ORDER[(idx + offset) % 7];
          const match = hours.find((h) => h.day.toLowerCase() === nextDay.toLowerCase());
          if (match?.open) {
            const prefix = offset === 1 ? 'tomorrow' : nextDay.slice(0, 3);
            nextOpening = `Opens ${prefix} ${formatReadableTime(match.openTime)}`;
            break;
          }
        }
      }
    }
    return {
      isOpen: false,
      statusLabel: 'Closed',
      detailLabel: nextOpening,
      todayRangeLabel,
    };
  }

  if (todayRow) {
    return {
      isOpen: null,
      statusLabel: todayRow.open ? 'Today' : 'Closed Today',
      detailLabel: todayRow.open ? todayRangeLabel : null,
      todayRangeLabel,
    };
  }

  return {
    isOpen: null,
    statusLabel: null,
    detailLabel: null,
    todayRangeLabel: null,
  };
}

export function resolveHeroBannerImage(profile: BgosPublicBusinessProfile): {
  url: string | null;
  isFromGallery: boolean;
} {
  if (profile.coverImage) {
    return { url: profile.coverImage, isFromGallery: false };
  }
  const firstGallery = (profile.gallery || []).find(
    (g): g is BgosPublicGalleryItem => Boolean(g?.url),
  );
  if (firstGallery) {
    return { url: firstGallery.url, isFromGallery: true };
  }
  return { url: null, isFromGallery: false };
}

export function formatReviewDate(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

export interface ProductBagSummary {
  items: Array<{
    product: BgosPublicBusinessProfile['products'][number];
    quantity: number;
    lineTotal: number | null;
  }>;
  count: number;
  subtotal: number;
  hasUnpricedItems: boolean;
}

export function computeProductBagSummary(
  products: BgosPublicBusinessProfile['products'],
  bag: Record<string, number>,
): ProductBagSummary {
  const items: ProductBagSummary['items'] = [];
  for (const prod of products || []) {
    const qty = bag[prod.id] || 0;
    if (qty <= 0) continue;
    const lineTotal =
      prod.price && prod.price > 0 ? Math.round(prod.price * qty * 100) / 100 : null;
    items.push({ product: prod, quantity: qty, lineTotal });
  }
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + (item.lineTotal || 0), 0);
  const hasUnpricedItems = items.some(
    (item) => item.product.price === null || item.product.price <= 0,
  );
  return { items, count, subtotal, hasUnpricedItems };
}

export function resolveCleanWhatsappDigits(profile: BgosPublicBusinessProfile): string {
  if (profile.whatsappDigits) return profile.whatsappDigits;
  const raw = profile.whatsappPhone || profile.phone || '';
  return normalizeWhatsAppDigits(raw, profile.country) || '';
}

export function buildWhatsappBagText(params: {
  businessName: string;
  currency: string;
  items: ProductBagSummary['items'];
  subtotal: number;
  fulfillment?: 'pickup' | 'delivery';
  orderNumber?: string | null;
  customerName?: string;
}): string {
  const header = params.orderNumber
    ? `Hi ${params.businessName}, I placed order ${params.orderNumber} (${params.fulfillment || 'pickup'}):`
    : params.fulfillment
      ? `Hi ${params.businessName}, I want to order (${params.fulfillment}):`
      : `Hi ${params.businessName}, I would like to order:`;

  const lines = params.items.map(
    (item) =>
      `• ${item.quantity}x ${item.product.name}${
        item.lineTotal ? ` (${formatCurrency(item.lineTotal, params.currency)})` : ''
      }`,
  );
  const totalLine =
    params.subtotal > 0
      ? `\nTotal: ${formatCurrency(params.subtotal, params.currency)}`
      : '';
  const nameLine = params.customerName ? `\nName: ${params.customerName}` : '';
  return `${header}\n${lines.join('\n')}${totalLine}${nameLine}`;
}

export function isExternalValidUrl(url: string | null | undefined, slug: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('fieseros.com') && (parsed.pathname === '/' || parsed.pathname === '')) {
      return false;
    }
    if (
      host.includes('bgos.site') &&
      (parsed.pathname === '/' || parsed.pathname === `/${slug}`)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface ProfileSectionNavItem {
  id: string;
  label: string;
}

export function getProfileSectionNavItems(params: {
  profile: BgosPublicBusinessProfile;
  isFreeLinkMode?: boolean;
  showCustomLinks?: boolean;
  showMediaEmbeds?: boolean;
  showAbout?: boolean;
  hasDescription: boolean;
  showServices: boolean;
  showProducts: boolean;
  showPhotos: boolean;
  showReviews: boolean;
  showFaqs: boolean;
  showInquiryForm: boolean;
}): ProfileSectionNavItem[] {
  const { profile } = params;
  const freeMode = Boolean(params.isFreeLinkMode);
  const items: ProfileSectionNavItem[] = [{ id: 'overview', label: 'Overview' }];

  if ((params.showCustomLinks ?? true) && (profile.customLinks?.length || 0) > 0) {
    items.push({ id: 'links', label: 'Links' });
  }

  if (freeMode) {
    items.push({ id: 'contact', label: 'Hours & Info' });
    return items;
  }

  if ((params.showMediaEmbeds ?? true) && (profile.mediaEmbeds?.length || 0) > 0) {
    items.push({ id: 'videos', label: 'Videos' });
  }

  if (params.showAbout ?? true) {
    items.push({ id: 'about', label: 'About Us' });
  }

  if (
    params.showProducts &&
    (profile.products?.length > 0 ||
      profile.storeSettings?.foodOrderingEnabled ||
      profile.storeSettings?.deliveryEnabled)
  ) {
    items.push({
      id: 'products',
      label: profile.storeSettings?.foodOrderingEnabled ? 'Menu' : 'Products',
    });
  }

  if (params.showServices && profile.services.length > 0) {
    items.push({ id: 'services', label: 'Services' });
  }

  if (profile.activities && profile.activities.length > 0) {
    items.push({ id: 'activities', label: 'Offers' });
  }

  if (params.showPhotos && profile.gallery.length > 0) {
    items.push({ id: 'photos', label: 'Photos' });
  }

  if (params.showReviews && (profile.reviews.length > 0 || profile.reviewUrl)) {
    items.push({ id: 'reviews', label: 'Reviews' });
  }

  if (params.showFaqs && profile.faqs.length > 0) {
    items.push({ id: 'faqs', label: 'FAQs' });
  }

  items.push({ id: 'contact', label: 'Hours & Map' });

  if (params.showInquiryForm) {
    items.push({ id: 'bgos-inquiry-section', label: 'Inquire' });
  }

  return items;
}
