import type { ReactNode } from 'react';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import {
  getBgosBreadcrumbSchema,
  getBgosOrganizationSchema,
  getBgosWebSiteSchema,
} from '@/lib/bgos-marketing-seo';
import { BgosSiteFooter, BgosSiteHeader } from './bgos-site-chrome';

interface BgosMarketingShellProps {
  activePath: string;
  pageName: string;
  children: ReactNode;
  extraSchemas?: Array<Record<string, unknown>>;
}

export function BgosMarketingShell({
  activePath,
  pageName,
  children,
  extraSchemas = [],
}: BgosMarketingShellProps) {
  const schemas = [
    getBgosOrganizationSchema(),
    getBgosWebSiteSchema(),
    getBgosBreadcrumbSchema([
      { name: 'BGOS', path: '/' },
      { name: pageName, path: activePath },
    ]),
    ...extraSchemas,
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemas).replace(/</g, '\\u003c') }}
      />

      <BgosSiteHeader
        activePath={activePath}
        trialHref={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'marketing_header' })}
      />

      <main className="flex-1">{children}</main>

      <BgosSiteFooter />
    </div>
  );
}
