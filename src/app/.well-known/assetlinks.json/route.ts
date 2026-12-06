import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Verified SHA-256 signing certificate fingerprints for BGOS (`com.fieseros.bgos`):
 *  - Google Play App Signing (hybrid classical, deployment, hybrid PQC)
 *  - Upload / EAS release keystore
 * Additional fingerprints can be appended via `BGOS_ANDROID_SHA256_CERT_FINGERPRINTS`.
 */
export const DEFAULT_BGOS_ANDROID_SHA256_FINGERPRINTS = [
  'D1:16:3E:30:58:EF:7C:DA:B7:E1:33:8D:BA:32:63:67:7B:5E:09:1B:47:94:0D:3C:5B:88:3D:D4:93:3C:35:F6',
  '48:B1:BD:59:2C:64:C7:AE:56:7B:23:50:10:E9:6E:E9:C9:97:75:E6:3C:D9:6F:D0:16:E2:34:CD:FF:50:25:CC',
  '51:9E:67:3B:08:D4:54:FB:BC:31:59:E2:61:5A:76:05:5A:E2:ED:D7:1A:C2:A2:F2:71:E7:68:4A:A4:D9:93:A7',
  'A9:EC:80:36:4E:8C:56:CD:67:C5:66:1D:4F:90:63:FB:3A:01:98:5F:28:86:E8:9D:A8:37:00:92:48:97:C7:25',
] as const;

/**
 * Android App Links Digital Asset Links manifest for BGOS (com.fieseros.bgos).
 * Configure BGOS_ANDROID_SHA256_CERT_FINGERPRINTS (comma-separated SHA-256 hex) in server env
 * to append additional signing certificates beyond the verified defaults.
 */
export async function GET() {
  const raw = process.env.BGOS_ANDROID_SHA256_CERT_FINGERPRINTS || '';
  const envFingerprints = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  const fingerprints = Array.from(
    new Set([...DEFAULT_BGOS_ANDROID_SHA256_FINGERPRINTS, ...envFingerprints]),
  );

  const payload = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.fieseros.bgos',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];

  return NextResponse.json(payload, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
