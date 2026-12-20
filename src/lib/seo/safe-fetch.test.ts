import { describe, expect, it } from 'vitest';
import { cache } from '@/lib/cache';
import { isPrivateIpAddress } from './safe-fetch';

describe('seo audit fixes (cache.delete + IPv6 safe-fetch)', () => {
  it('supports cache.delete() as an alias for cache.invalidate()', () => {
    cache.set('seo_audit:test_tenant', { ok: true }, 10_000);
    expect(cache.get('seo_audit:test_tenant')).toEqual({ ok: true });
    expect(cache.delete('seo_audit:test_tenant')).toBe(true);
    expect(cache.get('seo_audit:test_tenant')).toBeUndefined();
  });

  it('allows public IPv6 addresses while blocking private IPv4 and IPv6 ranges', () => {
    expect(isPrivateIpAddress('2404:6800:4002:829::200e')).toBe(false);
    expect(isPrivateIpAddress('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateIpAddress('142.250.193.78')).toBe(false);

    expect(isPrivateIpAddress('::1')).toBe(true);
    expect(isPrivateIpAddress('fe80::1')).toBe(true);
    expect(isPrivateIpAddress('fc00::1')).toBe(true);
    expect(isPrivateIpAddress('fd12:3456:789a::1')).toBe(true);
    expect(isPrivateIpAddress('127.0.0.1')).toBe(true);
    expect(isPrivateIpAddress('10.0.0.5')).toBe(true);
    expect(isPrivateIpAddress('192.168.1.1')).toBe(true);
    expect(isPrivateIpAddress('::ffff:127.0.0.1')).toBe(true);
  });
});
