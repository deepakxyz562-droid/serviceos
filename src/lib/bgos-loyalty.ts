import { createHmac, timingSafeEqual } from 'crypto';
import type { BgosLoyaltyConfig, BgosLoyaltyPresetKey } from '../../shared/bgos-contracts';

export interface BgosLoyaltyPreset {
  key: BgosLoyaltyPresetKey;
  label: string;
  stampsRequired: number;
  rewardTitle: string;
  rewardCodePrefix: string;
  cooldownHours: number;
}

export const BGOS_LOYALTY_PRESETS: BgosLoyaltyPreset[] = [
  {
    key: 'cafe',
    label: 'Cafe / Restaurant / Tea',
    stampsRequired: 5,
    rewardTitle: 'Free Drink / Item on 5th Visit',
    rewardCodePrefix: 'CAFE',
    cooldownHours: 12,
  },
  {
    key: 'salon',
    label: 'Salon / Spa / Beauty',
    stampsRequired: 5,
    rewardTitle: 'Free Grooming Add-on or 20% Off',
    rewardCodePrefix: 'GLOW',
    cooldownHours: 24,
  },
  {
    key: 'clinic',
    label: 'Clinic / Dental / Wellness',
    stampsRequired: 3,
    rewardTitle: 'Free Follow-up Consultation',
    rewardCodePrefix: 'CARE',
    cooldownHours: 24,
  },
  {
    key: 'retail',
    label: 'Retail / Boutique / Store',
    stampsRequired: 5,
    rewardTitle: '₹200 / 15% Off Loyalty Voucher',
    rewardCodePrefix: 'VIP',
    cooldownHours: 12,
  },
  {
    key: 'fitness',
    label: 'Gym / Auto / Service Center',
    stampsRequired: 4,
    rewardTitle: 'Free Bonus Session / Service Wash',
    rewardCodePrefix: 'PRO',
    cooldownHours: 24,
  },
  {
    key: 'custom',
    label: 'Custom Business Rule',
    stampsRequired: 5,
    rewardTitle: 'Special Loyalty Reward',
    rewardCodePrefix: 'BGOS',
    cooldownHours: 12,
  },
];

export const DEFAULT_BGOS_LOYALTY_CONFIG: BgosLoyaltyConfig = {
  enabled: true,
  presetKey: 'retail',
  stampsRequired: 5,
  rewardTitle: 'Special Loyalty Reward on 5th Visit',
  rewardCodePrefix: 'VIP',
  cooldownHours: 12,
  reviewPromptMinVisits: 3,
  showStampCard: true,
  showInstagramFollow: true,
  showGoogleReview: true,
  showWhatsappChat: true,
  sendWhatsappReceipt: true,
};

export function resolveBgosLoyaltyConfig(raw?: unknown): BgosLoyaltyConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BGOS_LOYALTY_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const presetKey =
    typeof obj.presetKey === 'string' &&
    ['cafe', 'salon', 'clinic', 'retail', 'fitness', 'custom'].includes(obj.presetKey)
      ? (obj.presetKey as BgosLoyaltyPresetKey)
      : DEFAULT_BGOS_LOYALTY_CONFIG.presetKey;
  const stampsRaw = Number(obj.stampsRequired);
  const stampsRequired =
    Number.isFinite(stampsRaw) && stampsRaw >= 2 && stampsRaw <= 20
      ? Math.round(stampsRaw)
      : DEFAULT_BGOS_LOYALTY_CONFIG.stampsRequired;
  const cooldownRaw = Number(obj.cooldownHours);
  const cooldownHours =
    Number.isFinite(cooldownRaw) && cooldownRaw >= 0 && cooldownRaw <= 168
      ? Math.round(cooldownRaw)
      : DEFAULT_BGOS_LOYALTY_CONFIG.cooldownHours;
  const revVisitRaw = Number(obj.reviewPromptMinVisits);
  const reviewPromptMinVisits =
    Number.isFinite(revVisitRaw) && revVisitRaw >= 1 && revVisitRaw <= 20
      ? Math.round(revVisitRaw)
      : DEFAULT_BGOS_LOYALTY_CONFIG.reviewPromptMinVisits;

  const rewardTitle =
    typeof obj.rewardTitle === 'string' && obj.rewardTitle.trim().length > 0
      ? obj.rewardTitle.trim().slice(0, 120)
      : DEFAULT_BGOS_LOYALTY_CONFIG.rewardTitle;

  const rewardCodePrefix =
    typeof obj.rewardCodePrefix === 'string' && obj.rewardCodePrefix.trim().length > 0
      ? obj.rewardCodePrefix
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 8) || 'VIP'
      : DEFAULT_BGOS_LOYALTY_CONFIG.rewardCodePrefix;

  return {
    enabled: obj.enabled !== false,
    presetKey,
    stampsRequired,
    rewardTitle,
    rewardCodePrefix,
    cooldownHours,
    reviewPromptMinVisits,
    showStampCard: obj.showStampCard !== false,
    showInstagramFollow: obj.showInstagramFollow !== false,
    showGoogleReview: obj.showGoogleReview !== false,
    showWhatsappChat: obj.showWhatsappChat !== false,
    sendWhatsappReceipt: obj.sendWhatsappReceipt !== false,
  };
}

export function normalizeLoyaltyPhoneDigits(phone: string): string {
  return (phone || '').replace(/[^0-9]/g, '');
}

export function generateLoyaltyCouponCode(prefix = 'VIP'): string {
  const cleanPrefix =
    (prefix || 'VIP')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'VIP';
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const num = Math.floor(10 + Math.random() * 89);
  return `${cleanPrefix}-${rand}${num}`;
}

export interface LoyaltyCouponRecord {
  code: string;
  rewardTitle: string;
  issuedAt: string;
  status: 'active' | 'redeemed';
  redeemedAt?: string;
}

export interface LoyaltyMetadataPayload {
  lastCheckinAt?: string;
  visitCount?: number;
  visitHistory?: string[];
  activeCoupons?: LoyaltyCouponRecord[];
}

export function parseLoyaltyMetadata(raw?: string | null): LoyaltyMetadataPayload {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LoyaltyMetadataPayload) : {};
  } catch {
    return {};
  }
}

function getRewardsQrSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET ||
    process.env.META_APP_SECRET ||
    'bgos-rewards-qr-secret'
  ).trim();
}

export function signRewardsQrToken(tenantId: string): string {
  return createHmac('sha256', getRewardsQrSecret())
    .update(`rewards_qr:${tenantId}`)
    .digest('hex')
    .slice(0, 16);
}

export function verifyRewardsQrToken(tenantId: string, token?: string | null): boolean {
  if (!tenantId || !token || typeof token !== 'string') return false;
  const expected = signRewardsQrToken(tenantId);
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(token.trim(), 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
