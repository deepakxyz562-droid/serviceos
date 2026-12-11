import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  globalFetch: vi.fn(),
}));

vi.mock('@/lib/client-auth', () => ({
  authFetch: mocks.authFetch,
}));

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock('@/components/views/superadmin/shared', () => ({
  SectionHeader: ({ title }: { title: string }) =>
    React.createElement('h1', null, title),
}));

vi.mock('@/components/views/superadmin/sections/claim-review', () => ({
  ClaimReview: () => null,
}));

vi.mock('@/components/views/superadmin/sections/directory-reports', () => ({
  DirectoryReports: () => null,
}));

vi.mock('@/components/views/superadmin/sections/certifications-review', () => ({
  CertificationsReview: () => null,
}));

import { DirectoryListingsSection } from '@/components/views/superadmin/sections/directory-listings';

describe('DirectoryListingsSection superadmin authFetch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mocks.globalFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('loads Manage Listings via authFetch (with bearer/refresh support) instead of unauthenticated global fetch', async () => {
    mocks.authFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        items: [
          {
            id: 't1',
            name: 'Grip Electric Ltd',
            slug: 'grip-electric',
            industry: 'electrical',
            city: 'Merstham, Redhill',
            state: 'Surrey',
            country: 'GB',
            phone: '+447538729996',
            email: 'admin@gripelectric.net',
            address: null,
            rating: 5,
            reviewCount: 0,
            listingTier: 'claimed_free',
            claimed: true,
            publicProfileEnabled: true,
            marketplaceOptIn: true,
            description: '24-hour emergency electrical fault finding.',
            createdAt: '2026-12-01T00:00:00.000Z',
            isFeatured: false,
            featuredUntil: null,
            trialEndsAt: null,
            planStatus: 'active',
          },
        ],
        total: 1,
        page: 1,
        limit: 20,
      }),
    });

    render(<DirectoryListingsSection />);

    const manageTab = screen.getByRole('tab', { name: /Manage Listings/i });
    fireEvent.mouseDown(manageTab);
    fireEvent.click(manageTab);

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        expect.stringMatching(/^\/api\/superadmin\/marketplace\/listings\?/),
      );
    });
    expect(mocks.globalFetch).not.toHaveBeenCalled();
    expect(await screen.findByText('Grip Electric Ltd')).toBeInTheDocument();
  });
});
