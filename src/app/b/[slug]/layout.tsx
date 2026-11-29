import type { ReactNode } from 'react';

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
