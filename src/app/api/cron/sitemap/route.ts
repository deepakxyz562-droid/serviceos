import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/cron-auth';
import {
  regenerateSitemaps,
  markAllBusinessFilesDirty,
  invalidateBusinessUrlCache,
} from '@/lib/sitemap';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function handleSitemapCron(request: NextRequest) {
  const authError = verifyCronAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const force = searchParams.get('force') === '1' || searchParams.get('force') === 'true';

  if (force) {
    // Clear any stale lock and force all 4 sitemap buckets to regenerate
    await db.sitemapState
      .update({
        where: { id: 'singleton' },
        data: { lockAt: null },
      })
      .catch(() => undefined);
    await markAllBusinessFilesDirty();
    invalidateBusinessUrlCache();
  }

  const result = await regenerateSitemaps();
  return NextResponse.json(
    {
      success: result.ran && result.results.every((r) => r.ok),
      force,
      ...result,
    },
    { status: 200 },
  );
}

export async function GET(request: NextRequest) {
  return handleSitemapCron(request);
}

export async function POST(request: NextRequest) {
  return handleSitemapCron(request);
}
