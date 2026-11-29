import type { Metadata, Viewport } from 'next';
import { Poppins, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const poppins = Poppins({
  variable: '--font-poppins',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  adjustFontFallback: true,
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  display: 'swap',
  adjustFontFallback: true,
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#009F50',
};

export const metadata: Metadata = {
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
  title: 'BGOS — Business Growth Operating System',
  description: 'Grow your local business with autonomous Google Maps SEO, 24/7 AI Receptionist, and an instant booking site.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${poppins.variable} ${plusJakarta.variable}`}>
      <body className="min-h-screen bg-slate-50 font-sans antialiased text-slate-900">
        {children}
      </body>
    </html>
  );
}
