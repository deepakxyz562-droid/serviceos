import * as React from 'react';
import { ArrowUpRight, MapPin, TrendingUp } from 'lucide-react';

interface BgosRankCheckerCardProps {
  placement: 'detail_sidebar' | 'browse_sidebar';
  businessName?: string | null;
  city?: string | null;
  industry?: string | null;
  listingId?: string | null;
  listingSlug?: string | null;
}

const INDUSTRY_KEYWORD_MAP: Record<string, string> = {
  automotive: 'auto repair & car dealers',
  plumbing: 'plumber',
  electrical: 'electrician',
  hvac: 'HVAC repair',
  restaurants: 'best restaurant',
  salons: 'hair salon',
  'beauty-wellness': 'salon & spa',
  clinics: 'medical clinic',
  dental: 'dentist',
  'real-estate': 'real estate agent',
  'home-services': 'home services',
};

function buildRankCheckerHref({
  placement,
  businessName,
  city,
  industry,
  listingId,
  listingSlug,
}: BgosRankCheckerCardProps): string {
  const params = new URLSearchParams();
  if (businessName && businessName.trim()) params.set('business', businessName.trim());
  if (city && city.trim()) params.set('city', city.trim());
  if (industry && industry.trim()) {
    const slug = industry.trim().toLowerCase();
    const mapped = INDUSTRY_KEYWORD_MAP[slug] || industry.replace(/[-_]+/g, ' ').trim();
    if (mapped) params.set('keyword', city?.trim() ? `${mapped} in ${city.trim()}` : mapped);
  }
  if (listingId) params.set('listingId', listingId);
  if (listingSlug) params.set('listingSlug', listingSlug);
  params.set('utm_source', 'fieseros');
  params.set('utm_medium', placement);
  params.set('utm_campaign', 'free_rank_checker');
  return `https://bgos.site/tools/local-rank-checker?${params.toString()}`;
}

/**
 * Reusable Fieseros → BGOS acquisition card promoting the Free Google Maps Rank Checker.
 * Placed in the listing detail right sidebar (above Verified owner) and the directory browse sidebar.
 */
export function BgosRankCheckerCard(props: BgosRankCheckerCardProps) {
  const href = buildRankCheckerHref(props);
  const isDetail = props.placement === 'detail_sidebar';
  const cleanIndustry = props.industry ? props.industry.replace(/[-_]+/g, ' ').trim() : '';

  return (
    <div className="rounded-xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 p-3.5 shadow-sm dark:border-emerald-900/60 dark:from-emerald-950/40 dark:via-card dark:to-teal-950/30">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
          <TrendingUp className="h-3 w-3" />
          Free Tool
        </span>
        <span className="text-[10px] font-semibold text-emerald-800/80 dark:text-emerald-300/80">
          Powered by BGOS
        </span>
      </div>

      <h3 className="mt-2 text-xs font-bold leading-snug text-foreground">
        {isDetail ? 'Check Google Maps Rank' : 'Free Google Rank Checker'}
      </h3>

      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        {isDetail && props.businessName
          ? `See where ${props.businessName} ranks on Google${props.city ? ` in ${props.city}` : ''} against local${cleanIndustry ? ` ${cleanIndustry}` : ''} competitors.`
          : 'Check where your business appears on Google Maps and local search vs nearby competitors.'}
      </p>

      {isDetail && props.city ? (
        <div className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">Pre-filled for {props.city}</span>
        </div>
      ) : null}

      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#009F50] px-3 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
      >
        <span>{isDetail ? 'Check Free Rank' : 'Check Your Google Rank'}</span>
        <ArrowUpRight className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
