import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import { decryptToken, encryptToken } from '@/lib/social/crypto';
import { refreshExpiredToken } from '@/lib/social/token-refresh';
import { locationsMatch, normalizeGbpLocationKey, syncWorkspaceBusinessIdentity } from '@/lib/bgos-workspace-identity-sync';

export interface DiscoveredGbpAccount {
  name: string;
  accountName: string;
}

export interface DiscoveredGbpLocation {
  name: string;
  locationId: string;
  title: string;
  category?: string;
  placeId?: string;
  mapsUri?: string;
  address?: string;
  city?: string;
  regionCode?: string;
  phone?: string;
  website?: string;
}

function parseJsonObject(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...(raw as Record<string, any>) };
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function extractGbpLocationId(locationName: string): string {
  const parts = String(locationName || '').split('/').filter(Boolean);
  return parts[parts.length - 1] || locationName;
}

/**
 * Fetch Google Business Profile API endpoints with exponential backoff on 429 rate limits.
 */
export async function fetchGbpWithRetry(
  url: string,
  accessToken: string,
  label: string,
  maxRetries = 3,
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (res.ok) return res;

    if (res.status === 429) {
      const text = await res.text().catch(() => '');
      const isHardZeroQuota =
        text.includes("limit 'Requests per minute'") || text.includes('Quota exceeded');

      if (isHardZeroQuota || attempt >= maxRetries) {
        throw new Error(
          `Google's Business Profile API rate limit exceeded. Please wait 1 minute and try again. ` +
            `(Last response: ${text.slice(0, 200)})`,
        );
      }

      const backoffMs = Math.pow(2, attempt + 1) * 1000;
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
      continue;
    }

    const text = await res.text().catch(() => '');
    throw new Error(`${label} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }

  throw new Error(`${label} failed after ${maxRetries} retries`);
}

/**
 * List all GBP accounts accessible by `accessToken`, following pagination tokens.
 */
export async function fetchAllGbpAccounts(accessToken: string): Promise<DiscoveredGbpAccount[]> {
  const accounts: DiscoveredGbpAccount[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 10; page++) {
    const url = new URL('https://mybusinessaccountmanagement.googleapis.com/v1/accounts');
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetchGbpWithRetry(url.toString(), accessToken, 'List GBP accounts');
    const body = (await res.json()) as {
      accounts?: DiscoveredGbpAccount[];
      nextPageToken?: string;
    };
    if (Array.isArray(body.accounts)) {
      accounts.push(...body.accounts);
    }
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }

  return accounts;
}

/**
 * List all GBP locations under `accountName`, following pagination tokens.
 */
export async function fetchAllGbpLocations(
  accessToken: string,
  accountName: string,
): Promise<DiscoveredGbpLocation[]> {
  const locations: DiscoveredGbpLocation[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 10; page++) {
    const url = new URL(
      `https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations`,
    );
    url.searchParams.set(
      'readMask',
      'name,title,storefrontAddress,categories,metadata,websiteUri,phoneNumbers',
    );
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetchGbpWithRetry(
      url.toString(),
      accessToken,
      `List GBP locations for ${accountName}`,
    );
    const body = (await res.json()) as {
      locations?: Array<{
        name?: string;
        title?: string;
        categories?: { primaryCategory?: { displayName?: string } };
        metadata?: { placeId?: string; mapsUri?: string };
        storefrontAddress?: {
          addressLines?: string[];
          locality?: string;
          administrativeArea?: string;
          postalCode?: string;
          regionCode?: string;
          country?: string;
        };
        websiteUri?: string;
        phoneNumbers?: { primaryPhone?: string } | Array<{ phoneNumber?: string }>;
      }>;
      nextPageToken?: string;
    };

    for (const l of body.locations || []) {
      const addr = l.storefrontAddress;
      const parts: string[] = [];
      if (addr?.addressLines) parts.push(...addr.addressLines);
      if (addr?.locality) parts.push(addr.locality);
      if (addr?.administrativeArea) parts.push(addr.administrativeArea);
      if (addr?.postalCode) parts.push(addr.postalCode);
      if (addr?.country) parts.push(addr.country);

      const phone =
        !Array.isArray(l.phoneNumbers) && l.phoneNumbers?.primaryPhone
          ? l.phoneNumbers.primaryPhone
          : Array.isArray(l.phoneNumbers)
            ? l.phoneNumbers[0]?.phoneNumber
            : undefined;

      const rawName = l.name || '';
      locations.push({
        name: rawName,
        locationId: extractGbpLocationId(rawName),
        title: l.title || '',
        category: l.categories?.primaryCategory?.displayName,
        placeId: l.metadata?.placeId,
        mapsUri: l.metadata?.mapsUri,
        address: parts.length > 0 ? parts.join(', ') : undefined,
        city: addr?.locality?.trim() || undefined,
        regionCode: addr?.regionCode?.trim().toUpperCase() || undefined,
        phone,
        website: l.websiteUri,
      });
    }

    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }

  return locations;
}

/**
 * Refresh all live Google Business locations for a user (discover newly added listings
 * and propagate renamed Google Business titles to both SocialAccount rows and bound BGOS workspaces).
 */
export async function syncLiveGbpLocationsForUser(params: {
  userId: string;
  tenantId: string;
  socialAccounts: Array<Record<string, any>>;
  userWorkspaces: Array<{ tenantId: string; boundGbpLocationId: string | null }>;
  force?: boolean;
}): Promise<{ refreshedCount: number }> {
  const { userId, tenantId, socialAccounts, userWorkspaces, force } = params;
  if (!userId || !tenantId || socialAccounts.length === 0) {
    return { refreshedCount: 0 };
  }

  const cooldownKey = `gbp:live-discover-sync:${userId}`;
  if (!force && cache.get(cooldownKey)) {
    return { refreshedCount: 0 };
  }

  // Pick one usable credential per connected Google email to avoid duplicate API calls
  const credentialSources: Array<{
    sa: Record<string, any>;
    meta: Record<string, any>;
    accessToken: string;
    refreshToken?: string;
    tokenExpiry?: Date;
  }> = [];
  const seenCredentialEmails = new Set<string>();

  for (const sa of socialAccounts) {
    if (!sa?.accessToken) continue;
    const meta = parseJsonObject(sa.metadata);
    const emailKey = String(meta.googleEmail || sa.connectedById || sa.id).toLowerCase();
    if (seenCredentialEmails.has(emailKey)) continue;

    try {
      const rawAccessToken = decryptToken(sa.accessToken);
      const rawRefreshToken = sa.refreshToken ? decryptToken(sa.refreshToken) : undefined;
      const refreshed = await refreshExpiredToken({
        id: sa.id,
        platform: 'googlebusiness',
        accountId: sa.accountId,
        accountName: sa.accountName,
        accessToken: rawAccessToken,
        refreshToken: rawRefreshToken,
        tokenExpiry: sa.tokenExpiry || undefined,
        metadata: meta,
      });
      if (!refreshed?.accessToken) continue;
      seenCredentialEmails.add(emailKey);
      credentialSources.push({
        sa,
        meta,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken || rawRefreshToken,
        tokenExpiry: refreshed.tokenExpiry,
      });
    } catch {
      continue;
    }
  }

  if (credentialSources.length === 0) {
    return { refreshedCount: 0 };
  }

  cache.set(cooldownKey, true, 45);
  let refreshedCount = 0;

  for (const cred of credentialSources) {
    const accounts = await fetchAllGbpAccounts(cred.accessToken).catch(() => []);
    for (const acc of accounts) {
      const locations = await fetchAllGbpLocations(cred.accessToken, acc.name).catch(() => []);
      for (const loc of locations) {
        if (!loc.name && !loc.locationId) continue;
        refreshedCount++;

        const matchingRows = socialAccounts.filter((sa) =>
          locationsMatch(sa.accountId, loc.locationId || loc.name),
        );

        const nextTitle = loc.title?.trim();
        for (const row of matchingRows) {
          const prevMeta = parseJsonObject(row.metadata);
          const mergedMeta = {
            ...prevMeta,
            accountName: acc.name,
            locationId: loc.locationId,
            locationName: loc.name,
            ...(nextTitle ? { locationTitle: nextTitle } : {}),
            ...(loc.category ? { category: loc.category } : {}),
            ...(loc.placeId ? { placeId: loc.placeId } : {}),
            ...(loc.mapsUri ? { mapsUri: loc.mapsUri } : {}),
            ...(loc.address ? { address: loc.address } : {}),
            ...(loc.phone ? { phone: loc.phone } : {}),
            ...(loc.website ? { website: loc.website } : {}),
          };

          const titleChanged = Boolean(nextTitle && row.accountName !== nextTitle);
          const metaChanged =
            (nextTitle && prevMeta.locationTitle !== nextTitle) ||
            (loc.category && prevMeta.category !== loc.category) ||
            (loc.address && prevMeta.address !== loc.address);

          if ((titleChanged || metaChanged) && typeof db.socialAccount?.update === 'function') {
            await db.socialAccount
              .update({
                where: { id: row.id },
                data: {
                  ...(nextTitle ? { accountName: nextTitle } : {}),
                  metadata: JSON.stringify(mergedMeta),
                },
              })
              .catch(() => null);
          }
        }

        // If Google returned a newly added location not yet saved in DB, persist it under the current tenant
        // only when it is not already bound to another workspace and the current tenant isn't bound to a different location.
        const locKeyForBinding = loc.locationId || loc.name;
        const boundToOtherWorkspace = userWorkspaces.some(
          (ws) => ws.tenantId !== tenantId && ws.boundGbpLocationId && locationsMatch(ws.boundGbpLocationId, locKeyForBinding),
        );
        const currentWorkspace = userWorkspaces.find((ws) => ws.tenantId === tenantId);
        const currentTenantBoundElsewhere = Boolean(
          currentWorkspace?.boundGbpLocationId && !locationsMatch(currentWorkspace.boundGbpLocationId, locKeyForBinding),
        );
        if (matchingRows.length === 0 && !boundToOtherWorkspace && !currentTenantBoundElsewhere && typeof db.socialAccount?.upsert === 'function') {
          const encryptedAccess = encryptToken(cred.accessToken);
          const encryptedRefresh = cred.refreshToken ? encryptToken(cred.refreshToken) : cred.sa.refreshToken || null;
          const locIdKey = normalizeGbpLocationKey(loc.locationId || loc.name);
          await db.socialAccount
            .upsert({
              where: {
                tenantId_platform_accountId: {
                  tenantId,
                  platform: 'googlebusiness',
                  accountId: locIdKey,
                },
              },
              create: {
                tenantId,
                platform: 'googlebusiness',
                accountId: locIdKey,
                accountName: nextTitle || loc.name,
                accessToken: encryptedAccess,
                refreshToken: encryptedRefresh,
                tokenExpiry: cred.tokenExpiry || null,
                scopes: cred.sa.scopes || '',
                metadata: JSON.stringify({
                  accountName: acc.name,
                  locationId: locIdKey,
                  locationName: loc.name,
                  locationTitle: nextTitle || loc.name,
                  category: loc.category,
                  placeId: loc.placeId,
                  mapsUri: loc.mapsUri,
                  address: loc.address,
                  phone: loc.phone,
                  website: loc.website,
                  googleEmail: cred.meta.googleEmail,
                  googleName: cred.meta.googleName,
                  googlePicture: cred.meta.googlePicture,
                }),
                connectedById: userId,
                isActive: true,
              },
              update: {
                accountName: nextTitle || loc.name,
                accessToken: encryptedAccess,
                ...(encryptedRefresh ? { refreshToken: encryptedRefresh } : {}),
                tokenExpiry: cred.tokenExpiry || null,
                isActive: true,
              },
            })
            .catch(() => null);
        }

        // Propagate renamed title / metadata to every bound BGOS workspace matching this Google location
        if (nextTitle) {
          const matchingTenants = new Set<string>();
          for (const ws of userWorkspaces) {
            if (ws.tenantId && ws.boundGbpLocationId && locationsMatch(ws.boundGbpLocationId, loc.locationId || loc.name)) {
              matchingTenants.add(ws.tenantId);
            }
          }
          for (const row of matchingRows) {
            if (row.tenantId) matchingTenants.add(row.tenantId);
          }

          for (const targetTenantId of matchingTenants) {
            await syncWorkspaceBusinessIdentity({
              tenantId: targetTenantId,
              locationId: loc.locationId || loc.name,
              title: nextTitle,
              category: loc.category,
              address: loc.address,
              city: loc.city,
              country: loc.regionCode,
              placeId: loc.placeId,
              source: 'gbp_live_sync',
            }).catch(() => null);
          }
        }
      }
    }
  }

  return { refreshedCount };
}
