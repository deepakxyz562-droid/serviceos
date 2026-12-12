import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  getGoogleBusinessFoodMenus,
  updateGoogleBusinessFoodMenus,
} from '@/lib/social/adapters/googlebusiness';
import {
  countFoodMenuItems,
  fromGoogleFoodMenusResponse,
  mapFoodMenuToBgosProducts,
  normalizeFoodMenuDocument,
  toGoogleFoodMenusPayload,
  type GbpFoodMenuDocument,
} from '@/lib/gbp/food-menu';
import { detectFoodBusinessLabel, isFoodBusinessCategory } from '@/lib/gbp/business-type';
import {
  checkAndEnforcePendingLock,
  getPendingGoogleUpdate,
  setPendingGoogleUpdate,
  type PendingGoogleUpdate,
} from '@/lib/gbp/pending-update';
import {
  parseBgosProducts,
  parseBgosStoreSettings,
  parseSocialProfiles,
  persistStoreCatalogAndSync,
} from '@/lib/bgos-store-catalog';
import { invalidatePlacePayloadCache } from '@/app/api/gbp/place/route';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';
import { syncGooglePlaceActionsForTenant } from '@/lib/gbp/place-actions-sync';

export const dynamic = 'force-dynamic';

function parseJsonObj(raw: string | null | undefined): Record<string, any> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const forceRefresh = request.nextUrl.searchParams.get('refresh') === 'true';
    const [tenant, googleAccount] = await Promise.all([
      db.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          publicSlug: true,
          industry: true,
          country: true,
          currency: true,
          settingsJson: true,
          brandProfile: { select: { businessName: true, industry: true, location: true } },
        },
      }),
      prepareGoogleAccount(user.tenantId).catch(() => null),
    ]);

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const settings = parseJsonObj(tenant.settingsJson);
    const currencyCode =
      (tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD')).toUpperCase();
    const category =
      (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory.trim()) ||
      tenant.brandProfile?.industry ||
      tenant.industry ||
      '';
    const additionalCategories = Array.isArray(settings.additionalCategories)
      ? settings.additionalCategories
      : [];

    const isFoodBusiness = isFoodBusinessCategory({
      category,
      additionalCategories,
      industry: tenant.brandProfile?.industry || tenant.industry,
    });
    const foodBusinessLabel = detectFoodBusinessLabel({
      category,
      additionalCategories,
      industry: tenant.brandProfile?.industry || tenant.industry,
    });

    let menu = normalizeFoodMenuDocument(settings.gbpFoodMenu, currencyCode);
    let googleFetchWarning: string | undefined;
    let googleMenusSupported = isFoodBusiness;

    const shouldPullGoogle =
      Boolean(googleAccount) && (forceRefresh || countFoodMenuItems(menu) === 0);

    if (shouldPullGoogle && googleAccount) {
      const liveRes = await getGoogleBusinessFoodMenus(googleAccount);
      if (liveRes.ok && liveRes.data) {
        const googleMenu = fromGoogleFoodMenusResponse(liveRes.data, currencyCode);
        if (countFoodMenuItems(googleMenu) > 0) {
          menu = {
            ...googleMenu,
            publishedToBgosPage: menu.publishedToBgosPage,
          };
          settings.gbpFoodMenu = menu;
          await db.tenant
            .update({
              where: { id: user.tenantId },
              data: { settingsJson: JSON.stringify(settings) },
            })
            .catch(() => {});
        }
      } else if (liveRes.unsupportedCategory) {
        googleMenusSupported = false;
        googleFetchWarning = liveRes.error;
      } else if (liveRes.error) {
        googleFetchWarning = liveRes.error;
      }
    }

    return NextResponse.json({
      isFoodBusiness,
      foodBusinessLabel,
      googleMenusSupported,
      category: category || 'Local Business',
      currencyCode,
      connectedToGoogle: Boolean(googleAccount),
      itemCount: countFoodMenuItems(menu),
      menu,
      googleFetchWarning,
      pendingGoogleUpdate: getPendingGoogleUpdate(tenant.settingsJson),
    });
  } catch (err) {
    console.error('[api/gbp/food-menu GET]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load food menu' },
      { status: 500 },
    );
  }
}

async function handleSaveFoodMenu(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      menu?: unknown;
      pushToGoogle?: boolean;
      syncToBgosPage?: boolean;
    };

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        publicSlug: true,
        country: true,
        currency: true,
        settingsJson: true,
        socialLinksJson: true,
        industry: true,
        brandProfile: { select: { industry: true } },
      },
    });
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const settings = parseJsonObj(tenant.settingsJson);
    const currencyCode =
      (tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD')).toUpperCase();

    if (body.pushToGoogle) {
      const lockCheck = checkAndEnforcePendingLock(tenant.settingsJson);
      if (lockCheck.locked) {
        return NextResponse.json(
          { error: lockCheck.reason, locked: true, pending: lockCheck.pending },
          { status: 409 },
        );
      }
    }

    const normalizedMenu: GbpFoodMenuDocument = normalizeFoodMenuDocument(
      body.menu,
      currencyCode,
    );
    normalizedMenu.updatedAt = new Date().toISOString();

    let syncedToGoogle = false;
    let googleWarning: string | undefined;

    if (body.pushToGoogle) {
      const googleAccount = await prepareGoogleAccount(user.tenantId).catch(() => null);
      if (!googleAccount) {
        googleWarning = 'Google Business Profile is not connected. Menu saved locally in BGOS.';
      } else {
        const locationId = googleAccount.accountId || '';
        const payload = toGoogleFoodMenusPayload(locationId, normalizedMenu);
        const pushRes = await updateGoogleBusinessFoodMenus(googleAccount, payload);
        if (pushRes.ok) {
          syncedToGoogle = true;
          normalizedMenu.syncedToGoogle = true;
          normalizedMenu.lastSyncedAt = new Date().toISOString();

          const pending: PendingGoogleUpdate = {
            status: 'PENDING',
            type: 'profile',
            label: `Food Menu (${countFoodMenuItems(normalizedMenu)} dishes)`,
            submittedAt: new Date().toISOString(),
            targetFields: ['foodMenus'],
            hasPendingEdits: true,
          };
          await setPendingGoogleUpdate(user.tenantId, pending).catch(() => {});
        } else {
          googleWarning = pushRes.error || 'Google declined the Food Menu push; saved locally in BGOS.';
        }
      }
    }

    if (body.syncToBgosPage) {
      const existingProducts = parseBgosProducts(settings);
      const existingStoreSettings = parseBgosStoreSettings(settings);
      const socialProfiles = parseSocialProfiles(tenant.socialLinksJson, settings);
      const nextProducts = mapFoodMenuToBgosProducts(normalizedMenu, existingProducts);
      await persistStoreCatalogAndSync({
        tenantId: user.tenantId,
        settings,
        products: nextProducts,
        storeSettings: {
          ...existingStoreSettings,
          foodOrderingEnabled: true,
          pickupEnabled: true,
          inStoreShoppingEnabled: true,
        },
        socialProfiles,
      }).catch((err) => console.warn('[food-menu] bgos store sync warning:', err));

      normalizedMenu.publishedToBgosPage = true;
      await syncGooglePlaceActionsForTenant({
        tenantId: user.tenantId,
        includeOrdering: true,
      }).catch(() => {});
    }

    // Re-read latest settingsJson so any store catalog changes aren't overwritten
    const latestTenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true },
    });
    const latestSettings = parseJsonObj(latestTenant?.settingsJson || tenant.settingsJson);
    latestSettings.gbpFoodMenu = normalizedMenu;

    await db.tenant.update({
      where: { id: user.tenantId },
      data: { settingsJson: JSON.stringify(latestSettings) },
    });

    invalidatePlacePayloadCache(user.tenantId);
    invalidateBootstrapCache(user.tenantId);

    return NextResponse.json({
      success: true,
      syncedToGoogle,
      publishedToBgosPage: Boolean(normalizedMenu.publishedToBgosPage),
      itemCount: countFoodMenuItems(normalizedMenu),
      menu: normalizedMenu,
      warning: googleWarning,
      message: syncedToGoogle
        ? 'Menu saved and synced directly to Google Business Profile.'
        : normalizedMenu.publishedToBgosPage
          ? 'Menu saved & published to your bgos.site QR Menu!'
          : 'Food menu saved in BGOS.',
    });
  } catch (err) {
    console.error('[api/gbp/food-menu SAVE]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save food menu' },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  return handleSaveFoodMenu(request);
}

export async function POST(request: NextRequest) {
  return handleSaveFoodMenu(request);
}
