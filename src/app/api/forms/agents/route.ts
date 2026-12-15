import type { FormAgent } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { uploadFile, STORAGE_BUCKETS } from '@/lib/supabase-storage';
import { DEFAULT_FORM_AGENT, FormAgentData } from '@/features/forms/types/agent-types';

export const dynamic = 'force-dynamic';

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  try {
    return new Date(val as any).toISOString();
  } catch {
    return new Date().toISOString();
  }
}

function parseConfigJson(raw: unknown): Partial<FormAgentData> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Partial<FormAgentData>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * GET /api/forms/agents
 * List all agents for the authenticated tenant, or fetch a single agent by id/slug.
 *
 * Query params:
 *   id   — fetch a single agent by id
 *   slug — fetch a single agent by slug
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const agentId = searchParams.get('id');
    const agentSlug = searchParams.get('slug');
    const user = await getAuthUser(request);

    // Fetch a single agent
    if (agentId || agentSlug) {
      if (agentId && !user?.tenantId && !user?.isSuperAdmin) {
        return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
      }

      const identifier = agentId || agentSlug!;
      const whereClause: any = agentId
        ? {
            id: agentId,
            ...(!user?.isSuperAdmin && user?.tenantId ? { tenantId: user.tenantId } : {}),
          }
        : {
            OR: [{ id: identifier }, { slug: identifier }],
          };

      const agent = await db.formAgent.findFirst({ where: whereClause });

      if (agent) {
        const isOwner = Boolean(
          user?.isSuperAdmin || (user?.tenantId && agent.tenantId && agent.tenantId === user.tenantId),
        );
        const config = parseConfigJson(agent.configJson);
        const effectiveAvatar = agent.avatarUrl || config.avatarUrl || (config.style as any)?.avatarUrl || DEFAULT_FORM_AGENT.avatarUrl;
        const effectiveBrandColor = config.brandColor || (config.style as any)?.letterColor || (config.style as any)?.primaryColor || agent.brandColor || DEFAULT_FORM_AGENT.brandColor;

        // Public slug lookups receive strictly non-sensitive widget presentation fields.
        if (!isOwner) {
          if (agentId) {
            return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
          }
          return NextResponse.json({
            agent: {
              id: agent.id,
              slug: agent.slug,
              name: agent.name || config.name || DEFAULT_FORM_AGENT.name,
              roleTitle: agent.roleTitle || config.roleTitle || DEFAULT_FORM_AGENT.roleTitle,
              avatarUrl: effectiveAvatar,
              statusText: agent.statusText || config.statusText || 'Online',
              brandColor: effectiveBrandColor,
              voiceTone: (agent.voiceTone || config.voiceTone || 'friendly') as FormAgentData['voiceTone'],
              welcomeGreeting: agent.welcomeGreeting || config.welcomeGreeting || DEFAULT_FORM_AGENT.welcomeGreeting,
              greetingSubtitle: agent.greetingSubtitle || config.greetingSubtitle || undefined,
              style: {
                ...DEFAULT_FORM_AGENT.style,
                ...(config.style || {}),
              } as FormAgentData['style'],
              updatedAt: toIsoString(agent.updatedAt),
            },
          });
        }

        // Merge DB row with the configJson for authenticated tenant owner
        const merged: FormAgentData = {
          ...DEFAULT_FORM_AGENT,
          ...config,
          id: agent.id,
          tenantId: agent.tenantId || undefined,
          slug: agent.slug,
          name: agent.name || config.name || DEFAULT_FORM_AGENT.name,
          roleTitle: agent.roleTitle || config.roleTitle || DEFAULT_FORM_AGENT.roleTitle,
          avatarUrl: effectiveAvatar,
          statusText: agent.statusText || config.statusText || 'Online',
          brandColor: effectiveBrandColor,
          voiceTone: (agent.voiceTone || config.voiceTone || 'friendly') as FormAgentData['voiceTone'],
          welcomeGreeting: agent.welcomeGreeting || config.welcomeGreeting || DEFAULT_FORM_AGENT.welcomeGreeting,
          greetingSubtitle: agent.greetingSubtitle || config.greetingSubtitle || undefined,
          style: {
            ...DEFAULT_FORM_AGENT.style,
            ...(config.style || {}),
          } as FormAgentData['style'],
          updatedAt: toIsoString(agent.updatedAt),
        };
        return NextResponse.json({ agent: merged });
      }

      return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
    }

    // List all agents strictly for the authenticated tenant
    if (!user?.tenantId) {
      return NextResponse.json({ agents: [] });
    }

    const agents = await db.formAgent.findMany({
      where: {
        tenantId: user.tenantId,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (agents.length > 0) {
      const merged = agents.map((agent) => {
        const config = parseConfigJson(agent.configJson);
        const effectiveAvatar = agent.avatarUrl || config.avatarUrl || (config.style as any)?.avatarUrl || DEFAULT_FORM_AGENT.avatarUrl;
        const effectiveBrandColor = config.brandColor || (config.style as any)?.letterColor || (config.style as any)?.primaryColor || agent.brandColor || DEFAULT_FORM_AGENT.brandColor;
        return {
          ...DEFAULT_FORM_AGENT,
          ...config,
          id: agent.id,
          tenantId: agent.tenantId || undefined,
          slug: agent.slug,
          name: agent.name || config.name || DEFAULT_FORM_AGENT.name,
          roleTitle: agent.roleTitle || config.roleTitle || DEFAULT_FORM_AGENT.roleTitle,
          avatarUrl: effectiveAvatar,
          statusText: agent.statusText || config.statusText || 'Online',
          brandColor: effectiveBrandColor,
          voiceTone: (agent.voiceTone || config.voiceTone || 'friendly') as FormAgentData['voiceTone'],
          welcomeGreeting: agent.welcomeGreeting || config.welcomeGreeting || DEFAULT_FORM_AGENT.welcomeGreeting,
          greetingSubtitle: agent.greetingSubtitle || config.greetingSubtitle || undefined,
          style: {
            ...DEFAULT_FORM_AGENT.style,
            ...(config.style || {}),
          } as FormAgentData['style'],
          updatedAt: toIsoString(agent.updatedAt),
        } as FormAgentData;
      });
      return NextResponse.json({ agents: merged });
    }

    return NextResponse.json({ agents: [] });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to fetch form agents', details: error instanceof Error ? error.message : 'Unknown' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/forms/agents
 * Create or update an agent. If `id` is provided, updates; otherwise creates.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as FormAgentData;
    const user = await getAuthUser(request);
    if (!user?.tenantId) return NextResponse.json({error: 'Authentication required'}, {status: 401});
    if (user.role === 'customer') return NextResponse.json({error: 'Not permitted'}, {status: 403});

    if (!body.name) {
      return NextResponse.json({ error: 'Agent name is required' }, { status: 400 });
    }

    const slug = body.slug || `agent-${Date.now()}`;
    const candidateTenantId = user.tenantId;
    let validTenantId: string | null = null;
    if (candidateTenantId) {
      const existingTenant = await db.tenant.findUnique({
        where: { id: candidateTenantId },
        select: { id: true },
      }).catch(() => null);
      if (existingTenant) {
        validTenantId = existingTenant.id;
      }
    }

    // Extract top-level fields for columns; store the rest as JSON
    const {
      id: _id,
      tenantId: _tenantId,
      slug: _slug,
      name,
      roleTitle,
      avatarUrl,
      statusText,
      brandColor,
      voiceTone,
      welcomeGreeting,
      greetingSubtitle,
      updatedAt: _updatedAt,
      ...restConfig
    } = body;

    let effectiveAvatar = (body.avatarUrl || avatarUrl || (body.style as any)?.avatarUrl || '').trim();
    if (effectiveAvatar.startsWith('data:image/') && validTenantId) {
      const m = effectiveAvatar.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        const mimeType = m[1];
        const ext = (mimeType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
        const buffer = Buffer.from(m[2], 'base64');
        const uploaded = await uploadFile({
          bucket: STORAGE_BUCKETS.companyAssets,
          file: buffer,
          companyId: validTenantId,
          folder: 'agent-avatars',
          fileName: `avatar-${Date.now()}.${ext}`,
          contentType: mimeType,
          requirePublicUrl: false,
        }).catch(() => null);
        if (uploaded?.url) {
          effectiveAvatar = uploaded.url;
        }
      }
    }
    const effectiveBrandColor = body.brandColor || (body.style as any)?.letterColor || (body.style as any)?.primaryColor || brandColor || '#059669';
    const mergedStyle = {
      ...(DEFAULT_FORM_AGENT.style || {}),
      ...(body.style || {}),
      ...(effectiveAvatar ? { avatarUrl: effectiveAvatar } : {}),
    };

    // Check if an agent already exists by ID or by slug
    let existing: FormAgent | null = null;
    if (body.id) {
      existing = await db.formAgent.findFirst({
        where: {
          OR: [{ id: body.id }, ...(body.slug ? [{ slug: body.slug }] : [])],
        },
      });
    } else if (body.slug) {
      existing = await db.formAgent.findFirst({
        where: {
          slug: body.slug,
        },
      });
    }

    if (existing && existing.tenantId !== user.tenantId) return NextResponse.json({error: 'Assistant not found'}, {status: 404});
    if (existing && body.updatedAt && toIsoString(existing.updatedAt) !== body.updatedAt) return NextResponse.json({error: 'This assistant has changed. Reload before saving.'}, {status: 409});
    if (existing) {
      let existingConfig: Record<string, any> = {};
      try {
        existingConfig = existing.configJson ? JSON.parse(existing.configJson) : {};
      } catch {
        existingConfig = {};
      }
      const nextKnowledge = {
        ...(existingConfig.knowledge || {}),
        ...(body.knowledge || {}),
      };
      const hasExplicitAvatarChange =
        Boolean((body as any).customAvatar) ||
        Boolean(existingConfig.customAvatar) ||
        (Boolean(effectiveAvatar) && effectiveAvatar !== (existing.avatarUrl || ''));
      const finalAvatar = effectiveAvatar || existing.avatarUrl || '';
      const syncedStyle = {
        ...mergedStyle,
        ...(finalAvatar ? { avatarUrl: finalAvatar } : {}),
      };
      const mergedConfig = {
        ...existingConfig,
        ...body,
        id: existing.id,
        slug: body.slug || existing.slug,
        avatarUrl: finalAvatar,
        brandColor: effectiveBrandColor,
        style: syncedStyle,
        knowledge: nextKnowledge,
        customBotName: existingConfig.customBotName || name !== existing.name,
        customAvatar: hasExplicitAvatarChange,
        customGreeting: existingConfig.customGreeting || (welcomeGreeting && welcomeGreeting !== existing.welcomeGreeting),
      };

      const updated = await db.formAgent.update({
        where: { id: existing.id, tenantId: user.tenantId, updatedAt: existing.updatedAt },
        data: {
          tenantId: validTenantId || existing.tenantId,
          slug: body.slug || existing.slug,
          name,
          roleTitle: roleTitle || 'AI Assistant',
          avatarUrl: finalAvatar,
          statusText: statusText || 'Online',
          brandColor: effectiveBrandColor,
          voiceTone: voiceTone || 'friendly',
          welcomeGreeting: welcomeGreeting || 'Hello! How can I help you today?',
          greetingSubtitle: greetingSubtitle || null,
          configJson: JSON.stringify(mergedConfig),
        },
      });

      if (validTenantId || existing.tenantId) {
        const { ensureAndSyncBusinessChatbot } = await import('@/lib/bgos-business-chatbot');
        await ensureAndSyncBusinessChatbot(validTenantId || existing.tenantId!, {
          triggerSource: 'agent_save',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        agent: {
          ...mergedConfig,
          id: updated.id,
          slug: updated.slug,
          avatarUrl: updated.avatarUrl,
          brandColor: updated.brandColor,
          style: syncedStyle,
          updatedAt: toIsoString(updated.updatedAt),
        },
      });
    }

    // Creating new agent: ensure slug is unique
    let resolvedSlug = slug;
    const slugCollision = await db.formAgent.findUnique({ where: { slug: resolvedSlug } });
    if (slugCollision) {
      resolvedSlug = `${resolvedSlug}-${Math.random().toString(36).substring(2, 6)}`;
    }

    const created = await db.formAgent.create({
      data: {
        tenantId: validTenantId,
        slug: resolvedSlug,
        name,
        roleTitle: roleTitle || 'AI Assistant',
        avatarUrl: effectiveAvatar,
        statusText: statusText || 'Online',
        brandColor: effectiveBrandColor,
        voiceTone: voiceTone || 'friendly',
        welcomeGreeting: welcomeGreeting || 'Hello! How can I help you today?',
        greetingSubtitle: greetingSubtitle || null,
        configJson: JSON.stringify({
          ...body,
          slug: resolvedSlug,
          avatarUrl: effectiveAvatar,
          customAvatar: Boolean(effectiveAvatar),
          brandColor: effectiveBrandColor,
          style: mergedStyle,
        }),
      },
    });

    return NextResponse.json({
      success: true,
      agent: {
        ...body,
        id: created.id,
        slug: created.slug,
        avatarUrl: effectiveAvatar,
        brandColor: effectiveBrandColor,
        style: mergedStyle,
        updatedAt: toIsoString(created.updatedAt),
      },
    });
  } catch (error) {
    if ((error as {code?: string})?.code === 'P2025') return NextResponse.json({error: 'This assistant changed while saving. Reload and try again.'}, {status: 409});
    console.error('[forms/agents POST] Error saving agent:', error);
    return NextResponse.json(
      { error: 'Failed to save form agent to database', details: error instanceof Error ? error.message : 'Unknown' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/forms/agents
 * Deletes an agent belonging to the authenticated tenant.
 */
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const user = await getAuthUser();

    const cleanupOrphans = searchParams.get('cleanupOrphans') === 'true';
    if (cleanupOrphans && user?.isSuperAdmin) {
      const res = await db.formAgent.deleteMany({ where: { tenantId: null } });
      return NextResponse.json({ success: true, deletedOrphans: res.count });
    }

    if (!id) {
      return NextResponse.json({ error: 'Agent ID is required' }, { status: 400 });
    }

    const whereClause: any = { id };
    if (user?.tenantId && !user.isSuperAdmin) {
      whereClause.tenantId = user.tenantId;
    }

    const result = await db.formAgent.deleteMany({ where: whereClause });
    if (result.count === 0) {
      return NextResponse.json({ error: 'Agent not found or not authorized' }, { status: 404 });
    }

    return NextResponse.json({ success: true, count: result.count });
  } catch (error) {
    console.error('[forms/agents DELETE] Error:', error);
    return NextResponse.json(
      { error: 'Failed to delete agent', details: error instanceof Error ? error.message : 'Unknown' },
      { status: 500 },
    );
  }
}
