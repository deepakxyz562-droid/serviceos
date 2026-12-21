import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getAuthUser } from '@/lib/auth';
import { signRewardsQrToken } from '@/lib/bgos-loyalty';
import { GET as workspace } from '../workspace/route';
import type { BgosWorkspace } from '../../../../../shared/bgos-contracts';

export async function GET(request: NextRequest) {
  const result = await workspace();
  if (!result.ok) return result;
  const data: BgosWorkspace = await result.json();
  const authUser = await getAuthUser().catch(() => null);
  const targetParam = request.nextUrl.searchParams.get('target');
  const modeParam = request.nextUrl.searchParams.get('mode');
  const base = (process.env.BGOS_PUBLIC_URL || 'https://bgos.site').replace(/\/+$/, '');
  const smartReviewUrl = data.publicSlug
    ? `${base}/r/${encodeURIComponent(data.publicSlug)}`
    : null;
  const rewardsQrToken = authUser?.tenantId ? signRewardsQrToken(authUser.tenantId) : '';
  const target =
    targetParam === 'review'
      ? (modeParam === 'direct' ? data.links.review : smartReviewUrl || data.links.review)
      : targetParam === 'booking'
        ? data.links.booking
        : targetParam === 'checkin'
          ? (data.links.profile
              ? `${data.links.profile.replace(/\/+$/, '')}/rewards${rewardsQrToken ? `?qr=${encodeURIComponent(rewardsQrToken)}&src=qr` : '?src=qr'}`
              : null)
          : targetParam === 'store'
            ? (data.links.profile
                ? `${data.links.profile.replace(/\/+$/, '')}/store${
                    data.storeSettings?.offer?.enabled && data.storeSettings?.offer?.code
                      ? `?offer=${encodeURIComponent(data.storeSettings.offer.code)}&src=qr`
                      : '?src=qr'
                  }`
                : null)
            : data.links.profile;
  if (!target) return NextResponse.json({ error: 'Publish your profile or connect your Google Business location first.' }, { status: 409 });
  const url = new URL(target, base).toString();
  const image = await QRCode.toDataURL(url, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#10243A', light: '#FFFFFF' } });
  return NextResponse.json({ image, url }, { headers: { 'Cache-Control': 'private, no-store' } });
}
