import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getBgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { buildBgosBusinessIconsMetadata } from '@/lib/bgos/business-favicon-meta';

interface LayoutProps {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { slug } = await params;
  const profile = await getBgosPublicBusinessProfile(slug).catch(() => null);
  const seed = profile
    ? {
        slug: profile.slug,
        businessName: profile.businessName,
        logoUrl: profile.pageVisibility.published !== false ? profile.logoUrl : null,
        accentColor: profile.accentColor,
      }
    : { slug };

  return {
    manifest: null,
    icons: buildBgosBusinessIconsMetadata(seed),
  };
}

/**
 * Wraps subscriber public business pages (`/b/[slug]`, `/b/[slug]/book`, `/b/[slug]/report`,
 * as well as `bgos.site/<slug>` and `<slug>.bgos.site` rewrites) with a layout-neutral marker
 * so global chrome such as the platform CookieConsentBanner never displays on subscriber sites.
 */
export default function BgosPublicBusinessLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div data-subscriber-business-page="true" className="contents">
      {children}
    </div>
  );
}
