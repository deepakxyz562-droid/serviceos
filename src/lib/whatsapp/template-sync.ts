import { db } from '@/lib/db';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { detectVariablesFromContent } from '@/lib/template-vars';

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
