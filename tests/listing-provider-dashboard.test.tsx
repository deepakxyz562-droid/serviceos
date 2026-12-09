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
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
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
          growthStats: {
            profileViews30d: 42,
            googleViews30d: 19,
            enquiries30d: 5,
          },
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
    expect(screen.getByText('Business Growth (Last 30 Days)')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('19 from Google Search')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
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

  it('submits BusinessDetailsCard edits with PUT so name/phone/email/city/website persist', async () => {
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
            website: null,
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
            city: 'Dallas',
            website: 'https://acmepainting.com',
            marketplaceOptIn: true,
          },
        }),
      });

    render(<ListingProviderDashboard />);

    const nameInput = await screen.findByLabelText(/Business name/i);
    const cityInput = screen.getByLabelText(/City/i);
    const websiteInput = screen.getByLabelText(/Website/i);
    fireEvent.change(nameInput, { target: { value: 'Acme Painting Pro' } });
    fireEvent.change(cityInput, { target: { value: 'Dallas' } });
    fireEvent.change(websiteInput, { target: { value: 'acmepainting.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Save details/i }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/tenants/tenant_123?XTransformPort=3000',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({
            name: 'Acme Painting Pro',
            phone: '+1 555-0100',
            email: 'owner@acme.test',
            industry: 'painting',
            city: 'Dallas',
            state: null,
            postalCode: null,
            country: 'US',
            address: null,
            description: null,
            emergencyServiceAvailable: false,
            website: 'https://acmepainting.com',
          }),
        }),
      );
    });
  });

  it('allows free listing_only users to save UK region/country, address, description, and emergency service toggle', async () => {
    mocks.authFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tenant: {
            id: 'tenant_123',
            name: 'Grip Electric Ltd',
            industry: 'electrical',
            slug: 'grip-electric',
            phone: '+447538729996',
            email: 'admin@gripelectric.net',
            city: 'Merstham, Redhill',
            state: 'TX',
            postalCode: null,
            country: 'US',
            address: null,
            description: 'Old text',
            emergencyServiceAvailable: false,
            website: 'https://gripelectric.net/',
            marketplaceOptIn: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ tenant: { id: 'tenant_uk' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tenant: {
            id: 'tenant_123',
            name: 'Grip Electric Ltd',
            industry: 'electrical',
            slug: 'grip-electric',
            phone: '+447538729996',
            email: 'admin@gripelectric.net',
            city: 'Merstham, Redhill',
            state: 'Surrey',
            postalCode: 'RH1 3AL',
            country: 'GB',
            address: '121 London Road North, Merstham',
            description: '24-hour emergency electrical fault finding.',
            emergencyServiceAvailable: true,
            website: 'https://gripelectric.net/',
            marketplaceOptIn: true,
          },
        }),
      });

    render(<ListingProviderDashboard />);

    const stateInput = await screen.findByLabelText(/County \/ State \/ Region/i);
    const postalInput = screen.getByLabelText(/Postal \/ ZIP Code/i);
    const addressInput = screen.getByLabelText(/Street Address/i);
    const descInput = screen.getByLabelText(/About \/ Business Description/i);
    const emergencySwitch = screen.getByRole('switch', {
      name: /24-Hour \/ Emergency Service Available/i,
    });

    fireEvent.change(stateInput, { target: { value: 'Surrey' } });
    fireEvent.change(postalInput, { target: { value: 'RH1 3AL' } });
    fireEvent.change(addressInput, { target: { value: '121 London Road North, Merstham' } });
    fireEvent.change(descInput, { target: { value: '24-hour emergency electrical fault finding.' } });
    fireEvent.click(emergencySwitch);
    fireEvent.click(screen.getByRole('button', { name: /Save details/i }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/tenants/tenant_123?XTransformPort=3000',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({
            name: 'Grip Electric Ltd',
            phone: '+447538729996',
            email: 'admin@gripelectric.net',
            industry: 'electrical',
            city: 'Merstham, Redhill',
            state: 'Surrey',
            postalCode: 'RH1 3AL',
            country: 'US',
            address: '121 London Road North, Merstham',
            description: '24-hour emergency electrical fault finding.',
            emergencyServiceAvailable: true,
            website: 'https://gripelectric.net/',
          }),
        }),
      );
    });
  });

  it('rejects an invalid website string without calling PUT', async () => {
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
          website: null,
          marketplaceOptIn: true,
        },
      }),
    });

    render(<ListingProviderDashboard />);

    const websiteInput = await screen.findByLabelText(/Website/i);
    fireEvent.change(websiteInput, { target: { value: 'not-a-valid-domain' } });
    fireEvent.click(screen.getByRole('button', { name: /Save details/i }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Please enter a valid website URL (e.g. https://example.com)',
      );
    });
    expect(mocks.authFetch).toHaveBeenCalledTimes(1);
  });
});
