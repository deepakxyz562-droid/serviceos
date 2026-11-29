import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { redirect } from 'next/navigation';
import Landing from './landing';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta',
  adjustFontFallback: true,
});

export const metadata: Metadata = {
  title: 'BGOS — Grow Your Local Business on Autopilot',
  description: 'Rank #1 on Google Maps, answer customer inquiries 24/7 with an AI sales receptionist, and launch an instant booking website at bgos.site/yourname.',
  alternates: { canonical: 'https://bgos.site/' },
  icons: {
    icon: [
      { url: '/bgos/favicon.ico?v=20261201', sizes: 'any' },
      { url: '/bgos/icon.svg?v=20261201', type: 'image/svg+xml' },
      { url: '/bgos/icon-192.png?v=20261201', sizes: '192x192', type: 'image/png' },
      { url: '/bgos/icon-512.png?v=20261201', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/bgos/apple-touch-icon.png?v=20261201', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/bgos/favicon.ico?v=20261201',
  },
  manifest: '/bgos/manifest.webmanifest?v=20261201',
  openGraph: {
    title: 'BGOS — Grow Your Local Business on Autopilot',
    description: 'Autonomous Google Maps SEO, 24/7 AI Receptionist, QR Review Standees, and Instant Booking Website.',
    url: 'https://bgos.site/',
    images: [
      {
        url: 'https://bgos.site/bgos/og-image.png?v=20261130',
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
    images: ['https://bgos.site/bgos/og-image.png?v=20261130'],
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
  return (
    <div className={plusJakarta.variable}>
      <Landing />
    </div>
  );
}
