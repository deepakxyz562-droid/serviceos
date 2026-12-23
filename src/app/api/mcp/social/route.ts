import { NextRequest, NextResponse } from 'next/server';
import {
  extractApiKeyFromRequest,
  hasScope,
  validateApiKeyRequest,
  type ApiKeyUser,
} from '@/lib/api-key-auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import {
  bulkScheduleSocialPosts,
  createOrScheduleSocialPost,
  generateAiSocialPost,
  getTenantSocialAnalytics,
  listTenantMediaLibrary,
  listTenantSocialAccounts,
  listTenantSocialPosts,
  publishTenantSocialPost,
} from '@/lib/social/social-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, Mcp-Session-Id',
};

interface McpToolDef {
  name: string;
  description: string;
  requiredScope: string;
  inputSchema: Record<string, unknown>;
}

const SOCIAL_MCP_TOOLS: McpToolDef[] = [
  {
    name: 'list_social_accounts',
    description:
      'List all connected social media accounts for the workspace and available publishing platforms (Google Business, Facebook, Instagram, Threads, LinkedIn active; TikTok, X, Pinterest coming soon).',
    requiredScope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'list_social_posts',
    description:
      'List social media posts (drafts, scheduled, published, or failed) with optional status or platform filters.',
    requiredScope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['draft', 'scheduled', 'publishing', 'published', 'partial', 'failed'],
          description: 'Filter by post status',
        },
        platform: {
          type: 'string',
          enum: ['googlebusiness', 'facebook', 'instagram', 'threads', 'linkedin'],
          description: 'Filter by target platform',
        },
        limit: { type: 'number', description: 'Max posts to return (default 20, max 100)' },
        page: { type: 'number', description: 'Page number (default 1)' },
      },
    },
  },
  {
    name: 'create_social_post',
    description:
      'Create a social media post as a draft, schedule it for a future ISO timestamp, or publish immediately across one or more connected platforms.',
    requiredScope: 'social:write',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Post caption / text content' },
        platforms: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['googlebusiness', 'facebook', 'instagram', 'threads', 'linkedin'],
          },
          description: 'Target platforms (defaults to all connected active platforms)',
        },
        accountIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional specific socialAccountIds to target',
        },
        mediaUrls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Public image or video URLs (required for Instagram)',
        },
        linkUrl: { type: 'string', description: 'Optional link URL' },
        scheduledAt: {
          type: 'string',
          description: 'ISO 8601 UTC timestamp for scheduling (e.g. 2026-12-20T15:00:00Z)',
        },
        publishNow: {
          type: 'boolean',
          description: 'Set true to publish immediately',
        },
      },
      required: ['content'],
    },
  },
  {
    name: 'schedule_social_post',
    description:
      'Schedule a social media post for a specific date and time across selected platforms.',
    requiredScope: 'social:write',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Post caption / text content' },
        scheduledAt: {
          type: 'string',
          description: 'ISO 8601 UTC timestamp (e.g. 2026-12-20T15:00:00Z)',
        },
        platforms: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['googlebusiness', 'facebook', 'instagram', 'threads', 'linkedin'],
          },
        },
        mediaUrls: { type: 'array', items: { type: 'string' } },
        linkUrl: { type: 'string' },
      },
      required: ['content', 'scheduledAt'],
    },
  },
  {
    name: 'publish_social_post',
    description: 'Immediately publish an existing draft or scheduled social media post by postId.',
    requiredScope: 'social:publish',
    inputSchema: {
      type: 'object',
      properties: {
        postId: { type: 'string', description: 'ID of the SocialPost to publish' },
      },
      required: ['postId'],
    },
  },
  {
    name: 'bulk_schedule_posts',
    description:
      'Schedule up to 50 social media posts in a single batch call. Ideal for planning a weekly or monthly content calendar.',
    requiredScope: 'social:write',
    inputSchema: {
      type: 'object',
      properties: {
        posts: {
          type: 'array',
          description: 'Array of posts to schedule',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              scheduledAt: { type: 'string' },
              platforms: { type: 'array', items: { type: 'string' } },
              mediaUrls: { type: 'array', items: { type: 'string' } },
              linkUrl: { type: 'string' },
            },
            required: ['content'],
          },
        },
      },
      required: ['posts'],
    },
  },
  {
    name: 'generate_ai_post',
    description:
      'Generate an AI social media caption, hashtags, and CTA tailored to the workspace brand profile.',
    requiredScope: 'social:write',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic, offer, or announcement to write about' },
        tone: { type: 'string', description: 'Desired tone (e.g. friendly, authoritative, witty)' },
        theme: {
          type: 'string',
          enum: ['promo', 'tip', 'review', 'announcement', 'greeting'],
        },
        platforms: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'get_social_analytics',
    description:
      'Get aggregated social media analytics (impressions, engagements, clicks, engagement rate, and per-platform breakdown).',
    requiredScope: 'social:analytics',
    inputSchema: {
      type: 'object',
      properties: {
        dateRange: { type: 'string', enum: ['7d', '30d', '90d'], description: 'Lookback window' },
        platform: {
          type: 'string',
          enum: ['googlebusiness', 'facebook', 'instagram', 'threads', 'linkedin'],
        },
      },
    },
  },
  {
    name: 'list_media_library',
    description: 'List uploaded images and design assets in the workspace media library.',
    requiredScope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max assets to return (default 30)' },
      },
    },
  },
];

async function executeSocialTool(
  toolName: string,
  args: Record<string, unknown>,
  user: ApiKeyUser,
): Promise<unknown> {
  if (!user.tenantId) {
    throw new Error('API key user is not associated with a workspace/tenant.');
  }

  const toolDef = SOCIAL_MCP_TOOLS.find((t) => t.name === toolName);
  if (!toolDef) {
    throw new Error(`Unknown MCP tool: ${toolName}`);
  }

  if (!hasScope(user, toolDef.requiredScope)) {
    throw new Error(`Insufficient permissions. Required scope: ${toolDef.requiredScope}`);
  }

  const tenantId = user.tenantId;

  switch (toolName) {
    case 'list_social_accounts':
      return listTenantSocialAccounts(tenantId);

    case 'list_social_posts':
      return listTenantSocialPosts(tenantId, {
        status: typeof args.status === 'string' ? args.status : undefined,
        platform: typeof args.platform === 'string' ? args.platform : undefined,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
        page: typeof args.page === 'number' ? args.page : undefined,
      });

    case 'create_social_post':
      if (args.publishNow && !hasScope(user, 'social:publish')) {
        throw new Error('Insufficient permissions. Required scope: social:publish');
      }
      return createOrScheduleSocialPost(tenantId, user.userId, {
        content: String(args.content || ''),
        platforms: Array.isArray(args.platforms) ? args.platforms.map(String) : undefined,
        accountIds: Array.isArray(args.accountIds) ? args.accountIds.map(String) : undefined,
        mediaUrls: Array.isArray(args.mediaUrls) ? args.mediaUrls.map(String) : undefined,
        linkUrl: typeof args.linkUrl === 'string' ? args.linkUrl : undefined,
        scheduledAt: typeof args.scheduledAt === 'string' ? args.scheduledAt : undefined,
        publishNow: Boolean(args.publishNow),
      });

    case 'schedule_social_post':
      return createOrScheduleSocialPost(tenantId, user.userId, {
        content: String(args.content || ''),
        scheduledAt: String(args.scheduledAt || ''),
        platforms: Array.isArray(args.platforms) ? args.platforms.map(String) : undefined,
        mediaUrls: Array.isArray(args.mediaUrls) ? args.mediaUrls.map(String) : undefined,
        linkUrl: typeof args.linkUrl === 'string' ? args.linkUrl : undefined,
      });

    case 'publish_social_post':
      return publishTenantSocialPost(tenantId, String(args.postId || ''));

    case 'bulk_schedule_posts':
      return bulkScheduleSocialPosts(
        tenantId,
        user.userId,
        Array.isArray(args.posts) ? (args.posts as never[]) : [],
      );

    case 'generate_ai_post':
      return generateAiSocialPost(tenantId, {
        topic: typeof args.topic === 'string' ? args.topic : undefined,
        tone: typeof args.tone === 'string' ? args.tone : undefined,
        theme: typeof args.theme === 'string' ? args.theme : undefined,
        platforms: Array.isArray(args.platforms) ? args.platforms.map(String) : undefined,
      });

    case 'get_social_analytics':
      return getTenantSocialAnalytics(tenantId, {
        dateRange:
          args.dateRange === '7d' || args.dateRange === '30d' || args.dateRange === '90d'
            ? args.dateRange
            : '30d',
        platform: typeof args.platform === 'string' ? args.platform : undefined,
      });

    case 'list_media_library':
      return listTenantMediaLibrary(
        tenantId,
        typeof args.limit === 'number' ? args.limit : 30,
      );

    default:
      throw new Error(`Unhandled tool: ${toolName}`);
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      server: 'bgos-social-mcp',
      version: '1.0.0',
      protocolVersion: '2024-11-05',
      transport: 'streamable-http',
      auth: 'Authorization: Bearer <api_key> or x-api-key: <api_key>',
      tools: SOCIAL_MCP_TOOLS.map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema,
      })),
    },
    { headers: CORS_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON payload' } },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    // Standard JSON-RPC 2.0 MCP handling
    if (body.jsonrpc === '2.0' || typeof body.method === 'string') {
      const id = (body.id as string | number | null | undefined) ?? null;
      const method = String(body.method || '');
      const params = (body.params as Record<string, unknown>) || {};
      const reqId = request.headers.get('x-request-id') || 'none';

      // If a caller provides an API key during initialize/tools/list, validate it
      // immediately so invalid keys fail fast with 401 instead of passing handshake.
      if ((method === 'initialize' || method === 'tools/list') && extractApiKeyFromRequest(request)) {
        const handshakeUser = await validateApiKeyRequest(request);
        if (!handshakeUser) {
          console.warn(`[mcp/social] 401 invalid API key during ${method} reqId=${reqId}`);
          return NextResponse.json(
            {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: 'Unauthorized: invalid or revoked BGOS Social MCP API key.',
              },
            },
            { status: 401, headers: CORS_HEADERS },
          );
        }
      }

      if (method === 'initialize') {
        return NextResponse.json(
          {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'bgos-social-mcp', version: '1.0.0' },
            },
          },
          { headers: CORS_HEADERS },
        );
      }

      if (method === 'notifications/initialized') {
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
      }

      if (method === 'ping') {
        return NextResponse.json({ jsonrpc: '2.0', id, result: {} }, { headers: CORS_HEADERS });
      }

      if (method === 'tools/list') {
        return NextResponse.json(
          {
            jsonrpc: '2.0',
            id,
            result: {
              tools: SOCIAL_MCP_TOOLS.map(({ name, description, inputSchema }) => ({
                name,
                description,
                inputSchema,
              })),
            },
          },
          { headers: CORS_HEADERS },
        );
      }

      if (method === 'tools/call') {
        const user = await validateApiKeyRequest(request);
        if (!user) {
          console.warn(`[mcp/social] 401 missing/invalid API key on tools/call reqId=${reqId}`);
          return NextResponse.json(
            {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: 'Unauthorized: provide Authorization: Bearer <api_key> or x-api-key header.',
              },
            },
            { status: 401, headers: CORS_HEADERS },
          );
        }

        const gate = await requireBgosEntitled({
          id: user.userId,
          tenantId: user.tenantId,
          role: user.role ?? null,
        });
        if (!gate.ok || !gate.entitlement?.isPaid) {
          console.warn(
            `[mcp/social] 402 subscription required userId=${user.userId} tenantId=${user.tenantId || 'none'} plan=${gate.entitlement?.plan || 'unknown'} reqId=${reqId}`,
          );
          return NextResponse.json(
            {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32002,
                message: 'Subscription required: an active paid BGOS subscription is required to use Social Media MCP.',
              },
            },
            { status: 402, headers: CORS_HEADERS },
          );
        }

        const toolName = String(params.name || '');
        const toolArgs = (params.arguments as Record<string, unknown>) || {};

        try {
          const result = await executeSocialTool(toolName, toolArgs, user);
          return NextResponse.json(
            {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
                isError: false,
              },
            },
            { headers: CORS_HEADERS },
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Tool execution failed';
          return NextResponse.json(
            {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
                isError: true,
              },
            },
            { headers: CORS_HEADERS },
          );
        }
      }

      return NextResponse.json(
        { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    // Legacy direct tool invocation format: { tool, arguments }
    const user = await validateApiKeyRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized: provide Authorization: Bearer <api_key> or x-api-key header.' },
        { status: 401, headers: CORS_HEADERS },
      );
    }

    const gate = await requireBgosEntitled({
      id: user.userId,
      tenantId: user.tenantId,
      role: user.role ?? null,
    });
    if (!gate.ok && gate.response) {
      return gate.response;
    }

    const toolName = String(body.tool || '');
    const toolArgs = (body.arguments as Record<string, unknown>) || {};
    const result = await executeSocialTool(toolName, toolArgs, user);
    return NextResponse.json(result, { headers: CORS_HEADERS });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500, headers: CORS_HEADERS });
  }
}
