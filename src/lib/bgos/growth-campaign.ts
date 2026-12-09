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
  pilotLimit: 500,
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

  const tenantId = await resolveFallbackTenantId(null);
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

  // Load existing campaign emails for this upload batch in chunks of 500
  // (scales cleanly to 100k+ contacts on both SQLite and Supabase PostgREST)
  const existingEmails = new Set<string>();
  const allEmails = rows.map((r) => r.email);
  for (let i = 0; i < allEmails.length; i += 500) {
    const chunk = allEmails.slice(i, i + 500);
    const existingMsgs = await db.campaignMessage.findMany({
      where: { campaignId, recipientEmail: { in: chunk } },
      select: { recipientEmail: true },
    });
    for (const m of existingMsgs) {
      const em = normalizeEmail(m.recipientEmail || '');
      if (em) existingEmails.add(em);
    }
  }

  // Check suppression list in chunks of 500 for PostgREST/SQLite compatibility
  const suppressedEmails = new Set<string>();
  for (let i = 0; i < allEmails.length; i += 500) {
    const chunk = allEmails.slice(i, i + 500);
    const suppressedRows = await db.emailSuppression.findMany({
      where: { email: { in: chunk }, resolvedAt: null },
      select: { email: true },
    });
    for (const s of suppressedRows) {
      suppressedEmails.add(normalizeEmail(s.email));
    }
  }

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
}

export async function runBgosGrowthCampaignTick(options?: {
  campaignId?: string;
  maxBatch?: number;
  forceRun?: boolean;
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

  // Health guardrail: auto-pause if bounce rate >= 2% (>=20 sent) or any complaint
  const [totalSentEver, bouncedEver, complainedEver] = await Promise.all([
    db.campaignMessage.count({
      where: {
        campaignId: campaign.id,
        status: { in: ['sent', 'delivered', 'bounced', 'complained', 'unsubscribed'] },
      },
    }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'bounced' } }),
    db.campaignMessage.count({ where: { campaignId: campaign.id, status: 'complained' } }),
  ]);

  const pauseReason = healthPause(totalSentEver, bouncedEver, complainedEver);
  if (pauseReason) {
    config.autoPausedReason = pauseReason;
    await db.campaign.update({
      where: { id: campaign.id },
      data: {
        status: 'paused',
        audienceFiltersJson: JSON.stringify(config),
      },
    });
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

  // Pull follow-ups + priority-1 pending + general pending so 100k lists never bury high-priority segments
  const [followUpRows, priority1Rows, generalPendingRows] = await Promise.all([
    db.campaignMessage.findMany({
      where: {
        campaignId: campaign.id,
        status: { in: ['sent', 'delivered'] },
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
    }),
    db.campaignMessage.findMany({
      where: {
        campaignId: campaign.id,
        status: 'pending',
        metadataJson: { contains: '"priority":1' },
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
    }),
    db.campaignMessage.findMany({
      where: {
        campaignId: campaign.id,
        status: 'pending',
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
    }),
  ]);

  const candidateMap = new Map<string, (typeof followUpRows)[number]>();
  for (const r of [...followUpRows, ...priority1Rows, ...generalPendingRows]) {
    if (!candidateMap.has(r.id)) candidateMap.set(r.id, r);
  }
  const candidateRows = Array.from(candidateMap.values());

  const nowMs = Date.now();
  const eligible: Array<{
    row: (typeof candidateRows)[number];
    meta: RecipientMetadata;
    nextStep: 1 | 2 | 3 | 4 | 5;
  }> = [];

  for (const row of candidateRows) {
    const meta = parseRecipientMetadata(row.metadataJson);
    if (meta.completed || meta.currentStep >= 5) continue;
    const nextStep = (meta.currentStep + 1) as 1 | 2 | 3 | 4 | 5;
    if (nextStep === 1 && remainingNewInPilot <= 0 && !row.sentAt) {
      continue;
    }
    if (meta.nextSendAt) {
      const dueMs = Date.parse(meta.nextSendAt);
      if (Number.isFinite(dueMs) && dueMs > nowMs) continue;
    }
    eligible.push({ row, meta, nextStep });
  }

  // Prioritize priority=1 local businesses first, then earlier steps so follow-ups advance cleanly
  eligible.sort((a, b) => {
    if (a.meta.priority !== b.meta.priority) return a.meta.priority - b.meta.priority;
    return a.nextStep - b.nextStep;
  });

  const maxToSend = Math.min(options?.maxBatch || config.batchSize, remainingDaily);
  const selected: typeof eligible = [];
  let newPilotUsed = 0;
  for (const item of eligible) {
    if (selected.length >= maxToSend) break;
    if (item.nextStep === 1) {
      if (newPilotUsed >= remainingNewInPilot) continue;
      newPilotUsed++;
    }
    selected.push(item);
  }

  if (selected.length === 0) {
    return {
      ok: true,
      campaignId: campaign.id,
      status: campaign.status,
      sent: 0,
      failed: 0,
      skippedSuppressed: 0,
      stoppedReason:
        remainingNewInPilot <= 0
          ? `Pilot limit of ${config.pilotLimit} contacted businesses reached.`
          : 'No recipients currently due for the next email step.',
    };
  }

  // Batch check EmailSuppression for selected batch
  const selectedEmails = selected
    .map((s) => normalizeEmail(s.row.recipientEmail || ''))
    .filter(Boolean);
  const suppressedSet = new Set<string>();
  if (selectedEmails.length > 0) {
    const supRows = await db.emailSuppression.findMany({
      where: { email: { in: selectedEmails }, resolvedAt: null },
      select: { email: true },
    });
    for (const r of supRows) suppressedSet.add(normalizeEmail(r.email));
  }

  const baseUrl = publicBaseUrl(config.trackingBaseUrl);
  let sent = 0;
  let failed = 0;
  let skippedSuppressed = 0;

  for (const item of selected) {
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
      continue;
    }

    try {
      const token = await createUnsubscribeToken({
        campaignId: campaign.id,
        recipientEmail,
        recipientRefId: item.row.id,
        recipientSource: 'campaign_message',
        tenantId: campaign.tenantId,
      });
      const unsubLink = unsubscribeUrl(token, baseUrl);

      const rendered = renderBgosGrowthSequenceEmail({
        step: item.nextStep,
        businessName: item.meta.businessName,
        city: item.meta.city,
        category: item.meta.category,
        unsubscribeUrl: unsubLink,
        auditUrl: config.auditUrl,
        signupUrl: config.signupUrl,
        demoUrl: config.demoUrl,
        promoBannerImageUrl: config.promoBannerImageUrl || undefined,
        regularPriceUsd: config.regularPriceUsd,
        launchPriceUsd: config.launchPriceUsd,
        trialDays: config.trialDays,
        subjectOverride: config.subjectOverrides[String(item.nextStep)],
        customIntroOverride: config.customIntroOverrides[String(item.nextStep)],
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
        messageIdTag: item.row.id,
      });

      const delayDeltaDays =
        item.nextStep < 5
          ? Math.max(
              1,
              (config.stepDelaysDays[item.nextStep] ?? item.nextStep * 2) -
                (config.stepDelaysDays[item.nextStep - 1] ?? 0),
            )
          : 0;

      const updatedMeta: RecipientMetadata = {
        ...item.meta,
        currentStep: item.nextStep,
        completed: item.nextStep >= 5,
        nextSendAt:
          item.nextStep < 5
            ? new Date(Date.now() + delayDeltaDays * DAY_MS).toISOString()
            : null,
        lastError: null,
      };

      await db.campaignMessage.update({
        where: { id: item.row.id },
        data: {
          status: 'sent',
          externalId: dispatch.messageId,
          sentAt: new Date(),
          error: null,
          metadataJson: JSON.stringify(updatedMeta),
        },
      });
      sent++;
    } catch (err: any) {
      failed++;
      const updatedMeta: RecipientMetadata = {
        ...item.meta,
        lastError: err?.message || 'Send failed',
      };
      await db.campaignMessage.update({
        where: { id: item.row.id },
        data: {
          status: 'failed',
          error: err?.message || 'Send failed',
          metadataJson: JSON.stringify(updatedMeta),
        },
      });
    }
  }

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

  const [clickedCount, segCountsArr, stepCountsArr] = await Promise.all([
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
  ]);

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
