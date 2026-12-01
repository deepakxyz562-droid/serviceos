import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  authState: {
    auth: {
      tenant: { id: 'tenant_123' },
    },
    setCurrentView: vi.fn(),
  },
}));

vi.mock('@/lib/client-auth', () => ({
  authFetch: mocks.authFetch,
}));

vi.mock('@/store/app-store', () => ({
  useAppStore: (selector?: (s: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock('@/components/settings/public-hub-tab', () => ({
  PublicHubTab: ({ tenantId, slug }: { tenantId: string; slug: string }) =>
    React.createElement('div', { 'data-testid': 'public-hub-tab' }, `${tenantId}:${slug}`),
}));

vi.mock('@/components/views/service-catalog-view', () => ({
  ServiceCatalogView: () => React.createElement('div', { 'data-testid': 'service-catalog-view' }),
}));

vi.mock('@/components/settings/sections/verification-compliance-section', () => ({
  VerificationComplianceSection: () => React.createElement('div', { 'data-testid': 'verification-section' }),
}));

import { ListingProviderDashboard } from '@/components/marketplace/listing-provider-dashboard';

describe('ListingProviderDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authState.auth.tenant = { id: 'tenant_123' } as any;
  });

  afterEach(() => {
    cleanup();
  });

  it('loads tenant snapshot from /api/tenants/[id] (never broken /api/settings/tenant) and renders editor', async () => {
    mocks.authFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tenant: {
          id: 'tenant_123',
          name: 'Acme Painting',
          industry: 'painting',
          slug: 'acme-painting',
          phone: '+1 555-0100',
          email: 'owner@acme.test',
          city: 'Austin',
          marketplaceOptIn: true,
        },
      }),
    });

    render(<ListingProviderDashboard />);

    await waitFor(() => {
      expect(screen.getByTestId('public-hub-tab')).toHaveTextContent('tenant_123:acme-painting');
    });

    expect(mocks.authFetch).toHaveBeenCalledWith('/api/tenants/tenant_123');
    expect(mocks.authFetch).not.toHaveBeenCalledWith('/api/settings/tenant');
    expect(screen.getByDisplayValue('Acme Painting')).toBeInTheDocument();
  });

  it('shows retry UI instead of endless spinner when tenant fetch fails', async () => {
    mocks.authFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Tenant not found' }),
    });

    render(<ListingProviderDashboard />);

    await waitFor(() => {
      expect(screen.getByText('Tenant not found')).toBeInTheDocument();
    });

    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('submits BusinessDetailsCard edits with PUT so name/phone/email persist', async () => {
    mocks.authFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tenant: {
            id: 'tenant_123',
            name: 'Acme Painting',
            industry: 'painting',
            slug: 'acme-painting',
            phone: '+1 555-0100',
            email: 'owner@acme.test',
            city: 'Austin',
            marketplaceOptIn: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tenant: { id: 'tenant_123' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tenant: {
            id: 'tenant_123',
            name: 'Acme Painting Pro',
            industry: 'painting',
            slug: 'acme-painting',
            phone: '+1 555-0100',
            email: 'owner@acme.test',
            city: 'Austin',
            marketplaceOptIn: true,
          },
        }),
      });

    render(<ListingProviderDashboard />);

    const nameInput = await screen.findByLabelText(/Business name/i);
    fireEvent.change(nameInput, { target: { value: 'Acme Painting Pro' } });
    fireEvent.click(screen.getByRole('button', { name: /Save details/i }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/tenants/tenant_123?XTransformPort=3000',
        expect.objectContaining({ method: 'PUT' }),
      );
    });
  });
});
