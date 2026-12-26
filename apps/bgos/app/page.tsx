import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  resolveBgosLandingRegionFromRequestAsync,
} from '@/lib/bgos-landing-locale';
import { detectMobilePlatform } from '@/lib/bgos/open-handoff';
import Landing from './landing';

export const metadata: Metadata = {
  title: 'BGOS — Google Business Profile & Local SEO Software for Local Businesses',
  description:
    'Manage your Google Business Profile, collect and reply to reviews with AI, track Maps rankings and convert customers on WhatsApp — for salons, clinics, restaurants and local shops.',
  alternates: { canonical: 'https://bgos.site/' },
  icons: {
    icon: [
      { url: '/bgos/favicon.ico?v=20261202', sizes: 'any' },
      { url: '/bgos/icon.svg?v=20261202', type: 'image/svg+xml' },
      { url: '/bgos/icon-192.png?v=20261202', sizes: '192x192', type: 'image/png' },
      { url: '/bgos/icon-512.png?v=20261202', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/bgos/apple-touch-icon.png?v=20261202', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/bgos/favicon.ico?v=20261202',
  },
  manifest: '/bgos/manifest.webmanifest?v=20261202',
  openGraph: {
    title: 'BGOS — Google Business Profile & Local SEO Software for Local Businesses',
    description:
      'Manage your Google Business Profile, collect and reply to reviews with AI, track Maps rankings and convert customers on WhatsApp — for salons, clinics, restaurants and local shops.',
    url: 'https://bgos.site/',
    images: [
      {
        url: 'https://bgos.site/bgos/og-image.png?v=20261202',
        width: 1200,
        height: 630,
        alt: 'BGOS — Google Business Profile & Local SEO Software',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BGOS — Google Business Profile & Local SEO Software for Local Businesses',
    description:
      'Manage your Google Business Profile, collect and reply to reviews with AI, track Maps rankings and convert customers on WhatsApp — for salons, clinics, restaurants and local shops.',
    images: ['https://bgos.site/bgos/og-image.png?v=20261202'],
  },
};

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, hdrs] = await Promise.all([
    searchParams,
    headers().catch(() => null),
  ]);
  // Preserve authentication and feature deep links at the old entry point.
  if (['auth', 'view', 'code', 'token', 'returnUrl', 'error', 'google_login'].some(key => key in params)) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
    }
    query.set('product', 'bgos');
    redirect(`/app?${query}`);
  }

  const { region: initialRegion, resolvedFromGeo } = await resolveBgosLandingRegionFromRequestAsync({
    searchRegion: params.region,
    headers: hdrs,
  });
  const initialPlatform = detectMobilePlatform(hdrs?.get('user-agent') || '');
  const isIntl = initialRegion === 'international';

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'BGOS',
      alternateName: ['BGOS — Business Growth OS', 'Business Growth Operating System'],
      url: 'https://bgos.site',
      logo: 'https://bgos.site/bgos/icon-512.png?v=20261202',
      email: 'support@bgos.site',
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: 'support@bgos.site',
        url: 'https://bgos.site/contact-us',
        availableLanguage: ['English'],
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'BGOS',
      alternateName: 'bgos.site',
      url: 'https://bgos.site/',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'BGOS — Business Growth OS',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, iOS, Android',
      url: 'https://bgos.site/',
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: isIntl ? 'USD' : 'INR',
        lowPrice: '0',
        highPrice: isIntl ? '79' : '3999',
        offerCount: '4',
      },
      featureList: [
        'Free Link in Bio & Bio Card at bgos.site/yourname with wallpapers & QR',
        isIntl
          ? 'Direct 0% fee payment links (Stripe, Apple Pay, Google Pay & Cards)'
          : 'Direct 0% fee UPI QR pay (GPay, PhonePe, Paytm)',
        '1-Tap VIP messaging & email lead capture',
        '14-day Views vs. Clicks & per-link CTR analytics',
        '12-second AI Google Business Profile review replies',
        '3x3 & 5x5 Local Map Pack geo-grid rank tracking',
      ],
      description: isIntl
        ? 'Autonomous AI local growth OS and Free Linktree alternative: Google Business Profile SEO, 12-second AI review replies, 3x3 geo-grid tracking, missed-call SMS & WhatsApp rescue, and bgos.site Bio Cards with 0% fee pay links & analytics.'
        : 'Autonomous AI local growth OS and Free Linktree alternative: Google Business Profile SEO, 12-second AI review replies, 3x3 geo-grid tracking, missed-call WhatsApp rescue, and bgos.site Bio Cards with UPI QR & analytics.',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Is BGOS 100% safe and compliant with Google Business Profile policies?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. BGOS connects strictly via official Google OAuth APIs and follows Google Business Profile guidelines.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I approve AI review replies and posts before they go live?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Run Full Autopilot for 4 and 5 star reviews or Approval Mode where drafts wait for 1-tap review.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I manage BGOS from iPhone, Android, web, and across multiple branches?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Manage one storefront or multiple branches from the iOS App Store, Google Play Android, and the web studio dashboard.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I use BGOS as a free Linktree alternative for my business or creator bio?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. BGOS Free Forever includes an instant Bio Card at bgos.site/yourname with wallpapers, drag-and-drop unlimited links, App Store and social icons, per-link share actions, and PNG QR download.',
          },
        },
        {
          '@type': 'Question',
          name: isIntl
            ? 'Can customers pay directly and join VIP updates from my BGOS bio link?'
            : 'Can customers pay via UPI and join VIP updates directly from my BGOS bio link?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: isIntl
              ? 'Yes. Starter ($16/mo) and above unlock 0% BGOS-fee direct payment links (Stripe, Apple Pay, Google Pay & cards), 1-Tap VIP SMS/WhatsApp or email capture into CRM, and platform-tagged analytics.'
              : 'Yes. Starter and above unlock a direct UPI QR and GPay/PhonePe/Paytm pay modal with zero BGOS commission, 1-Tap VIP WhatsApp or email capture into CRM, and platform-tagged analytics.',
          },
        },
      ],
    },
  ];

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, '\\u003c'),
        }}
      />
      <Landing
        initialRegion={initialRegion}
        resolvedFromGeo={resolvedFromGeo}
        initialPlatform={initialPlatform}
      />
    </div>
  );
}
