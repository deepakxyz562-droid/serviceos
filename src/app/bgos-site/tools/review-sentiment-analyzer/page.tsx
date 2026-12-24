import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { ReviewSentimentAnalyzerTool } from '@/components/bgos/bgos-p0-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Review Sentiment & Reputation Analyzer — BGOS',
  description:
    'Paste customer reviews to instantly spot praise themes, operational complaints, recovery priorities, and overall reputation sentiment score free.',
  path: '/tools/review-sentiment-analyzer',
});

export default function BgosReviewSentimentAnalyzerPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Review Sentiment Analyzer">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All 10 Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Review Sentiment &amp; Reputation Analyzer
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Turn raw Google review text into clear operational takeaways—spot recurring customer praise and friction points before they hurt your Map Pack conversion.
        </p>
        <div className="mt-8">
          <ReviewSentimentAnalyzerTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
