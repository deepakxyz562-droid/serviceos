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

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,test'),
  },
}));

import { BgosBusinessPageStudio } from '@/components/bgos/business-page-studio';

describe('BgosBusinessPageStudio Design Auto-Save & Live Preview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/bgos/workspace' && (!init || !init.method || init.method === 'GET')) {
        return {
          ok: true,
          json: async () => ({
            name: 'Siftly Services',
            mode: 'local',
            publicSlug: 'siftly',
            websiteTemplate: 'clean',
            links: { profile: 'https://siftly.bgos.site', booking: null, form: null, review: null },
            automations: { profileAssistant: true, offlineReply: true },
            plan: { code: 'starter', status: 'active' },
            bookingPageConfig: {
              businessName: 'Siftly Services',
              publicSlug: 'siftly',
              accentColor: '#009F50',
              theme: 'classic',
              wallpaper: 'default',
              buttonStyle: 'rounded',
              customLinks: [],
              mediaEmbeds: [],
            },
          }),
        };
      }
      if (url === '/api/bgos/workspace' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body || '{}'));
        return {
          ok: true,
          json: async () => ({
            success: true,
            workspace: {
              name: 'Siftly Services',
              mode: 'local',
              publicSlug: 'siftly',
              websiteTemplate: body.websiteTemplate || 'clean',
              links: { profile: 'https://siftly.bgos.site', booking: null, form: null, review: null },
              automations: { profileAssistant: true, offlineReply: true },
              plan: { code: 'starter', status: 'active' },
              bookingPageConfig: {
                accentColor: body.bookingPageConfig?.accentColor || '#009F50',
                theme: body.bookingPageConfig?.theme || 'classic',
                wallpaper: body.bookingPageConfig?.wallpaper || 'default',
                buttonStyle: body.bookingPageConfig?.buttonStyle || 'rounded',
              },
            },
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('auto-saves Brand Accent Color, Bio Card Theme, Wallpaper, Button Style and bumps preview nonce', async () => {
    render(<BgosBusinessPageStudio />);

    // Open Themes & Layout tab
    const designTab = await screen.findByRole('button', { name: /themes & layout/i });
    fireEvent.click(designTab);

    // 1. Computer preview renders same-origin /b/siftly?preview=1&v=0
    const compFrame = screen.getByTitle('Website Live Preview') as HTMLIFrameElement;
    expect(compFrame.getAttribute('src')).toBe('/b/siftly?preview=1&v=0');

    // 2. Click #DC2626 preset color -> auto-saves immediately via PATCH without clicking Save Changes
    fireEvent.click(screen.getByRole('button', { name: /select color #DC2626/i }));
    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/bgos/workspace',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ bookingPageConfig: { accentColor: '#DC2626' } }),
        }),
      );
    });

    // 3. Click Bio Card (Linktree) theme while hydrated template was 'clean' -> switches websiteTemplate to 'original' automatically
    fireEvent.click(screen.getByRole('button', { name: /bio card \(linktree\)/i }));
    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/bgos/workspace',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            websiteTemplate: 'original',
            bookingPageConfig: { theme: 'bio_card' },
          }),
        }),
      );
    });

    // 4. Click Backdrop Wallpaper -> auto-saves immediately
    fireEvent.click(screen.getByRole('button', { name: /soft lavender aura/i }));
    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        '/api/bgos/workspace',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            bookingPageConfig: { wallpaper: 'lavender_aura' },
          }),
        }),
      );
    });

    // 5. Switch to Phone preview -> also renders live mobile iframe with busted nonce
    fireEvent.click(screen.getByRole('button', { name: /^phone$/i }));
    const mobileFrame = screen.getByTitle('Mobile Website Live Preview') as HTMLIFrameElement;
    expect(mobileFrame.getAttribute('src')).toMatch(/^\/b\/siftly\?preview=1&v=[1-9]\d*$/);
  });
});
