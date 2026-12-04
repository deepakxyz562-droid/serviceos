import { parseMediaUrl } from '@/lib/media-embed';
import { buildUpiDeepLink, isValidUpiId, sanitizeUpiId } from '@/lib/upi-qr';
import type {
  BgosButtonStyle,
  BgosCustomLink,
  BgosCustomLinkIcon,
  BgosMediaEmbed,
  BgosPagePaymentConfig,
  BgosPageTheme,
  BgosPageWallpaper,
} from '../../shared/bgos-contracts';

export const BGOS_PAGE_THEMES: readonly BgosPageTheme[] = [
  'classic',
  'link_hub',
  'bio_card',
  'dark_luxe',
  'minimal_warm',
];

export const BGOS_PAGE_WALLPAPERS: readonly BgosPageWallpaper[] = [
  'default',
  'lavender_aura',
  'emerald_glow',
  'sunset_blush',
  'midnight_glass',
];

export const BGOS_BUTTON_STYLES: readonly BgosButtonStyle[] = [
  'rounded',
  'pill',
  'outline',
  'soft',
];

export const BGOS_CUSTOM_LINK_ICONS: readonly BgosCustomLinkIcon[] = [
  'link',
  'whatsapp',
  'phone',
  'calendar',
  'shopping_bag',
  'gift',
  'file_text',
  'video',
  'map_pin',
  'sparkles',
  'credit_card',
  'star',
  'globe',
  'mail',
  'utensils',
  'app_store',
  'play_store',
  'app_gallery',
  'spotify',
  'threads',
  'pinterest',
  'instagram',
  'youtube',
];

const THEME_SET = new Set<string>(BGOS_PAGE_THEMES);
const WALLPAPER_SET = new Set<string>(BGOS_PAGE_WALLPAPERS);
const BUTTON_SET = new Set<string>(BGOS_BUTTON_STYLES);
const ICON_SET = new Set<string>(BGOS_CUSTOM_LINK_ICONS);

/** Normalize Smart Business Page layout theme with `'classic'` fallback. */
export function normalizeBgosPageTheme(raw: unknown): BgosPageTheme {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return THEME_SET.has(val) ? (val as BgosPageTheme) : 'classic';
}

/** Normalize Smart Business Page backdrop wallpaper with `'default'` fallback. */
export function normalizeBgosPageWallpaper(raw: unknown): BgosPageWallpaper {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return WALLPAPER_SET.has(val) ? (val as BgosPageWallpaper) : 'default';
}

/** Normalize Smart Business Page link button shape/variant with `'rounded'` fallback. */
export function normalizeBgosButtonStyle(raw: unknown): BgosButtonStyle {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return BUTTON_SET.has(val) ? (val as BgosButtonStyle) : 'rounded';
}

/**
 * Validate and normalize an owner-entered CTA or custom link URL.
 * Allows safe web (`http://`, `https://`), contact (`tel:`, `mailto:`, `upi://`),
 * and relative in-app paths (`/f/...`, `/b/...`), rejecting script/data schemes.
 */
export function sanitizeCustomLinkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return null;

  if (trimmed.startsWith('/')) {
    return trimmed.slice(0, 500);
  }
  if (/^(tel:|mailto:|upi:\/\/pay\?)/i.test(trimmed)) {
    return trimmed.slice(0, 500);
  }
  if (!/^[a-z]+:\/\//i.test(trimmed)) {
    // Allow shorthand domains like wa.me/919999999999 or instagram.com/salon
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function normalizeOptionalYmd(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

/** Normalize, validate, and sort owner-defined custom links for persistence and public render. */
export function normalizeCustomLinks(rawList: unknown): BgosCustomLink[] {
  if (!Array.isArray(rawList)) return [];
  const out: BgosCustomLink[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawList.length && out.length < 50; i += 1) {
    const row = rawList[i];
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const rawIcon = typeof item.icon === 'string' ? item.icon.trim().toLowerCase() : 'link';
    const icon: BgosCustomLinkIcon = ICON_SET.has(rawIcon)
      ? (rawIcon as BgosCustomLinkIcon)
      : 'link';

    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '';
    let url = sanitizeCustomLinkUrl(item.url);
    if (!url && icon === 'credit_card' && typeof item.url === 'string' && isValidUpiId(item.url)) {
      url = buildUpiDeepLink({ upiId: sanitizeUpiId(item.url), currency: 'INR' });
    }
    if (!title || !url) continue;

    let id =
      typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(item.id.trim())
        ? item.id.trim()
        : `lnk_${i + 1}`;
    while (seenIds.has(id)) {
      id = `${id}_${i}`;
    }
    seenIds.add(id);

    const subtitle =
      typeof item.subtitle === 'string' && item.subtitle.trim()
        ? item.subtitle.trim().slice(0, 110)
        : undefined;
    const badge =
      typeof item.badge === 'string' && item.badge.trim()
        ? item.badge.trim().slice(0, 24)
        : undefined;

    const orderNum =
      typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : out.length;

    out.push({
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      url,
      icon,
      ...(badge ? { badge } : {}),
      featured: Boolean(item.featured),
      enabled: item.enabled !== false,
      startAt: normalizeOptionalYmd(item.startAt),
      endAt: normalizeOptionalYmd(item.endAt),
      order: orderNum,
    });
  }

  return out.sort((a, b) => a.order - b.order).map((item, idx) => ({ ...item, order: idx }));
}

/** Return only enabled custom links whose optional start/end window includes `todayYmd`. */
export function filterActiveScheduledLinks(
  links: BgosCustomLink[],
  now = new Date(),
  timeZone?: string,
): BgosCustomLink[] {
  let todayYmd = now.toISOString().slice(0, 10);
  if (timeZone) {
    try {
      todayYmd = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone,
      }).format(now);
    } catch {
      // keep UTC YYYY-MM-DD fallback
    }
  }
  return links.filter((link) => {
    if (link.enabled === false) return false;
    if (link.startAt && todayYmd < link.startAt) return false;
    if (link.endAt && todayYmd > link.endAt) return false;
    return true;
  });
}

/** Parse and validate YouTube / Instagram Reel / Vimeo embeds using the shared media parser. */
export function normalizeMediaEmbeds(rawList: unknown): BgosMediaEmbed[] {
  if (!Array.isArray(rawList)) return [];
  const out: BgosMediaEmbed[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawList.length && out.length < 16; i += 1) {
    const row = rawList[i];
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    if (!rawUrl) continue;

    const parsed = parseMediaUrl(rawUrl);
    if (
      (parsed.type !== 'youtube' && parsed.type !== 'instagram' && parsed.type !== 'vimeo') ||
      !parsed.embedUrl
    ) {
      continue;
    }

    let id =
      typeof item.id === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(item.id.trim())
        ? item.id.trim()
        : `med_${i + 1}`;
    while (seenIds.has(id)) {
      id = `${id}_${i}`;
    }
    seenIds.add(id);

    const defaultTitle =
      parsed.type === 'instagram'
        ? 'Instagram Reel'
        : parsed.type === 'vimeo'
          ? 'Featured Video'
          : 'Featured YouTube Video';
    const title =
      typeof item.title === 'string' && item.title.trim()
        ? item.title.trim().slice(0, 80)
        : defaultTitle;
    const orderNum =
      typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : out.length;

    out.push({
      id,
      type: parsed.type,
      title,
      url: parsed.originalUrl,
      embedUrl: parsed.embedUrl,
      thumbnailUrl: parsed.thumbnailUrl ?? null,
      enabled: item.enabled !== false,
      order: orderNum,
    });
  }

  return out.sort((a, b) => a.order - b.order).map((item, idx) => ({ ...item, order: idx }));
}

/**
 * Resolve the tenant's configured UPI VPA across Commerce config, Payment
 * Integrations settings, or legacy settings objects.
 */
export function resolveTenantFallbackUpiId(
  settings: Record<string, unknown> | null | undefined,
  commerceUpiId?: string | null,
): string | null {
  const s = settings && typeof settings === 'object' ? (settings as Record<string, any>) : {};
  const candidates: Array<unknown> = [
    commerceUpiId,
    s?.paymentIntegrations?.upi?.upiId,
    s?.upi?.upiId,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    const cleaned = sanitizeUpiId(candidate);
    if (cleaned && isValidUpiId(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

/** Normalize direct UPI & external payment button settings for a Business Page. */
export function normalizePaymentConfig(
  raw: unknown,
  fallbackUpiId?: string | null,
): BgosPagePaymentConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawOwnUpi = typeof obj.upiId === 'string' && obj.upiId.trim() ? sanitizeUpiId(obj.upiId) : '';
  const ownUpiId = rawOwnUpi && isValidUpiId(rawOwnUpi) ? rawOwnUpi : undefined;
  const cleanedFallback = fallbackUpiId ? sanitizeUpiId(fallbackUpiId) : '';
  const fallbackValidUpi = cleanedFallback && isValidUpiId(cleanedFallback) ? cleanedFallback : undefined;
  const upiId = ownUpiId || fallbackValidUpi;
  const paymentUrl = sanitizeCustomLinkUrl(obj.paymentUrl) || undefined;
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 60)
      : 'Pay Now / UPI';
  const note =
    typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim().slice(0, 120) : undefined;
  const rawAmount =
    typeof obj.suggestedAmount === 'number' && Number.isFinite(obj.suggestedAmount) && obj.suggestedAmount > 0
      ? Math.round(obj.suggestedAmount * 100) / 100
      : null;

  const hasOwnTarget = Boolean(ownUpiId || paymentUrl);
  const hasDestination = Boolean(upiId || paymentUrl);
  // Treat `{ enabled: false }` persisted before any own UPI/link existed as an unset
  // studio default so a valid Commerce/Payment Integrations UPI VPA activates cleanly.
  const treatAsUnsetDefault = obj.enabled === false && !hasOwnTarget;
  const enabled =
    obj.enabled === undefined || treatAsUnsetDefault
      ? hasDestination
      : Boolean(obj.enabled) && hasDestination;

  return {
    enabled,
    label,
    ...(upiId ? { upiId } : {}),
    ...(paymentUrl ? { paymentUrl } : {}),
    ...(note ? { note } : {}),
    suggestedAmount: rawAmount,
  };
}
