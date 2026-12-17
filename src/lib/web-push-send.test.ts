import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSubFindMany, mockSubUpdate, mockSubUpdateMany } = vi.hoisted(() => ({
  mockSubFindMany: vi.fn(),
  mockSubUpdate: vi.fn(),
  mockSubUpdateMany: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    pushSubscription: {
      findMany: mockSubFindMany,
      update: mockSubUpdate,
      updateMany: mockSubUpdateMany,
    },
  },
}));

import { sendWebPushToUser, sendWebPushToUserWithDiagnostics } from './web-push-send';

describe('web-push-send Expo push delivery & receipt diagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubUpdate.mockResolvedValue({});
    mockSubUpdateMany.mockResolvedValue({ count: 0 });
  });

  it('delivers to a user active expo:// subscription even if stored under another tenantId', async () => {
    mockSubFindMany.mockResolvedValue([
      {
        id: 'sub_1',
        userId: 'user_1',
        tenantId: 'tenant_old',
        endpoint: 'expo://ExponentPushToken[abc123]',
        keysJson: '{}',
        isActive: true,
      },
    ]);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket_1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await sendWebPushToUser('user_1', 'tenant_new', {
      title: 'New Lead',
      body: 'You have a new customer inquiry',
    });

    expect(mockSubFindMany).toHaveBeenCalledWith({
      where: { userId: 'user_1', isActive: true },
    });
    expect(res.sent).toBe(1);
    expect(res.failed).toBe(0);
    fetchSpy.mockRestore();
  });

  it('checks Expo getReceipts in diagnostics mode and reports FCM/APNs InvalidCredentials errors', async () => {
    mockSubFindMany.mockResolvedValue([
      {
        id: 'sub_expo_2',
        userId: 'user_2',
        tenantId: 'tenant_2',
        endpoint: 'expo://ExponentPushToken[xyz789]',
        keysJson: '{}',
        isActive: true,
      },
    ]);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket_err_1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              ticket_err_1: {
                status: 'error',
                message: 'InvalidCredentials: Missing FCM v1 service account on EAS',
                details: { error: 'InvalidCredentials' },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const res = await sendWebPushToUserWithDiagnostics('user_2', 'tenant_2', {
      title: 'Test Push',
      body: 'Check receipts',
    });

    expect(res.sent).toBe(0);
    expect(res.failed).toBe(1);
    expect(res.devices?.[0]?.receiptStatus).toBe('error');
    expect(res.devices?.[0]?.error).toContain('InvalidCredentials');
    fetchSpy.mockRestore();
  });
});
