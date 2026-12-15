import nodemailer from 'nodemailer';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { db } from '@/lib/db';
import {
  createUnsubscribeToken,
  injectTracking,
  publicBaseUrl,
  unsubscribeUrl,
} from '@/lib/email-consent';
import { emailProviderToSmtpConfig, sendEmail } from '@/lib/email-send';
import {
  BGOS_GROWTH_SEQUENCE_STEPS,
  type BgosBusinessSegment,
  classifyBusinessCategory,
  renderBgosGrowthSequenceEmail,
} from '@/lib/emails/bgos/growth-sequence';
import { isDeliverableEmail } from '@/lib/emails/bgos/templates';
import {
  DAY_MS,
  healthPause,
  normalizeEmail,
  validEmail,
} from '@/lib/outreach/policy';
import { resolveFallbackTenantId } from '@/lib/tenant-resolver';

export const BGOS_GROWTH_CAMPAIGN_TYPE = 'bgos_growth_email';
export const BGOS_GROWTH_CAMPAIGN_NAME = 'BGOS International Local Business Growth';

export interface BgosGrowthCampaignConfig {
  pilotLimit: number;
  dailyLimit: number;
  batchSize: number;
  stepDelaysDays: number[];
  fromEmail: string;
  fromName: string;
  replyTo: string;
  providerId: string | null;
  configurationSet: string | null;
  permissionConfirmed: boolean;
  permissionNote: string;
  promoBannerImageUrl: string;
  trackingBaseUrl: string;
  auditUrl: string;
  signupUrl: string;
  demoUrl: string;
  regularPriceUsd: number;
  launchPriceUsd: number;
  trialDays: number;
  subjectOverrides: Record<string, string>;
  customIntroOverrides: Record<string, string>;
  autoPausedReason?: string | null;
  lastRunAt?: string | null;
  lastImportAt?: string | null;
  lastImportSummary?: {
    totalRows: number;
    accepted: number;
    duplicates: number;
    invalid: number;
    suppressed: number;
    roleSkipped: number;
  } | null;
}

export const DEFAULT_BGOS_GROWTH_CONFIG: BgosGrowthCampaignConfig = {
  pilotLimit: 100000,
  dailyLimit: 500,
  batchSize: 25,
  stepDelaysDays: [0, 2, 4, 7, 10],
  fromEmail: 'hello@tryfieseros.io',
  fromName: 'BGOS Growth Team',
  replyTo: 'hello@tryfieseros.io',
  providerId: null,
  configurationSet: null,
  permissionConfirmed: false,
  permissionNote: '',
  promoBannerImageUrl: '',
  trackingBaseUrl: 'https://bgos.site',
  auditUrl: 'https://bgos.site?region=international#audit',
  signupUrl: 'https://bgos.site?region=international#pricing',
  demoUrl: 'https://bgos.site?region=international#how-it-works',
  regularPriceUsd: 19,
  launchPriceUsd: 16,
  trialDays: 7,
  subjectOverrides: {},
  customIntroOverrides: {},
  autoPausedReason: null,
  lastRunAt: null,
  lastImportAt: null,
  lastImportSummary: null,
};

export interface ParsedGrowthCsvRow {
  email: string;
  businessName: string;
  category: string;
  segmentKey: BgosBusinessSegment;
  segmentLabel: string;
  priority: number;
  city: string;
  state: string;
  country: string;
  phone: string;
  website: string;
  gbpUrl: string;
}

export interface ParseGrowthCsvResult {
  rows: ParsedGrowthCsvRow[];
  totalRows: number;
  invalid: number;
  duplicatesInCsv: number;
  roleSkipped: number;
  segmentCounts: Record<string, number>;
}

const ROLE_LOCAL_PART_RE =
  /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce|bounces|abuse|spam|unsubscribe)$/i;

export function parseBgosGrowthConfig(rawJson?: string | null): BgosGrowthCampaignConfig {
  let parsed: Record<string, unknown> = {};
  if (rawJson) {
    try {
      const obj = JSON.parse(rawJson);
      if (obj && typeof obj === 'object') parsed = obj as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  const num = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  const str = (val: unknown, fallback: string) =>
    typeof val === 'string' && val.trim() ? val.trim() : fallback;

  const rawDelays = Array.isArray(parsed.stepDelaysDays)
    ? parsed.stepDelaysDays.map((v, idx) =>
        num(v, DEFAULT_BGOS_GROWTH_CONFIG.stepDelaysDays[idx] ?? idx * 2, 0, 60),
      )
    : [...DEFAULT_BGOS_GROWTH_CONFIG.stepDelaysDays];
  while (rawDelays.length < 5) {
    rawDelays.push(DEFAULT_BGOS_GROWTH_CONFIG.stepDelaysDays[rawDelays.length] ?? 10);
  }

  const cleanRecord = (val: unknown): Record<string, string> => {
    if (!val || typeof val !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    return out;
  };

  return {
    pilotLimit: num(parsed.pilotLimit, DEFAULT_BGOS_GROWTH_CONFIG.pilotLimit, 1, 100000),
    dailyLimit: num(parsed.dailyLimit, DEFAULT_BGOS_GROWTH_CONFIG.dailyLimit, 1, 50000),
    batchSize: num(parsed.batchSize, DEFAULT_BGOS_GROWTH_CONFIG.batchSize, 1, 200),
    stepDelaysDays: rawDelays.slice(0, 5),
    fromEmail: str(parsed.fromEmail, DEFAULT_BGOS_GROWTH_CONFIG.fromEmail),
    fromName: str(parsed.fromName, DEFAULT_BGOS_GROWTH_CONFIG.fromName),
    replyTo: str(parsed.replyTo, DEFAULT_BGOS_GROWTH_CONFIG.replyTo),
    providerId:
      typeof parsed.providerId === 'string' && parsed.providerId.trim()
        ? parsed.providerId.trim()
        : null,
    configurationSet:
      typeof parsed.configurationSet === 'string' && parsed.configurationSet.trim()
        ? parsed.configurationSet.trim()
        : null,
    permissionConfirmed: Boolean(parsed.permissionConfirmed),
    permissionNote: typeof parsed.permissionNote === 'string' ? parsed.permissionNote.trim() : '',
    promoBannerImageUrl:
      typeof parsed.promoBannerImageUrl === 'string' ? parsed.promoBannerImageUrl.trim() : '',
    trackingBaseUrl: str(parsed.trackingBaseUrl, DEFAULT_BGOS_GROWTH_CONFIG.trackingBaseUrl),
    auditUrl: str(parsed.auditUrl, DEFAULT_BGOS_GROWTH_CONFIG.auditUrl),
    signupUrl: str(parsed.signupUrl, DEFAULT_BGOS_GROWTH_CONFIG.signupUrl),
    demoUrl: str(parsed.demoUrl, DEFAULT_BGOS_GROWTH_CONFIG.demoUrl),
    regularPriceUsd: num(parsed.regularPriceUsd, DEFAULT_BGOS_GROWTH_CONFIG.regularPriceUsd, 1, 999),
    launchPriceUsd: num(parsed.launchPriceUsd, DEFAULT_BGOS_GROWTH_CONFIG.launchPriceUsd, 1, 999),
    trialDays: num(parsed.trialDays, DEFAULT_BGOS_GROWTH_CONFIG.trialDays, 0, 90),
    subjectOverrides: cleanRecord(parsed.subjectOverrides),
    customIntroOverrides: cleanRecord(parsed.customIntroOverrides),
    autoPausedReason:
      typeof parsed.autoPausedReason === 'string' && parsed.autoPausedReason.trim()
        ? parsed.autoPausedReason.trim()
        : null,
    lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
    lastImportAt: typeof parsed.lastImportAt === 'string' ? parsed.lastImportAt : null,
    lastImportSummary:
      parsed.lastImportSummary && typeof parsed.lastImportSummary === 'object'
        ? (parsed.lastImportSummary as BgosGrowthCampaignConfig['lastImportSummary'])
        : null,
  };
}

/** RFC 4180 CSV parser supporting quoted commas, newlines, and escaped quotes. */
function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const cleanText = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function normalizeHeaderName(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = record[alias];
    if (val && val.trim()) return val.trim();
  }
  return '';
}

export function normalizeGrowthRows(
  rawObjects: Array<Record<string, unknown>>,
): ParseGrowthCsvResult {
  const seen = new Set<string>();
  const rows: ParsedGrowthCsvRow[] = [];
  const segmentCounts: Record<string, number> = {};
  let invalid = 0;
  let duplicatesInCsv = 0;
  let roleSkipped = 0;

  for (const item of rawObjects) {
    const normalizedRecord: Record<string, string> = {};
    for (const [key, val] of Object.entries(item)) {
      if (val === null || val === undefined) continue;
      normalizedRecord[normalizeHeaderName(key)] = String(val).trim();
    }

    const rawEmail = pickField(normalizedRecord, [
      'email',
      'emailaddress',
      'businessemail',
      'contactemail',
      'workemail',
      'mail',
      'e_mail',
    ]);
    const email = normalizeEmail(rawEmail);
    if (!email || !validEmail(email)) {
      invalid++;
      continue;
    }

    const localPart = email.split('@')[0] || '';
    if (ROLE_LOCAL_PART_RE.test(localPart)) {
      roleSkipped++;
      continue;
    }

    if (seen.has(email)) {
      duplicatesInCsv++;
      continue;
    }
    seen.add(email);

    const businessName =
      pickField(normalizedRecord, [
        'businessname',
        'company',
        'companyname',
        'name',
        'storename',
        'title',
        'organization',
      ]) || 'Local Business';
    const category = pickField(normalizedRecord, [
      'category',
      'businesscategory',
      'industry',
      'type',
      'niche',
      'primarycategory',
    ]);
    const city = pickField(normalizedRecord, ['city', 'town', 'locality', 'area']);
    const state = pickField(normalizedRecord, ['state', 'region', 'province']);
    const country = pickField(normalizedRecord, ['country', 'countrycode']);
    const phone = pickField(normalizedRecord, [
      'phone',
      'phonenumber',
      'mobile',
      'telephone',
      'contactnumber',
    ]);
    const website = pickField(normalizedRecord, ['website', 'url', 'domain', 'site']);
    const gbpUrl = pickField(normalizedRecord, [
      'gbpurl',
      'googlebusinessurl',
      'googlemapsurl',
      'mapsurl',
      'placeurl',
      'googleurl',
    ]);

    const seg = classifyBusinessCategory(category, businessName);
    segmentCounts[seg.key] = (segmentCounts[seg.key] || 0) + 1;

    rows.push({
      email,
      businessName,
      category,
      segmentKey: seg.key,
      segmentLabel: seg.label,
      priority: seg.priority,
      city,
      state,
      country,
      phone,
      website,
      gbpUrl,
    });
  }

  return {
    rows,
    totalRows: rawObjects.length,
    invalid,
    duplicatesInCsv,
    roleSkipped,
    segmentCounts,
  };
}

export function parseBgosGrowthCsvText(csvText: string): ParseGrowthCsvResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      rows: [],
      totalRows: 0,
      invalid: 0,
      duplicatesInCsv: 0,
      roleSkipped: 0,
      segmentCounts: {},
    };
  }

  const headers = matrix[0];
  const objects: Array<Record<string, unknown>> = [];
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = cells[c] ?? '';
    }
    objects.push(obj);
  }

  return normalizeGrowthRows(objects);
}

export async function getOrCreateGrowthCampaign(createdById?: string | null) {
  const existing = await db.campaign.findFirst({
    where: { type: BGOS_GROWTH_CAMPAIGN_TYPE },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) {
    return existing;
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
    throw new Error('Unable to resolve platform tenant for growth campaign.');
  }
  return db.campaign.create({
    data: {
      name: BGOS_GROWTH_CAMPAIGN_NAME,
      description:
        'International 5-email BGOS Local Business Growth Sequence via AWS SES (tryfieseros.io).',
      type: BGOS_GROWTH_CAMPAIGN_TYPE,
      status: 'draft',
      audienceType: 'external_csv',
      audienceFiltersJson: JSON.stringify(DEFAULT_BGOS_GROWTH_CONFIG),
      messageContent: JSON.stringify(
        BGOS_GROWTH_SEQUENCE_STEPS.map((s) => ({
          step: s.step,
          dayOffset: s.dayOffset,
          name: s.name,
          subject: s.defaultSubject,
        })),
      ),
      channel: 'email',
      tenantId,
      createdById: createdById || null,
    },
  });
}

export async function updateGrowthCampaignConfig(
  campaignId: string,
  patch: Partial<BgosGrowthCampaignConfig> & { status?: string },
) {
  const campaign = await db.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) throw new Error('Growth campaign not found.');

  const current = parseBgosGrowthConfig(campaign.audienceFiltersJson);
  const { status, ...configPatch } = patch;
  const merged = parseBgosGrowthConfig(
    JSON.stringify({
      ...current,
      ...configPatch,
      subjectOverrides: {
        ...current.subjectOverrides,
        ...(configPatch.subjectOverrides || {}),
      },
      customIntroOverrides: {
        ...current.customIntroOverrides,
        ...(configPatch.customIntroOverrides || {}),
      },
    }),
  );

  if (status === 'running' && !merged.permissionConfirmed) {
    throw new Error(
      'Confirm contact permission / opt-in compliance before activating campaign sending.',
    );
  }

  if (status === 'running') {
    merged.autoPausedReason = null;
  }

  const nextStatus =
    status && ['draft', 'running', 'paused', 'completed'].includes(status)
      ? status
      : campaign.status;

  return db.campaign.update({
    where: { id: campaignId },
    data: {
      status: nextStatus,
      audienceFiltersJson: JSON.stringify(merged),
    },
  });
}

export interface RecipientMetadata {
  businessName: string;
  category: string;
  segmentKey: BgosBusinessSegment;
  segmentLabel: string;
  priority: number;
  city: string;
  state: string;
  country: string;
  website: string;
  gbpUrl: string;
  currentStep: number; // 0 = not started yet, 1..5 = last completed/attempted step
  completed?: boolean;
  nextSendAt?: string | null;
  lastError?: string | null;
}

export function parseRecipientMetadata(raw?: string | null): RecipientMetadata {
  let obj: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  }
  const businessName =
    typeof obj.businessName === 'string' && obj.businessName.trim()
      ? obj.businessName.trim()
      : 'Local Business';
  const category = typeof obj.category === 'string' ? obj.category : '';
  const seg = classifyBusinessCategory(category, businessName);
  const stepNum = Number(obj.currentStep);

  return {
    businessName,
    category,
    segmentKey: (typeof obj.segmentKey === 'string' ? obj.segmentKey : seg.key) as BgosBusinessSegment,
    segmentLabel: typeof obj.segmentLabel === 'string' ? obj.segmentLabel : seg.label,
    priority: Number.isFinite(Number(obj.priority)) ? Number(obj.priority) : seg.priority,
    city: typeof obj.city === 'string' ? obj.city : '',
    state: typeof obj.state === 'string' ? obj.state : '',
    country: typeof obj.country === 'string' ? obj.country : '',
    website: typeof obj.website === 'string' ? obj.website : '',
    gbpUrl: typeof obj.gbpUrl === 'string' ? obj.gbpUrl : '',
    currentStep: Number.isFinite(stepNum) && stepNum >= 0 ? Math.min(5, stepNum) : 0,
    completed: Boolean(obj.completed),
    nextSendAt: typeof obj.nextSendAt === 'string' ? obj.nextSendAt : null,
    lastError: typeof obj.lastError === 'string' ? obj.lastError : null,
  };
}

export async function importGrowthCsvRecipients(
  campaignId: string,
  parsedInput: ParseGrowthCsvResult,
) {
  const rows = parsedInput.rows;
  if (rows.length === 0) {
    return {
      totalRows: parsedInput.totalRows,
      accepted: 0,
      duplicates: parsedInput.duplicatesInCsv,
      invalid: parsedInput.invalid,
      suppressed: 0,
      roleSkipped: parsedInput.roleSkipped,
    };
  }

  // Load existing campaign emails and suppressed emails without exceeding PostgREST GET URL length
  const allEmails = rows.map((r) => r.email);
  const existingMap = await loadCampaignMessageMapByEmails(campaignId, allEmails);
  const existingEmails = new Set<string>(existingMap.keys());
  const suppressedEmails = await loadActiveSuppressedEmailSet(allEmails);

  const nowIso = new Date().toISOString();
  const toInsert: Array<{
    campaignId: string;
    recipientPhone: string;
    recipientName: string;
    recipientEmail: string;
    status: string;
    metadataJson: string;
  }> = [];

  let duplicates = parsedInput.duplicatesInCsv;
  let suppressed = 0;

  for (const row of rows) {
    if (existingEmails.has(row.email)) {
      duplicates++;
      continue;
    }
    if (suppressedEmails.has(row.email)) {
      suppressed++;
      continue;
    }
    existingEmails.add(row.email);

    const metadata: RecipientMetadata = {
      businessName: row.businessName,
      category: row.category,
      segmentKey: row.segmentKey,
      segmentLabel: row.segmentLabel,
      priority: row.priority,
      city: row.city,
      state: row.state,
      country: row.country,
      website: row.website,
      gbpUrl: row.gbpUrl,
      currentStep: 0,
      completed: false,
      nextSendAt: nowIso,
    };

    toInsert.push({
      campaignId,
      recipientPhone: row.phone || '',
      recipientName: row.businessName,
      recipientEmail: row.email,
      status: 'pending',
      metadataJson: JSON.stringify(metadata),
    });
  }

  for (let i = 0; i < toInsert.length; i += 500) {
    const chunk = toInsert.slice(i, i + 500);
    await db.campaignMessage.createMany({ data: chunk });
  }

  const totalRecipients = await db.campaignMessage.count({ where: { campaignId } });
  const campaign = await db.campaign.findUnique({ where: { id: campaignId } });
  const currentConfig = parseBgosGrowthConfig(campaign?.audienceFiltersJson);
  const summary = {
    totalRows: parsedInput.totalRows,
    accepted: toInsert.length,
    duplicates,
    invalid: parsedInput.invalid,
    suppressed,
    roleSkipped: parsedInput.roleSkipped,
  };
  currentConfig.lastImportAt = nowIso;
  currentConfig.lastImportSummary = summary;

  await db.campaign.update({
    where: { id: campaignId },
    data: {
      totalRecipients,
      audienceFiltersJson: JSON.stringify(currentConfig),
    },
  });

  return summary;
}

async function resolveGrowthEmailProvider(preferredId?: string | null) {
  if (preferredId) {
    const exact = await db.emailProvider.findUnique({ where: { id: preferredId } });
    if (exact && exact.status === 'active') return exact;
  }

  const tryfieserosSes = await db.emailProvider.findFirst({
    where: {
      status: 'active',
      providerType: 'ses',
      fromEmail: { contains: 'tryfieseros.io' },
    },
  });
  if (tryfieserosSes) return tryfieserosSes;

  const anySes = await db.emailProvider.findFirst({
    where: { status: 'active', providerType: 'ses' },
    orderBy: [{ isDefaultMarketing: 'desc' }, { isDefaultTransactional: 'desc' }],
  });
  if (anySes) return anySes;

  return db.emailProvider.findFirst({
    where: { status: 'active' },
    orderBy: [{ isDefaultMarketing: 'desc' }, { isDefaultTransactional: 'desc' }],
  });
}

async function dispatchGrowthEmailViaProvider(input: {
  provider: Awaited<ReturnType<typeof resolveGrowthEmailProvider>>;
  config: BgosGrowthCampaignConfig;
  toEmail: string;
  subject: string;
  html: string;
  text: string;
  unsubLink: string;
  campaignId: string;
  messageIdTag: string;
}): Promise<{ messageId: string; providerLabel: string }> {
  const { provider, config } = input;
  const fromEmail = provider?.fromEmail || config.fromEmail;
  const fromName = config.fromName || provider?.fromName || 'BGOS Growth Team';
  const replyTo = config.replyTo || provider?.replyTo || fromEmail;
  const headers = {
    'List-Unsubscribe': `<${input.unsubLink}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };

  if (provider && provider.providerType === 'ses') {
    let providerCfg: Record<string, string> = {};
    try {
      providerCfg = JSON.parse(provider.configJson || '{}');
    } catch {
      providerCfg = {};
    }

    const region = (providerCfg.region || process.env.SES_REGION || process.env.AWS_REGION || 'us-east-1').trim();
    const accessKeyId = (providerCfg.accessKeyId || process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = (
      providerCfg.secretAccessKey ||
      process.env.SES_SECRET_ACCESS_KEY ||
      process.env.AWS_SECRET_ACCESS_KEY ||
      ''
    ).trim();

    if (accessKeyId && secretAccessKey) {
      const client = new SESv2Client({
        region,
        credentials: { accessKeyId, secretAccessKey },
        maxAttempts: 1,
      });
      try {
        const result = await client.send(
          new SendEmailCommand({
            FromEmailAddress: `"${fromName.replace(/["\r\n]/g, '')}" <${fromEmail}>`,
            Destination: { ToAddresses: [input.toEmail] },
            ReplyToAddresses: [replyTo],
            ...(config.configurationSet ? { ConfigurationSetName: config.configurationSet } : {}),
            EmailTags: [
              { Name: 'campaign_id', Value: input.campaignId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) },
              { Name: 'campaign_msg_id', Value: input.messageIdTag.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) },
            ],
            Content: {
              Simple: {
                Subject: { Data: input.subject, Charset: 'UTF-8' },
                Body: {
                  Text: { Data: input.text, Charset: 'UTF-8' },
                  Html: { Data: input.html, Charset: 'UTF-8' },
                },
                Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })),
              },
            },
          }),
          { abortSignal: AbortSignal.timeout(30000) },
        );
        if (!result.MessageId) {
          throw new Error('SES did not return a MessageId.');
        }
        return {
          messageId: result.MessageId,
          providerLabel: `ses-api:${provider.id}`,
        };
      } finally {
        client.destroy();
      }
    }

    const smtp = emailProviderToSmtpConfig(provider);
    if (smtp) {
      const transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        requireTLS: !smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 30000,
      });
      try {
        const res = await transport.sendMail({
          from: { name: fromName, address: fromEmail },
          to: input.toEmail,
          replyTo,
          subject: input.subject,
          text: input.text,
          html: input.html,
          headers: {
            ...headers,
            ...(config.configurationSet
              ? { 'X-SES-CONFIGURATION-SET': config.configurationSet }
              : {}),
          },
        });
        const match = /^250\s+Ok\s+(\S+)/i.exec(res.response || '');
        return {
          messageId: match?.[1] || res.messageId || `smtp-${Date.now()}`,
          providerLabel: `ses-smtp:${provider.id}`,
        };
      } finally {
        transport.close();
      }
    }
  }

  // Fallback via unified sendEmail for Brevo / custom SMTP
  const res = await sendEmail({
    to: input.toEmail,
    subject: input.subject,
    html: input.html,
    text: input.text,
    from: fromEmail,
    fromName,
    replyTo,
    providerId: provider?.id,
    usageType: 'marketing',
    platformMarketing: true,
    skipTenantQuota: true,
    campaignId: input.campaignId,
    trackingBaseUrl: config.trackingBaseUrl,
  });

  if (!res.success) {
    throw new Error(res.error || 'Failed to send growth email via provider.');
  }

  return {
    messageId: res.messageId || `msg-${Date.now()}`,
    providerLabel: res.providerUsed || 'email-send',
  };
}

export async function sendBgosGrowthTestEmail(input: {
  campaignId: string;
  toEmail: string;
  step: 1 | 2 | 3 | 4 | 5;
  businessName?: string;
  city?: string;
  category?: string;
}) {
  const email = normalizeEmail(input.toEmail);
  if (!validEmail(email)) {
    throw new Error('Enter a valid recipient email for test send.');
  }

  const campaign = await db.campaign.findUnique({ where: { id: input.campaignId } });
  if (!campaign) throw new Error('Growth campaign not found.');

  const config = parseBgosGrowthConfig(campaign.audienceFiltersJson);
  const provider = await resolveGrowthEmailProvider(config.providerId);
  if (!provider) {
    throw new Error('No active EmailProvider found. Save your tryfieseros.io AWS SES provider first.');
  }

  const baseUrl = publicBaseUrl(config.trackingBaseUrl);
  const unsubLink = `${baseUrl}/api/public/unsubscribe?t=test-preview`;
  const rendered = renderBgosGrowthSequenceEmail({
    step: input.step,
    businessName: input.businessName || 'Sunrise Bistro',
    city: input.city || 'Austin',
    category: input.category || 'Restaurant',
    unsubscribeUrl: unsubLink,
    auditUrl: config.auditUrl,
    signupUrl: config.signupUrl,
    demoUrl: config.demoUrl,
    promoBannerImageUrl: config.promoBannerImageUrl || undefined,
    regularPriceUsd: config.regularPriceUsd,
    launchPriceUsd: config.launchPriceUsd,
    trialDays: config.trialDays,
    subjectOverride: config.subjectOverrides[String(input.step)],
    customIntroOverride: config.customIntroOverrides[String(input.step)],
  });

  const dispatch = await dispatchGrowthEmailViaProvider({
    provider,
    config,
    toEmail: email,
    subject: `[TEST Step ${input.step}] ${rendered.subject}`,
    html: rendered.html,
    text: rendered.text,
    unsubLink,
    campaignId: campaign.id,
    messageIdTag: `test-step-${input.step}`,
  });

  return {
    ok: true,
    messageId: dispatch.messageId,
    providerLabel: dispatch.providerLabel,
    subject: rendered.subject,
    segment: rendered.segment,
  };
}

export interface RunGrowthTickResult {
  ok: boolean;
  campaignId: string;
  status: string;
  sent: number;
  failed: number;
  skippedSuppressed: number;
  stoppedReason?: string;
  diagnostics?: {
    totalQueued: number;
    pendingStep1: number;
    dueNowCount: number;
    waitingScheduleCount: number;
    earliestNextSendAt: string | null;
    failedCount: number;
    completedCount: number;
    timedOutEarly?: boolean;
  };
}

function computeNextSendSchedule(config: BgosGrowthCampaignConfig, sentStep: 1 | 2 | 3 | 4 | 5) {
  if (sentStep >= 5) return { completed: true, nextSendAt: null as string | null };
  const delayDeltaDays = Math.max(
    1,
    (config.stepDelaysDays[sentStep] ?? sentStep * 2) -
      (config.stepDelaysDays[sentStep - 1] ?? 0),
  );
  return {
    completed: false,
    nextSendAt: new Date(Date.now() + delayDeltaDays * DAY_MS).toISOString(),
  };
}

async function dispatchGrowthRecipientStep(input: {
  campaign: { id: string; tenantId: string | null };
  provider: Awaited<ReturnType<typeof resolveGrowthEmailProvider>>;
  config: BgosGrowthCampaignConfig;
  baseUrl: string;
  row: { id: string; recipientEmail: string | null };
  meta: RecipientMetadata;
  step: 1 | 2 | 3 | 4 | 5;
}): Promise<'sent' | 'failed'> {
  const { campaign, provider, config, baseUrl, row, meta, step } = input;
  const recipientEmail = normalizeEmail(row.recipientEmail || '');

  try {
    const token = await createUnsubscribeToken({
      campaignId: campaign.id,
      recipientEmail,
      recipientRefId: row.id,
      recipientSource: 'campaign_message',
      tenantId: campaign.tenantId,
    });
    const unsubLink = unsubscribeUrl(token, baseUrl);

    const rendered = renderBgosGrowthSequenceEmail({
      step,
      businessName: meta.businessName,
      city: meta.city,
      category: meta.category,
      unsubscribeUrl: unsubLink,
      auditUrl: config.auditUrl,
      signupUrl: config.signupUrl,
      demoUrl: config.demoUrl,
      promoBannerImageUrl: config.promoBannerImageUrl || undefined,
      regularPriceUsd: config.regularPriceUsd,
      launchPriceUsd: config.launchPriceUsd,
      trialDays: config.trialDays,
      subjectOverride: config.subjectOverrides[String(step)],
      customIntroOverride: config.customIntroOverrides[String(step)],
    });

    const trackedHtml = injectTracking(rendered.html, token, baseUrl);
    const dispatch = await dispatchGrowthEmailViaProvider({
      provider,
      config,
      toEmail: recipientEmail,
      subject: rendered.subject,
      html: trackedHtml,
      text: rendered.text,
      unsubLink,
      campaignId: campaign.id,
      messageIdTag: row.id,
    });

    const sched = computeNextSendSchedule(config, step);
    const updatedMeta: RecipientMetadata = {
      ...meta,
      currentStep: step,
      completed: sched.completed,
      nextSendAt: sched.nextSendAt,
      lastError: null,
    };

    await db.campaignMessage.update({
      where: { id: row.id },
      data: {
        status: 'sent',
        externalId: dispatch.messageId,
        sentAt: new Date(),
        error: null,
        metadataJson: JSON.stringify(updatedMeta),
      },
    });
    return 'sent';
  } catch (err: any) {
    const updatedMeta: RecipientMetadata = {
      ...meta,
      lastError: err?.message || 'Send failed',
    };
    await db.campaignMessage.update({
      where: { id: row.id },
      data: {
        status: 'failed',
        error: err?.message || 'Send failed',
        metadataJson: JSON.stringify(updatedMeta),
      },
    });
    return 'failed';
  }
}

async function runInBoundedBatches<T>(
  items: T[],
  batchConcurrency: number,
  deadlineMs: number,
  worker: (item: T) => Promise<void>,
): Promise<{ timedOutEarly: boolean }> {
  let timedOutEarly = false;
  for (let i = 0; i < items.length; i += batchConcurrency) {
    if (Date.now() >= deadlineMs) {
      timedOutEarly = true;
      break;
    }
    const slice = items.slice(i, i + batchConcurrency);
    await Promise.all(slice.map((item) => worker(item)));
  }
  return { timedOutEarly };
}

async function checkCampaignHealthPause(campaignId: string, config: BgosGrowthCampaignConfig): Promise<string | null> {
  const [totalSentEver, bouncedEver, complainedEver] = await Promise.all([
    db.campaignMessage.count({
      where: {
        campaignId,
        status: { in: ['sent', 'delivered', 'read', 'clicked', 'bounced', 'complained', 'unsubscribed'] },
      },
    }),
    db.campaignMessage.count({ where: { campaignId, status: 'bounced' } }),
    db.campaignMessage.count({ where: { campaignId, status: 'complained' } }),
  ]);

  const pauseReason = healthPause(totalSentEver, bouncedEver, complainedEver);
  if (pauseReason) {
    config.autoPausedReason = pauseReason;
    await db.campaign.update({
      where: { id: campaignId },
      data: {
        status: 'paused',
        audienceFiltersJson: JSON.stringify(config),
      },
    });
    return pauseReason;
  }
  return null;
}

export async function runBgosGrowthCampaignTick(options?: {
  campaignId?: string;
  maxBatch?: number;
  forceRun?: boolean;
  retryFailed?: boolean;
  advanceScheduledNow?: boolean;
}): Promise<RunGrowthTickResult> {
  const campaign = options?.campaignId
    ? await db.campaign.findUnique({ where: { id: options.campaignId } })
    : await db.campaign.findFirst({
        where: { type: BGOS_GROWTH_CAMPAIGN_TYPE, status: 'running' },
        orderBy: { createdAt: 'asc' },
      });

  if (!campaign) {
    return {
      ok: true,
      campaignId: '',
      status: 'idle',
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: 'No active BGOS growth campaign found.',
    };
  }

  const config = parseBgosGrowthConfig(campaign.audienceFiltersJson);
  if (!options?.forceRun && campaign.status !== 'running') {
    return {
      ok: true,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: `Campaign is ${campaign.status}.`,
    };
  }

  if (!config.permissionConfirmed) {
    return {
      ok: false,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: 'Permission confirmation is required before sending.',
    };
  }

  const pauseReason = await checkCampaignHealthPause(campaign.id, config);
  if (pauseReason) {
    return {
      ok: false,
      campaignId: campaign.id,
      status: 'paused',
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: pauseReason,
    };
  }

  // Daily quota check (rolling 24h)
  const dayAgo = new Date(Date.now() - DAY_MS);
  const sentLast24h = await db.campaignMessage.count({
    where: {
      campaignId: campaign.id,
      sentAt: { gte: dayAgo },
    },
  });

  const remainingDaily = Math.max(0, config.dailyLimit - sentLast24h);
  if (remainingDaily <= 0) {
    return {
      ok: true,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: `Daily limit reached (${config.dailyLimit}/24h).`,
    };
  }

  // Pilot limit check (max unique contacted recipients)
  const contactedRecipients = await db.campaignMessage.count({
    where: {
      campaignId: campaign.id,
      sentAt: { not: null },
    },
  });
  const remainingNewInPilot = Math.max(0, config.pilotLimit - contactedRecipients);

  const provider = await resolveGrowthEmailProvider(config.providerId);
  if (!provider) {
    return {
      ok: false,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason: 'No active AWS SES or email provider configured.',
    };
  }

  // Paginated scan across follow-ups (including 'read'/'clicked' engaged contacts!),
  // priority-1 pending, general pending, and optionally failed rows for retries.
  const followUpStatuses = ['sent', 'delivered', 'read', 'clicked'];
  const maxScanPages = 5;
  const pageSize = 500;
  const maxToSend = Math.min(options?.maxBatch || config.batchSize, remainingDaily);

  const candidateMap = new Map<string, any>();
  const priority1Rows = await db.campaignMessage.findMany({
    where: {
      campaignId: campaign.id,
      status: 'pending',
      metadataJson: { contains: '"priority":1' },
    },
    orderBy: { createdAt: 'asc' },
    take: pageSize,
  });
  for (const r of priority1Rows) candidateMap.set(r.id, r);

  const statusTargets = options?.retryFailed
    ? [...followUpStatuses, 'pending', 'failed']
    : [...followUpStatuses, 'pending'];

  for (let page = 0; page < maxScanPages; page++) {
    const chunk = await db.campaignMessage.findMany({
      where: {
        campaignId: campaign.id,
        status: { in: statusTargets },
      },
      orderBy: { createdAt: 'asc' },
      skip: page * pageSize,
      take: pageSize,
    });
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    for (const r of chunk) {
      if (!candidateMap.has(r.id)) candidateMap.set(r.id, r);
    }
    if (chunk.length < pageSize) break;
  }

  const candidateRows = Array.from(candidateMap.values());
  const nowMs = Date.now();
  const eligible: Array<{
    row: (typeof candidateRows)[number];
    meta: RecipientMetadata;
    nextStep: 1 | 2 | 3 | 4 | 5;
  }> = [];

  let pendingStep1 = 0;
  let waitingScheduleCount = 0;
  let earliestDueMs: number | null = null;
  let completedCount = 0;

  for (const row of candidateRows) {
    const meta = parseRecipientMetadata(row.metadataJson);
    if (meta.completed || meta.currentStep >= 5) {
      completedCount++;
      continue;
    }
    const nextStep = (meta.currentStep + 1) as 1 | 2 | 3 | 4 | 5;
    if (nextStep === 1 && !row.sentAt) {
      pendingStep1++;
      if (remainingNewInPilot <= 0) continue;
    }
    if (!options?.advanceScheduledNow && meta.nextSendAt) {
      const dueMs = Date.parse(meta.nextSendAt);
      if (Number.isFinite(dueMs) && dueMs > nowMs) {
        waitingScheduleCount++;
        if (earliestDueMs === null || dueMs < earliestDueMs) earliestDueMs = dueMs;
        continue;
      }
    }
    eligible.push({ row, meta, nextStep });
  }

  // Prioritize priority=1 local businesses first, then earlier steps so follow-ups advance cleanly
  eligible.sort((a, b) => {
    if (a.meta.priority !== b.meta.priority) return a.meta.priority - b.meta.priority;
    return a.nextStep - b.nextStep;
  });

  const selected: typeof eligible = [];
  let newPilotUsed = 0;
  for (const item of eligible) {
    if (selected.length >= maxToSend) break;
    if (item.nextStep === 1 && !item.row.sentAt) {
      if (newPilotUsed >= remainingNewInPilot) continue;
      newPilotUsed++;
    }
    selected.push(item);
  }

  if (selected.length === 0) {
    const [totalQueued, totalFailedCount] = await Promise.all([
      db.campaignMessage.count({ where: { campaignId: campaign.id } }),
      db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'failed' } }),
    ]);
    const earliestNextSendAt = earliestDueMs !== null ? new Date(earliestDueMs).toISOString() : null;

    let stoppedReason = 'No recipients currently due for the next email step.';
    if (totalQueued === 0) {
      stoppedReason =
        'No contacts queued yet. Select Fieseros Marketplace contacts or upload a CSV first.';
    } else if (remainingNewInPilot <= 0 && pendingStep1 > 0 && waitingScheduleCount === 0) {
      stoppedReason = `Pilot limit of ${config.pilotLimit} contacted businesses reached (${pendingStep1} remaining in Step 1 queue).`;
    } else if (waitingScheduleCount > 0) {
      const dueLabel = earliestNextSendAt ? new Date(earliestNextSendAt).toLocaleString() : 'later';
      stoppedReason = `${waitingScheduleCount} recipient(s) are waiting for their scheduled delay (next due: ${dueLabel}). Use "Advance Scheduled Now" if you want to send Step 2+ early.`;
    } else if (totalFailedCount > 0) {
      stoppedReason = `${totalFailedCount} failed recipient(s) in queue. Click "Retry Failed" to resend them.`;
    } else if (completedCount > 0) {
      stoppedReason = `All ${completedCount} queued recipients have completed all 5 steps.`;
    }

    return {
      ok: true,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason,
      diagnostics: {
        totalQueued,
        pendingStep1,
        dueNowCount: 0,
        waitingScheduleCount,
        earliestNextSendAt,
        failedCount: totalFailedCount,
        completedCount,
      },
    };
  }

  // Batch check EmailSuppression for selected batch using URL-safe chunks
  const selectedEmails = selected
    .map((s) => normalizeEmail(s.row.recipientEmail || ''))
    .filter(Boolean);
  const suppressedSet = await loadActiveSuppressedEmailSet(selectedEmails);

  const baseUrl = publicBaseUrl(config.trackingBaseUrl);
  let sent = 0;
  let failed = 0;
  let skippedSuppressed = 0;
  const deadlineMs = Date.now() + 45_000; // Soft wall-clock budget inside 60s maxDuration

  const { timedOutEarly } = await runInBoundedBatches(selected, 5, deadlineMs, async (item) => {
    const recipientEmail = normalizeEmail(item.row.recipientEmail || '');
    if (!validEmail(recipientEmail) || suppressedSet.has(recipientEmail)) {
      skippedSuppressed++;
      await db.campaignMessage.update({
        where: { id: item.row.id },
        data: {
          status: 'unsubscribed',
          error: 'Email suppressed or invalid',
        },
      });
      return;
    }

    const outcome = await dispatchGrowthRecipientStep({
      campaign,
      provider,
      config,
      baseUrl,
      row: item.row,
      meta: item.meta,
      step: item.nextStep,
    });
    if (outcome === 'sent') sent++;
    else failed++;
  });

  config.lastRunAt = new Date().toISOString();
  const [totalSent, totalFailed] = await Promise.all([
    db.campaignMessage.count({ where: { campaignId: campaign.id, sentAt: { not: null } } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'failed' } }),
  ]);

  await db.campaign.update({
    where: { id: campaign.id },
    data: {
      sentCount: totalSent,
      failedCount: totalFailed,
      audienceFiltersJson: JSON.stringify(config),
    },
  });

  return {
    ok: true,
    campaignId: campaign.id,
    status: campaign.status,
    sent,
    failed,
    skippedSuppressed,
    ...(timedOutEarly ? { stoppedReason: 'Batch paused at 45s safety deadline; remaining items will run next batch.' } : {}),
    diagnostics: {
      totalQueued: candidateRows.length,
      pendingStep1,
      dueNowCount: eligible.length,
      waitingScheduleCount,
      earliestNextSendAt: earliestDueMs !== null ? new Date(earliestDueMs).toISOString() : null,
      failedCount: totalFailed,
      completedCount,
      timedOutEarly,
    },
  };
}

export async function getGrowthCampaignDashboard(campaignId?: string) {
  const campaign = campaignId
    ? await db.campaign.findUnique({ where: { id: campaignId } })
    : await getOrCreateGrowthCampaign();
  if (!campaign) throw new Error('Growth campaign not found.');

  const config = parseBgosGrowthConfig(campaign.audienceFiltersJson);
  const [
    totalRecipients,
    pendingCount,
    sentCount,
    deliveredCount,
    bouncedCount,
    complainedCount,
    unsubscribedCount,
    failedCount,
    sentLast24h,
    sampleMessages,
    activeProviders,
  ] = await Promise.all([
    db.campaignMessage.count({ where: { campaignId: campaign.id } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'pending' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, sentAt: { not: null } } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, deliveredAt: { not: null } } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'bounced' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'complained' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'unsubscribed' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'failed' } }),
    db.campaignMessage.count({
      where: { campaignId: campaign.id, sentAt: { gte: new Date(Date.now() - DAY_MS) } },
    }),
    db.campaignMessage.findMany({
      where: { campaignId: campaign.id },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        recipientName: true,
        recipientEmail: true,
        status: true,
        sentAt: true,
        clickedAt: true,
        error: true,
        metadataJson: true,
      },
    }),
    db.emailProvider.findMany({
      where: { status: 'active' },
      select: {
        id: true,
        name: true,
        providerType: true,
        fromEmail: true,
        fromName: true,
        isDefaultTransactional: true,
        isDefaultMarketing: true,
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  // Compute accurate segment & step counts using DB COUNT(*) queries (scales to 100k+ rows without 1,000-row caps)
  const segmentKeys = [
    'restaurants',
    'hotels',
    'salons',
    'clinics',
    'home_services',
    'real_estate',
    'coaching',
    'automotive',
    'retail',
    'general',
  ] as const;

  const [clickedCount, segCountsArr, stepCountsArr, activeCandidateSample] = await Promise.all([
    db.campaignMessage.count({
      where: { campaignId: campaign.id, clickedAt: { not: null } },
    }),
    Promise.all(
      segmentKeys.map(async (key) => ({
        key,
        count: await db.campaignMessage.count({
          where: {
            campaignId: campaign.id,
            metadataJson: { contains: `"segmentKey":"${key}"` },
          },
        }),
      })),
    ),
    Promise.all(
      [0, 1, 2, 3, 4, 5].map(async (step) => ({
        step,
        count: await db.campaignMessage.count({
          where: {
            campaignId: campaign.id,
            metadataJson: { contains: `"currentStep":${step}` },
          },
        }),
      })),
    ),
    db.campaignMessage.findMany({
      where: {
        campaignId: campaign.id,
        status: { in: ['pending', 'sent', 'delivered', 'read', 'clicked'] },
      },
      select: { metadataJson: true, sentAt: true },
      orderBy: { createdAt: 'asc' },
      take: 1000,
    }),
  ]);

  const nowMs = Date.now();
  let dueNowCount = 0;
  let waitingScheduleCount = 0;
  let completedCount = 0;
  let earliestDueMs: number | null = null;
  for (const row of activeCandidateSample) {
    const meta = parseRecipientMetadata(row.metadataJson);
    if (meta.completed || meta.currentStep >= 5) {
      completedCount++;
      continue;
    }
    if (meta.nextSendAt) {
      const dueMs = Date.parse(meta.nextSendAt);
      if (Number.isFinite(dueMs) && dueMs > nowMs) {
        waitingScheduleCount++;
        if (earliestDueMs === null || dueMs < earliestDueMs) earliestDueMs = dueMs;
        continue;
      }
    }
    dueNowCount++;
  }

  const segmentCounts: Record<string, number> = {};
  for (const item of segCountsArr) {
    if (item.count > 0) segmentCounts[item.key] = item.count;
  }

  const stepCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const item of stepCountsArr) {
    stepCounts[item.step] = item.count;
  }

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      status: campaign.status,
      type: campaign.type,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
    },
    config,
    stats: {
      totalRecipients,
      pendingCount,
      sentCount,
      deliveredCount,
      clickedCount,
      bouncedCount,
      complainedCount,
      unsubscribedCount,
      failedCount,
      sentLast24h,
      pilotRemaining: Math.max(0, config.pilotLimit - sentCount),
      dailyRemaining: Math.max(0, config.dailyLimit - sentLast24h),
    },
    queueHealth: {
      dueNowCount,
      waitingScheduleCount,
      earliestNextSendAt: earliestDueMs !== null ? new Date(earliestDueMs).toISOString() : null,
      completedCount,
    },
    segmentCounts,
    stepCounts,
    sequenceSteps: BGOS_GROWTH_SEQUENCE_STEPS,
    activeProviders,
    recentRecipients: sampleMessages.map((m) => ({
      id: m.id,
      businessName: m.recipientName || 'Local Business',
      email: m.recipientEmail || '',
      status: m.status,
      sentAt: m.sentAt,
      clickedAt: m.clickedAt,
      error: m.error,
      metadata: parseRecipientMetadata(m.metadataJson),
    })),
  };
}

// ---------------------------------------------------------------------------
// Fieseros Marketplace User & Business Discovery
// ---------------------------------------------------------------------------

export type FieserosAudienceSourceType =
  | 'claimed_owner'
  | 'unclaimed_listing'
  | 'registered_user'
  | 'customer_user';

export interface FieserosAudienceRecord {
  email: string;
  tenantId: string | null;
  userId: string | null;
  businessName: string;
  category: string;
  segmentKey: BgosBusinessSegment;
  segmentLabel: string;
  priority: number;
  city: string;
  state: string;
  country: string;
  phone: string;
  website: string;
  gbpUrl: string;
  claimed: boolean;
  listingTier: string;
  sourceType: FieserosAudienceSourceType;
  alreadyUsesBgos: boolean;
  isSuppressed: boolean;
  alreadyInCampaign: boolean;
  campaignMessageStatus: string | null;
  campaignCurrentStep: number;
}

export interface FieserosAudienceFilters {
  campaignId?: string;
  search?: string;
  region?: 'all' | 'international' | 'india';
  source?: 'all' | FieserosAudienceSourceType;
  includeCustomerUsers?: boolean;
  hideBgosUsers?: boolean;
  hideAlreadyImported?: boolean;
  hideSuppressed?: boolean;
  page?: number;
  limit?: number;
}

export interface FieserosAudienceResponse {
  items: FieserosAudienceRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalDiscoverable: number;
    claimedOwners: number;
    unclaimedListings: number;
    registeredUsers: number;
    customerUsers: number;
    internationalCount: number;
    indiaCount: number;
    alreadyBgosCount: number;
    alreadyInCampaignCount: number;
    suppressedCount: number;
    readyEligibleCount: number;
  };
}

function isIndiaCountry(rawCountry?: string | null): boolean {
  const c = String(rawCountry || '').trim().toUpperCase();
  return c === 'IN' || c === 'IND' || c === 'INDIA';
}

function isUsableAudienceEmail(email: string): boolean {
  if (!email || !validEmail(email) || !isDeliverableEmail(email)) return false;
  const localPart = email.split('@')[0] || '';
  if (ROLE_LOCAL_PART_RE.test(localPart)) return false;
  return true;
}

async function fetchPaginatedRows<T>(
  fetcher: (skip: number, take: number) => Promise<T[]>,
  maxPages = 25,
): Promise<T[]> {
  const pageSize = 1000;
  const all: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const chunk = await fetcher(page * pageSize, pageSize);
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    all.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return all;
}

const TENANT_AUDIENCE_SELECT = {
  id: true,
  name: true,
  email: true,
  industry: true,
  city: true,
  state: true,
  country: true,
  phone: true,
  website: true,
  googleBusinessProfileUrl: true,
  claimed: true,
  listingTier: true,
  signupMode: true,
  outreachDisabled: true,
  suspendedAt: true,
} as const;

type AudienceTenantRow = {
  id: string;
  name: string;
  email: string | null;
  industry: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  phone: string | null;
  website: string | null;
  googleBusinessProfileUrl: string | null;
  claimed: boolean;
  listingTier: string | null;
  signupMode: string | null;
  outreachDisabled: boolean;
  suspendedAt: Date | string | null;
};

type AudienceUserRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  tenantId: string | null;
};

function buildFieserosTenantWhere(filters: FieserosAudienceFilters): Record<string, unknown> {
  const andConditions: Array<Record<string, unknown>> = [
    { email: { not: null } },
    { suspendedAt: null },
    { outreachDisabled: false },
  ];

  if (filters.hideBgosUsers) {
    andConditions.push({ NOT: { signupMode: 'bgos' } });
  }
  if (filters.region === 'india') {
    andConditions.push({ country: 'IN' });
  } else if (filters.region === 'international') {
    andConditions.push({ NOT: { country: 'IN' } });
  }
  if (filters.source === 'claimed_owner') {
    andConditions.push({ claimed: true });
  } else if (filters.source === 'unclaimed_listing') {
    andConditions.push({ claimed: false });
  }

  const q = (filters.search || '').trim();
  if (q) {
    andConditions.push({
      OR: [
        { email: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
        { industry: { contains: q, mode: 'insensitive' } },
      ],
    });
  }

  return { AND: andConditions };
}

function mapTenantRowToBaseRecord(
  t: AudienceTenantRow,
  bgosTenantIds: Set<string>,
): Omit<
  FieserosAudienceRecord,
  'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
> | null {
  if (t.suspendedAt || t.outreachDisabled) return null;
  const email = normalizeEmail(t.email || '');
  if (!isUsableAudienceEmail(email)) return null;

  const category = t.industry || '';
  const seg = classifyBusinessCategory(category, t.name);
  const sourceType: FieserosAudienceSourceType = t.claimed
    ? 'claimed_owner'
    : 'unclaimed_listing';

  return {
    email,
    tenantId: t.id,
    userId: null,
    businessName: t.name || 'Fieseros Business',
    category,
    segmentKey: seg.key,
    segmentLabel: seg.label,
    priority: seg.priority,
    city: t.city || '',
    state: t.state || '',
    country: t.country || 'US',
    phone: t.phone || '',
    website: t.website || '',
    gbpUrl: t.googleBusinessProfileUrl || '',
    claimed: Boolean(t.claimed),
    listingTier: t.listingTier || 'none',
    sourceType,
    alreadyUsesBgos: t.signupMode === 'bgos' || bgosTenantIds.has(t.id),
  };
}

function mapUserRowToBaseRecord(
  u: AudienceUserRow,
  linkedTenant: AudienceTenantRow | undefined,
  bgosTenantIds: Set<string>,
): Omit<
  FieserosAudienceRecord,
  'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
> | null {
  if (linkedTenant && (linkedTenant.suspendedAt || linkedTenant.outreachDisabled)) return null;
  const email = normalizeEmail(u.email || '');
  if (!isUsableAudienceEmail(email)) return null;

  const businessName = linkedTenant?.name || u.name?.trim() || 'Fieseros User';
  const category = linkedTenant?.industry || '';
  const seg = classifyBusinessCategory(category, businessName);
  const sourceType: FieserosAudienceSourceType =
    u.role === 'customer'
      ? 'customer_user'
      : linkedTenant?.claimed
        ? 'claimed_owner'
        : 'registered_user';

  return {
    email,
    tenantId: linkedTenant?.id || u.tenantId || null,
    userId: u.id,
    businessName,
    category,
    segmentKey: seg.key,
    segmentLabel: seg.label,
    priority: seg.priority,
    city: linkedTenant?.city || '',
    state: linkedTenant?.state || '',
    country: linkedTenant?.country || 'US',
    phone: linkedTenant?.phone || '',
    website: linkedTenant?.website || '',
    gbpUrl: linkedTenant?.googleBusinessProfileUrl || '',
    claimed: Boolean(linkedTenant?.claimed),
    listingTier: linkedTenant?.listingTier || 'none',
    sourceType,
    alreadyUsesBgos:
      linkedTenant?.signupMode === 'bgos' ||
      Boolean(linkedTenant?.id && bgosTenantIds.has(linkedTenant.id)),
  };
}

/**
 * Splits values into PostgREST-safe `in.(...)` batches bounded by both item count
 * and URL-encoded character length so HTTP GET requests never hit 414 URI too long.
 */
export function chunkByPostgrestUrlBudget(
  values: string[],
  maxItems = 50,
  maxEncodedChars = 1800,
): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;

  for (const val of values) {
    if (!val) continue;
    const encodedLen = encodeURIComponent(val).length + 3; // comma + quotes overhead
    if (
      current.length > 0 &&
      (current.length >= maxItems || currentChars + encodedLen > maxEncodedChars)
    ) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(val);
    currentChars += encodedLen;
  }

  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function loadActiveSuppressedEmailSet(candidateEmails?: string[]): Promise<Set<string>> {
  const suppressed = new Set<string>();
  if (candidateEmails && candidateEmails.length === 0) return suppressed;

  if (!candidateEmails || candidateEmails.length > 60) {
    const rows = await fetchPaginatedRows(
      (skip, take) =>
        db.emailSuppression.findMany({
          where: { resolvedAt: null },
          select: { email: true },
          orderBy: { id: 'asc' },
          skip,
          take,
        }),
      100,
    );
    for (const r of rows) {
      const em = normalizeEmail(r.email || '');
      if (em) suppressed.add(em);
    }
    return suppressed;
  }

  for (const chunk of chunkByPostgrestUrlBudget(candidateEmails)) {
    const rows = await db.emailSuppression.findMany({
      where: { email: { in: chunk }, resolvedAt: null },
      select: { email: true },
    });
    for (const r of rows) {
      const em = normalizeEmail(r.email || '');
      if (em) suppressed.add(em);
    }
  }
  return suppressed;
}

async function loadCampaignMessageMapByEmails(
  campaignId: string,
  candidateEmails: string[],
): Promise<Map<string, { id: string; status: string; currentStep: number; sentAt: Date | string | null; metadataJson: string | null }>> {
  const existingMap = new Map<
    string,
    { id: string; status: string; currentStep: number; sentAt: Date | string | null; metadataJson: string | null }
  >();
  if (candidateEmails.length === 0) return existingMap;

  if (candidateEmails.length > 150) {
    const rows = await fetchPaginatedRows(
      (skip, take) =>
        db.campaignMessage.findMany({
          where: { campaignId },
          select: {
            id: true,
            recipientEmail: true,
            status: true,
            sentAt: true,
            metadataJson: true,
          },
          orderBy: { id: 'asc' },
          skip,
          take,
        }),
      200,
    );
    for (const c of rows) {
      const em = normalizeEmail(c.recipientEmail || '');
      if (!em) continue;
      const meta = parseRecipientMetadata(c.metadataJson);
      existingMap.set(em, {
        id: c.id,
        status: c.status,
        currentStep: meta.currentStep,
        sentAt: c.sentAt,
        metadataJson: c.metadataJson,
      });
    }
    return existingMap;
  }

  for (const chunk of chunkByPostgrestUrlBudget(candidateEmails)) {
    const rows = await db.campaignMessage.findMany({
      where: { campaignId, recipientEmail: { in: chunk } },
      select: {
        id: true,
        recipientEmail: true,
        status: true,
        sentAt: true,
        metadataJson: true,
      },
    });
    for (const c of rows) {
      const em = normalizeEmail(c.recipientEmail || '');
      if (!em) continue;
      const meta = parseRecipientMetadata(c.metadataJson);
      existingMap.set(em, {
        id: c.id,
        status: c.status,
        currentStep: meta.currentStep,
        sentAt: c.sentAt,
        metadataJson: c.metadataJson,
      });
    }
  }
  return existingMap;
}

async function enrichRecordsWithStatus(
  campaignId: string,
  baseRecords: Array<
    Omit<
      FieserosAudienceRecord,
      'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
    >
  >,
): Promise<FieserosAudienceRecord[]> {
  if (baseRecords.length === 0) return [];

  const candidateEmails = baseRecords.map((r) => r.email);
  const [suppressedEmails, existingInCampaign] = await Promise.all([
    loadActiveSuppressedEmailSet(candidateEmails),
    loadCampaignMessageMapByEmails(campaignId, candidateEmails),
  ]);

  return baseRecords.map((base) => {
    const isSuppressed = suppressedEmails.has(base.email);
    const inCamp = existingInCampaign.get(base.email);
    return {
      ...base,
      isSuppressed,
      alreadyInCampaign: Boolean(inCamp),
      campaignMessageStatus: inCamp?.status || null,
      campaignCurrentStep: inCamp?.currentStep ?? 0,
    };
  });
}

function filterAudienceRecords(
  records: FieserosAudienceRecord[],
  filters: FieserosAudienceFilters,
): FieserosAudienceRecord[] {
  const q = (filters.search || '').trim().toLowerCase();
  const region = filters.region || 'all';
  const source = filters.source || 'all';

  return records.filter((r) => {
    if (filters.hideBgosUsers && r.alreadyUsesBgos) return false;
    if (filters.hideAlreadyImported && r.alreadyInCampaign) return false;
    if (filters.hideSuppressed && r.isSuppressed) return false;
    if (region === 'india' && !isIndiaCountry(r.country)) return false;
    if (region === 'international' && isIndiaCountry(r.country)) return false;
    if (source !== 'all' && r.sourceType !== source) return false;
    if (q) {
      const hay =
        `${r.email} ${r.businessName} ${r.city} ${r.state} ${r.country} ${r.category} ${r.segmentLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function loadUsersAndLinkedTenants(includeCustomerUsers: boolean) {
  const [users, bgosWorkspaces] = await Promise.all([
    fetchPaginatedRows(
      (skip, take) =>
        db.user.findMany({
          where: { isActive: true, isSuperAdmin: false },
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            tenantId: true,
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take,
        }),
      10,
    ),
    fetchPaginatedRows(
      (skip, take) =>
        db.productWorkspace.findMany({
          where: { product: 'bgos', status: 'active' },
          select: { tenantId: true },
          skip,
          take,
        }),
      5,
    ),
  ]);

  const bgosTenantIds = new Set(
    bgosWorkspaces.map((w) => w.tenantId).filter((id): id is string => Boolean(id)),
  );

  const visibleUsers = users.filter((u) => {
    if (u.role === 'customer' && !includeCustomerUsers) return false;
    return isUsableAudienceEmail(normalizeEmail(u.email || ''));
  });

  const linkedTenantIds = Array.from(
    new Set(
      visibleUsers
        .map((u) => u.tenantId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const userTenantMap = new Map<string, AudienceTenantRow>();
  for (const chunk of chunkByPostgrestUrlBudget(linkedTenantIds, 100, 3600)) {
    const rows = (await db.tenant.findMany({
      where: { id: { in: chunk } },
      select: TENANT_AUDIENCE_SELECT,
    })) as AudienceTenantRow[];
    for (const row of rows) {
      userTenantMap.set(row.id, row);
    }
  }

  return { visibleUsers, userTenantMap, bgosTenantIds };
}

export async function collectFieserosMarketplaceAudience(
  options?: FieserosAudienceFilters,
): Promise<{
  records: FieserosAudienceRecord[];
  summary: FieserosAudienceResponse['summary'];
}> {
  const campaign = options?.campaignId
    ? { id: options.campaignId }
    : await getOrCreateGrowthCampaign();

  const tenantWhere = buildFieserosTenantWhere(options || {});
  const [tenants, userBundle] = await Promise.all([
    fetchPaginatedRows(
      (skip, take) =>
        db.tenant.findMany({
          where: tenantWhere,
          select: TENANT_AUDIENCE_SELECT,
          orderBy: { createdAt: 'desc' },
          skip,
          take,
        }),
      50,
    ) as Promise<AudienceTenantRow[]>,
    loadUsersAndLinkedTenants(Boolean(options?.includeCustomerUsers)),
  ]);

  const byEmail = new Map<
    string,
    Omit<
      FieserosAudienceRecord,
      'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
    >
  >();

  for (const t of tenants) {
    const mapped = mapTenantRowToBaseRecord(t, userBundle.bgosTenantIds);
    if (mapped && !byEmail.has(mapped.email)) {
      byEmail.set(mapped.email, mapped);
    }
  }

  for (const u of userBundle.visibleUsers) {
    const mapped = mapUserRowToBaseRecord(
      u,
      u.tenantId ? userBundle.userTenantMap.get(u.tenantId) : undefined,
      userBundle.bgosTenantIds,
    );
    if (mapped && !byEmail.has(mapped.email)) {
      byEmail.set(mapped.email, mapped);
    }
  }

  const enriched = await enrichRecordsWithStatus(campaign.id, Array.from(byEmail.values()));
  const filtered = filterAudienceRecords(enriched, options || {});

  const summary: FieserosAudienceResponse['summary'] = {
    totalDiscoverable: filtered.length,
    claimedOwners: filtered.filter((r) => r.sourceType === 'claimed_owner').length,
    unclaimedListings: filtered.filter((r) => r.sourceType === 'unclaimed_listing').length,
    registeredUsers: filtered.filter((r) => r.sourceType === 'registered_user').length,
    customerUsers: filtered.filter((r) => r.sourceType === 'customer_user').length,
    internationalCount: filtered.filter((r) => !isIndiaCountry(r.country)).length,
    indiaCount: filtered.filter((r) => isIndiaCountry(r.country)).length,
    alreadyBgosCount: filtered.filter((r) => r.alreadyUsesBgos).length,
    alreadyInCampaignCount: filtered.filter((r) => r.alreadyInCampaign).length,
    suppressedCount: filtered.filter((r) => r.isSuppressed).length,
    readyEligibleCount: filtered.filter(
      (r) => !r.alreadyUsesBgos && !r.alreadyInCampaign && !r.isSuppressed,
    ).length,
  };

  return { records: filtered, summary };
}

export async function listFieserosMarketplaceAudience(
  filters: FieserosAudienceFilters = {},
): Promise<FieserosAudienceResponse> {
  const campaign = filters.campaignId
    ? { id: filters.campaignId }
    : await getOrCreateGrowthCampaign();

  const limit = Math.min(200, Math.max(10, Number(filters.limit) || 50));
  const requestedPage = Math.max(1, Number(filters.page) || 1);
  const tenantWhere = buildFieserosTenantWhere(filters);
  const baseTenantWhere = {
    email: { not: null },
    suspendedAt: null,
    outreachDisabled: false,
  };

  const [
    totalWithEmail,
    claimedWithEmail,
    unclaimedWithEmail,
    indiaWithEmail,
    alreadyInCampaignCount,
    suppressedTotalCount,
    filteredTenantTotal,
    userBundle,
  ] = await Promise.all([
    db.tenant.count({ where: baseTenantWhere }),
    db.tenant.count({ where: { ...baseTenantWhere, claimed: true } }),
    db.tenant.count({ where: { ...baseTenantWhere, claimed: false } }),
    db.tenant.count({ where: { ...baseTenantWhere, country: 'IN' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id } }),
    db.emailSuppression.count({ where: { resolvedAt: null } }),
    filters.source === 'registered_user' || filters.source === 'customer_user'
      ? Promise.resolve(0)
      : db.tenant.count({ where: tenantWhere }),
    loadUsersAndLinkedTenants(Boolean(filters.includeCustomerUsers)),
  ]);

  // Extra users whose email is not already identical to their Tenant.email
  const extraUserBase: Array<
    Omit<
      FieserosAudienceRecord,
      'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
    >
  > = [];
  const seenExtraEmails = new Set<string>();
  for (const u of userBundle.visibleUsers) {
    const linked = u.tenantId ? userBundle.userTenantMap.get(u.tenantId) : undefined;
    const mapped = mapUserRowToBaseRecord(u, linked, userBundle.bgosTenantIds);
    if (!mapped || seenExtraEmails.has(mapped.email)) continue;
    const tenantPrimary = normalizeEmail(linked?.email || '');
    if (tenantPrimary && tenantPrimary === mapped.email && linked && !linked.suspendedAt && !linked.outreachDisabled) {
      continue;
    }
    seenExtraEmails.add(mapped.email);
    extraUserBase.push(mapped);
  }

  const extraUsersEnriched = await enrichRecordsWithStatus(campaign.id, extraUserBase);
  const filteredExtraUsers = filterAudienceRecords(extraUsersEnriched, filters);

  let items: FieserosAudienceRecord[] = [];
  let total = 0;

  if (filters.source === 'registered_user' || filters.source === 'customer_user') {
    total = filteredExtraUsers.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(totalPages, requestedPage);
    items = filteredExtraUsers.slice((safePage - 1) * limit, safePage * limit);

    return {
      items,
      total,
      page: safePage,
      limit,
      totalPages,
      summary: {
        totalDiscoverable: totalWithEmail + extraUserBase.length,
        claimedOwners: claimedWithEmail,
        unclaimedListings: unclaimedWithEmail,
        registeredUsers: extraUserBase.filter((r) => r.sourceType === 'registered_user').length,
        customerUsers: extraUserBase.filter((r) => r.sourceType === 'customer_user').length,
        internationalCount: Math.max(0, totalWithEmail - indiaWithEmail),
        indiaCount: indiaWithEmail,
        alreadyBgosCount: userBundle.bgosTenantIds.size,
        alreadyInCampaignCount,
        suppressedCount: suppressedTotalCount,
        readyEligibleCount: Math.max(0, totalWithEmail - userBundle.bgosTenantIds.size - alreadyInCampaignCount),
      },
    };
  }

  // DB-paginated Tenant query (runs in <200ms even across 95k tenants)
  const overscan = Math.min(250, limit + 30);
  const rawPageRows = (await db.tenant.findMany({
    where: tenantWhere,
    select: TENANT_AUDIENCE_SELECT,
    orderBy: { createdAt: 'desc' },
    skip: (requestedPage - 1) * limit,
    take: overscan,
  })) as AudienceTenantRow[];

  const mappedPage: Array<
    Omit<
      FieserosAudienceRecord,
      'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
    >
  > = [];
  const seenPageEmails = new Set<string>();

  if (requestedPage === 1 && filteredExtraUsers.length > 0) {
    for (const uRec of filteredExtraUsers) {
      if (!seenPageEmails.has(uRec.email)) {
        seenPageEmails.add(uRec.email);
      }
    }
  }

  for (const row of rawPageRows) {
    const mapped = mapTenantRowToBaseRecord(row, userBundle.bgosTenantIds);
    if (!mapped || seenPageEmails.has(mapped.email)) continue;
    seenPageEmails.add(mapped.email);
    mappedPage.push(mapped);
  }

  const enrichedPage = await enrichRecordsWithStatus(campaign.id, mappedPage);
  const combinedPage =
    requestedPage === 1
      ? [...filteredExtraUsers, ...enrichedPage]
      : enrichedPage;

  const filteredItems = filterAudienceRecords(combinedPage, filters);
  items = filteredItems.slice(0, limit);
  total = filteredTenantTotal + filteredExtraUsers.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(totalPages, requestedPage);

  return {
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    summary: {
      totalDiscoverable: totalWithEmail + extraUserBase.length,
      claimedOwners: claimedWithEmail,
      unclaimedListings: unclaimedWithEmail,
      registeredUsers: extraUserBase.filter((r) => r.sourceType === 'registered_user').length,
      customerUsers: extraUserBase.filter((r) => r.sourceType === 'customer_user').length,
      internationalCount: Math.max(0, totalWithEmail - indiaWithEmail),
      indiaCount: indiaWithEmail,
      alreadyBgosCount: userBundle.bgosTenantIds.size,
      alreadyInCampaignCount,
      suppressedCount: suppressedTotalCount,
      readyEligibleCount: Math.max(0, totalWithEmail - userBundle.bgosTenantIds.size - alreadyInCampaignCount),
    },
  };
}

export async function importFieserosAudienceToCampaign(input: {
  campaignId: string;
  emails?: string[];
  filters?: FieserosAudienceFilters;
}) {
  let selectedRecords: FieserosAudienceRecord[];

  if (Array.isArray(input.emails) && input.emails.length > 0) {
    // Fast targeted lookup for only the selected emails
    const normalizedTargets = Array.from(
      new Set(input.emails.map((e) => normalizeEmail(e)).filter((e) => isUsableAudienceEmail(e))),
    );
    const matchedTenants: AudienceTenantRow[] = [];
    const matchedUsers: AudienceUserRow[] = [];

    for (const chunk of chunkByPostgrestUrlBudget(normalizedTargets)) {
      const [tRows, uRows] = await Promise.all([
        db.tenant.findMany({
          where: { email: { in: chunk } },
          select: TENANT_AUDIENCE_SELECT,
        }) as Promise<AudienceTenantRow[]>,
        db.user.findMany({
          where: { email: { in: chunk }, isActive: true },
          select: { id: true, email: true, name: true, role: true, tenantId: true },
        }) as Promise<AudienceUserRow[]>,
      ]);
      matchedTenants.push(...tRows);
      matchedUsers.push(...uRows);
    }

    const extraTenantIds = Array.from(
      new Set(matchedUsers.map((u) => u.tenantId).filter((id): id is string => Boolean(id))),
    );
    const tenantById = new Map<string, AudienceTenantRow>();
    for (const t of matchedTenants) tenantById.set(t.id, t);
    if (extraTenantIds.length > 0) {
      for (const idChunk of chunkByPostgrestUrlBudget(extraTenantIds, 100, 3600)) {
        const linkedRows = (await db.tenant.findMany({
          where: { id: { in: idChunk } },
          select: TENANT_AUDIENCE_SELECT,
        })) as AudienceTenantRow[];
        for (const t of linkedRows) tenantById.set(t.id, t);
      }
    }

    const bgosSet = new Set<string>();
    const byEmail = new Map<
      string,
      Omit<
        FieserosAudienceRecord,
        'isSuppressed' | 'alreadyInCampaign' | 'campaignMessageStatus' | 'campaignCurrentStep'
      >
    >();

    for (const t of matchedTenants) {
      const m = mapTenantRowToBaseRecord(t, bgosSet);
      if (m && !byEmail.has(m.email)) byEmail.set(m.email, m);
    }
    for (const u of matchedUsers) {
      const m = mapUserRowToBaseRecord(
        u,
        u.tenantId ? tenantById.get(u.tenantId) : undefined,
        bgosSet,
      );
      if (m && !byEmail.has(m.email)) byEmail.set(m.email, m);
    }

    // Fallback record if an email was passed directly
    for (const em of normalizedTargets) {
      if (!byEmail.has(em)) {
        const seg = classifyBusinessCategory('', '');
        byEmail.set(em, {
          email: em,
          tenantId: null,
          userId: null,
          businessName: 'Fieseros Business',
          category: '',
          segmentKey: seg.key,
          segmentLabel: seg.label,
          priority: seg.priority,
          city: '',
          state: '',
          country: 'US',
          phone: '',
          website: '',
          gbpUrl: '',
          claimed: false,
          listingTier: 'none',
          sourceType: 'registered_user',
          alreadyUsesBgos: false,
        });
      }
    }

    selectedRecords = await enrichRecordsWithStatus(
      input.campaignId,
      Array.from(byEmail.values()),
    );
  } else {
    const collected = await collectFieserosMarketplaceAudience({
      ...(input.filters || { hideBgosUsers: true, hideSuppressed: true }),
      campaignId: input.campaignId,
    });
    selectedRecords = collected.records;
  }

  const parsedRows: ParsedGrowthCsvRow[] = selectedRecords.map((r) => ({
    email: r.email,
    businessName: r.businessName,
    category: r.category,
    segmentKey: r.segmentKey,
    segmentLabel: r.segmentLabel,
    priority: r.priority,
    city: r.city,
    state: r.state,
    country: r.country,
    phone: r.phone,
    website: r.website,
    gbpUrl: r.gbpUrl,
  }));

  const segmentCounts: Record<string, number> = {};
  for (const row of parsedRows) {
    segmentCounts[row.segmentKey] = (segmentCounts[row.segmentKey] || 0) + 1;
  }

  return importGrowthCsvRecipients(input.campaignId, {
    rows: parsedRows,
    totalRows: parsedRows.length,
    invalid: 0,
    duplicatesInCsv: 0,
    roleSkipped: 0,
    segmentCounts,
  });
}

export async function sendToSelectedFieserosRecipients(input: {
  campaignId: string;
  emails: string[];
  step: 1 | 2 | 3 | 4 | 5;
}): Promise<{
  ok: boolean;
  sent: number;
  failed: number;
  skippedSuppressed: number;
  error?: string;
}> {
  const targetEmails = Array.from(
    new Set((input.emails || []).map((e) => normalizeEmail(e)).filter((e) => validEmail(e))),
  );
  if (targetEmails.length === 0) {
    throw new Error('Select at least one valid Fieseros Marketplace email address.');
  }

  const campaign = await db.campaign.findUnique({ where: { id: input.campaignId } });
  if (!campaign) throw new Error('Growth campaign not found.');

  const config = parseBgosGrowthConfig(campaign.audienceFiltersJson);
  if (!config.permissionConfirmed) {
    throw new Error('Confirm contact permission / opt-in compliance before sending emails.');
  }

  const pauseReason = await checkCampaignHealthPause(campaign.id, config);
  if (pauseReason) {
    return { ok: false, sent: 0, failed: 0, skippedSuppressed: 0, error: pauseReason };
  }

  const provider = await resolveGrowthEmailProvider(config.providerId);
  if (!provider) {
    throw new Error('No active AWS SES or email provider configured.');
  }

  // Ensure all selected Fieseros users exist as CampaignMessage rows for tracking & unsubscribe
  await importFieserosAudienceToCampaign({
    campaignId: campaign.id,
    emails: targetEmails,
    filters: { includeCustomerUsers: true },
  });

  // Load their CampaignMessage rows and dispatch selected step
  const targetSet = new Set(targetEmails);
  const [msgMap, suppressedEmails] = await Promise.all([
    loadCampaignMessageMapByEmails(campaign.id, targetEmails),
    loadActiveSuppressedEmailSet(targetEmails),
  ]);
  const messageRows = Array.from(msgMap.entries())
    .filter(([em]) => targetSet.has(em))
    .map(([recipientEmail, v]) => ({
      id: v.id,
      recipientEmail,
      sentAt: v.sentAt,
      metadataJson: v.metadataJson,
    }));

  const dayAgo = new Date(Date.now() - DAY_MS);
  const [sentLast24h, contactedRecipients] = await Promise.all([
    db.campaignMessage.count({ where: { campaignId: campaign.id, sentAt: { gte: dayAgo } } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, sentAt: { not: null } } }),
  ]);
  let remainingDaily = Math.max(0, config.dailyLimit - sentLast24h);
  let remainingPilot = Math.max(0, config.pilotLimit - contactedRecipients);

  const queuedForSend: Array<{ row: (typeof messageRows)[number]; meta: RecipientMetadata }> = [];
  let skippedSuppressed = 0;

  for (const row of messageRows) {
    if (remainingDaily <= 0) break;
    const recipientEmail = normalizeEmail(row.recipientEmail || '');
    if (!validEmail(recipientEmail) || suppressedEmails.has(recipientEmail)) {
      skippedSuppressed++;
      continue;
    }
    const meta = parseRecipientMetadata(row.metadataJson);
    if (meta.currentStep >= input.step || meta.completed) {
      continue;
    }
    if (!row.sentAt) {
      if (remainingPilot <= 0) continue;
      remainingPilot--;
    }
    remainingDaily--;
    queuedForSend.push({ row, meta });
  }

  const baseUrl = publicBaseUrl(config.trackingBaseUrl);
  let sent = 0;
  let failed = 0;
  const deadlineMs = Date.now() + 45_000;

  await runInBoundedBatches(queuedForSend, 5, deadlineMs, async ({ row, meta }) => {
    const outcome = await dispatchGrowthRecipientStep({
      campaign,
      provider,
      config,
      baseUrl,
      row,
      meta,
      step: input.step,
    });
    if (outcome === 'sent') sent++;
    else failed++;
  });

  config.lastRunAt = new Date().toISOString();
  const [totalSent, totalFailed] = await Promise.all([
    db.campaignMessage.count({ where: { campaignId: campaign.id, sentAt: { not: null } } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'failed' } }),
  ]);

  await db.campaign.update({
    where: { id: campaign.id },
    data: {
      sentCount: totalSent,
      failedCount: totalFailed,
      audienceFiltersJson: JSON.stringify(config),
    },
  });

  return { ok: true, sent, failed, skippedSuppressed };
}
