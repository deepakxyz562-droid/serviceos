import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetAuthUser,
  mockIssueAuthTokens,
  mockSetAuthCookies,
  mockGetRefreshSessionMetadata,
  mockFindManyIntegrationCred,
} = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockIssueAuthTokens: vi.fn(),
  mockSetAuthCookies: vi.fn(),
  mockGetRefreshSessionMetadata: vi.fn(),
  mockFindManyIntegrationCred: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: mockGetAuthUser,
  issueAuthTokens: mockIssueAuthTokens,
  setAuthCookies: mockSetAuthCookies,
  getRefreshSessionMetadata: mockGetRefreshSessionMetadata,
  getAppUrl: () => 'https://bgos.site',
}));

vi.mock('@/lib/db', () => ({
  db: {
    integrationCredential: {
      findMany: mockFindManyIntegrationCred,
    },
  },
}));

import { sealHandoffTicket, verifyHandoffTicket } from '@/lib/bgos-mobile-auth';
import {
  buildWhatsappDialogOAuthUrl,
  decodeWhatsappOAuthState,
  encodeWhatsappOAuthState,
} from './activation';
import { POST as mobileLaunchPost } from '@/app/api/whatsapp/mobile-launch/route';
import { GET as facebookCallbackGet } from '@/app/api/oauth/facebook/callback/route';

describe('WhatsApp Mobile Direct Launch & Session Continuity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SOCIAL_CRYPTO_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.META_APP_ID = '2180370786060435';
    process.env.WHATSAPP_EMBEDDED_CONFIG_ID = '1726144922272991';
    mockFindManyIntegrationCred.mockResolvedValue([]);
    mockGetRefreshSessionMetadata.mockReturnValue({ ip: '127.0.0.1' });
    mockIssueAuthTokens.mockResolvedValue({
      accessToken: 'jwt_fresh',
      refreshToken: 'ref_fresh',
    });
  });

  it('seals longer-lived mobile handoff tickets (up to 15m) and embeds them in WhatsApp OAuth state', () => {
    const ticket = sealHandoffTicket(
      {
        userId: 'usr_1',
        tenantId: 'ten_1',
        role: 'owner',
        email: 'owner@bgos.site',
      },
      15 * 60 * 1000,
    );

    const verified = verifyHandoffTicket(ticket);
    expect(verified).toMatchObject({
      userId: 'usr_1',
      tenantId: 'ten_1',
      role: 'owner',
    });

    const state = encodeWhatsappOAuthState({
      nonce: 'n_123',
      mobile: true,
      mode: 'cloud_api',
      flow: 'embedded',
      returnUrl: 'bgos://gbp-callback',
      returnOrigin: 'https://bgos.site',
      nextPath: '/whatsapp-agent',
      handoffTicket: ticket,
    });

    const decoded = decodeWhatsappOAuthState(state);
    expect(decoded).toMatchObject({
      nonce: 'n_123',
      mobile: true,
      mode: 'cloud_api',
      flow: 'embedded',
      returnUrl: 'bgos://gbp-callback',
      nextPath: '/whatsapp-agent',
      handoffTicket: ticket,
    });
  });

  it('builds valid Meta v22.0 OAuth URLs for both Embedded Signup and 1-Tap WABA OAuth flows', () => {
    const embeddedUrl = new URL(
      buildWhatsappDialogOAuthUrl({
        appId: '2180370786060435',
        configId: '1726144922272991',
        redirectUri: 'https://bgos.site/api/oauth/facebook/callback',
        state: 'bgos1.abc',
        mode: 'cloud_api',
        flow: 'embedded',
      }),
    );
    expect(embeddedUrl.origin + embeddedUrl.pathname).toBe('https://www.facebook.com/v22.0/dialog/oauth');
    expect(embeddedUrl.searchParams.get('config_id')).toBe('1726144922272991');
    expect(embeddedUrl.searchParams.get('override_default_response_type')).toBe('true');

    const existingWabaUrl = new URL(
      buildWhatsappDialogOAuthUrl({
        appId: '2180370786060435',
        redirectUri: 'https://bgos.site/api/oauth/facebook/callback',
        state: 'bgos1.xyz',
        flow: 'oauth',
      }),
    );
    expect(existingWabaUrl.searchParams.get('scope')).toBe(
      'whatsapp_business_messaging,whatsapp_business_management',
    );
    expect(existingWabaUrl.searchParams.get('config_id')).toBeNull();
  });

  it('launches Meta OAuth directly from POST /api/whatsapp/mobile-launch with verified mobile Bearer auth', async () => {
    mockGetAuthUser.mockResolvedValue({
      id: 'usr_1',
      tenantId: 'ten_1',
      role: 'owner',
      email: 'deepak@bgos.site',
    });

    const req = new NextRequest('https://bgos.site/api/whatsapp/mobile-launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer mobile_jwt' },
      body: JSON.stringify({
        mode: 'cloud_api',
        flow: 'embedded',
        returnUrl: 'bgos://gbp-callback',
        nextPath: '/whatsapp-agent',
        origin: 'https://bgos.site',
      }),
    });

    const res = await mobileLaunchPost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.oauthUrl).toContain('https://www.facebook.com/v22.0/dialog/oauth');

    const decoded = decodeWhatsappOAuthState(json.state);
    expect(decoded?.handoffTicket).toBeTruthy();
    expect(verifyHandoffTicket(decoded!.handoffTicket!)).toMatchObject({
      userId: 'usr_1',
      tenantId: 'ten_1',
    });
  });

  it('rejects unauthenticated or customer-role callers on /api/whatsapp/mobile-launch', async () => {
    mockGetAuthUser.mockResolvedValue(null);
    const unauth = await mobileLaunchPost(
      new NextRequest('https://bgos.site/api/whatsapp/mobile-launch', { method: 'POST' }),
    );
    expect(unauth.status).toBe(401);

    mockGetAuthUser.mockResolvedValue({
      id: 'cust_1',
      tenantId: 'ten_1',
      role: 'customer',
    });
    const forbidden = await mobileLaunchPost(
      new NextRequest('https://bgos.site/api/whatsapp/mobile-launch', { method: 'POST' }),
    );
    expect(forbidden.status).toBe(403);
  });

  it('re-issues session cookies in /api/oauth/facebook/callback when Meta returns with mobile handoffTicket in state', async () => {
    const ticket = sealHandoffTicket(
      { userId: 'usr_1', tenantId: 'ten_1', role: 'owner', email: 'owner@bgos.site' },
      15 * 60 * 1000,
    );
    const state = encodeWhatsappOAuthState({
      nonce: 'n_cb',
      mobile: true,
      mode: 'cloud_api',
      flow: 'embedded',
      returnUrl: 'bgos://gbp-callback',
      returnOrigin: 'https://bgos.site',
      nextPath: '/whatsapp-agent',
      handoffTicket: ticket,
    });

    const req = new NextRequest(
      `https://bgos.site/api/oauth/facebook/callback?code=meta_code_1&state=${encodeURIComponent(state)}`,
    );
    const res = await facebookCallbackGet(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/whatsapp-connect');
    expect(res.headers.get('location')).toContain('code=meta_code_1');
    expect(mockIssueAuthTokens).toHaveBeenCalledTimes(1);
    expect(mockSetAuthCookies).toHaveBeenCalledTimes(1);
  });
});
