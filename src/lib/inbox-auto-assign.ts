import { db } from '@/lib/db';

export interface ChatAutoAssignConfig {
  enabled: boolean;
  strategy: 'round_robin' | 'least_loaded' | 'specific';
  defaultAgentId?: string | null;
  eligibleAgentIds?: string[];
  keywordRules?: Array<{ keyword: string; agentId: string }>;
}

function parseJsonObj(raw?: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function extractChatAutoAssignConfig(settingsJson?: string | null): ChatAutoAssignConfig {
  const settings = parseJsonObj(settingsJson);
  const explicit = settings.inboxAutoAssign || {};
  const legacyAutomation = settings.automation || {};
  const legacyCrmRules = settings.crmSettings?.assignmentRules || {};

  const enabled = Boolean(
    explicit.enabled ??
      legacyAutomation.autoAssignLeads ??
      legacyCrmRules.autoAssignNewLeads ??
      false,
  );
  const strategy =
    explicit.strategy === 'specific' || explicit.strategy === 'least_loaded' || explicit.strategy === 'round_robin'
      ? explicit.strategy
      : legacyCrmRules.roundRobinAssignment
        ? 'round_robin'
        : 'round_robin';

  return {
    enabled,
    strategy,
    defaultAgentId: explicit.defaultAgentId || legacyCrmRules.defaultSalespersonId || null,
    eligibleAgentIds: Array.isArray(explicit.eligibleAgentIds) ? explicit.eligibleAgentIds : undefined,
    keywordRules: Array.isArray(explicit.keywordRules) ? explicit.keywordRules : undefined,
  };
}

/**
 * Automatically assigns an unassigned inbound omnichannel conversation to a
 * team agent according to tenant auto-assignment rules (round-robin,
 * least-loaded, keyword-matched, or default agent).
 */
export async function resolveAndApplyChatAutoAssignment(params: {
  tenantId: string;
  workspaceId?: string | null;
  conversationId: string;
  channel?: string;
  messageText?: string;
}): Promise<{ assigned: boolean; agentId?: string; agentName?: string; reason?: string }> {
  const { tenantId, workspaceId, conversationId, messageText } = params;
  if (!tenantId || !conversationId) {
    return { assigned: false, reason: 'missing_context' };
  }

  try {
    const existingActive = await db.conversationAssignment.findFirst({
      where: { conversationId, status: 'active' },
      select: { id: true, agentId: true, agentName: true },
    });
    if (existingActive) {
      return {
        assigned: false,
        agentId: existingActive.agentId || undefined,
        agentName: existingActive.agentName || undefined,
        reason: 'already_assigned',
      };
    }

    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    });
    const config = extractChatAutoAssignConfig(tenant?.settingsJson);
    if (!config.enabled) {
      return { assigned: false, reason: 'disabled' };
    }

    const agents = await db.user.findMany({
      where: {
        tenantId,
        isActive: true,
        role: { not: 'customer' },
        ...(workspaceId ? { OR: [{ workspaceId }, { workspaceId: null }] } : {}),
      },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { createdAt: 'asc' },
    });

    const pool =
      config.eligibleAgentIds && config.eligibleAgentIds.length > 0
        ? agents.filter((a) => config.eligibleAgentIds!.includes(a.id))
        : agents;

    if (pool.length === 0) {
      return { assigned: false, reason: 'no_agents' };
    }

    let selected = pool[0];

    // 1. Keyword routing override
    if (messageText && config.keywordRules && config.keywordRules.length > 0) {
      const lower = messageText.toLowerCase();
      for (const rule of config.keywordRules) {
        if (rule.keyword && lower.includes(rule.keyword.toLowerCase())) {
          const matched = pool.find((a) => a.id === rule.agentId);
          if (matched) {
            selected = matched;
            break;
          }
        }
      }
    } else if (config.strategy === 'specific' && config.defaultAgentId) {
      selected = pool.find((a) => a.id === config.defaultAgentId) || pool[0];
    } else {
      // round_robin or least_loaded across existing ConversationAssignment rows
      const activeAssignments = await db.conversationAssignment.findMany({
        where: {
          agentId: { in: pool.map((a) => a.id) },
          ...(config.strategy === 'least_loaded' ? { status: 'active' } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { agentId: true, createdAt: true },
      }).catch(() => []);

      if (config.strategy === 'least_loaded') {
        const counts = new Map<string, number>(pool.map((a) => [a.id, 0]));
        for (const row of activeAssignments) {
          if (row.agentId && counts.has(row.agentId)) {
            counts.set(row.agentId, (counts.get(row.agentId) || 0) + 1);
          }
        }
        selected = [...pool].sort((a, b) => (counts.get(a.id) || 0) - (counts.get(b.id) || 0))[0];
      } else {
        // round_robin: pick the agent whose most recent assignment is oldest (or never assigned)
        const latestByAgent = new Map<string, number>();
        for (const row of activeAssignments) {
          if (row.agentId && !latestByAgent.has(row.agentId)) {
            latestByAgent.set(row.agentId, new Date(row.createdAt).getTime());
          }
        }
        selected = [...pool].sort(
          (a, b) => (latestByAgent.get(a.id) || 0) - (latestByAgent.get(b.id) || 0),
        )[0];
      }
    }

    const agentName = selected.name || selected.email;
    await db.conversationAssignment.create({
      data: {
        conversationId,
        agentId: selected.id,
        agentName,
        status: 'active',
        transferReason: `Auto-assigned (${config.strategy})`,
      },
    });

    return { assigned: true, agentId: selected.id, agentName };
  } catch (error) {
    console.warn('[inbox-auto-assign] Non-fatal assignment error:', error);
    return { assigned: false, reason: 'error' };
  }
}
