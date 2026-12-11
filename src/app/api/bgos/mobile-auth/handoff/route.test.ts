import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockIssueAuthTokens = vi.fn();
const mockVerifyHandoffTicket = vi.fn();

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    issueAuthTokens: (...args: any[]) => mockIssueAuthTokens(...args),
    getRefreshSessionMetadata: () => ({ userAgent: 'vitest', ip: '127.0.0.1' }),
    setAuthCookies: vi.fn(),
  };
});

vi.mock('@/lib/bgos-mobile-auth', () => ({
  sealHandoffTicket: vi.fn(),
  verifyHandoffTicket: (...args: any[]) => mockVerifyHandoffTicket(...args),
}));

import { GET } from './route';

describe('GET /api/bgos/mobile-auth/handoff', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIssueAuthTokens.mockResolvedValue({
      accessToken: 'acc_123',
      refreshToken: 'ref_123',
    });
  });

  it('redirects to public bgos.site origin instead of internal 0.0.0.0:3000 on valid ticket', async () => {
    mockVerifyHandoffTicket.mockReturnValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      role: 'admin',
      email: 'owner@example.com',
    });

    const next = '/app?product=bgos&google_login=success';
    const request = new NextRequest(
      `https://0.0.0.0:3000/api/bgos/mobile-auth/handoff?ticket=valid-tok&next=${encodeURIComponent(next)}`,
      {
        headers: {
          'x-forwarded-host': 'bgos.site',
          'x-forwarded-proto': 'https',
          host: '0.0.0.0:3000',
        },
      },
    );

    const response = await GET(request);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://bgos.site/app?product=bgos&google_login=success',
    );
  });

  it('redirects to public bgos.site login error URL when ticket is invalid or expired', async () => {
    mockVerifyHandoffTicket.mockReturnValue(null);

    const request = new NextRequest(
      'https://0.0.0.0:3000/api/bgos/mobile-auth/handoff?ticket=bad-tok&next=%2Fapp%3Fproduct%3Dbgos',
      {
        headers: {
          'x-forwarded-host': 'bgos.site',
          'x-forwarded-proto': 'https',
          host: '0.0.0.0:3000',
        },
      },
    );

    const response = await GET(request);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://bgos.site/login?product=bgos&error=session_expired',
    );
  });

  it('sanitizes protocol-relative next URLs while staying on bgos.site', async () => {
    mockVerifyHandoffTicket.mockReturnValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      role: 'admin',
      email: 'owner@example.com',
    });

    const request = new NextRequest(
      'https://0.0.0.0:3000/api/bgos/mobile-auth/handoff?ticket=valid-tok&next=//evil.example/phish',
      {
        headers: {
          'x-forwarded-host': 'bgos.site',
          'x-forwarded-proto': 'https',
        },
      },
    );

    const response = await GET(request);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://bgos.site/app?product=bgos',
    );
  });
});
