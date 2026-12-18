import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { getAdminClient, shouldUseSupabaseDB } from '@/lib/supabase-db';
import { BGOS_RESERVED_SLUGS } from '../../../shared/bgos-public-routes';

const shortCodeTenantCache = new Map<string, string>();

export type BgosShortUrlType = 'redirect' | 'bio' | 'vcard' | 'review';

export interface BgosShortUrlEntry {
  id: string;
  code: string;
  type: BgosShortUrlType;
  targetUrl?: string | null;
  label?: string | null;
  clicks: number;
  lastClickedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_TYPES = new Set<BgosShortUrlType>(['redirect', 'bio', 'vcard', 'review']);

export function normalizeShortCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateShortCode(): string {
  return randomBytes(4).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 6) || `u${Date.now().toString(36).slice(-5)}`;
}

export function normalizeRedirectUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildShortPublicUrl(code: string, origin = 'https://bgos.site'): string {
  return `${origin.replace(/\/+$/, '')}/${encodeURIComponent(code)}`;
}

function parseShortUrlsFromSettings(settingsJson?: string | Record<string, any> | null): {
  settings: Record<string, any>;
  items: BgosShortUrlEntry[];
} {
  let settings: Record<string, any> = {};
  if (settingsJson && typeof settingsJson === 'object' && !Array.isArray(settingsJson)) {
    settings = settingsJson;
  } else if (typeof settingsJson === 'string') {
    try {
      settings = JSON.parse(settingsJson || '{}') || {};
    } catch {
      settings = {};
    }
  }
  const items = Array.isArray(settings.shortUrls) ? (settings.shortUrls as BgosShortUrlEntry[]) : [];
  return { settings, items };
}

async function findTenantOwningShortCode(code: string): Promise<{
  tenant: { id: string; slug: string | null };
  settings: Record<string, any>;
  items: BgosShortUrlEntry[];
  index: number;
  entry: BgosShortUrlEntry;
} | null> {
  const cachedTenantId = shortCodeTenantCache.get(code);
  if (cachedTenantId) {
    const cachedTenant = await db.tenant
      .findUnique({
        where: { id: cachedTenantId },
        select: { id: true, slug: true, settingsJson: true },
      })
      .catch(() => null);
    if (cachedTenant) {
      const { settings, items } = parseShortUrlsFromSettings(cachedTenant.settingsJson);
      const index = items.findIndex((it) => it.code === code);
      if (index !== -1) {
        return {
          tenant: { id: cachedTenant.id, slug: cachedTenant.slug },
          settings,
          items,
          index,
          entry: items[index],
        };
      }
    }
    shortCodeTenantCache.delete(code);
  }

  let tenants: Array<{ id: string; slug: string | null; settingsJson: string | Record<string, any> | null }> = [];
  if (shouldUseSupabaseDB()) {
    const { data, error } = await getAdminClient()
      .from('Tenant')
      .select('id, slug, settingsJson')
      .ilike('settingsJson', `%${code}%`)
      .limit(20);
    if (error) {
      console.error('[bgos/short-urls] Supabase ilike lookup failed:', error);
    } else if (Array.isArray(data)) {
      tenants = data as Array<{ id: string; slug: string | null; settingsJson: string | Record<string, any> | null }>;
    }
  } else {
    tenants = await db.tenant
      .findMany({
        where: { settingsJson: { not: '{}' } },
        select: { id: true, slug: true, settingsJson: true },
        take: 5000,
      })
      .catch((err) => {
        console.error('[bgos/short-urls] findTenantOwningShortCode query failed:', err);
        return [] as Array<{ id: string; slug: string | null; settingsJson: string }>;
      });
  }

  for (const tenant of tenants) {
    const { settings, items } = parseShortUrlsFromSettings(tenant.settingsJson);
    const index = items.findIndex((it) => it.code === code);
    if (index !== -1) {
      shortCodeTenantCache.set(code, tenant.id);
      return {
        tenant: { id: tenant.id, slug: tenant.slug },
        settings,
        items,
        index,
        entry: items[index],
      };
    }
  }

  return null;
}

async function isCodeAvailable(code: string, excludeTenantId?: string): Promise<boolean> {
  if (!code || code.length < 2 || BGOS_RESERVED_SLUGS.has(code)) {
    return false;
  }

  // Never collide with an existing business profile slug
  const existingTenantSlug = await db.tenant
    .findFirst({
      where: { slug: code },
      select: { id: true },
    })
    .catch(() => null);
  if (existingTenantSlug) return false;

  // Check if any tenant already owns this short code
  const owner = await findTenantOwningShortCode(code);
  if (owner) {
    if (!excludeTenantId || owner.tenant.id !== excludeTenantId) return false;
    return false;
  }

  return true;
}

export async function listShortUrls(tenantId: string): Promise<BgosShortUrlEntry[]> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  const { items } = parseShortUrlsFromSettings(tenant?.settingsJson);
  return items;
}

export async function createShortUrl(
  tenantId: string,
  input: {
    type: BgosShortUrlType;
    code?: string;
    targetUrl?: string;
    label?: string;
  },
): Promise<{ entry: BgosShortUrlEntry; shortUrl: string }> {
  if (!VALID_TYPES.has(input.type)) {
    throw new Error('Invalid short URL type. Use redirect, bio, vcard, or review.');
  }

  let validatedTarget: string | null = null;
  if (input.type === 'redirect') {
    validatedTarget = normalizeRedirectUrl(input.targetUrl);
    if (!validatedTarget) {
      throw new Error('A valid http(s) targetUrl is required for redirect links.');
    }
  }

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const { settings, items } = parseShortUrlsFromSettings(tenant.settingsJson);
  if (items.length >= 100) {
    throw new Error('Maximum 100 short URLs per workspace.');
  }

  let code = input.code ? normalizeShortCode(input.code) : '';
  if (code) {
    if (items.some((it) => it.code === code) || !(await isCodeAvailable(code))) {
      throw new Error(`Short link "/${code}" is already taken or reserved. Choose another alias.`);
    }
  } else {
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateShortCode();
      if (!items.some((it) => it.code === candidate) && (await isCodeAvailable(candidate))) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new Error('Could not allocate a unique short code. Please try again.');
    }
  }

  const nowIso = new Date().toISOString();
  const entry: BgosShortUrlEntry = {
    id: `su_${randomBytes(4).toString('hex')}`,
    code,
    type: input.type,
    targetUrl: validatedTarget,
    label: input.label?.trim() || null,
    clicks: 0,
    lastClickedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  settings.shortUrls = [entry, ...items];
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });
  shortCodeTenantCache.set(code, tenantId);

  return {
    entry,
    shortUrl: buildShortPublicUrl(code),
  };
}

export async function updateShortUrl(
  tenantId: string,
  id: string,
  patch: { type?: BgosShortUrlType; targetUrl?: string; label?: string },
): Promise<BgosShortUrlEntry> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const { settings, items } = parseShortUrlsFromSettings(tenant.settingsJson);
  const idx = items.findIndex((it) => it.id === id);
  if (idx === -1) throw new Error('Short URL not found');

  const current = items[idx];
  const nextType = patch.type && VALID_TYPES.has(patch.type) ? patch.type : current.type;
  let nextTarget = current.targetUrl || null;
  if (nextType === 'redirect') {
    if (patch.targetUrl !== undefined) {
      const normalized = normalizeRedirectUrl(patch.targetUrl);
      if (!normalized) throw new Error('Invalid redirect targetUrl');
      nextTarget = normalized;
    }
    if (!nextTarget) throw new Error('targetUrl is required for redirect links');
  } else {
    nextTarget = null;
  }

  const updated: BgosShortUrlEntry = {
    ...current,
    type: nextType,
    targetUrl: nextTarget,
    label: patch.label !== undefined ? patch.label.trim() || null : current.label,
    updatedAt: new Date().toISOString(),
  };

  items[idx] = updated;
  settings.shortUrls = items;
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return updated;
}

export async function deleteShortUrl(tenantId: string, id: string): Promise<boolean> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) return false;

  const { settings, items } = parseShortUrlsFromSettings(tenant.settingsJson);
  const nextItems = items.filter((it) => it.id !== id);
  if (nextItems.length === items.length) return false;

  settings.shortUrls = nextItems;
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });
  return true;
}

export async function resolveBgosShortUrl(rawCode: string): Promise<{
  destination: string;
  entry: BgosShortUrlEntry;
} | null> {
  const code = normalizeShortCode(rawCode);
  if (!code || BGOS_RESERVED_SLUGS.has(code)) return null;

  const match = await findTenantOwningShortCode(code);
  if (!match) return null;

  const { tenant, settings, items, index: idx, entry } = match;
  const tenantSlug = (tenant.slug || tenant.id).trim();

  let destination: string | null = null;
  if (entry.type === 'redirect' && entry.targetUrl) {
    destination = entry.targetUrl;
  } else if (entry.type === 'bio') {
    destination = `/${encodeURIComponent(tenantSlug)}`;
  } else if (entry.type === 'vcard') {
    destination = `/api/public/business/${encodeURIComponent(tenantSlug)}/vcard`;
  } else if (entry.type === 'review') {
    destination = `/r/${encodeURIComponent(tenantSlug)}`;
  }

  if (!destination) return null;

  // Best-effort click tracking
  items[idx] = {
    ...entry,
    clicks: (entry.clicks || 0) + 1,
    lastClickedAt: new Date().toISOString(),
  };
  settings.shortUrls = items;
  void db.tenant
    .update({
      where: { id: tenant.id },
      data: { settingsJson: JSON.stringify(settings) },
    })
    .catch(() => {});

  return { destination, entry };
}

export function parseShortUrlWhatsAppCommand(text: string):
  | { action: 'list' }
  | { action: 'create'; type: BgosShortUrlType; code?: string; targetUrl?: string }
  | null {
  const clean = (text || '').trim();
  const match = clean.match(/^(?:short|shorturl|shortlink)\s+(.+)$/i);
  if (!match) return null;

  const rest = match[1].trim();
  const tokens = rest.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const firstLower = tokens[0].toLowerCase();
  if (firstLower === 'list' || firstLower === 'all') {
    return { action: 'list' };
  }
  if (firstLower === 'bio' || firstLower === 'vcard' || firstLower === 'review') {
    return {
      action: 'create',
      type: firstLower,
      code: tokens[1] ? normalizeShortCode(tokens[1]) : undefined,
    };
  }

  // `short https://example.com` OR `short offer https://example.com`
  if (tokens.length === 1) {
    return { action: 'create', type: 'redirect', targetUrl: tokens[0] };
  }
  return {
    action: 'create',
    type: 'redirect',
    code: normalizeShortCode(tokens[0]),
    targetUrl: tokens.slice(1).join(' '),
  };
}
