import { afterEach, describe, expect, it } from 'vitest';
import { normalizeHttpOrigin, resolveMetaPublishingCallbackUrl } from './meta-redirect';

describe('resolveMetaPublishingCallbackUrl', () => {
  const originalEnv = process.env.META_OAUTH_CALLBACK_ORIGIN;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.META_OAUTH_CALLBACK_ORIGIN;
    } else {
      process.env.META_OAUTH_CALLBACK_ORIGIN = originalEnv;
    }
  });

  it('prefers explicit credRedirectUri across different origin hosts when path matches', () => {
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/instagram/callback',
      credRedirectUri: 'https://fieseros.com/api/oauth/instagram/callback',
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://bgos.site',
    });
    expect(url).toBe('https://fieseros.com/api/oauth/instagram/callback');
  });

  it('uses META_OAUTH_CALLBACK_ORIGIN when credRedirectUri is not set', () => {
    process.env.META_OAUTH_CALLBACK_ORIGIN = 'https://fieseros.com';
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/instagram/callback',
      credRedirectUri: null,
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://bgos.site',
    });
    expect(url).toBe('https://fieseros.com/api/oauth/instagram/callback');
  });

  it('falls back to explicitOriginHost when no canonical override is configured', () => {
    delete process.env.META_OAUTH_CALLBACK_ORIGIN;
    const url = resolveMetaPublishingCallbackUrl({
      expectedCallbackPath: '/api/oauth/facebook/callback',
      credRedirectUri: null,
      explicitOriginHost: 'https://bgos.site',
      fallbackAppUrl: 'https://fieseros.com',
    });
    expect(url).toBe('https://bgos.site/api/oauth/facebook/callback');
  });

  it('validates HTTP origins safely', () => {
    expect(normalizeHttpOrigin('https://bgos.site/app')).toBe('https://bgos.site');
    expect(normalizeHttpOrigin('bgos://callback')).toBeNull();
  });
});
