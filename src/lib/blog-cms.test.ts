import { describe, it, expect, beforeEach, vi } from 'vitest';

const store = new Map<string, { featureKey: string; enabled: boolean; configJson: string }>();

vi.mock('@/lib/db', () => ({
  db: {
    revenueFeatureToggle: {
      findUnique: vi.fn(async ({ where }: { where: { featureKey: string } }) => {
        return store.get(where.featureKey) ?? null;
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { featureKey: string };
          create: { featureKey: string; enabled: boolean; configJson: string };
          update: { enabled: boolean; configJson: string };
        }) => {
          const existing = store.get(where.featureKey);
          const next = existing
            ? { ...existing, ...update }
            : { ...create };
          store.set(where.featureKey, next);
          return next;
        },
      ),
    },
  },
}));

import {
  upsertCmsPost,
  getCmsPostBySlug,
  listAllCmsPosts,
  listPublishedCmsPosts,
  deleteCmsPost,
  extractMarkdownHeadings,
} from './blog-cms';

describe('blog-cms', () => {
  beforeEach(() => {
    store.clear();
  });

  it('upserts a published post, retrieves by slug, and excludes drafts from published list', async () => {
    const published = await upsertCmsPost({
      title: 'Why Google Business Profiles Slip Between Audits',
      slug: 'profile-decay-study',
      description: 'Monthly audit study across profiles.',
      category: 'Data Studies',
      status: 'published',
      keyFindings: ['71.6% lost a passing check', 'Monthly pace slipped 21.0%'],
      content: '## Key findings\n\nDetails here.\n\n## What is profile decay?',
      faqs: [{ question: 'Does a lower score mean SEO failed?', answer: 'Not on its own.' }],
    });

    await upsertCmsPost({
      title: 'Internal Draft Guide',
      slug: 'internal-draft',
      status: 'draft',
      content: '## Draft section',
    });

    const all = await listAllCmsPosts();
    expect(all).toHaveLength(2);

    const pubList = await listPublishedCmsPosts();
    expect(pubList).toHaveLength(1);
    expect(pubList[0].slug).toBe('profile-decay-study');

    const fetched = await getCmsPostBySlug('profile-decay-study');
    expect(fetched).not.toBeNull();
    expect(fetched?.id).toBe(published.id);
    expect(fetched?.keyFindings).toHaveLength(2);
    expect(fetched?.faqs).toHaveLength(1);

    const draftFetch = await getCmsPostBySlug('internal-draft');
    expect(draftFetch).toBeNull();
  });

  it('deletes a post by id or slug', async () => {
    const post = await upsertCmsPost({
      title: 'Temp Study',
      slug: 'temp-study',
      status: 'published',
      content: 'Body',
    });

    expect(await deleteCmsPost(post.id)).toBe(true);
    expect(await listAllCmsPosts()).toHaveLength(0);
    expect(await deleteCmsPost('non-existent')).toBe(false);
  });

  it('extracts H2 headings into clean TOC slugs', () => {
    const headings = extractMarkdownHeadings(
      '# Title\n\n## Key findings\nText\n### Subheading\n## What is profile decay, and how common is it?',
    );
    expect(headings).toEqual([
      { id: 'key-findings', text: 'Key findings' },
      {
        id: 'what-is-profile-decay-and-how-common-is-it',
        text: 'What is profile decay, and how common is it?',
      },
    ]);
  });
});
