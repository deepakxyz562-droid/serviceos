import React from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getBgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { resolveBgosLoyaltyConfig, verifyRewardsQrToken } from '@/lib/bgos-loyalty';
import { recordBgosPublicPageEvent } from '@/lib/bgos-page-analytics';
import { CounterCheckinCard } from '@/components/bgos/public-page/counter-checkin-card';

export const dynamic = 'force-dynamic';

interface RewardsPageProps {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ qr?: string }>;
}

export default async function RewardsCheckinPage({ params, searchParams }: RewardsPageProps) {
  const [{ slug }, resolvedSearch] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({}),
  ]);

  const profile = await getBgosPublicBusinessProfile(slug);
  if (!profile) {
    notFound();
  }

  const qrToken = typeof resolvedSearch?.qr === 'string' ? resolvedSearch.qr.trim() : null;
  const qrVerified = verifyRewardsQrToken(profile.tenantId, qrToken);
  const loyaltyConfig = profile.loyaltyConfig || resolveBgosLoyaltyConfig(null);

  if (qrVerified) {
    void recordBgosPublicPageEvent({
      tenantId: profile.tenantId,
      eventType: 'qr_scan',
      source: 'qr',
      targetLabel: 'rewards_qr',
    }).catch(() => {});
  }

  const whatsappUrl = profile.whatsappDigits
    ? `https://wa.me/${profile.whatsappDigits}?text=${encodeURIComponent(
        `Hi ${profile.businessName}, I just checked my loyalty stamp card!`,
      )}`
    : null;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-center gap-3">
          {profile.logoUrl ? (
            <img
              src={profile.logoUrl}
              alt={profile.businessName}
              className="h-12 w-12 rounded-2xl border border-slate-200 bg-white object-contain p-1 shadow-sm"
            />
          ) : null}
          <div className="text-center">
            <h1 className="text-lg font-bold text-slate-900">{profile.businessName}</h1>
            <p className="text-xs text-slate-500">Counter Loyalty &amp; Rewards</p>
          </div>
        </div>

        <CounterCheckinCard
          slug={profile.slug}
          businessName={profile.businessName}
          accent={profile.accentColor || '#059669'}
          loyaltyConfig={loyaltyConfig}
          instagramUrl={profile.socialLinks?.instagram || null}
          whatsappUrl={whatsappUrl}
          googleReviewUrl={profile.reviewUrl || (profile.slug ? `/r/${profile.slug}` : null)}
          isCheckinMode
          qrToken={qrToken}
          qrVerified={qrVerified}
        />

        <div className="text-center">
          <Link
            href={profile.canonicalUrl || `/b/${profile.slug}`}
            className="text-xs font-medium text-slate-500 hover:text-slate-700 underline"
          >
            Visit {profile.businessName} Page
          </Link>
        </div>
      </div>
    </main>
  );
}
