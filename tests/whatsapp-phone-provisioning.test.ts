import { describe, expect, it } from 'vitest';
import {
  extractSmsOtpCode,
  isAutomatedVerificationSms,
  resolvePublicWebhookBaseUrl,
} from '@/lib/whatsapp/phone-provisioning';

describe('WhatsApp phone provisioning & OTP helpers', () => {
  it('extracts 6-digit hyphenated and plain Meta verification codes from SMS body', () => {
    expect(extractSmsOtpCode('Your WhatsApp Business code is 482-910. Do not share it.')).toEqual({
      code: '482910',
      formattedCode: '482-910',
    });

    expect(extractSmsOtpCode('Your verification code is 739204')).toEqual({
      code: '739204',
      formattedCode: '739-204',
    });

    expect(extractSmsOtpCode('Hi, can I book a slot tomorrow?')).toBeNull();
  });

  it('detects Meta/WhatsApp verification SMS and alphanumeric senders so AI auto-reply skips them', () => {
    expect(isAutomatedVerificationSms('WhatsApp', 'Your code is 123-456')).toBe(true);
    expect(isAutomatedVerificationSms('+14155551212', 'Your WhatsApp Business verification code is 991-002')).toBe(true);
    expect(isAutomatedVerificationSms('+14155551212', 'Hi, what are your opening hours?')).toBe(false);
  });

  it('resolves non-localhost HTTPS base URL from request headers when APP_URL is unset/local', () => {
    const prevApp = process.env.NEXT_PUBLIC_APP_URL;
    const prevUrl = process.env.APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
    delete process.env.APP_URL;

    const fakeReq = {
      headers: new Headers({
        'x-forwarded-host': 'bgos.site',
        'x-forwarded-proto': 'https',
      }),
    } as any;

    expect(resolvePublicWebhookBaseUrl(fakeReq)).toBe('https://bgos.site');

    process.env.NEXT_PUBLIC_APP_URL = prevApp;
    if (prevUrl !== undefined) process.env.APP_URL = prevUrl;
  });
});
