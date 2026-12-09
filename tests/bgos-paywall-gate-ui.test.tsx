import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  billingState: {
    data: null as any,
    loading: false,
    error: null as string | null,
    refresh: vi.fn(),
    setData: vi.fn(),
  },
  authState: {
    user: { id: 'u_biz', email: 'deepakchandra076@gmail.com', tenantId: 't_biz' },
    logout: vi.fn(),
  },
  apiRequest: vi.fn(),
  openBrowserAsync: vi.fn(),
}));

vi.mock('../bgosmobile/src/lib/api', () => ({
  apiRequest: (...args: unknown[]) => mocks.apiRequest(...args),
}));

vi.mock('../bgosmobile/src/hooks/use-resource', () => ({
  useResource: vi.fn(() => mocks.billingState),
}));

vi.mock('../bgosmobile/src/stores/auth-store', () => ({
  useAuthStore: (selector?: (s: typeof mocks.authState) => unknown) =>
    selector ? selector(mocks.authState) : mocks.authState,
}));

vi.mock('../bgosmobile/src/components/ui', () => ({
  Brand: () => React.createElement('div', { 'data-testid': 'brand' }, 'BGOS'),
  colors: {
    brand: '#009F50',
    muted: '#60758A',
  },
}));

vi.mock('react-native', () => {
  const clean = ({
    style: _style,
    contentContainerStyle: _ccs,
    showsVerticalScrollIndicator: _svsi,
    keyboardShouldPersistTaps: _kst,
    numberOfLines: _nol,
    ...rest
  }: any) => rest;
  return {
    View: ({ children, ...props }: any) => React.createElement('div', clean(props), children),
    Text: ({ children, ...props }: any) => React.createElement('span', clean(props), children),
    ScrollView: ({ children, ...props }: any) => React.createElement('div', clean(props), children),
    Pressable: ({ children, onPress, disabled, ...props }: any) =>
      React.createElement('button', { type: 'button', onClick: disabled ? undefined : onPress, disabled, ...clean(props) }, children),
    ActivityIndicator: (props: any) => React.createElement('div', { 'data-testid': 'activity-indicator', ...clean(props) }),
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s },
    Alert: { alert: vi.fn() },
    Linking: { openURL: vi.fn() },
    Platform: { OS: 'ios' },
    AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  };
});

vi.mock('@expo/vector-icons', () => ({
  MaterialIcons: (props: any) => React.createElement('span', { 'data-icon': props.name }),
}));

vi.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mocks.openBrowserAsync(...args),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));

vi.mock('../bgosmobile/src/components/navigation/workspace-switcher-section', () => ({
  WorkspaceSwitcherSection: () => React.createElement('div', { 'data-testid': 'ws-switcher' }),
}));

import { PaywallGate } from '../bgosmobile/src/components/billing/paywall-gate';

describe('bgosmobile PaywallGate verification & paywall state safety', () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.billingState.data = null;
    mocks.billingState.loading = false;
    mocks.billingState.error = null;
    mocks.billingState.refresh = vi.fn();
    mocks.authState.user = {
      id: 'u_biz',
      email: 'deepakchandra076@gmail.com',
      tenantId: 't_biz',
    };
    mocks.authState.logout = vi.fn();
  });

  it('renders protected children when backend entitlement is active', () => {
    mocks.billingState.data = {
      subscription: { plan: 'business', status: 'active' },
      entitlement: {
        entitled: true,
        isTrial: false,
        isPaid: true,
        trialExpired: false,
        trialDaysLeft: 0,
        status: 'active',
        plan: 'business',
      },
      defaultRegion: 'india',
    };

    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );

    expect(screen.getByTestId('protected-app')).toBeTruthy();
    expect(screen.queryByText(/Complete Payment to Continue/i)).toBeNull();
  });

  it('never shows Complete Payment to Continue when /api/bgos/billing fails with an error and shows Retry + email', () => {
    mocks.billingState.data = null;
    mocks.billingState.loading = false;
    mocks.billingState.error = 'Billing service temporarily unavailable. Please retry.';

    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );

    expect(screen.queryByText(/Complete Payment to Continue/i)).toBeNull();
    expect(screen.getByText(/Could not verify subscription/i)).toBeTruthy();
    expect(screen.getByText(/Billing service temporarily unavailable/i)).toBeTruthy();
    expect(screen.getByText(/Signed in as: deepakchandra076@gmail\.com/i)).toBeTruthy();

    fireEvent.click(screen.getByText(/Retry Verification/i));
    expect(mocks.billingState.refresh).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByText(/Sign Out \/ Switch Account/i));
    expect(mocks.authState.logout).toHaveBeenCalledOnce();
  });

  it('shows Complete Payment to Continue along with signed-in email only when backend confirms trial expired', () => {
    mocks.billingState.data = {
      subscription: { plan: 'starter', status: 'expired' },
      entitlement: {
        entitled: false,
        isTrial: false,
        isPaid: false,
        trialExpired: true,
        trialDaysLeft: 0,
        status: 'expired',
        plan: 'starter',
      },
      defaultRegion: 'india',
      gateways: { razorpay: true, creem: true },
    };
    mocks.authState.user.email = 'deepakxyz7890@gmail.com';

    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );

    expect(screen.queryByTestId('protected-app')).toBeNull();
    expect(screen.getByText(/Complete Payment to Continue/i)).toBeTruthy();
    expect(screen.getByText(/Signed in as: deepakxyz7890@gmail\.com/i)).toBeTruthy();
  });

  it('switches plan pricing when toggling Yearly · Save 2 Months billing cycle', () => {
    mocks.billingState.data = {
      subscription: { plan: 'starter', status: 'expired' },
      entitlement: {
        entitled: false,
        isTrial: false,
        isPaid: false,
        trialExpired: true,
        trialDaysLeft: 0,
        status: 'expired',
        plan: 'starter',
      },
      defaultRegion: 'global',
      gateways: { razorpay: true, creem: true },
    };

    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );

    expect(screen.getByText('$29')).toBeTruthy();
    expect(screen.getByText('$79')).toBeTruthy();
    fireEvent.click(screen.getByText(/Yearly · Save 2 Months/i));
    expect(screen.getByText('$290')).toBeTruthy();
    expect(screen.getByText('$790')).toBeTruthy();
  });

  it('renders protected children immediately from cached entitlement while billing revalidates on cold launch, and revokes if expired', () => {
    mocks.authState.user = {
      id: 'u_cold',
      email: 'cold@example.com',
      tenantId: 't_cold_cache',
    };
    mocks.billingState.data = {
      subscription: { plan: 'growth', status: 'active' },
      entitlement: {
        entitled: true,
        isTrial: false,
        isPaid: true,
        trialExpired: false,
        trialDaysLeft: 0,
        status: 'active',
        plan: 'growth',
      },
      defaultRegion: 'india',
    };

    const first = render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );
    expect(screen.getByTestId('protected-app')).toBeTruthy();
    first.unmount();

    // Simulate cold launch: billing request still loading (data = null, loading = true)
    mocks.billingState.data = null;
    mocks.billingState.loading = true;
    const cold = render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );
    expect(screen.getByTestId('protected-app')).toBeTruthy();
    expect(screen.queryByText(/Loading workspace/i)).toBeNull();
    cold.unmount();

    // Simulate backend responding trial expired -> cache revoked and paywall enforces immediately
    mocks.billingState.loading = false;
    mocks.billingState.data = {
      subscription: { plan: 'starter', status: 'expired' },
      entitlement: {
        entitled: false,
        isTrial: false,
        isPaid: false,
        trialExpired: true,
        trialDaysLeft: 0,
        status: 'expired',
        plan: 'starter',
      },
      defaultRegion: 'india',
      gateways: { razorpay: true, creem: true },
    };
    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );
    expect(screen.queryByTestId('protected-app')).toBeNull();
    expect(screen.getByText(/Complete Payment to Continue/i)).toBeTruthy();
  });

  it('shows $16/$160 Starter pricing for international users and launches Creem checkout URL on subscribe', async () => {
    mocks.billingState.data = {
      subscription: { plan: 'starter', status: 'expired' },
      entitlement: {
        entitled: false,
        isTrial: false,
        isPaid: false,
        trialExpired: true,
        trialDaysLeft: 0,
        status: 'expired',
        plan: 'starter',
      },
      defaultRegion: 'international',
      gateways: { razorpay: true, creem: true },
    };
    mocks.apiRequest.mockResolvedValue({
      gateway: 'creem',
      url: 'https://www.creem.io/checkout/prod_2tgKEgh6L06ZoW3qjI3VQn/ch_test_1',
    });
    mocks.openBrowserAsync.mockResolvedValue({ type: 'cancel' });

    render(
      <PaywallGate>
        <div data-testid="protected-app">Business Dashboard</div>
      </PaywallGate>,
    );

    expect(screen.getByText('$16')).toBeTruthy();
    fireEvent.click(screen.getByText('Subscribe for $16/mo'));

    await vi.waitFor(() => {
      expect(mocks.apiRequest).toHaveBeenCalledWith('/api/bgos/billing', {
        method: 'POST',
        body: { plan: 'starter', billingCycle: 'monthly' },
      });
      expect(mocks.openBrowserAsync).toHaveBeenCalledWith(
        'https://www.creem.io/checkout/prod_2tgKEgh6L06ZoW3qjI3VQn/ch_test_1',
        expect.any(Object),
      );
    });

    fireEvent.click(screen.getByText(/Yearly · Save 2 Months/i));
    expect(screen.getByText('$160')).toBeTruthy();
  });
});
