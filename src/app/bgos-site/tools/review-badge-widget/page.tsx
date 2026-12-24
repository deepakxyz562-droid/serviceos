import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { ReviewBadgeWidgetTool } from '@/components/bgos/bgos-growth-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Embeddable Google Rating & Check-in Widget — BGOS',
  description:
    'Create a lightweight HTML review rating badge for WordPress, Shopify, or custom websites linked to your bgos.site booking page.',
  path: '/tools/review-badge-widget',
});

export default function BgosReviewBadgeWidgetPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Embeddable Review Badge Widget">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Embeddable Google Rating &amp; Booking Widget
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Showcase your 5-star reputation on WordPress, Shopify, Wix, or custom sites with one copy-paste snippet that sends visitors straight to your BGOS booking page.
        </p>
        <div className="mt-8">
          <ReviewBadgeWidgetTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
