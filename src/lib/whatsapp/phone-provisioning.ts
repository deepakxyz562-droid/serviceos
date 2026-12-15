import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';

const OTP_SMS_REGEX = /(?:verification\s*code|whatsapp\s*(?:business\s*)?(?:code|account)|confirmation\s*code|security\s*code|\botp\b|your\s+code\s+is|code:\s*)/i;
const SIX_DIGIT_OTP_REGEX = /\b(\d{3})[-\s]?(\d{3})\b/;

export interface ReceivedSmsOtp {
  code: string;
  formattedCode: string;
  body: string;
  from: string;
  receivedAt: string;
}

export function extractSmsOtpCode(body: string): { code: string; formattedCode: string } | null {
  const clean = String(body || '').trim();
  if (!clean) return null;
  const match = clean.match(SIX_DIGIT_OTP_REGEX);
  if (!match) return null;
  const code = `${match[1]}${match[2]}`;
  return {
    code,
    formattedCode: `${match[1]}-${match[2]}`,
  };
}

export function isAutomatedVerificationSms(from: string, body: string): boolean {
  const trimmedFrom = String(from || '').trim();
  const isAlphanumericSender = trimmedFrom.length > 0 && !/^\+?\d+$/.test(trimmedFrom);
  if (isAlphanumericSender) return true;
  return OTP_SMS_REGEX.test(String(body || ''));
}

export function resolvePublicWebhookBaseUrl(request: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim();
  if (configured && !/localhost|127\.0\.0\.1/i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host')?.split(',')[0]?.trim() ||
    '';
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  if (host && !/localhost|127\.0\.0\.1/i.test(host)) {
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'https://bgos.site';
}

export async function getLatestSmsOtpForNumber(
  tenantId: string,
  phoneNumber: string,
): Promise<ReceivedSmsOtp | null> {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000);

  const otpRow = await db.otpVerification
    .findFirst({
      where: {
        tenantId,
        phone: phoneNumber,
        channel: 'sms',
        createdAt: { gte: cutoff },
      },
      orderBy: { createdAt: 'desc' },
    })
    .catch(() => null);

  const recentSms = await db.inboxMessage
    .findMany({
      where: {
        tenantId,
        channel: 'sms',
        direction: 'inbound',
        createdAt: { gte: cutoff },
      },
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        content: true,
        senderId: true,
        metadataJson: true,
        createdAt: true,
      },
    })
    .catch(() => []);

  for (const msg of recentSms) {
    let metaTo = '';
    if (msg.metadataJson) {
      try {
        const meta = JSON.parse(msg.metadataJson) as { to?: string };
        metaTo = typeof meta.to === 'string' ? meta.to : '';
      } catch {
        metaTo = '';
      }
    }
    if (metaTo && metaTo !== phoneNumber) continue;
    const extracted = extractSmsOtpCode(msg.content);
    if (extracted) {
      return {
        code: extracted.code,
        formattedCode: extracted.formattedCode,
        body: msg.content,
        from: msg.senderId || 'Meta / WhatsApp',
        receivedAt: msg.createdAt.toISOString(),
      };
    }
  }

  if (otpRow) {
    const clean = otpRow.otpCode.replace(/\D/g, '');
    return {
      code: clean,
      formattedCode: clean.length === 6 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean,
      body: `Verification code: ${otpRow.otpCode}`,
      from: 'Meta / WhatsApp',
      receivedAt: otpRow.createdAt.toISOString(),
    };
  }

  return null;
}

export const WHATSAPP_INSTANT_COUNTRIES = [
  { code: 'US', name: 'United States', dialCode: '+1', monthlyUsd: 5 },
  { code: 'CA', name: 'Canada', dialCode: '+1', monthlyUsd: 5 },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', monthlyUsd: 5 },
  { code: 'AU', name: 'Australia', dialCode: '+61', monthlyUsd: 6 },
] as const;
