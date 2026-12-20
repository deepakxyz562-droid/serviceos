import { db } from '@/lib/db';

export type MetaCommentFlowMode = 'ai_only' | 'comment_to_dm' | 'ai_and_dm' | 'manual';
export type MetaCommentTriggerType = 'keywords' | 'all';
export type MetaDmFlowMode = 'ai_24x7' | 'welcome_flow' | 'human_only';

export interface MetaCommentReplyFlowConfig {
  mode: MetaCommentFlowMode;
  triggerType: MetaCommentTriggerType;
  keywords: string[];
  publicReplyTemplate: string;
  dmTemplate: string;
  dmLink: string;
}

export interface MetaDmReplyFlowConfig {
  mode: MetaDmFlowMode;
  welcomeMessage: string;
  quickButtons: string[];
}

export interface MetaReplyFlowsConfig {
  comment: MetaCommentReplyFlowConfig;
  dm: MetaDmReplyFlowConfig;
}

export const DEFAULT_META_REPLY_FLOWS: MetaReplyFlowsConfig = {
  comment: {
    mode: 'ai_and_dm',
    triggerType: 'keywords',
    keywords: ['price', 'cost', 'quote', 'book', 'link', 'info', 'details', 'dm'],
    publicReplyTemplate: 'Thanks {{name}}! We just sent you a private message with details.',
    dmTemplate: 'Hi {{name}}! Thanks for commenting on {{business}}. Here are our details & booking link: {{link}}',
    dmLink: '',
  },
  dm: {
    mode: 'ai_24x7',
    welcomeMessage: 'Hi {{name}}! Thanks for messaging {{business}}. How can we help you today?',
    quickButtons: ['Pricing & Services', 'Book Appointment', 'Location'],
  },
};

const VALID_COMMENT_MODES = new Set<MetaCommentFlowMode>([
  'ai_only',
  'comment_to_dm',
  'ai_and_dm',
  'manual',
]);
const VALID_DM_MODES = new Set<MetaDmFlowMode>(['ai_24x7', 'welcome_flow', 'human_only']);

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

function normalizeKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return DEFAULT_META_REPLY_FLOWS.comment.keywords;
  const cleaned = raw
    .map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''))
    .filter(Boolean)
    .slice(0, 25);
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : DEFAULT_META_REPLY_FLOWS.comment.keywords;
}

export function normalizeMetaReplyFlows(raw?: Partial<MetaReplyFlowsConfig> | null, settings?: Record<string, any>): MetaReplyFlowsConfig {
  const c = (raw?.comment || {}) as Partial<MetaCommentReplyFlowConfig>;
  const d = (raw?.dm || {}) as Partial<MetaDmReplyFlowConfig>;

  // Backwards compatibility with legacy flags
  const legacyKeywords = settings?.omnichannelAutoReply?.instagram?.commentKeywords;
  const legacyEnabled = settings?.metaCommentAutoReply;

  let mode: MetaCommentFlowMode =
    c.mode && VALID_COMMENT_MODES.has(c.mode) ? c.mode : DEFAULT_META_REPLY_FLOWS.comment.mode;
  if (!c.mode && legacyEnabled === false) {
    mode = 'manual';
  }

  return {
    comment: {
      mode,
      triggerType: c.triggerType === 'all' ? 'all' : 'keywords',
      keywords: normalizeKeywords(c.keywords ?? legacyKeywords),
      publicReplyTemplate:
        typeof c.publicReplyTemplate === 'string' && c.publicReplyTemplate.trim()
          ? c.publicReplyTemplate.trim().slice(0, 500)
          : DEFAULT_META_REPLY_FLOWS.comment.publicReplyTemplate,
      dmTemplate:
        typeof c.dmTemplate === 'string' && c.dmTemplate.trim()
          ? c.dmTemplate.trim().slice(0, 1000)
          : DEFAULT_META_REPLY_FLOWS.comment.dmTemplate,
      dmLink: typeof c.dmLink === 'string' ? c.dmLink.trim().slice(0, 500) : '',
    },
    dm: {
      mode: d.mode && VALID_DM_MODES.has(d.mode) ? d.mode : DEFAULT_META_REPLY_FLOWS.dm.mode,
      welcomeMessage:
        typeof d.welcomeMessage === 'string' && d.welcomeMessage.trim()
          ? d.welcomeMessage.trim().slice(0, 600)
          : DEFAULT_META_REPLY_FLOWS.dm.welcomeMessage,
      quickButtons: Array.isArray(d.quickButtons)
        ? d.quickButtons
            .map((b) => (typeof b === 'string' ? b.trim().slice(0, 20) : ''))
            .filter(Boolean)
            .slice(0, 3)
        : DEFAULT_META_REPLY_FLOWS.dm.quickButtons,
    },
  };
}

export async function getMetaReplyFlowConfig(tenantId: string): Promise<MetaReplyFlowsConfig> {
  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    })
    .catch(() => null);
  const settings = parseSettings(tenant?.settingsJson);
  return normalizeMetaReplyFlows(settings.metaReplyFlows, settings);
}

export async function saveMetaReplyFlowConfig(
  tenantId: string,
  patch: {
    comment?: Partial<MetaCommentReplyFlowConfig>;
    dm?: Partial<MetaDmReplyFlowConfig>;
  },
): Promise<MetaReplyFlowsConfig> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const current = normalizeMetaReplyFlows(settings.metaReplyFlows, settings);
  const next = normalizeMetaReplyFlows(
    {
      comment: { ...current.comment, ...(patch.comment || {}) },
      dm: { ...current.dm, ...(patch.dm || {}) },
    },
    settings,
  );

  settings.metaReplyFlows = next;
  settings.metaCommentAutoReply = next.comment.mode !== 'manual';
  settings.omnichannelAutoReply = {
    ...(settings.omnichannelAutoReply || {}),
    instagram: {
      ...(settings.omnichannelAutoReply?.instagram || {}),
      enabled: next.dm.mode !== 'human_only',
      commentToDmEnabled: next.comment.mode === 'comment_to_dm' || next.comment.mode === 'ai_and_dm',
      commentKeywords: next.comment.keywords,
    },
  };

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return next;
}

export function matchCommentTrigger(
  commentText: string,
  config: MetaCommentReplyFlowConfig,
): boolean {
  if (config.mode === 'manual') return false;
  if (config.triggerType === 'all') return true;
  const lower = (commentText || '').toLowerCase();
  if (!lower) return false;
  return config.keywords.some((k) => lower.includes(k.toLowerCase())) || lower.includes('?');
}

export function renderReplyFlowTemplate(
  template: string,
  vars: { name?: string; business?: string; link?: string },
): string {
  return (template || '')
    .replace(/\{\{\s*name\s*\}\}/gi, vars.name || 'there')
    .replace(/\{\{\s*business\s*\}\}/gi, vars.business || 'our business')
    .replace(/\{\{\s*link\s*\}\}/gi, vars.link || 'https://bgos.site');
}
