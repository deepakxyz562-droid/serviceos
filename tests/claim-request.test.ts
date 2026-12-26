import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockDb = {
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  verificationEvidence: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
  },
  claimRequest: {
    findFirst: vi.fn(),
    create: vi.fn(),
  },
};

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({
  getAuthUser: vi.fn().mockResolvedValue({ id: 'usr_1', email: 'owner@hudsonbaypainting.com' }),
  getAppUrl: vi.fn().mockReturnValue('https://fieseros.com'),
}));
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/claim-emails', () => ({
  generateClaimToken: vi.fn().mockReturnValue('tok_claim_123'),
  sendClaimApprovedEmail: vi.fn().mockResolvedValue(undefined),
  sendClaimUnderReviewEmail: vi.fn().mockResolvedValue(undefined),
}));

describe('POST /api/marketplace/claim/request', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('succeeds when recentOtpEvidence.verifiedAt is an ISO string from Supabase REST', async () => {
    mockDb.tenant.findUnique.mockResolvedValueOnce({
      id: 'ten_1',
      name: 'Hudsonbay Painting',
      email: 'owner@hudsonbaypainting.com',
      phone: '+18635211524',
      address: '268 Hayley St',
      city: 'Winter Haven',
      state: 'FL',
      country: 'US',
      website: 'https://hudsonbaypainting.com',
      claimed: false,
      listingTier: 'free',
    });
    mockDb.verificationEvidence.findFirst.mockResolvedValueOnce({
      id: 'ev_1',
      type: 'EMAIL',
      status: 'VERIFIED',
      verifiedAt: '2026-12-26T17:00:00.000Z',
    });
    mockDb.claimRequest.findFirst.mockResolvedValueOnce(null);
    mockDb.claimRequest.create.mockResolvedValueOnce({
      id: 'claim_1',
      status: 'auto_approved',
    });

    const { POST } = await import('@/app/api/marketplace/claim/request/route');
    const req = new NextRequest('https://fieseros.com/api/marketplace/claim/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantId: 'ten_1',
        claimantEmail: 'owner@hudsonbaypainting.com',
        otpVerified: true,
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.requestId).toBe('claim_1');
    expect(body.status).toBe('auto_approved');
    expect(mockDb.claimRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          verificationMethod: 'email',
          status: 'auto_approved',
        }),
      }),
    );
  });
});
