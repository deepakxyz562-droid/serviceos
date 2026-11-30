import { db } from '@/lib/db';
import { cache } from '@/lib/cache';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';
import { invalidateBusinessIntelligence } from '@/lib/business-intelligence/service';
import { invalidatePlacePayloadCacheForTenant } from '@/lib/social/google-connection-state';
import { invalidateGooglePlaceCache } from '@/lib/social/adapters/googlebusiness';
import { allocateCanonicalBgosSlug } from '@/lib/bgos-slug-service';
import { isFieserosHostedUrl } from '@/lib/seo/presence-mode';
import { revalidatePublicBusiness } from '@/lib/public-business';

export type WorkspaceIdentitySyncSource =
  | 'gbp_live_sync'
  | 'manual_edit'
  | 'gbp_reselect'
  | 'workspace_settings';

export interface SyncWorkspaceIdentityInput {
  tenantId: string;
  locationId?: string | null;
  title?: string | null;
  category?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  placeId?: string | null;
  source?: WorkspaceIdentitySyncSource;
  forceSyncPrimary?: boolean;
  syncSocialAccount?: boolean;
}

export interface SyncWorkspaceIdentityResult {
  updated: boolean;
  skippedReason?: string;
  previousTitle?: string | null;
  syncedTitle?: string | null;
}

function safeParseJson(raw?: string | null): Record<string, any> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function normalizeGbpLocationKey(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const parts = clean.split('/').filter(Boolean);
  return (parts[parts.length - 1] || clean).toLowerCase();
}

export function locationsMatch(a?: string | null, b?: string | null): boolean {
  const na = normalizeGbpLocationKey(a);
  const nb = normalizeGbpLocationKey(b);
  if (!na || !nb) return false;
  return na === nb || String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function normalizePlaceId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/^places\//, '').trim();
  return /^ChI[A-Za-z0-9_-]+$/.test(cleaned) ? cleaned : null;
}

function cleanDisplayTitle(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(accounts\/primary|google business|google business profile|business profile)$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function isPlaceholderCategory(val?: string | null): boolean {
  const clean = String(val || '').trim().toLowerCase();
  return !clean || /^(local business|professional services|business|general|services|other)$/i.test(clean);
}

/**
 * Synchronize live or edited business identity across Tenant, Workspace, BrandProfile,
 * SocialAccount metadata, and tenant settingsJson, then bust in-memory caches.
 */
export async function syncWorkspaceBusinessIdentity(
  params: SyncWorkspaceIdentityInput,
): Promise<SyncWorkspaceIdentityResult> {
  const { tenantId } = params;
  if (!tenantId) return { updated: false, skippedReason: 'missing_tenant' };

  const tenant = await db.tenant
    .findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        publicSlug: true,
        website: true,
        industry: true,
        address: true,
        city: true,
        country: true,
        googlePlaceId: true,
        settingsJson: true,
      },
    })
    .catch(() => null);

  if (!tenant) return { updated: false, skippedReason: 'tenant_not_found' };

  const settings = safeParseJson(tenant.settingsJson);
  const boundLoc =
    (typeof settings.boundGbpLocationId === 'string' && settings.boundGbpLocationId.trim()) ||
    (typeof settings.activeGbpLocationId === 'string' && settings.activeGbpLocationId.trim()) ||
    '';

  if (
    params.source === 'gbp_live_sync' &&
    boundLoc &&
    params.locationId &&
    !locationsMatch(boundLoc, params.locationId)
  ) {
    return {
      updated: false,
      previousTitle: tenant.name,
      skippedReason: 'bound_location_mismatch',
    };
  }

  const nextTitle = cleanDisplayTitle(params.title);
  const nextCategory = !isPlaceholderCategory(params.category) ? String(params.category).trim() : '';
  const nextAddress = String(params.address || '').trim();
  const nextCity = String(params.city || '').trim();
  const nextCountry = String(params.country || '').trim().toUpperCase();
  const nextPlaceId = normalizePlaceId(params.placeId);

  const locKey = String(params.locationId || boundLoc || '').trim();
  const prevTitle = tenant.name;

  const tenantUpdate: Record<string, any> = {};
  let settingsChanged = false;
  let primaryNameUpdated = false;

  if (nextTitle) {
    if (settings.activeGbpTitle !== nextTitle) {
      settings.activeGbpTitle = nextTitle;
      settingsChanged = true;
    }
    if (typeof settings.locationName === 'string' && settings.locationName.trim() && settings.locationName !== nextTitle) {
      settings.locationName = nextTitle;
      settingsChanged = true;
    }
    if (settings.bookingPageConfig && typeof settings.bookingPageConfig === 'object') {
      if (settings.bookingPageConfig.businessName !== nextTitle) {
        settings.bookingPageConfig = {
          ...settings.bookingPageConfig,
          businessName: nextTitle,
        };
        settingsChanged = true;
      }
    }
    if (locKey) {
      const profiles =
        settings.locationProfiles && typeof settings.locationProfiles === 'object'
          ? { ...settings.locationProfiles }
          : {};
      const existingLoc = profiles[locKey] && typeof profiles[locKey] === 'object' ? profiles[locKey] : {};
      if (existingLoc.title !== nextTitle) {
        profiles[locKey] = {
          ...existingLoc,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
        };
        settings.locationProfiles = profiles;
        settingsChanged = true;
      }
    }
    if (tenant.name !== nextTitle) {
      tenantUpdate.name = nextTitle;
      primaryNameUpdated = true;
    }
  }

  const prevSlugCandidates = new Set<string>(
    [
      tenant.publicSlug,
      tenant.slug,
      typeof settings.bookingPageConfig?.publicSlug === 'string'
        ? settings.bookingPageConfig.publicSlug
        : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim()),
  );
  let syncedSlug: string | null = null;
  if (
    primaryNameUpdated &&
    nextTitle &&
    settings.bookingPageConfig?.customSlugLocked !== true &&
    (params.source === 'gbp_live_sync' ||
      params.source === 'gbp_reselect' ||
      params.source === 'manual_edit')
  ) {
    const nextCanonicalSlug = await allocateCanonicalBgosSlug(nextTitle, {
      excludeTenantId: tenantId,
    });
    if (
      nextCanonicalSlug &&
      (tenant.slug !== nextCanonicalSlug ||
        tenant.publicSlug !== nextCanonicalSlug ||
        settings.bookingPageConfig?.publicSlug !== nextCanonicalSlug)
    ) {
      syncedSlug = nextCanonicalSlug;
      tenantUpdate.slug = nextCanonicalSlug;
      tenantUpdate.publicSlug = nextCanonicalSlug;
      settings.bookingPageConfig = {
        ...(settings.bookingPageConfig && typeof settings.bookingPageConfig === 'object'
          ? settings.bookingPageConfig
          : {}),
        businessName: nextTitle,
        publicSlug: nextCanonicalSlug,
      };
      const nextHostedUrl = `https://bgos.site/${nextCanonicalSlug}`;
      if (isFieserosHostedUrl(tenant.website)) {
        tenantUpdate.website = nextHostedUrl;
      }
      if (isFieserosHostedUrl(settings.bookingPageConfig?.website)) {
        settings.bookingPageConfig.website = nextHostedUrl;
      }
      settingsChanged = true;
    }
  }

  if (nextCategory && tenant.industry !== nextCategory) {
    if (
      typeof settings.activeGbpCategory === 'string' &&
      settings.activeGbpCategory.trim().toLowerCase() !== nextCategory.toLowerCase()
    ) {
      delete settings.businessIntelligence;
    }
    if (settings.activeGbpCategory !== nextCategory) {
      settings.activeGbpCategory = nextCategory;
      settingsChanged = true;
    }
    if (params.forceSyncPrimary || params.source === 'gbp_live_sync' || params.source === 'manual_edit') {
      tenantUpdate.industry = nextCategory;
    }
  }

  if (nextAddress && settings.activeGbpAddress !== nextAddress) {
    settings.activeGbpAddress = nextAddress;
    settingsChanged = true;
    if (!tenant.address || params.forceSyncPrimary || params.source === 'manual_edit') {
      tenantUpdate.address = nextAddress;
    }
  }

  if (nextCity && (settings.activeGbpCity !== nextCity || tenant.city !== nextCity)) {
    settings.activeGbpCity = nextCity;
    settingsChanged = true;
    if (tenant.city !== nextCity) {
      tenantUpdate.city = nextCity;
    }
  }

  if (nextCountry && /^[A-Z]{2}$/.test(nextCountry) && tenant.country !== nextCountry) {
    tenantUpdate.country = nextCountry;
  }

  if (nextPlaceId && (settings.activeGbpPlaceId !== nextPlaceId || tenant.googlePlaceId !== nextPlaceId)) {
    settings.activeGbpPlaceId = nextPlaceId;
    settingsChanged = true;
    if (!tenant.googlePlaceId || params.forceSyncPrimary) {
      tenantUpdate.googlePlaceId = nextPlaceId;
    }
  }

  // Bust competitorSpyCache selfMapsRank query baseline if business title changed
  if (primaryNameUpdated && settings.competitorSpyCache && typeof settings.competitorSpyCache === 'object') {
    delete settings.competitorSpyCache.selfMapsRank;
    settingsChanged = true;
  }

  if (settingsChanged) {
    tenantUpdate.settingsJson = JSON.stringify(settings);
  }

  let socialUpdated = false;
  if (params.syncSocialAccount !== false && nextTitle && db.socialAccount?.findMany) {
    try {
      const gbpAccounts = await db.socialAccount.findMany({
        where: { tenantId, platform: 'googlebusiness', isActive: true },
        select: { id: true, accountId: true, accountName: true, metadata: true },
        take: 10,
      });

      const targets = gbpAccounts.filter((sa: any) => {
        if (!params.locationId && gbpAccounts.length === 1) return true;
        if (params.locationId && (locationsMatch(sa.accountId, params.locationId) || sa.id === params.locationId)) {
          return true;
        }
        return boundLoc ? locationsMatch(sa.accountId, boundLoc) : gbpAccounts.length === 1;
      });

      for (const sa of targets) {
        const meta =
          typeof sa.metadata === 'string'
            ? safeParseJson(sa.metadata)
            : sa.metadata && typeof sa.metadata === 'object'
              ? { ...(sa.metadata as Record<string, any>) }
              : {};
        let saChanged = false;
        const nextSaData: Record<string, any> = {};

        if (sa.accountName !== nextTitle) {
          nextSaData.accountName = nextTitle;
          saChanged = true;
        }
        if (meta.locationTitle !== nextTitle) {
          meta.locationTitle = nextTitle;
          saChanged = true;
        }
        if (nextCategory && meta.category !== nextCategory) {
          meta.category = nextCategory;
          saChanged = true;
        }
        if (nextAddress && meta.address !== nextAddress) {
          meta.address = nextAddress;
          saChanged = true;
        }
        if (nextCity && meta.city !== nextCity) {
          meta.city = nextCity;
          saChanged = true;
        }
        if (nextPlaceId && meta.placeId !== nextPlaceId) {
          meta.placeId = nextPlaceId;
          saChanged = true;
        }
        if (saChanged && db.socialAccount?.update) {
          nextSaData.metadata = JSON.stringify(meta);
          await db.socialAccount.update({ where: { id: sa.id }, data: nextSaData }).catch(() => {});
          socialUpdated = true;
        }
      }
    } catch {}
  }

  const hasTenantDbChanges = Object.keys(tenantUpdate).length > 0;
  if (!hasTenantDbChanges && !socialUpdated) {
    return {
      updated: false,
      previousTitle: prevTitle,
      syncedTitle: nextTitle || prevTitle,
    };
  }

  const updates: Array<Promise<any>> = [];

  if (hasTenantDbChanges) {
    updates.push(
      db.tenant.update({
        where: { id: tenantId },
        data: tenantUpdate,
      }),
    );
  }

  if (nextTitle && db.workspace?.updateMany) {
    updates.push(
      db.workspace
        .updateMany({
          where: { tenantId },
          data: {
            name: nextTitle,
            ...(syncedSlug ? { slug: syncedSlug } : {}),
            ...(tenantUpdate.industry ? { industry: tenantUpdate.industry } : {}),
          },
        })
        .catch(() => {}),
    );
  }

  if ((nextTitle || tenantUpdate.industry || nextCity) && db.brandProfile?.findUnique) {
    updates.push(
      db.brandProfile
        .findUnique({ where: { tenantId }, select: { id: true, businessName: true, industry: true, location: true } })
        .then((bp: any) => {
          if (!bp || !db.brandProfile?.update) return;
          const bpData: Record<string, any> = {};
          if (nextTitle && bp.businessName !== nextTitle) bpData.businessName = nextTitle;
          if (tenantUpdate.industry && bp.industry !== tenantUpdate.industry) bpData.industry = tenantUpdate.industry;
          if (nextCity && bp.location !== nextCity) bpData.location = nextCity;
          if (Object.keys(bpData).length > 0) {
            return db.brandProfile.update({ where: { id: bp.id }, data: bpData });
          }
        })
        .catch(() => {}),
    );
  }

  await Promise.all(updates);

  // Bust all caches so dashboard bootstrap, workspace list, place card, public pages, and 4-tier reports update immediately
  cache.invalidateByPrefix(`report_4tier:${tenantId}:`);
  invalidateBootstrapCache(tenantId);
  invalidatePlacePayloadCacheForTenant(tenantId);
  invalidateGooglePlaceCache(params.locationId || boundLoc || undefined);
  invalidateBusinessIntelligence(tenantId);
  if (syncedSlug) {
    for (const oldSlug of prevSlugCandidates) {
      try { revalidatePublicBusiness(oldSlug); } catch {}
    }
    try { revalidatePublicBusiness(syncedSlug); } catch {}
    if (params.source === 'gbp_live_sync' || params.source === 'gbp_reselect') {
      import('@/lib/gbp/place-actions-sync')
        .then(({ syncGooglePlaceActionsForTenant }) =>
          syncGooglePlaceActionsForTenant({
            tenantId,
            includeAppointment: settings.bookingPageConfig?.onlineBookingEnabled !== false,
            includeOrdering: false,
          }),
        )
        .catch(() => {});
    }
  }

  return {
    updated: true,
    previousTitle: prevTitle,
    syncedTitle: nextTitle || prevTitle,
  };
}
