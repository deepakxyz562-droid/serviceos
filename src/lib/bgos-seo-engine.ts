export type BgosSeoIntent =
  | 'tool'
  | 'industry'
  | 'location'
  | 'feature'
  | 'comparison'
  | 'commercial'
  | 'learn';

export interface SeoQualityInput {
  slug: string;
  editorialApproved: boolean;
  primaryKeyword: string;
  title: string;
  description: string;
  problems: readonly string[];
  workflows: readonly string[];
  faqs: ReadonlyArray<{ q: string; a: string }>;
  uniqueCopyBlocks: readonly string[];
}

export interface SeoQualityEvaluation {
  passed: boolean;
  indexable: boolean;
  score: number;
  wordCount: number;
  reasons: string[];
}

const PLACEHOLDER_RE = /\b(lorem ipsum|coming soon|tbd|placeholder)\b|\[\s*(city|industry|business)\s*\]/i;

export function countWords(parts: readonly string[]): number {
  const joined = parts.filter(Boolean).join(' ').trim();
  if (!joined) return 0;
  return joined.split(/\s+/).filter(Boolean).length;
}

/**
 * Enforces editorial + uniqueness quality gates before any SEO landing page
 * is marked indexable or added to the XML sitemap.
 */
export function evaluateSeoPageQuality(input: SeoQualityInput): SeoQualityEvaluation {
  const reasons: string[] = [];
  let score = 100;

  if (!input.editorialApproved) {
    reasons.push('Requires explicit editorial approval before indexing');
    score -= 40;
  }

  if (!input.primaryKeyword || input.primaryKeyword.trim().length < 6) {
    reasons.push('Missing clear target primary keyword');
    score -= 15;
  }

  if (input.title.trim().length < 25 || input.title.trim().length > 85) {
    reasons.push('Title length should stay between 25 and 85 characters');
    score -= 10;
  }

  if (input.description.trim().length < 70 || input.description.trim().length > 220) {
    reasons.push('Meta description should be 70–220 characters');
    score -= 10;
  }

  if (input.problems.length < 3) {
    reasons.push('Needs at least 3 specific customer pain points');
    score -= 15;
  }

  if (input.workflows.length < 3) {
    reasons.push('Needs at least 3 concrete workflow solutions');
    score -= 15;
  }

  if (input.faqs.length < 3) {
    reasons.push('Needs at least 3 unique, domain-specific FAQs');
    score -= 10;
  }

  const allText = [
    input.title,
    input.description,
    ...input.problems,
    ...input.workflows,
    ...input.faqs.flatMap((f) => [f.q, f.a]),
    ...input.uniqueCopyBlocks,
  ];
  const wordCount = countWords(allText);

  if (wordCount < 140) {
    reasons.push(`Insufficient unique content depth (${wordCount} words; minimum 140)`);
    score -= 20;
  }

  if (allText.some((chunk) => PLACEHOLDER_RE.test(chunk))) {
    reasons.push('Unreplaced placeholder text detected');
    score -= 35;
  }

  const normalizedScore = Math.max(0, Math.min(100, score));
  const passed = reasons.length === 0;

  return {
    passed,
    indexable: passed && input.editorialApproved,
    score: normalizedScore,
    wordCount,
    reasons,
  };
}

export interface KeywordRegistryEntry {
  url: string;
  primaryKeyword: string;
  intent: BgosSeoIntent;
  editorialApproved: boolean;
  indexable: boolean;
}

export interface KeywordConflict {
  normalizedKeyword: string;
  intent: BgosSeoIntent;
  urls: string[];
}

export function normalizeKeyword(kw: string): string {
  return kw
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks that no two pages target the exact same (normalizedKeyword + intent)
 * so programmatic pages never cannibalize each other in Google Search.
 */
export function detectKeywordCannibalization(
  entries: readonly KeywordRegistryEntry[],
): KeywordConflict[] {
  const buckets = new Map<string, { keyword: string; intent: BgosSeoIntent; urls: string[] }>();

  for (const entry of entries) {
    const norm = normalizeKeyword(entry.primaryKeyword);
    if (!norm) continue;
    const key = `${entry.intent}::${norm}`;
    const existing = buckets.get(key);
    if (existing) {
      if (!existing.urls.includes(entry.url)) {
        existing.urls.push(entry.url);
      }
    } else {
      buckets.set(key, {
        keyword: norm,
        intent: entry.intent,
        urls: [entry.url],
      });
    }
  }

  return [...buckets.values()]
    .filter((b) => b.urls.length > 1)
    .map((b) => ({
      normalizedKeyword: b.keyword,
      intent: b.intent,
      urls: b.urls,
    }));
}
