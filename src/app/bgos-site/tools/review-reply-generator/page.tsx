import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { ReviewReplyGeneratorTool } from '@/components/bgos/bgos-growth-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free AI Google Review Response Generator — BGOS',
  description:
    'Generate natural, local-SEO friendly replies for 5-star and negative Google reviews in English or Hinglish with zero login required.',
  path: '/tools/review-reply-generator',
});

export default function BgosReviewReplyGeneratorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="AI Review Reply Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free AI Google Review Response Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Paste any Google customer review to generate 3 natural, human-sounding owner replies tailored to your category, city, and tone.
        </p>
        <div className="mt-8">
          <ReviewReplyGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
