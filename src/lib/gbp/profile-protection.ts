import { db } from '@/lib/db';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  fetchGoogleBusinessPlaceDetails,
  updateGoogleBusinessProfile,
  type GbpProfileUpdateInput,
} from '@/lib/social/adapters/googlebusiness';
import { invalidatePlacePayloadCacheForTenant } from '@/lib/social/google-connection-state';
import { notifyOwner } from '@/lib/owner-notifications';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';

export type GbpProtectionField =
  | 'title'
  | 'phone'
  | 'website'
  | 'address'
  | 'category'
  | 'regularHours';

export interface GbpProtectionHoursEntry {
  open: boolean;
  openTime: string;
  closeTime: string;
}

export interface GbpProtectionSnapshot {
  title: string;
  phone: string;
  website: string;
  address: string;
  category: string;
  regularHours?: Record<string, GbpProtectionHoursEntry>;
  capturedAt: string;
}

export interface GbpProtectionDriftItem {
  field: GbpProtectionField;
  label: string;
  expectedValue: string;
  liveValue: string;
  detectedAt: string;
  severity: 'high' | 'medium';
  autoRevertible: boolean;
}

export interface GbpProfileProtectionState {
  enabled: boolean;
  status: 'unconfigured' | 'protected' | 'drift_detected';
  baseline: GbpProtectionSnapshot | null;
  liveSnapshot?: GbpProtectionSnapshot | null;
  drifts: GbpProtectionDriftItem[];
  lastCheckedAt: string | null;
  lastAlertedAt: string | null;
  lastAlertSignature?: string | null;
  lastRevertedAt: string | null;
  lastError?: string | null;
}

const ORDERED_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const DAY_SHORT: Record<string, string> = {
  Monday: 'Mon',
  Tuesday: 'Tue',
  Wednesday: 'Wed',
  Thursday: 'Thu',
  Friday: 'Fri',
  Saturday: 'Sat',
  Sunday: 'Sun',
};

function defaultState(): GbpProfileProtectionState {
  return {
    enabled: false,
    status: 'unconfigured',
    baseline: null,
    liveSnapshot: null,
    drifts: [],
    lastCheckedAt: null,
    lastAlertedAt: null,
    lastAlertSignature: null,
    lastRevertedAt: null,
    lastError: null,
  };
}

function safeParseSettings(settingsJson?: string | null): Record<string, any> {
  if (!settingsJson) return {};
  try {
    const parsed = JSON.parse(settingsJson);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

export function parseGbpProtectionState(settingsJson?: string | null): GbpProfileProtectionState {
  const settings = safeParseSettings(settingsJson);
  const raw = settings.gbpProtection;
  if (!raw || typeof raw !== 'object') {
    return defaultState();
  }
  const enabled = Boolean(raw.enabled);
  const baseline = raw.baseline && typeof raw.baseline === 'object' ? (raw.baseline as GbpProtectionSnapshot) : null;
  const drifts = Array.isArray(raw.drifts) ? (raw.drifts as GbpProtectionDriftItem[]) : [];
  const status: GbpProfileProtectionState['status'] = !enabled || !baseline
    ? 'unconfigured'
    : drifts.length > 0
      ? 'drift_detected'
      : 'protected';
  return {
    enabled,
    status,
    baseline,
    liveSnapshot:
      raw.liveSnapshot && typeof raw.liveSnapshot === 'object'
        ? (raw.liveSnapshot as GbpProtectionSnapshot)
        : null,
    drifts,
    lastCheckedAt: typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : null,
    lastAlertedAt: typeof raw.lastAlertedAt === 'string' ? raw.lastAlertedAt : null,
    lastAlertSignature: typeof raw.lastAlertSignature === 'string' ? raw.lastAlertSignature : null,
    lastRevertedAt: typeof raw.lastRevertedAt === 'string' ? raw.lastRevertedAt : null,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
  };
}

export async function saveGbpProtectionState(
  tenantId: string,
  nextState: GbpProfileProtectionState,
): Promise<GbpProfileProtectionState> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const settings = safeParseSettings(tenant?.settingsJson);
  const cleanState: GbpProfileProtectionState = {
    ...nextState,
    status: !nextState.enabled || !nextState.baseline
      ? 'unconfigured'
      : nextState.drifts.length > 0
        ? 'drift_detected'
        : 'protected',
  };
  await db.tenant.update({
    where: { id: tenantId },
    data: {
      settingsJson: JSON.stringify({
        ...settings,
        gbpProtection: cleanState,
      }),
    },
  });
  invalidateBootstrapCache(tenantId);
  return cleanState;
}

function normalizeClock(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function normalizeProtectionHours(
  raw?: Record<string, { open?: boolean; openTime?: string; closeTime?: string }> | null,
): Record<string, GbpProtectionHoursEntry> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, GbpProtectionHoursEntry> = {};
  let hasAny = false;
  for (const day of ORDERED_DAYS) {
    const entry = raw[day] || raw[day.toLowerCase()] || raw[day.toUpperCase()];
    if (!entry || typeof entry !== 'object') continue;
    hasAny = true;
    const isOpen = entry.open !== false;
    out[day] = {
      open: isOpen,
      openTime: isOpen ? normalizeClock(entry.openTime, '09:00') : '00:00',
      closeTime: isOpen ? normalizeClock(entry.closeTime, '18:00') : '00:00',
    };
  }
  return hasAny ? out : undefined;
}

export function formatHoursSummary(
  hours?: Record<string, GbpProtectionHoursEntry> | null,
): string {
  if (!hours) return '';
  const parts: string[] = [];
  for (const day of ORDERED_DAYS) {
    const entry = hours[day];
    if (!entry) continue;
    const label = DAY_SHORT[day] || day.slice(0, 3);
    parts.push(entry.open ? `${label} ${entry.openTime}-${entry.closeTime}` : `${label} Closed`);
  }
  return parts.join(', ');
}

export function snapshotFromLivePlaceDetails(details: {
  title?: string;
  phone?: string;
  website?: string;
  address?: string;
  category?: string;
  regularHours?: Record<string, { open: boolean; openTime: string; closeTime: string }>;
}): GbpProtectionSnapshot {
  return {
    title: String(details.title || '').trim(),
    phone: String(details.phone || '').trim(),
    website: String(details.website || '').trim(),
    address: String(details.address || '').trim(),
    category: String(details.category || '').trim(),
    regularHours: normalizeProtectionHours(details.regularHours),
    capturedAt: new Date().toISOString(),
  };
}

function normalizeCompareText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizePhoneCompare(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : digits;
}

function normalizeWebsiteCompare(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const path = url.pathname.replace(/\/+$/, '');
    return `${host}${path}${url.search}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
  }
}

export function compareGbpProtectionBaseline(
  baseline: GbpProtectionSnapshot,
  live: GbpProtectionSnapshot,
  detectedAt = new Date().toISOString(),
): GbpProtectionDriftItem[] {
  const drifts: GbpProtectionDriftItem[] = [];

  if (baseline.title && live.title && normalizeCompareText(baseline.title) !== normalizeCompareText(live.title)) {
    drifts.push({
      field: 'title',
      label: 'Business Name',
      expectedValue: baseline.title,
      liveValue: live.title,
      detectedAt,
      severity: 'high',
      autoRevertible: true,
    });
  }

  if (
    baseline.phone &&
    live.phone &&
    normalizePhoneCompare(baseline.phone) !== normalizePhoneCompare(live.phone)
  ) {
    drifts.push({
      field: 'phone',
      label: 'Phone Number',
      expectedValue: baseline.phone,
      liveValue: live.phone,
      detectedAt,
      severity: 'high',
      autoRevertible: true,
    });
  }

  if (
    (baseline.website || live.website) &&
    normalizeWebsiteCompare(baseline.website || '') !== normalizeWebsiteCompare(live.website || '')
  ) {
    drifts.push({
      field: 'website',
      label: 'Website URL',
      expectedValue: baseline.website || '(None)',
      liveValue: live.website || '(Removed)',
      detectedAt,
      severity: 'high',
      autoRevertible: Boolean(baseline.website),
    });
  }

  if (
    baseline.category &&
    live.category &&
    normalizeCompareText(baseline.category) !== normalizeCompareText(live.category)
  ) {
    drifts.push({
      field: 'category',
      label: 'Primary Category',
      expectedValue: baseline.category,
      liveValue: live.category,
      detectedAt,
      severity: 'high',
      autoRevertible: true,
    });
  }

  if (
    baseline.address &&
    live.address &&
    normalizeCompareText(baseline.address) !== normalizeCompareText(live.address)
  ) {
    drifts.push({
      field: 'address',
      label: 'Business Address',
      expectedValue: baseline.address,
      liveValue: live.address,
      detectedAt,
      severity: 'medium',
      autoRevertible: false,
    });
  }

  const baseHoursStr = formatHoursSummary(normalizeProtectionHours(baseline.regularHours));
  const liveHoursStr = formatHoursSummary(normalizeProtectionHours(live.regularHours));
  if (baseHoursStr && liveHoursStr && baseHoursStr !== liveHoursStr) {
    drifts.push({
      field: 'regularHours',
      label: 'Opening Hours',
      expectedValue: baseHoursStr,
      liveValue: liveHoursStr,
      detectedAt,
      severity: 'medium',
      autoRevertible: true,
    });
  }

  return drifts;
}

function buildDriftSignature(drifts: GbpProtectionDriftItem[]): string {
  return drifts
    .map((d) => `${d.field}:${d.expectedValue}=>${d.liveValue}`)
    .sort()
    .join('|');
}

async function fetchLiveSnapshotForTenant(tenantId: string, forceRefresh = true): Promise<{
  account: NonNullable<Awaited<ReturnType<typeof prepareGoogleAccount>>>;
  snapshot: GbpProtectionSnapshot;
}> {
  const account = await prepareGoogleAccount(tenantId);
  if (!account) {
    throw new Error('No active Google Business Profile connection found.');
  }
  const details = await fetchGoogleBusinessPlaceDetails(account, { forceRefresh });
  return {
    account,
    snapshot: snapshotFromLivePlaceDetails(details),
  };
}

export async function enableGbpProtectionForTenant(
  tenantId: string,
  customBaseline?: Partial<GbpProtectionSnapshot>,
): Promise<GbpProfileProtectionState> {
  const { snapshot: live } = await fetchLiveSnapshotForTenant(tenantId, true);
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);

  const baseline: GbpProtectionSnapshot = {
    title: customBaseline?.title?.trim() || live.title,
    phone: customBaseline?.phone?.trim() || live.phone,
    website: customBaseline?.website?.trim() ?? live.website,
    address: customBaseline?.address?.trim() || live.address,
    category: customBaseline?.category?.trim() || live.category,
    regularHours: normalizeProtectionHours(customBaseline?.regularHours) || live.regularHours,
    capturedAt: new Date().toISOString(),
  };

  const drifts = compareGbpProtectionBaseline(baseline, live);
  const next: GbpProfileProtectionState = {
    enabled: true,
    status: drifts.length > 0 ? 'drift_detected' : 'protected',
    baseline,
    liveSnapshot: live,
    drifts,
    lastCheckedAt: new Date().toISOString(),
    lastAlertedAt: current.lastAlertedAt,
    lastAlertSignature: drifts.length > 0 ? buildDriftSignature(drifts) : null,
    lastRevertedAt: current.lastRevertedAt,
    lastError: null,
  };
  return saveGbpProtectionState(tenantId, next);
}

export async function disableGbpProtectionForTenant(tenantId: string): Promise<GbpProfileProtectionState> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);
  return saveGbpProtectionState(tenantId, {
    ...current,
    enabled: false,
    status: 'unconfigured',
    drifts: [],
    lastError: null,
  });
}

export async function acceptLiveGbpProtectionChanges(tenantId: string): Promise<GbpProfileProtectionState> {
  const { snapshot: live } = await fetchLiveSnapshotForTenant(tenantId, true);
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);

  return saveGbpProtectionState(tenantId, {
    ...current,
    enabled: true,
    status: 'protected',
    baseline: live,
    liveSnapshot: live,
    drifts: [],
    lastCheckedAt: new Date().toISOString(),
    lastAlertSignature: null,
    lastError: null,
  });
}

/**
 * Sync intentional owner updates made inside BGOS directly into the Protection baseline
 * so authorized edits do not raise false-positive drift alerts.
 */
export async function syncGbpProtectionBaselineFields(
  tenantId: string,
  updates: Partial<{
    title: string;
    phone: string;
    website: string;
    address: string;
    category: string;
    regularHours: Record<string, { open?: boolean; openTime?: string; closeTime?: string }>;
  }>,
): Promise<void> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);
  if (!current.enabled || !current.baseline) return;

  const updatedBaseline: GbpProtectionSnapshot = {
    ...current.baseline,
    ...(updates.title !== undefined && updates.title.trim() ? { title: updates.title.trim() } : {}),
    ...(updates.phone !== undefined && updates.phone.trim() ? { phone: updates.phone.trim() } : {}),
    ...(updates.website !== undefined ? { website: updates.website.trim() } : {}),
    ...(updates.address !== undefined && updates.address.trim() ? { address: updates.address.trim() } : {}),
    ...(updates.category !== undefined && updates.category.trim() ? { category: updates.category.trim() } : {}),
    ...(updates.regularHours ? { regularHours: normalizeProtectionHours(updates.regularHours) } : {}),
    capturedAt: new Date().toISOString(),
  };

  await saveGbpProtectionState(tenantId, {
    ...current,
    baseline: updatedBaseline,
    drifts: [],
    status: 'protected',
    lastAlertSignature: null,
  });
}

export async function runGbpProtectionCheckForTenant(
  tenantId: string,
  opts?: { forceRefresh?: boolean; notifyOnDrift?: boolean },
): Promise<GbpProfileProtectionState> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);
  if (!current.enabled || !current.baseline) {
    return current;
  }

  try {
    const { snapshot: live } = await fetchLiveSnapshotForTenant(
      tenantId,
      opts?.forceRefresh !== false,
    );
    const nowIso = new Date().toISOString();
    const drifts = compareGbpProtectionBaseline(current.baseline, live, nowIso);
    const signature = drifts.length > 0 ? buildDriftSignature(drifts) : null;

    let lastAlertedAt = current.lastAlertedAt;
    let lastAlertSignature = current.lastAlertSignature || null;

    if (drifts.length > 0 && opts?.notifyOnDrift !== false && signature !== lastAlertSignature) {
      const summaryLines = drifts
        .slice(0, 4)
        .map((d) => `${d.label}: "${d.expectedValue}" -> "${d.liveValue}"`)
        .join('; ');
      try {
        await notifyOwner(tenantId, {
          eventType: 'gbp.profile_drift_detected',
          eventLabel: 'Google Profile Change Alert',
          pushTitle: 'Google Profile edit detected',
          pushBody: `${tenant?.name || 'Your listing'} changed on Google: ${summaryLines}. Tap to review or revert.`,
          emailSubject: `Alert: Unapproved change detected on ${current.baseline.title || tenant?.name || 'your Google Profile'}`,
          emailText: [
            `BGOS Profile Protection detected ${drifts.length} external change(s) on your live Google Business Profile:`,
            '',
            ...drifts.map(
              (d) => `- ${d.label}\n  Saved baseline: ${d.expectedValue}\n  Live on Google: ${d.liveValue}`,
            ),
            '',
            'Open BGOS -> Reviews & GBP -> Profile Protection to revert to your verified details or accept the change.',
          ].join('\n'),
          smsMessage: false,
          actionUrl: '/dashboard/reviews?tab=settings',
        });
        lastAlertedAt = nowIso;
        lastAlertSignature = signature;
      } catch (notifyErr) {
        console.warn('[gbp-protection] notifyOwner warning:', notifyErr);
      }
    } else if (drifts.length === 0) {
      lastAlertSignature = null;
    }

    return await saveGbpProtectionState(tenantId, {
      ...current,
      status: drifts.length > 0 ? 'drift_detected' : 'protected',
      liveSnapshot: live,
      drifts,
      lastCheckedAt: nowIso,
      lastAlertedAt,
      lastAlertSignature,
      lastError: null,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unable to check live Google Business Profile.';
    return saveGbpProtectionState(tenantId, {
      ...current,
      lastCheckedAt: new Date().toISOString(),
      lastError: errMsg,
    });
  }
}

export async function revertGbpProtectionDrift(
  tenantId: string,
  fields?: GbpProtectionField[],
): Promise<{
  state: GbpProfileProtectionState;
  appliedMasks: string[];
  warnings: string[];
}> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const current = parseGbpProtectionState(tenant?.settingsJson);
  if (!current.enabled || !current.baseline) {
    throw new Error('Enable Profile Protection first before reverting changes.');
  }

  const account = await prepareGoogleAccount(tenantId);
  if (!account) {
    throw new Error('No active Google Business Profile connection found.');
  }

  const targetDrifts = current.drifts.filter(
    (d) => !fields || fields.length === 0 || fields.includes(d.field),
  );
  if (targetDrifts.length === 0) {
    return {
      state: current,
      appliedMasks: [],
      warnings: ['No active drifted fields matched for revert.'],
    };
  }

  const updates: GbpProfileUpdateInput = {};
  const nonAutoWarnings: string[] = [];

  for (const drift of targetDrifts) {
    if (drift.field === 'title' && current.baseline.title) {
      updates.title = current.baseline.title;
    } else if (drift.field === 'phone' && current.baseline.phone) {
      updates.primaryPhone = current.baseline.phone;
    } else if (drift.field === 'website' && current.baseline.website) {
      updates.websiteUri = current.baseline.website;
    } else if (drift.field === 'category' && current.baseline.category) {
      updates.primaryCategory = current.baseline.category;
    } else if (drift.field === 'regularHours' && current.baseline.regularHours) {
      updates.regularHours = current.baseline.regularHours;
    } else if (drift.field === 'address') {
      nonAutoWarnings.push(
        'Storefront address reverts require direct confirmation in Google Business Profile Manager due to Google verification rules.',
      );
    }
  }

  let appliedMasks: string[] = [];
  let warnings: string[] = [...nonAutoWarnings];

  const hasPatchableField =
    Boolean(updates.title) ||
    Boolean(updates.primaryPhone) ||
    Boolean(updates.websiteUri) ||
    Boolean(updates.primaryCategory) ||
    Boolean(updates.regularHours);

  if (hasPatchableField) {
    const result = await updateGoogleBusinessProfile(account, updates);
    appliedMasks = result.appliedMasks;
    warnings = [...nonAutoWarnings, ...result.warnings];
    invalidatePlacePayloadCacheForTenant(tenantId);
  }

  const remainingDrifts = current.drifts.filter((d) => {
    if (d.field === 'address') return true;
    if (fields && fields.length > 0 && !fields.includes(d.field)) return true;
    return appliedMasks.length === 0;
  });

  const nextState = await saveGbpProtectionState(tenantId, {
    ...current,
    status: remainingDrifts.length > 0 ? 'drift_detected' : 'protected',
    drifts: remainingDrifts,
    liveSnapshot:
      remainingDrifts.length === 0
        ? { ...current.baseline, capturedAt: new Date().toISOString() }
        : current.liveSnapshot,
    lastRevertedAt: appliedMasks.length > 0 ? new Date().toISOString() : current.lastRevertedAt,
    lastCheckedAt: new Date().toISOString(),
    lastAlertSignature: remainingDrifts.length > 0 ? buildDriftSignature(remainingDrifts) : null,
    lastError: null,
  });

  return {
    state: nextState,
    appliedMasks,
    warnings,
  };
}
