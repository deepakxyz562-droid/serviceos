import { db } from '@/lib/db';
import { buildShortPublicUrl, createShortUrl, listShortUrls } from '@/lib/bgos/short-urls';

export interface WhatsappReferralConfig {
  enabled: boolean;
  rewardText: string;
  inviteMessage: string;
  shortCode: string | null;
  referralUrl: string | null;
  referralsCount: number;
}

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

export async function getWhatsappReferralConfig(
  tenantId: string,
): Promise<WhatsappReferralConfig> {
  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { name: true, slug: true, settingsJson: true },
    })
    .catch(() => null);

  const settings = parseSettings(tenant?.settingsJson);
  const ref = settings.whatsappReferrals || {};
  const shortCode = typeof ref.shortCode === 'string' && ref.shortCode ? ref.shortCode : null;

  let clicks = 0;
  if (shortCode) {
    const urls = await listShortUrls(tenantId).catch(() => []);
    const matched = urls.find((u) => u.code === shortCode);
    if (matched) clicks = matched.clicks || 0;
  }

  const bizName = tenant?.name || 'our business';
  const rewardText =
    typeof ref.rewardText === 'string' && ref.rewardText.trim()
      ? ref.rewardText.trim()
      : 'Get 10% OFF for both you and your friend!';
  const referralUrl = shortCode
    ? buildShortPublicUrl(shortCode)
    : tenant?.slug
      ? `https://bgos.site/${tenant.slug}`
      : 'https://bgos.site';
  const inviteMessage =
    typeof ref.inviteMessage === 'string' && ref.inviteMessage.trim()
      ? ref.inviteMessage.trim()
      : `Hey! I recommend ${bizName}. Book using my link (${referralUrl}) — ${rewardText}`;

  return {
    enabled: Boolean(ref.enabled),
    rewardText,
    inviteMessage,
    shortCode,
    referralUrl,
    referralsCount: typeof ref.referralsCount === 'number' ? ref.referralsCount : clicks,
  };
}

export async function saveWhatsappReferralConfig(
  tenantId: string,
  patch: {
    enabled?: boolean;
    rewardText?: string;
    inviteMessage?: string;
  },
): Promise<WhatsappReferralConfig> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { slug: true, settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  let settings = parseSettings(tenant.settingsJson);
  const prev = settings.whatsappReferrals || {};
  let shortCode: string | null =
    typeof prev.shortCode === 'string' && prev.shortCode ? prev.shortCode : null;

  if (patch.enabled && !shortCode) {
    const baseAlias = tenant.slug ? `ref-${tenant.slug}`.slice(0, 32) : undefined;
    const created = await createShortUrl(tenantId, {
      type: 'bio',
      code: baseAlias,
      label: 'WhatsApp Referral Link',
    }).catch(async () =>
      createShortUrl(tenantId, {
        type: 'bio',
        label: 'WhatsApp Referral Link',
      }),
    );
    shortCode = created.entry.code;

    // Re-read settingsJson because createShortUrl updated settings.shortUrls
    const refreshed = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    });
    settings = parseSettings(refreshed?.settingsJson);
  }

  settings.whatsappReferrals = {
    ...prev,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : Boolean(prev.enabled),
    rewardText:
      typeof patch.rewardText === 'string' && patch.rewardText.trim()
        ? patch.rewardText.trim().slice(0, 200)
        : prev.rewardText || 'Get 10% OFF for both you and your friend!',
    inviteMessage:
      typeof patch.inviteMessage === 'string' && patch.inviteMessage.trim()
        ? patch.inviteMessage.trim().slice(0, 500)
        : prev.inviteMessage || undefined,
    shortCode,
  };

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return getWhatsappReferralConfig(tenantId);
}
