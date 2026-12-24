import { BGOS_BLOG_ARTICLES, type BgosBlogArticle } from './bgos-blog';

export type DistributionChannel =
  | 'linkedin'
  | 'reddit'
  | 'medium_devto'
  | 'facebook_group'
  | 'newsletter';

export type DraftApprovalStatus = 'draft_pending_approval' | 'approved' | 'rejected';

export interface RepurposedDistributionDraft {
  id: string;
  sourceSlug: string;
  canonicalUrl: string;
  channel: DistributionChannel;
  headline: string;
  body: string;
  communityRuleNote: string;
  status: DraftApprovalStatus;
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
}

/**
 * Converts one original BGOS blog article into channel-adapted drafts that respect
 * each community's norms—never auto-spamming identical copy externally.
 */
export function buildRepurposedDraftsForArticle(
  article: BgosBlogArticle,
): RepurposedDistributionDraft[] {
  const canonicalUrl = `https://bgos.site/blog/${article.slug}`;
  const now = new Date().toISOString();
  const topTakeaways = article.takeaways.slice(0, 3);

  return [
    {
      id: `${article.slug}:linkedin`,
      sourceSlug: article.slug,
      canonicalUrl,
      channel: 'linkedin',
      headline: article.title,
      body: [
        article.title,
        '',
        article.excerpt,
        '',
        'Key takeaways for local business owners & agencies:',
        ...topTakeaways.map((t, i) => `${i + 1}. ${t}`),
        '',
        `Full breakdown + free browser audit tools: ${canonicalUrl}`,
      ].join('\n'),
      communityRuleNote: 'Link placed cleanly at end; focus post on practical takeaways.',
      status: 'draft_pending_approval',
      createdAt: now,
    },
    {
      id: `${article.slug}:reddit`,
      sourceSlug: article.slug,
      canonicalUrl,
      channel: 'reddit',
      headline: `[Field Notes] ${article.title.replace(/— BGOS/gi, '').trim()}`,
      body: [
        `Sharing a practical checklist from working with local service businesses:`,
        '',
        ...topTakeaways.map((t) => `- ${t}`),
        '',
        article.sections[0]?.body || article.excerpt,
        '',
        `Happy to answer questions on Google Business setup or share the full notes (${canonicalUrl}) if helpful.`,
      ].join('\n'),
      communityRuleNote: 'Educational discussion style for r/SEO or r/smallbusiness; verify subreddit self-promotion rules before approving.',
      status: 'draft_pending_approval',
      createdAt: now,
    },
    {
      id: `${article.slug}:medium_devto`,
      sourceSlug: article.slug,
      canonicalUrl,
      channel: 'medium_devto',
      headline: article.title,
      body: [
        `> Originally published with interactive tools at [${canonicalUrl}](${canonicalUrl}).`,
        '',
        article.excerpt,
        '',
        ...article.sections.flatMap((sec) => [`## ${sec.heading}`, '', sec.body, '']),
      ].join('\n'),
      communityRuleNote: 'Always set canonical_url = ' + canonicalUrl + ' when syndicating on Medium or Dev.to.',
      status: 'draft_pending_approval',
      createdAt: now,
    },
    {
      id: `${article.slug}:facebook_group`,
      sourceSlug: article.slug,
      canonicalUrl,
      channel: 'facebook_group',
      headline: article.accentLabel,
      body: [
        `Quick Local SEO Tip (${article.accentLabel}):`,
        '',
        topTakeaways[0] || article.excerpt,
        '',
        `Bonus check: ${topTakeaways[1] || ''}`,
        '',
        `Read the step-by-step guide here: ${canonicalUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
      communityRuleNote: 'Concise peer-to-peer tip suitable for Local Business / Agency owner groups.',
      status: 'draft_pending_approval',
      createdAt: now,
    },
    {
      id: `${article.slug}:newsletter`,
      sourceSlug: article.slug,
      canonicalUrl,
      channel: 'newsletter',
      headline: `This Week in BGOS Local SEO: ${article.title}`,
      body: [
        article.excerpt,
        '',
        '2-Minute Action Checklist:',
        ...topTakeaways.map((t) => `• ${t}`),
        '',
        `Read full issue: ${canonicalUrl}`,
      ].join('\n'),
      communityRuleNote: 'Ready for BGOS Weekly Local SEO subscriber list.',
      status: 'draft_pending_approval',
      createdAt: now,
    },
  ];
}

export function findBlogArticleForDistribution(slug: string): BgosBlogArticle | undefined {
  return BGOS_BLOG_ARTICLES.find((a) => a.slug === slug);
}
