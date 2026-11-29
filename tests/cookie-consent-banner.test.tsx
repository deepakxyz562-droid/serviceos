import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextRequest } from 'next/server';

const { mockUsePathname } = vi.hoisted(() => ({
  mockUsePathname: vi.fn(() => '/'),
}));

vi.mock('next/navigation', () => ({
  usePathname: mockUsePathname,
}));

import { CookieConsentBanner } from '@/components/legal/cookie-consent-banner';
import { proxy } from '@/proxy';
import {
  isBgosBusinessSubdomainHost,
  isBgosPublicBusinessShortPath,
  shouldSuppressCookieConsent,
} from '../shared/bgos-public-routes';

describe('CookieConsentBanner subscriber business page suppression', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.body.innerHTML = '';
    mockUsePathname.mockReturnValue('/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('suppresses cookie consent for clean short-path BGOS subscriber URLs like https://bgos.site/fieseros', () => {
    expect(
      isBgosPublicBusinessShortPath({ host: 'bgos.site', pathname: '/fieseros' }),
    ).toBe(true);
    expect(
      isBgosPublicBusinessShortPath({ host: 'www.bgos.site', pathname: '/fieseros/book' }),
    ).toBe(true);
    expect(
      shouldSuppressCookieConsent({
        host: 'bgos.site',
        pathname: '/fieseros',
        search: '',
      }),
    ).toBe(true);
    expect(
      shouldSuppressCookieConsent({
        host: 'www.bgos.site',
        pathname: '/fieseros/book',
        search: '',
      }),
    ).toBe(true);
  });

  it('suppresses cookie consent for BGOS subdomain subscriber business pages (<slug>.bgos.site)', () => {
    expect(isBgosBusinessSubdomainHost('fieseros.bgos.site')).toBe(true);
    expect(isBgosBusinessSubdomainHost('bgos.site')).toBe(false);
    expect(isBgosBusinessSubdomainHost('app.bgos.site')).toBe(false);

    expect(
      shouldSuppressCookieConsent({
        host: 'fieseros.bgos.site',
        pathname: '/',
        search: '',
      }),
    ).toBe(true);
  });

  it('keeps cookie consent enabled on platform marketing/pricing routes and suppresses reserved/system checkout paths', () => {
    expect(
      shouldSuppressCookieConsent({
        host: 'fieseros.com',
        pathname: '/',
        search: '',
      }),
    ).toBe(false);
    expect(
      shouldSuppressCookieConsent({
        host: 'fieseros.com',
        pathname: '/pricing',
        search: '',
      }),
    ).toBe(false);
    expect(
      shouldSuppressCookieConsent({
        host: 'bgos.site',
        pathname: '/',
        search: '',
      }),
    ).toBe(false);
    expect(
      shouldSuppressCookieConsent({
        host: 'bgos.site',
        pathname: '/pricing',
        search: '',
      }),
    ).toBe(false);
    expect(
      shouldSuppressCookieConsent({
        host: 'fieseros.com',
        pathname: '/cookie-policy',
        search: '',
      }),
    ).toBe(true);
    expect(
      shouldSuppressCookieConsent({
        host: 'bgos.site',
        pathname: '/checkout/razorpay',
        search: '?product=bgos',
      }),
    ).toBe(true);
  });

  it('does not render CookieConsentBanner in DOM when visiting https://bgos.site/fieseros', () => {
    window.history.pushState({}, '', '/fieseros');
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      host: 'bgos.site',
      hostname: 'bgos.site',
      pathname: '/fieseros',
      search: '',
      href: 'https://bgos.site/fieseros',
    } as Location);
    mockUsePathname.mockReturnValue('/fieseros');

    render(<CookieConsentBanner />);
    expect(screen.queryByRole('dialog', { name: /cookie consent/i })).toBeNull();
  });

  it('does not render CookieConsentBanner when the subscriber business page DOM marker is present', () => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      host: 'custombrand.example.com',
      hostname: 'custombrand.example.com',
      pathname: '/',
      search: '',
      href: 'https://custombrand.example.com/',
    } as Location);
    mockUsePathname.mockReturnValue('/');

    render(
      <div data-subscriber-business-page="true" className="contents">
        <div>Subscriber Storefront</div>
        <CookieConsentBanner />
      </div>,
    );
    expect(screen.queryByRole('dialog', { name: /cookie consent/i })).toBeNull();
  });

  it('renders CookieConsentBanner on the main fieseros.com landing page for first-time visitors', () => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      host: 'fieseros.com',
      hostname: 'fieseros.com',
      pathname: '/',
      search: '',
      href: 'https://fieseros.com/',
    } as Location);
    mockUsePathname.mockReturnValue('/');

    render(<CookieConsentBanner />);
    expect(screen.getByRole('dialog', { name: /cookie consent/i })).toBeInTheDocument();
  });

  it('keeps rewriting https://bgos.site/fieseros cleanly to /b/fieseros in proxy', async () => {
    const req = new NextRequest('https://bgos.site/fieseros', {
      headers: { host: 'bgos.site' },
    });
    const res = await proxy(req);
    expect(res.headers.get('x-middleware-rewrite')).toContain('/b/fieseros');
  });
});
