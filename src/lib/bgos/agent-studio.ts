import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';

export type BgosAgentTone = 'friendly' | 'professional' | 'casual' | 'concise';
export type BgosAgentResponseLength = 'minimal' | 'short' | 'long' | 'chatty';
export type BgosKnowledgeSourceType = 'text' | 'file' | 'link' | 'qa';

export interface BgosAgentPersona {
  name: string;
  role: string;
  language: string;
  tone: BgosAgentTone;
  responseLength: BgosAgentResponseLength;
  guidelines: string[];
}

export interface BgosKnowledgeItem {
  id: string;
  sourceType: BgosKnowledgeSourceType;
  title: string;
  content: string;
  question?: string | null;
  url?: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BgosAgentStudioConfig {
  persona: BgosAgentPersona;
  knowledge: BgosKnowledgeItem[];
  testMode: boolean;
}

export const DEFAULT_AGENT_PERSONA: BgosAgentPersona = {
  name: 'BGOS Assistant',
  role: 'Customer Support & Booking Agent',
  language: 'English',
  tone: 'friendly',
  responseLength: 'short',
  guidelines: [
    'Answer customer questions clearly and guide them to book or inquire.',
    'Keep replies polite, focused, and easy to read on WhatsApp and web chat.',
    'Ask concise clarifying questions when needed and share practical next steps.',
  ],
};

const VALID_TONES = new Set<BgosAgentTone>(['friendly', 'professional', 'casual', 'concise']);
const VALID_LENGTHS = new Set<BgosAgentResponseLength>(['minimal', 'short', 'long', 'chatty']);
const VALID_SOURCE_TYPES = new Set<BgosKnowledgeSourceType>(['text', 'file', 'link', 'qa']);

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

export function normalizePersona(raw?: Partial<BgosAgentPersona> | null): BgosAgentPersona {
  const guidelines = Array.isArray(raw?.guidelines)
    ? raw.guidelines
        .map((g) => (typeof g === 'string' ? g.trim().slice(0, 300) : ''))
        .filter(Boolean)
        .slice(0, 12)
    : DEFAULT_AGENT_PERSONA.guidelines;

  return {
    name:
      typeof raw?.name === 'string' && raw.name.trim()
        ? raw.name.trim().slice(0, 60)
        : DEFAULT_AGENT_PERSONA.name,
    role:
      typeof raw?.role === 'string' && raw.role.trim()
        ? raw.role.trim().slice(0, 100)
        : DEFAULT_AGENT_PERSONA.role,
    language:
      typeof raw?.language === 'string' && raw.language.trim()
        ? raw.language.trim().slice(0, 40)
        : DEFAULT_AGENT_PERSONA.language,
    tone: raw?.tone && VALID_TONES.has(raw.tone) ? raw.tone : DEFAULT_AGENT_PERSONA.tone,
    responseLength:
      raw?.responseLength && VALID_LENGTHS.has(raw.responseLength)
        ? raw.responseLength
        : DEFAULT_AGENT_PERSONA.responseLength,
    guidelines: guidelines.length > 0 ? guidelines : DEFAULT_AGENT_PERSONA.guidelines,
  };
}

export async function getBgosAgentStudioConfig(tenantId: string): Promise<BgosAgentStudioConfig> {
  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    })
    .catch(() => null);

  const settings = parseSettings(tenant?.settingsJson);
  const studio = settings.agentStudio || {};
  const knowledge = Array.isArray(studio.knowledge)
    ? (studio.knowledge as BgosKnowledgeItem[])
    : [];

  return {
    persona: normalizePersona(studio.persona),
    knowledge,
    testMode: Boolean(studio.testMode),
  };
}

export async function saveBgosAgentStudioPatch(
  tenantId: string,
  patch: {
    persona?: Partial<BgosAgentPersona>;
    testMode?: boolean;
  },
): Promise<BgosAgentStudioConfig> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const studio = settings.agentStudio || {};
  const currentPersona = normalizePersona(studio.persona);

  const nextStudio = {
    ...studio,
    persona: patch.persona ? normalizePersona({ ...currentPersona, ...patch.persona }) : currentPersona,
    testMode: typeof patch.testMode === 'boolean' ? patch.testMode : Boolean(studio.testMode),
    knowledge: Array.isArray(studio.knowledge) ? studio.knowledge : [],
  };

  settings.agentStudio = nextStudio;
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return {
    persona: nextStudio.persona,
    knowledge: nextStudio.knowledge,
    testMode: nextStudio.testMode,
  };
}

export async function addBgosKnowledgeItem(
  tenantId: string,
  input: {
    sourceType: BgosKnowledgeSourceType;
    title: string;
    content?: string;
    question?: string;
    url?: string;
  },
): Promise<BgosKnowledgeItem> {
  if (!VALID_SOURCE_TYPES.has(input.sourceType)) {
    throw new Error('Invalid knowledge sourceType. Use text, file, link, or qa.');
  }

  const title = (input.title || '').trim().slice(0, 120);
  const content = (input.content || '').trim().slice(0, 4000);
  const question = input.question ? input.question.trim().slice(0, 400) : null;
  const url = input.url ? input.url.trim().slice(0, 500) : null;

  if (input.sourceType === 'qa' && (!question || !content)) {
    throw new Error('Both question and answer are required for Q&A knowledge.');
  }
  if ((input.sourceType === 'file' || input.sourceType === 'link') && !url) {
    throw new Error('A valid URL is required for file or link knowledge.');
  }
  if (input.sourceType === 'text' && !content) {
    throw new Error('Content is required for text knowledge.');
  }

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const studio = settings.agentStudio || {};
  const existing: BgosKnowledgeItem[] = Array.isArray(studio.knowledge) ? studio.knowledge : [];
  if (existing.length >= 100) {
    throw new Error('Maximum 100 knowledge items per workspace.');
  }

  const nowIso = new Date().toISOString();
  const item: BgosKnowledgeItem = {
    id: `kb_${randomBytes(4).toString('hex')}`,
    sourceType: input.sourceType,
    title: title || (question ? question.slice(0, 60) : url || 'Knowledge Note'),
    content,
    question,
    url,
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  settings.agentStudio = {
    ...studio,
    persona: normalizePersona(studio.persona),
    knowledge: [item, ...existing],
  };

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return item;
}

export async function toggleBgosKnowledgeItem(
  tenantId: string,
  id: string,
  enabled: boolean,
): Promise<BgosKnowledgeItem> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const studio = settings.agentStudio || {};
  const existing: BgosKnowledgeItem[] = Array.isArray(studio.knowledge) ? studio.knowledge : [];
  const idx = existing.findIndex((it) => it.id === id);
  if (idx === -1) throw new Error('Knowledge item not found');

  const updated: BgosKnowledgeItem = {
    ...existing[idx],
    enabled: Boolean(enabled),
    updatedAt: new Date().toISOString(),
  };
  existing[idx] = updated;
  settings.agentStudio = { ...studio, knowledge: existing };

  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return updated;
}

export async function deleteBgosKnowledgeItem(tenantId: string, id: string): Promise<boolean> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  const studio = settings.agentStudio || {};
  const existing: BgosKnowledgeItem[] = Array.isArray(studio.knowledge) ? studio.knowledge : [];
  const next = existing.filter((it) => it.id !== id);
  if (next.length === existing.length) return false;

  settings.agentStudio = { ...studio, knowledge: next };
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return true;
}

export async function buildBgosAgentSystemPromptAddendum(tenantId: string): Promise<string> {
  const cfg = await getBgosAgentStudioConfig(tenantId);
  const { persona, knowledge } = cfg;
  const lines = [
    `Agent Persona: ${persona.name} (${persona.role})`,
    `Language: ${persona.language} | Tone: ${persona.tone} | Response Length: ${persona.responseLength}`,
    `Guidelines:\n${persona.guidelines.map((g) => `- ${g}`).join('\n')}`,
  ];

  const activeKb = knowledge.filter((k) => k.enabled).slice(0, 15);
  if (activeKb.length > 0) {
    const kbLines = activeKb.map((k) => {
      if (k.sourceType === 'qa') return `Q: ${k.question}\nA: ${k.content}`;
      if (k.sourceType === 'link' || k.sourceType === 'file') {
        return `${k.title} (${k.url}): ${k.content || 'Reference URL'}`;
      }
      return `${k.title}: ${k.content}`;
    });
    lines.push(`Knowledge Base:\n${kbLines.join('\n\n')}`);
  }

  return lines.join('\n\n');
}
