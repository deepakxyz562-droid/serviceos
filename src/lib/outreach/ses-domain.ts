import {
  CreateEmailIdentityCommand,
  GetAccountCommand,
  GetEmailIdentityCommand,
  PutEmailIdentityMailFromAttributesCommand,
  SESv2Client,
} from '@aws-sdk/client-sesv2';
import { db } from '@/lib/db';
import { resolveFallbackTenantId } from '@/lib/tenant-resolver';

export interface SesDnsRecord {
  purpose: string;
  type: 'CNAME' | 'MX' | 'TXT';
  name: string;
  value: string;
  priority?: number;
}

export interface SesDomainStatus {
  domain: string;
  region: string;
  verifiedForSending: boolean;
  verificationStatus: string;
  dkimStatus: string;
  dkimTokens: string[];
  mailFromDomain: string | null;
  mailFromStatus: string;
  productionAccess: boolean;
  max24HourSend: number;
  maxSendRate: number;
  sentLast24Hours: number;
  dnsRecords: SesDnsRecord[];
}

function getSesCredentials(): {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
} {
  const region = (process.env.SES_REGION || process.env.AWS_REGION || 'us-east-1').trim();
  const accessKeyId = (process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (
    process.env.SES_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY ||
    ''
  ).trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('AWS SES credentials (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY) are not configured.');
  }
  return { region, accessKeyId, secretAccessKey };
}

export function normalizeDomainName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/[^a-z0-9.-]/g, '');
}

export function buildSesDnsRecords(
  domain: string,
  region: string,
  dkimTokens: string[],
  mailFromDomain?: string | null,
): SesDnsRecord[] {
  const records: SesDnsRecord[] = dkimTokens.map((token, idx) => ({
    purpose: `DKIM Verification #${idx + 1}`,
    type: 'CNAME',
    name: `${token}._domainkey.${domain}`,
    value: `${token}.dkim.amazonses.com`,
  }));

  const effectiveMailFrom = mailFromDomain || `mail.${domain}`;
  records.push({
    purpose: 'Custom MAIL FROM (MX)',
    type: 'MX',
    name: effectiveMailFrom,
    value: `feedback-smtp.${region}.amazonses.com`,
    priority: 10,
  });
  records.push({
    purpose: 'Custom MAIL FROM (SPF)',
    type: 'TXT',
    name: effectiveMailFrom,
    value: 'v=spf1 include:amazonses.com ~all',
  });
  records.push({
    purpose: 'Root Domain SPF',
    type: 'TXT',
    name: domain,
    value: 'v=spf1 include:amazonses.com ~all',
  });
  records.push({
    purpose: 'DMARC Policy',
    type: 'TXT',
    name: `_dmarc.${domain}`,
    value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}; pct=100; adkim=r; aspf=r`,
  });

  return records;
}

export async function inspectOrRegisterSesDomain(
  rawDomain: string,
  options?: { createIfMissing?: boolean; mailFromSubdomain?: string },
): Promise<SesDomainStatus> {
  const domain = normalizeDomainName(rawDomain);
  if (!domain || !domain.includes('.')) {
    throw new Error('Enter a valid domain name (e.g. tryfieseros.io).');
  }

  const { region, accessKeyId, secretAccessKey } = getSesCredentials();
  const client = new SESv2Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });

  const mailFromDomain = `${(options?.mailFromSubdomain || 'mail').replace(/[^a-z0-9-]/gi, '')}.${domain}`;

  let identity: any = null;
  try {
    identity = await client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
  } catch (err: any) {
    if (options?.createIfMissing === false) {
      throw err;
    }
    await client.send(new CreateEmailIdentityCommand({ EmailIdentity: domain }));
    try {
      await client.send(
        new PutEmailIdentityMailFromAttributesCommand({
          EmailIdentity: domain,
          MailFromDomain: mailFromDomain,
          BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
        }),
      );
    } catch {
      // non-fatal
    }
    identity = await client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
  }

  if (options?.createIfMissing !== false && !identity?.MailFromAttributes?.MailFromDomain) {
    try {
      await client.send(
        new PutEmailIdentityMailFromAttributesCommand({
          EmailIdentity: domain,
          MailFromDomain: mailFromDomain,
          BehaviorOnMxFailure: 'USE_DEFAULT_VALUE',
        }),
      );
      identity = await client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
    } catch {
      // non-fatal
    }
  }

  const account = await client.send(new GetAccountCommand({})).catch(() => null);
  const dkimTokens = Array.isArray(identity?.DkimAttributes?.Tokens)
    ? identity.DkimAttributes.Tokens.map(String)
    : [];
  const activeMailFrom = identity?.MailFromAttributes?.MailFromDomain || mailFromDomain;

  return {
    domain,
    region,
    verifiedForSending: Boolean(identity?.VerifiedForSendingStatus),
    verificationStatus: String(identity?.VerificationStatus || 'PENDING'),
    dkimStatus: String(identity?.DkimAttributes?.Status || 'PENDING'),
    dkimTokens,
    mailFromDomain: activeMailFrom,
    mailFromStatus: String(identity?.MailFromAttributes?.MailFromDomainStatus || 'PENDING'),
    productionAccess: Boolean(account?.ProductionAccessEnabled),
    max24HourSend: Number(account?.SendQuota?.Max24HourSend ?? 0),
    maxSendRate: Number(account?.SendQuota?.MaxSendRate ?? 0),
    sentLast24Hours: Number(account?.SendQuota?.SentLast24Hours ?? 0),
    dnsRecords: buildSesDnsRecords(domain, region, dkimTokens, activeMailFrom),
  };
}

/**
 * Creates or updates a platform marketing EmailProvider for a verified SES domain
 * (using the environment AWS SES credentials so SuperAdmin doesn't need to re-enter keys).
 */
export async function ensurePlatformSesEmailProvider(input: {
  domain: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
}) {
  const domain = normalizeDomainName(input.domain);
  const fromEmail = (input.fromEmail || `hello@${domain}`).trim().toLowerCase();
  const fromName = (input.fromName || 'BGOS Growth Team').trim();
  const replyTo = (input.replyTo || fromEmail).trim().toLowerCase();
  const { region, accessKeyId, secretAccessKey } = getSesCredentials();

  const existing = await db.emailProvider.findFirst({
    where: {
      providerType: 'ses',
      isPlatform: true,
      fromEmail: { equals: fromEmail, mode: 'insensitive' },
    },
  });

  const configJson = JSON.stringify({
    region,
    accessKeyId,
    secretAccessKey,
  });

  if (existing) {
    return db.emailProvider.update({
      where: { id: existing.id },
      data: {
        fromName,
        replyTo,
        status: 'active',
        configJson,
        usageType: 'marketing',
      },
    });
  }

  let tenantId = await resolveFallbackTenantId({ isSuperAdmin: true });
  if (!tenantId) {
    const firstActive = await db.tenant.findFirst({
      where: { suspendedAt: null },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    tenantId = firstActive?.id || null;
  }
  if (!tenantId) {
    throw new Error('Unable to resolve platform tenant for SES provider creation.');
  }
  return db.emailProvider.create({
    data: {
      name: `AWS SES (${domain})`,
      providerType: 'ses',
      status: 'active',
      configJson,
      fromName,
      fromEmail,
      replyTo,
      usageType: 'marketing',
      isPlatform: true,
      isDefaultTransactional: false,
      isDefaultMarketing: false,
      tenantId,
    },
  });
}
