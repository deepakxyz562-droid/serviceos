import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  authState: {
    isAuthenticated: true,
    user: { id: 'u_1', role: 'owner', email: 'crm@fieseros.test', name: 'CRM Owner' },
    tenant: { id: 't_1', plan: 'business', planStatus: 'active', signupMode: 'crm_trial', marketplaceOptIn: true },
    workspace: { id: 'w_1', productType: 'crm' },
  },
}));

vi.mock('@/lib/api', () => ({
  authFetch: mocks.authFetch,
  getAuthToken: vi.fn(() => 'tok'),
}));

vi.mock('@/store/app-store', () => ({
  useAppStore: (selector?: (s: { auth: typeof mocks.authState }) => unknown) => {
    const store = { auth: mocks.authState };
    return selector ? selector(store) : store;
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    info: vi.fn(),
  },
}));

import { SETTINGS_SECTIONS } from '@/components/settings/settings-config';
import { SocialAccountsView } from '@/components/views/tenant/social-accounts-view';
import { bgosView, BGOS_NAVIGATION } from '../shared/bgos-navigation';

describe('Google Business Profile isolation (BGOS-only, hidden in Fieseros CRM)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] }),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('does not include gbpAI / Google Business Profile in Fieseros CRM sidebar navigation', () => {
    const sidebarSource = readFileSync(
      resolve(process.cwd(), 'src/components/layout/sidebar.tsx'),
      'utf8',
    );
    expect(sidebarSource).not.toContain("view: 'gbpAI'");
    expect(sidebarSource).not.toContain('Google Business Profile');
  });

  it('does not include google-business-profile in Fieseros CRM settings config or settings view', () => {
    expect(SETTINGS_SECTIONS.some((s) => s.id === 'google-business-profile')).toBe(false);

    const settingsViewSource = readFileSync(
      resolve(process.cwd(), 'src/components/views/settings-view.tsx'),
      'utf8',
    );
    expect(settingsViewSource).not.toContain('google-business-profile');
    expect(settingsViewSource).not.toContain('GoogleBusinessProfileSettings');
  });

  it('hides Google Business in SocialAccountsView for Fieseros CRM tenants', async () => {
    mocks.authState.workspace = { id: 'w_crm', productType: 'crm' };
    mocks.authState.tenant = {
      id: 't_crm',
      plan: 'business',
      planStatus: 'active',
      signupMode: 'crm_trial',
      marketplaceOptIn: true,
    };

    render(<SocialAccountsView />);

    await screen.findByText('Facebook Page');
    expect(screen.queryByText('Google Business')).not.toBeInTheDocument();
  });

  it('keeps Google Business available in SocialAccountsView and navigation for BGOS', async () => {
    mocks.authState.workspace = { id: 'w_bgos', productType: 'bgos' };
    mocks.authState.tenant = {
      id: 't_bgos',
      plan: 'business',
      planStatus: 'active',
      signupMode: 'bgos',
      marketplaceOptIn: false,
    };

    render(<SocialAccountsView embedded />);

    await screen.findByText('Google Business');
    expect(screen.getByText('Google Business')).toBeInTheDocument();
    expect(bgosView('gbpAI')).toBe('gbpAI');
    expect(BGOS_NAVIGATION.some((sec) => sec.items.some((i) => i.label === 'Google Business Studio'))).toBe(true);
  });
});
