import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  generateCustomerPositiveReview,
  resolveCustomerReviewContext,
} from '@/lib/reviews/generate-customer-review';
import { ReviewQrClient } from './review-qr-client';

export const dynamic = 'force-dynamic';

interface ReviewQrPageProps {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ direct?: string; ai?: string }>;
}

export async function generateMetadata({
  params,
}: ReviewQrPageProps): Promise<Metadata> {
  const { code } = await params;
  const ctx = await resolveCustomerReviewContext(code).catch(() => null);
  if (!ctx) {
    return {
      title: 'Google Review Link | BGOS',
    };
  }
  return {
    title: `Review ${ctx.businessName} on Google`,
    description: `Share a quick 5-star review for ${ctx.businessName}.`,
  };
}

/**
 * Public Zero-Question AI Review QR page (`/r/[code]`).
 * - `?direct=1` (or tenant `reviewQrMode === 'direct'` unless `?ai=1`) redirects immediately to Google.
 * - Default AI mode renders a clean card with 5★ visually pre-selected and an AI-written positive
 *   review ready to copy & paste on Google in 1 tap.
 */
export default async function ReviewQrPage({
  params,
  searchParams,
}: ReviewQrPageProps) {
  const { code } = await params;
  const sp = await searchParams;
  const ctx = await resolveCustomerReviewContext(code);

  if (!ctx) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2 shadow-xs">
          <h1 className="text-base font-bold text-slate-900">Review Link Not Found</h1>
          <p className="text-xs text-slate-500">
            This business review QR code could not be matched. Please ask the business team for an updated QR code.
          </p>
        </div>
      </div>
    );
  }

  const wantsDirect =
    sp?.direct === '1' ||
    sp?.direct === 'true' ||
    (ctx.qrMode === 'direct' && sp?.ai !== '1');

  if (wantsDirect) {
    redirect(ctx.reviewDestinationUrl);
  }

  const initialReview = await generateCustomerPositiveReview(ctx, {
    seed: `${ctx.tenantId}_${Date.now()}`,
    timeoutMs: 2800,
  });

  return (
    <ReviewQrClient
      code={code}
      businessName={ctx.businessName}
      logoUrl={ctx.logoUrl}
      category={ctx.category}
      city={ctx.city}
      tagline={ctx.tagline}
      rating={ctx.rating}
      totalReviews={ctx.totalReviews}
      reviewDestinationUrl={ctx.reviewDestinationUrl}
      mapsDestinationUrl={ctx.mapsDestinationUrl}
      initialReviewText={initialReview.reviewText}
    />
  );
}
