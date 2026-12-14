import { describe, expect, it } from 'vitest';
import { resolveMetaPublishingCallbackUrl } from '@/lib/oauth/meta-redirect';

describe('resolveMetaPublishingCallbackUrl', () => {
  it('ignores shared facebook callback path when resolving instagram callback URL', () => {
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/instagram/callback',
      credRedirectUri: 'https://bgos.site/api/oauth/facebook/callback',
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://bgos.site',
    });
    expect(url).toBe('https://bgos.site/api/oauth/instagram/callback');
  });

  it('ignores stale legacy origin when explicitOriginHost is https://bgos.site', () => {
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/instagram/callback',
      credRedirectUri: 'https://fieseros.com/api/oauth/instagram/callback',
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://bgos.site',
    });
    expect(url).toBe('https://bgos.site/api/oauth/instagram/callback');
  });

  it('keeps matching credRedirectUri when host and callback path match', () => {
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/instagram/callback',
      credRedirectUri: 'https://bgos.site/api/oauth/instagram/callback',
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://fieseros.com',
    });
    expect(url).toBe('https://bgos.site/api/oauth/instagram/callback');
  });

  it('ignores custom app schemes in explicitOriginHost and falls back cleanly', () => {
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/facebook/callback',
      credRedirectUri: null,
      explicitOriginHost: 'bgos://gbp-callback',
      fallbackAppUrl: 'https://bgos.site/',
    });
    expect(url).toBe('https://bgos.site/api/oauth/facebook/callback');
  });
});
