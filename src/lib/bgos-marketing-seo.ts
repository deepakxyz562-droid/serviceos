import type { Metadata } from 'next';

const BGOS_ORIGIN = 'https://bgos.site';
const BGOS_LOGO_URL = `${BGOS_ORIGIN}/bgos/icon-512.png?v=20261202`;

export const BGOS_ICONS_METADATA: Metadata['icons'] = {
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
};

export function getBgosOrganizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'BGOS',
    alternateName: ['BGOS — Business Growth OS', 'Business Growth Operating System'],
    url: BGOS_ORIGIN,
    logo: BGOS_LOGO_URL,
    description:
      'BGOS (Business Growth Operating System) helps local businesses rank #1 on Google Maps, automate 5-star review replies, capture missed calls on WhatsApp, and launch an instant booking website at bgos.site.',
    email: 'support@bgos.site',
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: 'support@bgos.site',
      url: `${BGOS_ORIGIN}/contact-us`,
      availableLanguage: ['English'],
    },
  };
}

export function getBgosWebSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'BGOS',
    alternateName: 'bgos.site',
    url: `${BGOS_ORIGIN}/`,
  };
}

export function getBgosBreadcrumbSchema(items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: `${BGOS_ORIGIN}${item.path === '/' ? '' : item.path}`,
    })),
  };
}

export function buildBgosPageMetadata(params: {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
}): Metadata {
  const canonicalUrl = `${BGOS_ORIGIN}${params.path}`;
  return {
    title: params.title,
    description: params.description,
    alternates: { canonical: canonicalUrl },
    icons: BGOS_ICONS_METADATA,
    manifest: '/bgos/manifest.webmanifest?v=20261202',
    robots: { index: !params.noIndex, follow: true },
    openGraph: {
      title: params.title,
      description: params.description,
      url: canonicalUrl,
      siteName: 'BGOS',
      type: 'website',
      images: [
        {
          url: `${BGOS_ORIGIN}/bgos/og-image.png?v=20261202`,
          width: 1200,
          height: 630,
          alt: params.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: params.title,
      description: params.description,
      images: [`${BGOS_ORIGIN}/bgos/og-image.png?v=20261202`],
    },
  };
}
