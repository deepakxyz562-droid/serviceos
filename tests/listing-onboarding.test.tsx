import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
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

import { ListingOnboarding } from '@/components/onboarding/listing-onboarding';

describe('ListingOnboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it('submits new listing via PUT with normalized website, city, name, phone, and onboardingCompleted', async () => {
    mocks.authFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ tenant: { id: 'tenant_tm' } }),
    });

    const onComplete = vi.fn();

    render(
      <ListingOnboarding
        tenant={{
          id: 'tenant_tm',
          name: 'Trade-Mart',
          industry: 'landscaping',
          phone: '+441382770599',
          city: '',
          website: '',
        }}
        user={{ name: 'Trade-Mart', email: 'trademart2008@gmail.com' }}
        onComplete={onComplete}
      />,
    );

    const cityInput = screen.getByLabelText(/City/i);
    const websiteInput = screen.getByLabelText(/Website/i);
    fireEvent.change(cityInput, { target: { value: 'Dundee' } });
    fireEvent.change(websiteInput, { target: { value: 'trademart.co.uk' } });
    fireEvent.click(screen.getByRole('button', { name: /Publish my listing/i }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/tenants/tenant_tm',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({
            name: 'Trade-Mart',
            industry: 'landscaping',
            city: 'Dundee',
            phone: '+441382770599',
            website: 'https://trademart.co.uk',
            businessHoursJson: JSON.stringify({ byAppointment: true }),
            marketplaceOptIn: true,
            onboardingCompleted: true,
          }),
        }),
      );
    });
  });

  it('rejects an invalid website string without submitting PUT', async () => {
    const onComplete = vi.fn();

    render(
      <ListingOnboarding
        tenant={{
          id: 'tenant_tm',
          name: 'Trade-Mart',
          industry: 'landscaping',
          phone: '+441382770599',
          city: 'Dundee',
        }}
        user={{ name: 'Trade-Mart', email: 'trademart2008@gmail.com' }}
        onComplete={onComplete}
      />,
    );

    const websiteInput = screen.getByLabelText(/Website/i);
    fireEvent.change(websiteInput, { target: { value: 'invalidhost' } });
    fireEvent.click(screen.getByRole('button', { name: /Publish my listing/i }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Please enter a valid website URL (e.g. https://example.com)',
      );
    });
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
});
