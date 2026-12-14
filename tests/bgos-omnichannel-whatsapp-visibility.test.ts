import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  convFindMany: vi.fn(),
  assignFindMany: vi.fn(),
  msgFindMany: vi.fn(),
  msgGroupBy: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getAuthUser: mocks.auth }));
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findMany: mocks.convFindMany },
    conversationAssignment: { findMany: mocks.assignFindMany },
    inboxMessage: { findMany: mocks.msgFindMany, groupBy: mocks.msgGroupBy },
  },
}));

import { GET } from '@/app/api/omnichannel/conversations/route';

describe('omnichannel conversations WhatsApp visibility & workspace scoping', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({
      id: 'owner_1',
      role: 'owner',
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      isSuperAdmin: false,
    });
    mocks.assignFindMany.mockResolvedValue([]);
    mocks.msgFindMany.mockResolvedValue([]);
    mocks.msgGroupBy.mockResolvedValue([]);
    mocks.convFindMany.mockResolvedValue([
      {
        id: 'conv_db_1',
        conversationId: 'conv_wa_1',
        channel: 'whatsapp',
        customerName: 'Ramesh Kumar',
        customerPhone: '919876543210',
        lastMessageBody: 'Want to book haircut tomorrow',
        lastMessageAt: new Date('2026-12-14T10:00:00Z'),
        createdAt: new Date('2026-12-14T10:00:00Z'),
        status: 'active',
        aiPaused: false,
        leadId: null,
        lead: null,
      },
    ]);
  });

  it('includes tenant-scoped null-workspace WhatsApp conversations when user has an active workspaceId', async () => {
    const req = new NextRequest('http://localhost/api/omnichannel/conversations');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const rows = await res.json();
    expect(rows).toHaveLength(1);
    expect(rows[0].channel).toBe('whatsapp');

    const callArg = mocks.convFindMany.mock.calls[0]?.[0];
    expect(callArg?.where?.AND).toEqual([
      { tenantId: 'tenant_1' },
      { OR: [{ workspaceId: 'ws_1' }, { workspaceId: null }] },
    ]);
  });

  it('preserves workspace OR filter alongside search OR filter using AND', async () => {
    const req = new NextRequest('http://localhost/api/omnichannel/conversations?search=Ramesh&channel=whatsapp');
    const res = await GET(req);
    expect(res.status).toBe(200);

    const callArg = mocks.convFindMany.mock.calls[0]?.[0];
    expect(callArg?.where?.AND).toEqual([
      { tenantId: 'tenant_1' },
      { OR: [{ workspaceId: 'ws_1' }, { workspaceId: null }] },
      { channel: 'whatsapp' },
      {
        OR: [
          { customerName: { contains: 'Ramesh' } },
          { customerPhone: { contains: 'Ramesh' } },
          { lastMessageBody: { contains: 'Ramesh' } },
        ],
      },
    ]);
  });
});
