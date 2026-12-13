import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BGOS_DOWNLOAD_URL,
  DEFAULT_BGOS_IOS_APP_STORE_URL,
  DEFAULT_BGOS_PLAY_STORE_URL,
  buildBgosOpenHandoffConfig,
  resolveBgosDownloadTarget,
} from './open-handoff';
import { renderBgosGrowthSequenceEmail } from '../emails/bgos/growth-sequence';

describe('BGOS app store auto-detect download & emailer links', () => {
  it('routes iOS User-Agents to App Store and Android User-Agents to Google Play', () => {
    const iosTarget = resolveBgosDownloadTarget({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
    });
    expect(iosTarget.platform).toBe('ios');
    expect(iosTarget.storeUrl).toBe(DEFAULT_BGOS_IOS_APP_STORE_URL);

    const androidTarget = resolveBgosDownloadTarget({
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36',
    });
    expect(androidTarget.platform).toBe('android');
    expect(androidTarget.storeUrl).toBe(DEFAULT_BGOS_PLAY_STORE_URL);

    const desktopTarget = resolveBgosDownloadTarget({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    });
    expect(desktopTarget.platform).toBe('desktop');
    expect(desktopTarget.storeUrl).toBeNull();

    const handoffIos = buildBgosOpenHandoffConfig({
      view: 'dashboard',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
    });
    expect(handoffIos.storeUrl).toBe(DEFAULT_BGOS_IOS_APP_STORE_URL);
  });

  it('includes auto-detect /download link plus iPhone & Android links in growth outreach emails', () => {
    const email = renderBgosGrowthSequenceEmail({
      step: 1,
      businessName: 'Sunrise Bistro',
      city: 'Austin',
      category: 'Restaurant',
      unsubscribeUrl: 'https://bgos.site/api/public/unsubscribe?t=preview',
    });
    expect(email.html).toContain(DEFAULT_BGOS_DOWNLOAD_URL);
    expect(email.html).toContain(DEFAULT_BGOS_IOS_APP_STORE_URL);
    expect(email.html).toContain(DEFAULT_BGOS_PLAY_STORE_URL);
    expect(email.text).toContain(DEFAULT_BGOS_DOWNLOAD_URL);
    expect(email.text).toContain(DEFAULT_BGOS_IOS_APP_STORE_URL);
    expect(email.text).toContain(DEFAULT_BGOS_PLAY_STORE_URL);

    const step3 = renderBgosGrowthSequenceEmail({
      step: 3,
      businessName: 'Sunrise Bistro',
      unsubscribeUrl: 'https://bgos.site/api/public/unsubscribe?t=preview',
    });
    expect(step3.html).toContain('iPhone &amp; Android');
  });

  it('reserves /download in bgos.site proxy routing', () => {
    const proxySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/proxy.ts'), 'utf8');
    expect(proxySrc).toContain("'download'");
  });
});
