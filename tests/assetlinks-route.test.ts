import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_BGOS_ANDROID_SHA256_FINGERPRINTS,
  GET,
} from '@/app/.well-known/assetlinks.json/route';

describe('GET /.well-known/assetlinks.json', () => {
  const originalEnv = process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS;
    } else {
      process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS = originalEnv;
    }
  });

  it('returns the Digital Asset Links manifest with Play App Signing and upload fingerprints by default', async () => {
    delete process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS;
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0]).toEqual({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.fieseros.bgos',
        sha256_cert_fingerprints: [...DEFAULT_BGOS_ANDROID_SHA256_FINGERPRINTS],
      },
    });
  });

  it('merges and deduplicates extra fingerprints from BGOS_ANDROID_SHA256_CERT_FINGERPRINTS', async () => {
    process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS =
      'd1:16:3e:30:58:ef:7c:da:b7:e1:33:8d:ba:32:63:67:7b:5e:09:1b:47:94:0d:3c:5b:88:3d:d4:93:3c:35:f6, AA:BB:CC:DD ';
    const response = await GET();
    const body = await response.json();

    expect(body[0].target.sha256_cert_fingerprints).toHaveLength(
      DEFAULT_BGOS_ANDROID_SHA256_FINGERPRINTS.length + 1,
    );
    expect(body[0].target.sha256_cert_fingerprints).toContain('AA:BB:CC:DD');
  });
});
