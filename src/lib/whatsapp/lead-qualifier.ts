import { db } from '@/lib/db';
import { getBgosPublicBusinessProfileUncached } from '@/lib/bgos-public-business';

export interface WhatsappQualificationConfig {
  enabled: boolean;
  askRequirement: boolean;
  requirementPrompt: string;
  requirementOptions: string[];
  askBudget: boolean;
  budgetPrompt: string;
  budgetOptions: string[];
}

export interface WhatsappGrowthControls {
  qualification: WhatsappQualificationConfig;
  locationButtonEnabled: boolean;
  locationUrl: string | null;
  address: string | null;
  leadAutoWelcome: {
    enabled: boolean;
    sendBrochure: boolean;
  };
  brochureUrl: string | null;
  followUpEnabled: boolean;
}

export const DEFAULT_QUALIFICATION_CONFIG: WhatsappQualificationConfig = {
  enabled: false,
  askRequirement: true,
  requirementPrompt: 'What are you looking for today?',
  requirementOptions: ['Demo / Consultation', 'Pricing & Packages', 'Book Service'],
  askBudget: true,
  budgetPrompt: 'What is your approximate budget range?',
  budgetOptions: ['Under ₹10k', '₹10k – ₹50k', '₹50k+'],
};

function parseSettings(raw?: string | Record<string, any> | null): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeOptions(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw
    .map((v) => (typeof v === 'string' ? v.trim().slice(0, 20) : ''))
    .filter(Boolean)
    .slice(0, 3);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function normalizeQualificationConfig(raw?: Partial<WhatsappQualificationConfig> | null): WhatsappQualificationConfig {
  return {
    enabled: Boolean(raw?.enabled),
    askRequirement: raw?.askRequirement !== false,
    requirementPrompt:
      typeof raw?.requirementPrompt === 'string' && raw.requirementPrompt.trim()
        ? raw.requirementPrompt.trim().slice(0, 300)
        : DEFAULT_QUALIFICATION_CONFIG.requirementPrompt,
    requirementOptions: normalizeOptions(
      raw?.requirementOptions,
      DEFAULT_QUALIFICATION_CONFIG.requirementOptions,
    ),
    askBudget: raw?.askBudget !== false,
    budgetPrompt:
      typeof raw?.budgetPrompt === 'string' && raw.budgetPrompt.trim()
        ? raw.budgetPrompt.trim().slice(0, 300)
        : DEFAULT_QUALIFICATION_CONFIG.budgetPrompt,
    budgetOptions: normalizeOptions(
      raw?.budgetOptions,
      DEFAULT_QUALIFICATION_CONFIG.budgetOptions,
    ),
  };
}

export async function getWhatsappGrowthControls(tenantId: string): Promise<WhatsappGrowthControls> {
  const [tenant, brand, publicProfile] = await Promise.all([
    db.tenant
      .findUnique({
        where: { id: tenantId },
        select: { settingsJson: true },
      })
      .catch(() => null),
    db.brandProfile
      .findUnique({
        where: { tenantId },
        select: { address: true, city: true, state: true, country: true, googleMapsUrl: true },
      })
      .catch(() => null),
    getBgosPublicBusinessProfileUncached(tenantId).catch(() => null),
  ]);

  const settings = parseSettings(tenant?.settingsJson);
  const qualification = normalizeQualificationConfig(settings.whatsappQualification);
  const addressParts = [brand?.address, brand?.city, brand?.state, brand?.country]
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(', ');
  const resolvedAddress =
    (typeof settings.whatsappLocationAddress === 'string' && settings.whatsappLocationAddress.trim()) ||
    publicProfile?.address ||
    addressParts ||
    null;
  const resolvedMapsUrl =
    (typeof settings.whatsappLocationUrl === 'string' && settings.whatsappLocationUrl.trim()) ||
    brand?.googleMapsUrl ||
    (resolvedAddress ? `https://maps.google.com/?q=${encodeURIComponent(resolvedAddress)}` : null);

  return {
    qualification,
    locationButtonEnabled: settings.whatsappLocationButtonEnabled !== false,
    locationUrl: resolvedMapsUrl,
    address: resolvedAddress,
    leadAutoWelcome: {
      enabled: Boolean(settings.leadAutoWelcome?.enabled),
      sendBrochure: settings.leadAutoWelcome?.sendBrochure !== false,
    },
    brochureUrl: typeof settings.brochureUrl === 'string' && settings.brochureUrl.trim() ? settings.brochureUrl.trim() : null,
    followUpEnabled: settings.whatsappFollowUpEnabled !== false,
  };
}

export async function saveWhatsappGrowthControls(
  tenantId: string,
  patch: {
    qualification?: Partial<WhatsappQualificationConfig>;
    locationButtonEnabled?: boolean;
    locationUrl?: string | null;
    address?: string | null;
    leadAutoWelcome?: { enabled?: boolean; sendBrochure?: boolean };
    followUpEnabled?: boolean;
  },
): Promise<WhatsappGrowthControls> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);

  if (patch.qualification) {
    const current = normalizeQualificationConfig(settings.whatsappQualification);
    settings.whatsappQualification = normalizeQualificationConfig({
      ...current,
      ...patch.qualification,
    });
  }
  if (typeof patch.locationButtonEnabled === 'boolean') {
    settings.whatsappLocationButtonEnabled = patch.locationButtonEnabled;
  }
  if (patch.locationUrl !== undefined) {
    settings.whatsappLocationUrl = patch.locationUrl?.trim() || null;
  }
  if (patch.address !== undefined) {
    settings.whatsappLocationAddress = patch.address?.trim() || null;
  }
  if (patch.leadAutoWelcome) {
    const prev = settings.leadAutoWelcome || {};
    settings.leadAutoWelcome = {
      ...prev,
      ...(typeof patch.leadAutoWelcome.enabled === 'boolean'
        ? { enabled: patch.leadAutoWelcome.enabled }
        : {}),
      ...(typeof patch.leadAutoWelcome.sendBrochure === 'boolean'
        ? { sendBrochure: patch.leadAutoWelcome.sendBrochure }
        : {}),
    };
  }
  if (typeof patch.followUpEnabled === 'boolean') {
    settings.whatsappFollowUpEnabled = patch.followUpEnabled;
  }

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return getWhatsappGrowthControls(tenantId);
}

export async function buildBusinessLocationReply(
  tenantId: string,
  businessName: string,
): Promise<string> {
  const controls = await getWhatsappGrowthControls(tenantId);
  if (!controls.address && !controls.locationUrl) {
    return `📍 *${businessName}*\nOur address is being updated. Reply here and our team will share directions right away!`;
  }
  const lines = [`📍 *${businessName} — Location & Directions*`];
  if (controls.address) lines.push(`🏠 ${controls.address}`);
  if (controls.locationUrl) lines.push(`🗺️ Google Maps: ${controls.locationUrl}`);
  return lines.join('\n\n');
}

export async function saveQualifiedLeadAnswers(input: {
  tenantId: string;
  senderPhone: string;
  senderName?: string | null;
  requirement?: string | null;
  budget?: string | null;
}): Promise<{ leadId: string | null; qualified: boolean }> {
  const digits = (input.senderPhone || '').replace(/\D/g, '');
  const tail10 = digits.slice(-10);
  if (!input.tenantId || tail10.length < 7) {
    return { leadId: null, qualified: false };
  }

  const budgetText = (input.budget || '').trim();
  const isLowBudget = /\b(under|below|free|just looking|exploring)\b/i.test(budgetText);
  const qualified = Boolean(input.requirement || budgetText) && !isLowBudget;
  const tag = qualified ? 'qualified-lead' : 'exploring';
  const summaryNote = [
    input.requirement ? `Requirement: ${input.requirement}` : null,
    budgetText ? `Budget: ${budgetText}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const existing = await db.lead
    .findFirst({
      where: {
        tenantId: input.tenantId,
        phone: { contains: tail10 },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, tagsJson: true, description: true },
    })
    .catch(() => null);

  if (existing) {
    let tags: string[] = [];
    try {
      tags = JSON.parse(existing.tagsJson || '[]');
    } catch {
      tags = [];
    }
    const mergedTags = Array.from(new Set([...(Array.isArray(tags) ? tags : []), 'whatsapp', tag]));
    await db.lead
      .update({
        where: { id: existing.id },
        data: {
          serviceType: input.requirement || undefined,
          priority: qualified ? 'high' : 'medium',
          tagsJson: JSON.stringify(mergedTags),
          description: summaryNote
            ? `${existing.description ? `${existing.description}\n` : ''}[WhatsApp Filter] ${summaryNote}`
            : existing.description,
        },
      })
      .catch(() => {});
    return { leadId: existing.id, qualified };
  }

  const created = await db.lead
    .create({
      data: {
        tenantId: input.tenantId,
        name: input.senderName?.trim() || `WhatsApp ${tail10}`,
        phone: input.senderPhone,
        source: 'whatsapp',
        status: 'new',
        priority: qualified ? 'high' : 'medium',
        serviceType: input.requirement || null,
        description: summaryNote ? `[WhatsApp Filter] ${summaryNote}` : 'WhatsApp inquiry',
        tagsJson: JSON.stringify(['whatsapp', tag]),
      },
      select: { id: true },
    })
    .catch(() => null);

  return { leadId: created?.id || null, qualified };
}
