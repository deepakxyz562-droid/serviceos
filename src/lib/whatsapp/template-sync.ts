import { db } from '@/lib/db';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { detectVariablesFromContent } from '@/lib/template-vars';
import { buildMetaTemplatePayload } from '@/lib/bgos-meta-templates';

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v25.0';

export function mapToMetaCategory(localCategory: string, tagsJson?: string | null): 'UTILITY' | 'MARKETING' | 'AUTHENTICATION' {
  if (tagsJson) {
    try {
      const tags = JSON.parse(tagsJson) as unknown[];
      if (tags.includes('authentication')) return 'AUTHENTICATION';
      if (tags.includes('marketing')) return 'MARKETING';
      if (tags.includes('utility')) return 'UTILITY';
    } catch {
      /* ignore invalid tagsJson */
    }
  }

  const marketingCategories = ['promotions', 'leads', 'referrals', 'reviews'];
  if (marketingCategories.includes(localCategory)) return 'MARKETING';
  if (localCategory === 'auth') return 'AUTHENTICATION';
  return 'UTILITY';
}

export function mapMetaCategoryToLocal(metaCategory?: string | null): string {
  const lower = String(metaCategory || '').toLowerCase();
  if (lower === 'authentication') return 'auth';
  if (lower === 'marketing') return 'promotions';
  return 'general';
}

export function mapMetaStatusToLocal(metaStatus?: string | null): string {
  const key = String(metaStatus || '').toUpperCase();
  const map: Record<string, string> = {
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected',
    PENDING_DELETION: 'disabled',
    DELETED: 'disabled',
    DISABLED: 'disabled',
    IN_APPEAL: 'pending',
    PAUSED: 'paused',
  };
  return map[key] || 'pending';
}

export interface ParsedMetaTemplateComponents {
  content: string;
  headerText: string | null;
  footerText: string | null;
  templateType: string;
  buttonsJson: string;
  variablesJson: string;
}

/**
 * Extracts readable text, header format, footer, buttons, and variable tokens
 * from Meta Graph API `message_templates` `components` array.
 */
export function extractMetaTemplateComponents(
  components?: Array<Record<string, any>> | null,
): ParsedMetaTemplateComponents {
  const list = Array.isArray(components) ? components : [];
  let content = '';
  let headerText: string | null = null;
  let footerText: string | null = null;
  let templateType = 'text';
  const parsedButtons: Array<Record<string, unknown>> = [];

  for (const comp of list) {
    const type = String(comp?.type || '').toUpperCase();
    if (type === 'HEADER') {
      const fmt = String(comp?.format || 'TEXT').toUpperCase();
      if (fmt === 'IMAGE') templateType = 'image';
      else if (fmt === 'VIDEO') templateType = 'video';
      else if (fmt === 'DOCUMENT') templateType = 'document';
      else if (fmt === 'TEXT' && typeof comp?.text === 'string' && comp.text.trim()) {
        headerText = comp.text.trim();
      }
    } else if (type === 'BODY' && typeof comp?.text === 'string') {
      content = comp.text.trim();
    } else if (type === 'FOOTER' && typeof comp?.text === 'string' && comp.text.trim()) {
      footerText = comp.text.trim();
    } else if (type === 'CAROUSEL') {
      templateType = 'carousel';
    } else if (type === 'LIMITED_TIME_OFFER') {
      templateType = 'limited_time_offer';
    } else if (type === 'BUTTONS' && Array.isArray(comp?.buttons)) {
      for (const btn of comp.buttons) {
        const bType = String(btn?.type || 'QUICK_REPLY').toUpperCase();
        parsedButtons.push({
          type: bType === 'PHONE_NUMBER' ? 'CALL' : bType,
          text: String(btn?.text || ''),
          ...(btn?.url ? { url: String(btn.url) } : {}),
          ...(btn?.phone_number ? { phoneNumber: String(btn.phone_number) } : {}),
        });
      }
    }
  }

  const detectedVars = detectVariablesFromContent(content, headerText, footerText);

  return {
    content,
    headerText,
    footerText,
    templateType,
    buttonsJson: JSON.stringify(parsedButtons),
    variablesJson: JSON.stringify(detectedVars),
  };
}

export interface MetaTemplateSyncResult {
  ok: boolean;
  synced: number;
  created: number;
  total: number;
  approvedCount?: number;
  pendingCount?: number;
  error?: string;
}

/**
 * Syncs WhatsApp templates and live Meta approval statuses (APPROVED / PENDING / REJECTED)
 * from the tenant's active (or pending) Meta WABA into `CampaignTemplate`.
 */
export async function syncTenantMetaTemplates(tenantId: string): Promise<MetaTemplateSyncResult> {
  const waConfig = await resolveWhatsAppConfig(tenantId).catch(() => null);
  const accessToken =
    waConfig?.accessToken || waConfig?.pendingProvider?.accessToken || '';
  const wabaId = waConfig?.wabaId || waConfig?.pendingProvider?.wabaId || '';

  if (!accessToken || !wabaId) {
    return {
      ok: false,
      synced: 0,
      created: 0,
      total: 0,
      error: 'No Meta WhatsApp Business Account (WABA) connected yet.',
    };
  }

  try {
    const response = await fetch(
      `${WHATSAPP_API_BASE}/${wabaId}/message_templates?fields=id,name,status,category,language,components&limit=100`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg =
        errData?.error?.error_user_msg ||
        errData?.error?.message ||
        `Failed to fetch templates from Meta (${response.status})`;
      return { ok: false, synced: 0, created: 0, total: 0, error: msg };
    }

    const data = (await response.json()) as {
      data?: Array<{
        id: string;
        name: string;
        status: string;
        category: string;
        language: string;
        components?: Array<Record<string, any>>;
      }>;
    };

    const metaList = Array.isArray(data?.data) ? data.data : [];
    let synced = 0;
    let created = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    let lastWriteError: string | undefined;

    for (const metaTmpl of metaList) {
      const metaUpperStatus = String(metaTmpl.status || '').toUpperCase();
      if (metaUpperStatus === 'APPROVED') approvedCount++;
      else if (metaUpperStatus === 'PENDING' || metaUpperStatus === 'IN_APPEAL') pendingCount++;

      let local = await db.campaignTemplate
        .findFirst({ where: { externalId: metaTmpl.id, tenantId } })
        .catch(() => null);

      if (!local) {
        local = await db.campaignTemplate
          .findFirst({ where: { name: metaTmpl.name, tenantId } })
          .catch(() => null);
      }

      const extracted = extractMetaTemplateComponents(metaTmpl.components);
      const localCategory = mapMetaCategoryToLocal(metaTmpl.category);
      const metaCategoryLower = String(metaTmpl.category || 'UTILITY').toLowerCase();
      const localStatus = mapMetaStatusToLocal(metaTmpl.status);
      const isApproved = metaUpperStatus === 'APPROVED';

      if (local) {
        try {
          await db.campaignTemplate.update({
            where: { id: local.id },
            data: {
              externalId: metaTmpl.id,
              status: localStatus,
              isApproved,
              language: metaTmpl.language || local.language || 'en_US',
              ...(extracted.content ? { content: extracted.content, variablesJson: extracted.variablesJson } : {}),
              ...(extracted.headerText ? { headerText: extracted.headerText } : {}),
              ...(extracted.footerText ? { footerText: extracted.footerText } : {}),
              ...(extracted.templateType !== 'text' ? { templateType: extracted.templateType } : {}),
              ...(extracted.buttonsJson !== '[]' ? { buttonsJson: extracted.buttonsJson } : {}),
            },
          });
          synced++;
        } catch (err) {
          lastWriteError = err instanceof Error ? err.message : String(err);
          console.warn('[template-sync] Failed to update template row:', metaTmpl.name, err);
        }
      } else {
        try {
          await db.campaignTemplate.create({
            data: {
              name: metaTmpl.name,
              description: `Synced from Meta (${metaTmpl.status})`,
              category: localCategory,
              content: extracted.content,
              variablesJson: extracted.variablesJson,
              isApproved,
              tenantId,
              workspaceId: null,
              language: metaTmpl.language || 'en_US',
              templateType: extracted.templateType,
              headerText: extracted.headerText,
              footerText: extracted.footerText,
              buttonsJson: extracted.buttonsJson,
              externalId: metaTmpl.id,
              status: localStatus,
              tagsJson: JSON.stringify([metaCategoryLower, localCategory]),
            },
          });
          created++;
        } catch (err) {
          lastWriteError = err instanceof Error ? err.message : String(err);
          console.warn('[template-sync] Failed to create template row:', metaTmpl.name, err);
        }
      }
    }

    return {
      ok: true,
      synced,
      created,
      total: metaList.length,
      approvedCount,
      pendingCount,
      ...(lastWriteError && synced === 0 && created === 0 ? { error: `DB save failed: ${lastWriteError}` } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      synced: 0,
      created: 0,
      total: 0,
      error: err instanceof Error ? err.message : 'Failed to sync templates from Meta API',
    };
  }
}

export interface GenericMarketingBlueprint {
  key: string;
  name: string;
  label: string;
  category: 'MARKETING' | 'UTILITY';
  language: 'en_US' | 'hi';
  bodyText: string;
  ctaLabel?: string;
  includePublicUrl?: boolean;
  description: string;
  autoInstallOnConnect?: boolean;
}

/**
 * Curated WATI/Interakt-style starter Marketing & Website/App link templates.
 * Generic variables ({{1}} Customer Name, {{2}} Business Name, {{3}} Feature/Offer)
 * let every connected business customize and submit to their own Meta WABA in seconds.
 */
export const BGOS_GENERIC_MARKETING_BLUEPRINTS: GenericMarketingBlueprint[] = [
  {
    key: 'business_special_offer',
    name: 'business_special_offer',
    label: 'Special Offer & Booking Link',
    category: 'MARKETING',
    language: 'en_US',
    bodyText:
      'Hi {{1}}, {{2}} has a special offer for you: {{3}}. Tap below to view details or book your slot online.',
    ctaLabel: 'View Offer',
    includePublicUrl: true,
    description: 'Generic promotional announcement with clickable website/booking button.',
    autoInstallOnConnect: true,
  },
  {
    key: 'bgos_feature_showcase',
    name: 'bgos_feature_showcase',
    label: 'Feature Showcase & Website Link',
    category: 'MARKETING',
    language: 'en_US',
    bodyText:
      'Hi {{1}}, discover how {{2}} helps you with {{3}}. Tap below to explore more on our website or app!',
    ctaLabel: 'Explore Now',
    includePublicUrl: true,
    description: 'Highlight a product, BGOS feature, or service update with website/app link.',
  },
  {
    key: 'customer_comeback_vip',
    name: 'customer_comeback_vip',
    label: 'Customer Win-Back',
    category: 'MARKETING',
    language: 'en_US',
    bodyText:
      'Hi {{1}}, it has been a while since your last visit with {{2}}. {{3}} Reply YES anytime to reserve your priority slot!',
    includePublicUrl: false,
    description: 'Re-engage past customers cleanly without requiring URL buttons.',
    autoInstallOnConnect: true,
  },
  {
    key: 'app_website_invite',
    name: 'app_website_invite',
    label: 'Website & App Invite',
    category: 'MARKETING',
    language: 'en_US',
    bodyText:
      'Hi {{1}}, stay connected with {{2}} for fast bookings, live updates, and support: {{3}}. Open our link below anytime!',
    ctaLabel: 'Open Website / App',
    includePublicUrl: true,
    description: 'Share your website or mobile app link cleanly with new leads & customers.',
  },
];

export async function resolveTenantPublicSiteUrl(tenantId: string): Promise<string> {
  try {
    const tenant = await (db as any).tenant?.findUnique?.({
      where: { id: tenantId },
      select: { slug: true },
    });
    const slug = typeof tenant?.slug === 'string' && tenant.slug.trim() ? tenant.slug.trim() : '';
    if (slug) return `https://bgos.site/p/${slug}`;
  } catch {
    /* ignore optional tenant slug lookup */
  }
  return 'https://bgos.site';
}

export interface StarterProvisionResult {
  ok: boolean;
  provisionedLibrary: string[];
  provisionedMarketing: string[];
  syncResult: MetaTemplateSyncResult;
  errors: string[];
}

/**
 * Automatically gives a newly connected (or empty) Meta WABA starter templates:
 *   1. Clones up to 2 Meta Official Template Library UTILITY templates (approved instantly by Meta).
 *   2. Submits core generic MARKETING broadcast starters (with tenant's website link) for Meta review.
 *   3. Syncs live templates/statuses back into `CampaignTemplate`.
 */
export async function provisionStarterTemplatesForWaba(
  tenantId: string,
): Promise<StarterProvisionResult> {
  const waConfig = await resolveWhatsAppConfig(tenantId).catch(() => null);
  const accessToken =
    waConfig?.accessToken || waConfig?.pendingProvider?.accessToken || '';
  const wabaId = waConfig?.wabaId || waConfig?.pendingProvider?.wabaId || '';

  if (!accessToken || !wabaId) {
    return {
      ok: false,
      provisionedLibrary: [],
      provisionedMarketing: [],
      syncResult: {
        ok: false,
        synced: 0,
        created: 0,
        total: 0,
        error: 'No Meta WhatsApp Business Account (WABA) connected yet.',
      },
      errors: ['No Meta WABA connected'],
    };
  }

  const initialSync = await syncTenantMetaTemplates(tenantId);
  const existingRows = await db.campaignTemplate
    .findMany({
      where: { tenantId },
      select: { name: true, externalId: true },
    })
    .catch(() => []);
  const existingWabaNames = new Set(
    (Array.isArray(existingRows) ? existingRows : [])
      .filter((r) => Boolean(r.externalId))
      .map((r) => String(r.name || '').toLowerCase()),
  );

  const provisionedLibrary: string[] = [];
  const provisionedMarketing: string[] = [];
  const errors: string[] = [];

  // Step A: Clone up to 2 Meta Pre-Approved Library templates (instant APPROVED on Utility)
  try {
    const libRes = await fetch(
      `${WHATSAPP_API_BASE}/${wabaId}/message_template_library?limit=20`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (libRes.ok) {
      const libJson = (await libRes.json()) as {
        data?: Array<{
          name?: string;
          category?: string;
          language?: string;
        }>;
      };
      const libCandidates = (Array.isArray(libJson?.data) ? libJson.data : []).filter((item) => {
        const name = String(item?.name || '').trim();
        const cat = String(item?.category || '').toUpperCase();
        if (!name || cat !== 'UTILITY') return false;
        if (/otp|auth|payment|pin|fraud|security/i.test(name)) return false;
        const localCloneName = `bgos_lib_${name}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 60);
        return !existingWabaNames.has(name.toLowerCase()) && !existingWabaNames.has(localCloneName);
      });

      for (const libTmpl of libCandidates.slice(0, 2)) {
        const libName = String(libTmpl.name || '').trim();
        const cloneName = `bgos_lib_${libName}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 60);
        try {
          const cloneRes = await fetch(`${WHATSAPP_API_BASE}/${wabaId}/message_templates`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: cloneName,
              language: libTmpl.language || 'en_US',
              category: 'UTILITY',
              library_template_name: libName,
            }),
          });
          if (cloneRes.ok) {
            provisionedLibrary.push(cloneName);
            existingWabaNames.add(cloneName);
          }
        } catch {
          /* skip library item that requires extra inputs */
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Meta template library fetch skipped');
  }

  // Step B: Submit core generic Marketing templates with tenant's public website link
  const publicUrl = await resolveTenantPublicSiteUrl(tenantId);
  const autoBlueprints = BGOS_GENERIC_MARKETING_BLUEPRINTS.filter((bp) => bp.autoInstallOnConnect);

  for (const bp of autoBlueprints) {
    if (existingWabaNames.has(bp.name.toLowerCase())) continue;

    const buttons =
      bp.includePublicUrl && bp.ctaLabel
        ? [{ type: 'URL', text: bp.ctaLabel, url: publicUrl }]
        : [];
    const metaPayload = buildMetaTemplatePayload(
      {
        name: bp.name,
        content: bp.bodyText,
        headerText: null,
        footerText: null,
        buttonsJson: JSON.stringify(buttons),
        language: bp.language,
        templateType: 'text',
        tagsJson: JSON.stringify(['marketing', 'promotions']),
      },
      'MARKETING',
    );

    try {
      const submitRes = await fetch(`${WHATSAPP_API_BASE}/${wabaId}/message_templates`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metaPayload),
      });
      if (submitRes.ok) {
        provisionedMarketing.push(bp.name);
        existingWabaNames.add(bp.name.toLowerCase());
      } else {
        const errBody = await submitRes.json().catch(() => ({}));
        const msg = errBody?.error?.error_user_msg || errBody?.error?.message;
        if (msg) errors.push(`${bp.name}: ${msg}`);
      }
    } catch (err) {
      errors.push(`${bp.name}: ${err instanceof Error ? err.message : 'Submit failed'}`);
    }
  }

  const syncResult =
    provisionedLibrary.length > 0 || provisionedMarketing.length > 0
      ? await syncTenantMetaTemplates(tenantId)
      : initialSync;

  return {
    ok: syncResult.ok,
    provisionedLibrary,
    provisionedMarketing,
    syncResult,
    errors,
  };
}
