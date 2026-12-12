import { db } from '@/lib/db';

export const CMS_BLOG_STORAGE_KEY = 'bgos_cms_blog_posts';

export interface CmsBlogFaq {
  question: string;
  answer: string;
}

export interface CmsBlogPost {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  status: 'draft' | 'published';
  publishedAt: string;
  readTime: string;
  authorName: string;
  authorRole: string;
  authorBio: string;
  keyFindings: string[];
  content: string;
  faqs: CmsBlogFaq[];
  ctaTitle?: string;
  ctaDescription?: string;
  ctaButtonText?: string;
  ctaButtonUrl?: string;
  updatedAt: string;
}

function normalizeSlug(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

export async function listAllCmsPosts(): Promise<CmsBlogPost[]> {
  try {
    const row = await db.revenueFeatureToggle.findUnique({
      where: { featureKey: CMS_BLOG_STORAGE_KEY },
      select: { configJson: true },
    });
    if (!row?.configJson) return [];
    const parsed = JSON.parse(row.configJson);
    const posts = Array.isArray(parsed?.posts) ? parsed.posts : [];
    return posts.sort(
      (a: CmsBlogPost, b: CmsBlogPost) =>
        new Date(b.publishedAt || b.updatedAt).getTime() - new Date(a.publishedAt || a.updatedAt).getTime(),
    );
  } catch {
    return [];
  }
}

export async function listPublishedCmsPosts(): Promise<CmsBlogPost[]> {
  const all = await listAllCmsPosts();
  return all.filter((p) => p.status === 'published');
}

export async function getCmsPostBySlug(slug: string): Promise<CmsBlogPost | null> {
  const clean = normalizeSlug(slug);
  if (!clean) return null;
  const all = await listPublishedCmsPosts();
  return all.find((p) => normalizeSlug(p.slug) === clean) || null;
}

async function saveAllCmsPosts(posts: CmsBlogPost[]): Promise<void> {
  await db.revenueFeatureToggle.upsert({
    where: { featureKey: CMS_BLOG_STORAGE_KEY },
    create: {
      featureKey: CMS_BLOG_STORAGE_KEY,
      enabled: true,
      configJson: JSON.stringify({ posts }),
    },
    update: {
      enabled: true,
      configJson: JSON.stringify({ posts }),
    },
  });
}

export async function upsertCmsPost(input: Partial<CmsBlogPost> & { title: string }): Promise<CmsBlogPost> {
  const all = await listAllCmsPosts();
  const now = new Date().toISOString();
  const slug = normalizeSlug(input.slug || input.title) || `post-${Date.now()}`;
  const existingIdx = all.findIndex((p) => p.id === input.id || normalizeSlug(p.slug) === slug);

  const nextPost: CmsBlogPost = {
    id: (existingIdx >= 0 ? all[existingIdx].id : input.id) || `blog_${Date.now().toString(36)}`,
    slug,
    title: String(input.title || '').trim(),
    description: String(input.description || '').trim(),
    category: String(input.category || 'Data Studies').trim(),
    status: input.status === 'published' ? 'published' : 'draft',
    publishedAt: input.publishedAt || (existingIdx >= 0 ? all[existingIdx].publishedAt : now),
    readTime: String(input.readTime || '6 min read').trim(),
    authorName: String(input.authorName || 'BGOS Research Team').trim(),
    authorRole: String(input.authorRole || 'Local SEO & Growth').trim(),
    authorBio: String(
      input.authorBio ||
        'Sharing practical local SEO benchmarks, Google Business Profile data studies, and growth playbooks for local businesses and agencies.',
    ).trim(),
    keyFindings: Array.isArray(input.keyFindings)
      ? input.keyFindings.map((s) => String(s).trim()).filter(Boolean)
      : [],
    content: String(input.content || '').trim(),
    faqs: Array.isArray(input.faqs)
      ? input.faqs
          .filter((f) => f && f.question && f.answer)
          .map((f) => ({ question: String(f.question).trim(), answer: String(f.answer).trim() }))
      : [],
    ctaTitle: input.ctaTitle ? String(input.ctaTitle).trim() : undefined,
    ctaDescription: input.ctaDescription ? String(input.ctaDescription).trim() : undefined,
    ctaButtonText: input.ctaButtonText ? String(input.ctaButtonText).trim() : undefined,
    ctaButtonUrl: input.ctaButtonUrl ? String(input.ctaButtonUrl).trim() : undefined,
    updatedAt: now,
  };

  const nextList = [...all];
  if (existingIdx >= 0) {
    nextList[existingIdx] = nextPost;
  } else {
    nextList.unshift(nextPost);
  }
  await saveAllCmsPosts(nextList);
  return nextPost;
}

export async function deleteCmsPost(idOrSlug: string): Promise<boolean> {
  const all = await listAllCmsPosts();
  const next = all.filter((p) => p.id !== idOrSlug && p.slug !== idOrSlug);
  if (next.length === all.length) return false;
  await saveAllCmsPosts(next);
  return true;
}

export function extractMarkdownHeadings(markdown: string): Array<{ id: string; text: string }> {
  const headings: Array<{ id: string; text: string }> = [];
  for (const line of String(markdown || '').split('\n')) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match) {
      const text = match[1].trim();
      const id = text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (id) headings.push({ id, text });
    }
  }
  return headings;
}
