import { describe, it, expect } from 'vitest';
import { getPublicOrigin, isInternalBindHost } from '@/lib/brand';

describe('isInternalBindHost', () => {
  it('detects 0.0.0.0 and IPv6 wildcard bind addresses with or without ports', () => {
    expect(isInternalBindHost('0.0.0.0')).toBe(true);
    expect(isInternalBindHost('0.0.0.0:3000')).toBe(true);
    expect(isInternalBindHost('::')).toBe(true);
    expect(isInternalBindHost('[::]:3000')).toBe(true);
    expect(isInternalBindHost('')).toBe(true);
    expect(isInternalBindHost(null)).toBe(true);
  });

  it('allows public hostnames and localhost', () => {
    expect(isInternalBindHost('bgos.site')).toBe(false);
    expect(isInternalBindHost('fieseros.com')).toBe(false);
    expect(isInternalBindHost('localhost:3000')).toBe(false);
    expect(isInternalBindHost('127.0.0.1:3000')).toBe(false);
  });
});

describe('getPublicOrigin', () => {
  it('prefers x-forwarded-host over internal 0.0.0.0:3000 request.url', () => {
    const req = {
      url: 'https://0.0.0.0:3000/api/bgos/mobile-auth/handoff?ticket=abc',
      headers: new Headers({
        'x-forwarded-host': 'bgos.site',
        'x-forwarded-proto': 'https',
        host: '0.0.0.0:3000',
      }),
    };
    expect(getPublicOrigin(req, 'https://bgos.site')).toBe('https://bgos.site');
  });

  it('uses the first value when forwarded headers contain proxy chains', () => {
    const req = {
      url: 'http://0.0.0.0:3000/api/auth/google',
      headers: new Headers({
        'x-forwarded-host': 'bgos.site, internal-lb.local',
        'x-forwarded-proto': 'https, http',
      }),
    };
    expect(getPublicOrigin(req)).toBe('https://bgos.site');
  });

  it('falls back to fallbackOrigin when only 0.0.0.0:3000 is present', () => {
    const req = {
      url: 'https://0.0.0.0:3000/api/bgos/mobile-auth/handoff',
      headers: new Headers({
        host: '0.0.0.0:3000',
        'x-forwarded-proto': 'https',
      }),
    };
    expect(getPublicOrigin(req, 'https://bgos.site')).toBe('https://bgos.site');
  });

  it('preserves http://localhost:3000 in local dev', () => {
    const req = {
      url: 'http://localhost:3000/api/bgos/mobile-auth/handoff',
      headers: new Headers({
        host: 'localhost:3000',
      }),
    };
    expect(getPublicOrigin(req, 'https://bgos.site')).toBe('http://localhost:3000');
  });
});
