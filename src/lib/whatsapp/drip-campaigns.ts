import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';

export interface WhatsappDripStep {
  dayOffset: number; // 0, 1, 3, 5, 7
  title: string;
  message: string;
  couponCode?: string | null;
}

export interface WhatsappDripCampaign {
  id: string;
  name: string;
  trigger: 'new_lead' | 'ctwa_ad' | 'winback_30d' | 'manual';
  enabled: boolean;
  steps: WhatsappDripStep[];
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappDripEnrollment {
  id: string;
  campaignId: string;
  phone: string;
  customerName?: string | null;
  enrolledAt: string;
  sentDays: number[];
  status: 'active' | 'completed' | 'stopped_replied' | 'opted_out';
  lastSentAt?: string | null;
}

export const DEFAULT_DRIP_PRESETS: Array<Omit<WhatsappDripCampaign, 'id' | 'createdAt' | 'updatedAt'>> = [
  {
    name: '7-Day New Lead Follow-Up',
    trigger: 'new_lead',
    enabled: false,
    steps: [
      { dayOffset: 0, title: 'Day 0 Welcome', message: 'Hi {{name}}! Thanks for reaching out to {{business}}. Reply anytime if you have questions!' },
      { dayOffset: 1, title: 'Day 1 Info', message: 'Hi {{name}}, sharing our quick catalog & service details at {{business}}. Let us know what fits you best!' },
      { dayOffset: 3, title: 'Day 3 Follow-Up', message: 'Hi {{name}}, just checking in — would you like to book a quick demo or appointment with {{business}}?' },
      { dayOffset: 5, title: 'Day 5 Special Offer', message: 'Hi {{name}}, here is a special offer from {{business}}! Reply BOOK to claim your slot.' },
      { dayOffset: 7, title: 'Day 7 Final Check-In', message: 'Hi {{name}}, this is our final follow-up from {{business}}. Message us anytime you are ready!' },
    ],
  },
  {
    name: '30-Day Customer Win-Back',
    trigger: 'winback_30d',
    enabled: false,
    steps: [
      { dayOffset: 0, title: 'Win-Back Offer', message: 'We miss you at {{business}}, {{name}}! Come back this week and enjoy a special returning-customer offer.' },
      { dayOffset: 3, title: 'Reminder', message: 'Hi {{name}}, your returning-customer offer at {{business}} is still open. Reply BOOK to reserve your spot!' },
    ],
  },
];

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

export async function listWhatsappDripCampaigns(tenantId: string): Promise<{
  campaigns: WhatsappDripCampaign[];
  enrollmentsCount: number;
}> {
  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    })
    .catch(() => null);
  const settings = parseSettings(tenant?.settingsJson);
  let campaigns: WhatsappDripCampaign[] = Array.isArray(settings.whatsappDripCampaigns)
    ? settings.whatsappDripCampaigns
    : [];

  if (campaigns.length === 0) {
    const nowIso = new Date().toISOString();
    campaigns = DEFAULT_DRIP_PRESETS.map((p, idx) => ({
      ...p,
      id: `drip_preset_${idx + 1}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
  }

  const enrollments: WhatsappDripEnrollment[] = Array.isArray(settings.whatsappDripEnrollments)
    ? settings.whatsappDripEnrollments
    : [];

  return {
    campaigns,
    enrollmentsCount: enrollments.filter((e) => e.status === 'active').length,
  };
}

export async function saveWhatsappDripCampaign(
  tenantId: string,
  input: {
    id?: string;
    name?: string;
    trigger?: WhatsappDripCampaign['trigger'];
    enabled?: boolean;
    steps?: WhatsappDripStep[];
  },
): Promise<WhatsappDripCampaign> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const { campaigns: current } = await listWhatsappDripCampaigns(tenantId);
  const nowIso = new Date().toISOString();

  const existingIdx = input.id ? current.findIndex((c) => c.id === input.id) : -1;
  let saved: WhatsappDripCampaign;
  if (existingIdx !== -1) {
    const prev = current[existingIdx];
    saved = {
      ...prev,
      ...(input.name !== undefined ? { name: input.name.trim() || prev.name } : {}),
      ...(input.trigger !== undefined ? { trigger: input.trigger } : {}),
      ...(typeof input.enabled === 'boolean' ? { enabled: input.enabled } : {}),
      ...(Array.isArray(input.steps) && input.steps.length > 0 ? { steps: input.steps } : {}),
      updatedAt: nowIso,
    };
    current[existingIdx] = saved;
  } else {
    saved = {
      id: `drip_${randomBytes(4).toString('hex')}`,
      name: input.name?.trim() || 'Custom Drip Sequence',
      trigger: input.trigger || 'new_lead',
      enabled: input.enabled ?? true,
      steps:
        Array.isArray(input.steps) && input.steps.length > 0
          ? input.steps
          : DEFAULT_DRIP_PRESETS[0].steps,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    current.unshift(saved);
  }

  settings.whatsappDripCampaigns = current;
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return saved;
}

export async function stopDripsForPhone(tenantId: string, rawPhone: string): Promise<number> {
  const tail10 = (rawPhone || '').replace(/\D/g, '').slice(-10);
  if (!tenantId || tail10.length < 7) return 0;

  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    })
    .catch(() => null);
  if (!tenant) return 0;

  const settings = parseSettings(tenant.settingsJson);
  const enrollments: WhatsappDripEnrollment[] = Array.isArray(settings.whatsappDripEnrollments)
    ? settings.whatsappDripEnrollments
    : [];
  let stopped = 0;
  for (const enr of enrollments) {
    if (enr.status === 'active' && enr.phone.replace(/\D/g, '').slice(-10) === tail10) {
      enr.status = 'stopped_replied';
      stopped += 1;
    }
  }
  if (stopped > 0) {
    settings.whatsappDripEnrollments = enrollments;
    await db.tenant
      .update({
        where: { id: tenantId },
        data: { settingsJson: JSON.stringify(settings) },
      })
      .catch(() => {});
  }
  return stopped;
}

export async function captureCtwaAdReferral(input: {
  tenantId: string;
  senderPhone: string;
  senderName?: string | null;
  referral?: {
    source_id?: string;
    source_type?: string;
    source_url?: string;
    headline?: string;
    body?: string;
    ctwa_clid?: string;
  } | null;
}): Promise<{ leadId: string | null; isAdReferral: boolean }> {
  const ref = input.referral;
  if (!ref || (!ref.ctwa_clid && !ref.source_id && !ref.source_url)) {
    return { leadId: null, isAdReferral: false };
  }

  const tail10 = (input.senderPhone || '').replace(/\D/g, '').slice(-10);
  if (!input.tenantId || tail10.length < 7) {
    return { leadId: null, isAdReferral: false };
  }

  const adSummary = [
    ref.headline ? `Ad: ${ref.headline}` : null,
    ref.source_id ? `Ad ID: ${ref.source_id}` : null,
    ref.ctwa_clid ? `CTWA CLID: ${ref.ctwa_clid}` : null,
    ref.source_url ? `URL: ${ref.source_url}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const existing = await db.lead
    .findFirst({
      where: { tenantId: input.tenantId, phone: { contains: tail10 } },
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
    const mergedTags = Array.from(
      new Set([...(Array.isArray(tags) ? tags : []), 'ctwa-ad', 'whatsapp']),
    );
    await db.lead
      .update({
        where: { id: existing.id },
        data: {
          source: 'click_to_whatsapp_ad',
          tagsJson: JSON.stringify(mergedTags),
          description: `${existing.description ? `${existing.description}\n` : ''}[Click-to-WhatsApp Ad] ${adSummary}`,
        },
      })
      .catch(() => {});
    return { leadId: existing.id, isAdReferral: true };
  }

  const created = await db.lead
    .create({
      data: {
        tenantId: input.tenantId,
        name: input.senderName?.trim() || `WhatsApp Ad ${tail10}`,
        phone: input.senderPhone,
        source: 'click_to_whatsapp_ad',
        status: 'new',
        priority: 'high',
        description: `[Click-to-WhatsApp Ad] ${adSummary}`,
        tagsJson: JSON.stringify(['ctwa-ad', 'whatsapp']),
      },
      select: { id: true },
    })
    .catch(() => null);

  return { leadId: created?.id || null, isAdReferral: true };
}

export async function processDueWhatsappDripsForTenant(
  tenantId: string,
): Promise<{ sentCount: number }> {
  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { name: true, settingsJson: true },
    })
    .catch(() => null);
  if (!tenant) return { sentCount: 0 };

  const settings = parseSettings(tenant.settingsJson);
  const campaigns: WhatsappDripCampaign[] = Array.isArray(settings.whatsappDripCampaigns)
    ? settings.whatsappDripCampaigns
    : [];
  const enrollments: WhatsappDripEnrollment[] = Array.isArray(settings.whatsappDripEnrollments)
    ? settings.whatsappDripEnrollments
    : [];

  if (campaigns.length === 0 || enrollments.length === 0) return { sentCount: 0 };

  const campaignMap = new Map(campaigns.map((c) => [c.id, c]));
  const nowMs = Date.now();
  let sentCount = 0;

  for (const enr of enrollments) {
    if (enr.status !== 'active') continue;
    const camp = campaignMap.get(enr.campaignId);
    if (!camp || !camp.enabled) continue;

    const daysElapsed = Math.floor(
      (nowMs - new Date(enr.enrolledAt).getTime()) / (24 * 60 * 60 * 1000),
    );
    const nextStep = camp.steps
      .filter((s) => s.dayOffset <= daysElapsed && !enr.sentDays.includes(s.dayOffset))
      .sort((a, b) => a.dayOffset - b.dayOffset)[0];

    if (!nextStep) {
      if (camp.steps.every((s) => enr.sentDays.includes(s.dayOffset))) {
        enr.status = 'completed';
      }
      continue;
    }

    const msgText = nextStep.message
      .replace(/\{\{\s*name\s*\}\}/gi, enr.customerName || 'there')
      .replace(/\{\{\s*business\s*\}\}/gi, tenant.name || 'our team');

    const res = await sendWhatsAppMessage({
      tenantId,
      to: enr.phone,
      message: msgText,
    }).catch(() => ({ success: false }));

    if (res.success) {
      enr.sentDays.push(nextStep.dayOffset);
      enr.lastSentAt = new Date().toISOString();
      sentCount += 1;
      if (camp.steps.every((s) => enr.sentDays.includes(s.dayOffset))) {
        enr.status = 'completed';
      }
    }
  }

  if (sentCount > 0) {
    settings.whatsappDripEnrollments = enrollments;
    await db.tenant
      .update({
        where: { id: tenantId },
        data: { settingsJson: JSON.stringify(settings) },
      })
      .catch(() => {});
  }

  return { sentCount };
}
