import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockDb = {
  quote: {
    create: vi.fn(),
    findMany: vi.fn(),
  },
  lead: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  job: {
    findMany: vi.fn(),
  },
  booking: {
    count: vi.fn(),
  },
  tenant: {
    findMany: vi.fn(),
  },
  workspace: {
    findFirst: vi.fn(),
  },
};

const mockSendEmail = vi.fn().mockResolvedValue({ success: true });

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({
  getAuthUser: vi.fn().mockResolvedValue({
    id: 'usr_1',
    tenantId: 'ten_1',
    workspaceId: 'ws_1',
    role: 'owner',
  }),
}));
vi.mock('@/lib/cron-auth', () => ({
  verifyCronAuth: vi.fn().mockReturnValue(null),
}));
vi.mock('@/lib/email-send', () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

describe('AI Copilot API & Weekly AI Outcome Digest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('POST /api/ai/copilot returns a 1-tap draft quote card before confirmation', async () => {
    const { POST } = await import('@/app/api/ai/copilot/route');
    const req = new NextRequest('https://fieseros.com/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command: 'Quote Sarah $450 for water heater swap',
        role: 'owner',
        confirm: false,
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.actionCard.intent).toBe('create_quote');
    expect(body.actionCard.executed).toBe(false);
    expect(body.actionCard.payload).toMatchObject({
      customerName: 'Sarah',
      amount: 450,
      serviceTitle: 'water heater swap',
    });
    expect(mockDb.quote.create).not.toHaveBeenCalled();
  });

  it('POST /api/ai/copilot creates quote when confirm=true', async () => {
    mockDb.quote.create.mockResolvedValueOnce({
      id: 'q_1',
      title: 'water heater swap',
      totalAmount: 450,
      status: 'sent',
    });

    const { POST } = await import('@/app/api/ai/copilot/route');
    const req = new NextRequest('https://fieseros.com/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command: 'Quote Sarah $450 for water heater swap',
        role: 'owner',
        confirm: true,
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.actionCard.executed).toBe(true);
    expect(mockDb.quote.create).toHaveBeenCalledTimes(1);
  });

  it('POST /api/ai/copilot handles employee voice field updates', async () => {
    const { POST } = await import('@/app/api/ai/copilot/route');
    const req = new NextRequest('https://fieseros.com/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command: 'Used 2 copper valves from van stock',
        role: 'employee',
        confirm: true,
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.actionCard.intent).toBe('field_voice_update');
    expect(body.actionCard.executed).toBe(true);
  });

  it('GET /api/cron/weekly-ai-digest summarizes outcomes and sends digest email', async () => {
    mockDb.tenant.findMany.mockResolvedValueOnce([
      { id: 'ten_1', name: 'Apex Plumbing', email: 'owner@apexplumbing.com', currency: 'USD' },
    ]);
    mockDb.workspace.findFirst.mockResolvedValueOnce({ id: 'ws_1' });
    mockDb.lead.count.mockResolvedValueOnce(6);
    mockDb.booking.count.mockResolvedValueOnce(3);
    mockDb.quote.findMany.mockResolvedValueOnce([{ totalAmount: 450 }, { totalAmount: 800 }]);

    const { GET } = await import('@/app/api/cron/weekly-ai-digest/route');
    const req = new NextRequest('https://fieseros.com/api/cron/weekly-ai-digest');
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.sent).toBe(1);
    expect(body.summaries[0]).toMatchObject({
      tenantId: 'ten_1',
      leads: 6,
      bookings: 3,
      quotes: 2,
      estimatedRevenue: 1250,
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});
