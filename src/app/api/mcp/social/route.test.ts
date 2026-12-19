import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockValidateApiKeyRequest = vi.fn();
const mockRequireBgosEntitled = vi.fn();
const mockListAccounts = vi.fn();
const mockCreatePost = vi.fn();
const mockBulkSchedule = vi.fn();

vi.mock('@/lib/api-key-auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-key-auth')>('@/lib/api-key-auth');
  return {
    ...actual,
    validateApiKeyRequest: (...args: unknown[]) => mockValidateApiKeyRequest(...args),
  };
});

vi.mock('@/lib/bgos-entitlement', () => ({
  requireBgosEntitled: (...args: unknown[]) => mockRequireBgosEntitled(...args),
}));

vi.mock('@/lib/social/social-service', () => ({
  listTenantSocialAccounts: (...args: unknown[]) => mockListAccounts(...args),
  createOrScheduleSocialPost: (...args: unknown[]) => mockCreatePost(...args),
  bulkScheduleSocialPosts: (...args: unknown[]) => mockBulkSchedule(...args),
  listTenantSocialPosts: vi.fn(),
  publishTenantSocialPost: vi.fn(),
  getTenantSocialAnalytics: vi.fn(),
  generateAiSocialPost: vi.fn(),
  listTenantMediaLibrary: vi.fn(),
}));

import { GET, POST } from './route';

describe('Social Media MCP endpoint (/api/mcp/social)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireBgosEntitled.mockResolvedValue({ ok: true, entitlement: { isPaid: true } });
  });

  it('GET returns server metadata and 9 social tools', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.server).toBe('bgos-social-mcp');
    expect(Array.isArray(body.tools)).toBe(true);
    expect(body.tools.map((t: { name: string }) => t.name)).toContain('bulk_schedule_posts');
  });

  it('POST initialize returns MCP protocolVersion and capabilities', async () => {
    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.protocolVersion).toBe('2024-11-05');
    expect(body.result.serverInfo.name).toBe('bgos-social-mcp');
  });

  it('POST tools/list returns all tools without requiring auth', async () => {
    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.tools.length).toBeGreaterThanOrEqual(9);
  });

  it('POST tools/call returns 401 when API key is missing', async () => {
    mockValidateApiKeyRequest.mockResolvedValue(null);
    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_social_accounts', arguments: {} },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('POST tools/call executes list_social_accounts when authorized', async () => {
    mockValidateApiKeyRequest.mockResolvedValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      scopes: ['social:read'],
      apiKeyId: 'key_1',
    });
    mockListAccounts.mockResolvedValue({
      accounts: [{ id: 'acc_1', platform: 'instagram', accountName: 'acme' }],
      platforms: [],
    });

    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      headers: { Authorization: 'Bearer fieseros_test123' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'list_social_accounts', arguments: {} },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(false);
    const parsed = JSON.parse(body.result.content[0].text);
    expect(parsed.accounts[0].platform).toBe('instagram');
  });

  it('POST tools/call enforces required scope (social:write)', async () => {
    mockValidateApiKeyRequest.mockResolvedValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      scopes: ['social:read'],
      apiKeyId: 'key_1',
    });

    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'create_social_post',
          arguments: { content: 'Hello world' },
        },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain('social:write');
  });

  it('POST tools/call returns 402 when workspace has no active subscription', async () => {
    mockValidateApiKeyRequest.mockResolvedValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      scopes: ['social:read'],
      apiKeyId: 'key_1',
    });
    mockRequireBgosEntitled.mockResolvedValue({ ok: true, entitlement: { isPaid: false } });

    const req = new NextRequest('http://localhost/api/mcp/social', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'list_social_accounts', arguments: {} },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.error.code).toBe(-32002);
  });
});
