import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Landing from './landing';

export const metadata: Metadata = {
  title: 'BGOS — Grow Your Local Business on Autopilot',
  description: 'Rank #1 on Google Maps, answer customer inquiries 24/7 with an AI sales receptionist, and launch an instant booking website at bgos.site/yourname.',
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
    title: 'BGOS — Grow Your Local Business on Autopilot',
    description: 'Autonomous Google Maps SEO, 24/7 AI Receptionist, QR Review Standees, and Instant Booking Website.',
    url: 'https://bgos.site/',
    images: [
      {
        url: 'https://bgos.site/bgos/og-image.png?v=20261202',
        width: 1200,
        height: 630,
        alt: 'BGOS — Grow Your Local Business on Autopilot',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BGOS — Grow Your Local Business on Autopilot',
    description: 'Rank #1 on Google Maps, 24/7 AI Receptionist, and instant short booking website.',
    images: ['https://bgos.site/bgos/og-image.png?v=20261202'],
  },
};

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Preserve authentication and feature deep links at the old entry point.
  if (['auth', 'view', 'code', 'token', 'returnUrl', 'error'].some(key => key in params)) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
    }
    query.set('product', 'bgos');
    redirect(`/app?${query}`);
  }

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
      operatingSystem: 'Web, Android',
      url: 'https://bgos.site/',
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'INR',
        lowPrice: '0',
        highPrice: '3999',
        offerCount: '4',
      },
      description:
        'Autonomous AI local growth OS for Google Business Profile SEO, 12-second AI review replies, 3x3 geo-grid tracking, missed-call WhatsApp rescue, and instant bgos.site storefront links.',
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
          name: 'Can I manage BGOS from Android, web, and across multiple branches?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Manage one storefront or multiple branches from Google Play Android and the web studio dashboard.',
          },
        },
      ],
    },
  ];

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <Landing />
    </div>
  );
}
