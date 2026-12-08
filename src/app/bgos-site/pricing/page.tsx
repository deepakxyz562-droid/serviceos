import { headers } from 'next/headers';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  parseBgosRegionParam,
  resolveBgosLandingRegionFromRequest,
} from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';
import { BgosPricingClient } from './pricing-client';

export const metadata = buildBgosPageMetadata({
  title: 'Pricing — BGOS | Free, Starter, Growth & Business Plans',
  description:
    'Explore BGOS Free Forever, Starter ($16/mo global · ₹499/mo India), Growth ($29/mo · ₹1,499/mo), and Business ($79/mo · ₹3,999/mo) plans for Google Maps SEO, AI review replies, and instant bgos.site websites.',
  path: '/pricing',
});

export default async function BgosPricingPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, hdrs] = await Promise.all([
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>),
    headers().catch(() => null),
  ]);
  const initialRegion = resolveBgosLandingRegionFromRequest({
    searchRegion: params.region,
    headers: hdrs,
  });
  const hasExplicitRegion = Boolean(parseBgosRegionParam(params.region));
  const isIntl = initialRegion === 'international';

  const offerSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BGOS Pricing Plans',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android',
    url: 'https://bgos.site/pricing',
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: isIntl ? 'USD' : 'INR',
      lowPrice: '0',
      highPrice: isIntl ? '79' : '3999',
      offerCount: '4',
    },
  };

  return (
    <BgosMarketingShell
      activePath="/pricing"
      pageName="Pricing"
      extraSchemas={[offerSchema]}
    >
      <BgosPricingClient initialRegion={initialRegion} hasExplicitRegion={hasExplicitRegion} />
    </BgosMarketingShell>
  );
}
