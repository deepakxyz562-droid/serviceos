'use client';

import { useEffect, useState } from 'react';
import { authFetch } from '@/lib/client-auth';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { ExternalLink, FileText, Loader2, Mail, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { CmsBlogPost } from '@/lib/blog-cms';

const STUDY_TEMPLATE = {
  title: 'Why Google Business Profiles Slip Between Audits: 30-Day Profile Decay Study',
  slug: 'profile-decay-study',
  category: 'Data Studies',
  status: 'published' as const,
  readTime: '6 min read',
  description:
    'A one-time Google Business Profile optimization is no longer enough. Learn which checks slip fastest between weekly audits and how ongoing activity keeps visibility growing.',
  authorName: 'BGOS Research Team',
  authorRole: 'Local SEO & Growth',
  authorBio:
    'Sharing practical local SEO benchmarks, Google Business Profile data studies, and growth playbooks for local businesses and agencies.',
  keyFindingsText: [
    '71% of profiles lost at least one passing audit check within 30 days of a one-time setup.',
    'Competitor-scored checks (keywords in description, secondary categories) slipped 6.1x more often than static basics (11.1% vs 1.8%).',
    'Monthly-pace checks (new reviews, 3–5 posts/month, fresh photos) slipped most often at 21.0%.',
  ].join('\n'),
  content: `## What is profile decay, and how common is it?

A one-time Google Business Profile setup mostly covers the **Basics** (phone, hours, primary category). Those static fields rarely break. However, **Competitor Benchmarks** and **Monthly Activity** move continuously as nearby competitors add reviews, update descriptions, and publish new posts.

## The 3 kinds of GBP audit checks

| Kind of check | Measured against | Monthly slip rate |
| --- | --- | --- |
| Basics (Fixed target) | Static profile completeness rules | 1.8% |
| Competitor-scored | Top 5 local competitors for your keywords | 11.1% |
| Monthly pace | New reviews, 3–5 posts/month, fresh photos | 21.0% |

## Four steps to keep your profile ranking

1. **Lock in the basics once:** Complete hours, phone, address, and a 400+ character description.
2. **Review competitor keywords weekly:** Check what top local competitors add to their descriptions and secondary categories.
3. **Keep a steady monthly pace:** Aim for 3–5 local posts per month, regular customer reviews, and fresh storefront/team photos.
4. **Automate weekly monitoring:** Use BGOS weekly re-audits and AI post/review workflows so nothing slips unnoticed.`,
  faqsText: [
    'Does a lower audit score mean my SEO stopped working? | Not on its own — it means competitors updated their profiles or monthly activity lapsed, showing you exactly where to act next.',
    'How often should a Google Business Profile be audited? | Weekly automated checks catch competitor shifts early, paired with a monthly review of posts, photos, and review velocity.',
  ].join('\n'),
  ctaTitle: 'Keep your Google Business Profile growing every week on BGOS',
  ctaDescription:
    'Automated weekly GBP audits, AI post scheduling, review replies, and live geo-grid tracking in one workspace.',
  ctaButtonText: 'Open BGOS Workspace',
  ctaButtonUrl: 'https://bgos.site/app?product=bgos',
};

function buildRetentionEmailHtml(post: { title: string; slug: string; description: string }) {
  const articleUrl = `https://fieseros.com/blog/${encodeURIComponent(post.slug)}`;
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a">
  <div style="background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e2e8f0">
    <span style="display:inline-block;background:#eff6ff;color:#2563eb;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px">BGOS DATA STUDY</span>
    <h1 style="font-size:22px;line-height:1.3;margin:14px 0 8px">${post.title}</h1>
    <p style="font-size:14px;color:#475569;line-height:1.6">${post.description}</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:18px 0">
      <p style="font-size:13px;font-weight:700;margin:0 0 10px">How often a passing check needed fixing within a month:</p>
      <p style="font-size:12px;margin:6px 0"><strong>Basics:</strong> 1.8%</p>
      <div style="height:8px;background:#e2e8f0;border-radius:4px"><div style="width:6%;height:8px;background:#94a3b8;border-radius:4px"></div></div>
      <p style="font-size:12px;margin:10px 0 6px"><strong>Depends on competitors:</strong> 11.1%</p>
      <div style="height:8px;background:#e2e8f0;border-radius:4px"><div style="width:35%;height:8px;background:#2563eb;border-radius:4px"></div></div>
      <p style="font-size:12px;margin:10px 0 6px"><strong>Regular monthly activity:</strong> 21.0%</p>
      <div style="height:8px;background:#e2e8f0;border-radius:4px"><div style="width:65%;height:8px;background:#16a34a;border-radius:4px"></div></div>
    </div>
    <a href="${articleUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px">Read the full study</a>
  </div>
</div>`;
}

export function SuperadminBlogCmsSection() {
  const [posts, setPosts] = useState<CmsBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('Data Studies');
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [description, setDescription] = useState('');
  const [readTime, setReadTime] = useState('6 min read');
  const [authorName, setAuthorName] = useState('BGOS Research Team');
  const [authorRole, setAuthorRole] = useState('Local SEO & Growth');
  const [authorBio, setAuthorBio] = useState('');
  const [keyFindingsText, setKeyFindingsText] = useState('');
  const [content, setContent] = useState('');
  const [faqsText, setFaqsText] = useState('');
  const [ctaTitle, setCtaTitle] = useState('');
  const [ctaDescription, setCtaDescription] = useState('');
  const [ctaButtonText, setCtaButtonText] = useState('');
  const [ctaButtonUrl, setCtaButtonUrl] = useState('');

  async function loadPosts() {
    setLoading(true);
    try {
      const res = await authFetch('/api/superadmin/blog');
      const data = await res.json();
      setPosts(Array.isArray(data?.posts) ? data.posts : []);
    } catch {
      toast.error('Failed to load CMS blog posts');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPosts();
  }, []);

  function resetForm() {
    setEditingId(undefined);
    setTitle('');
    setSlug('');
    setCategory('Data Studies');
    setStatus('published');
    setDescription('');
    setReadTime('6 min read');
    setAuthorName('BGOS Research Team');
    setAuthorRole('Local SEO & Growth');
    setAuthorBio('');
    setKeyFindingsText('');
    setContent('');
    setFaqsText('');
    setCtaTitle('');
    setCtaDescription('');
    setCtaButtonText('');
    setCtaButtonUrl('');
  }

  function loadTemplate() {
    setEditingId(undefined);
    setTitle(STUDY_TEMPLATE.title);
    setSlug(STUDY_TEMPLATE.slug);
    setCategory(STUDY_TEMPLATE.category);
    setStatus(STUDY_TEMPLATE.status);
    setDescription(STUDY_TEMPLATE.description);
    setReadTime(STUDY_TEMPLATE.readTime);
    setAuthorName(STUDY_TEMPLATE.authorName);
    setAuthorRole(STUDY_TEMPLATE.authorRole);
    setAuthorBio(STUDY_TEMPLATE.authorBio);
    setKeyFindingsText(STUDY_TEMPLATE.keyFindingsText);
    setContent(STUDY_TEMPLATE.content);
    setFaqsText(STUDY_TEMPLATE.faqsText);
    setCtaTitle(STUDY_TEMPLATE.ctaTitle);
    setCtaDescription(STUDY_TEMPLATE.ctaDescription);
    setCtaButtonText(STUDY_TEMPLATE.ctaButtonText);
    setCtaButtonUrl(STUDY_TEMPLATE.ctaButtonUrl);
    toast.success('Loaded Data Study template');
  }

  function editPost(p: CmsBlogPost) {
    setEditingId(p.id);
    setTitle(p.title);
    setSlug(p.slug);
    setCategory(p.category);
    setStatus(p.status);
    setDescription(p.description);
    setReadTime(p.readTime);
    setAuthorName(p.authorName);
    setAuthorRole(p.authorRole);
    setAuthorBio(p.authorBio);
    setKeyFindingsText((p.keyFindings || []).join('\n'));
    setContent(p.content);
    setFaqsText((p.faqs || []).map((f) => `${f.question} | ${f.answer}`).join('\n'));
    setCtaTitle(p.ctaTitle || '');
    setCtaDescription(p.ctaDescription || '');
    setCtaButtonText(p.ctaButtonText || '');
    setCtaButtonUrl(p.ctaButtonUrl || '');
  }

  async function handleSave() {
    if (!title.trim()) {
      toast.error('Title is required');
      return;
    }
    setSaving(true);
    try {
      const keyFindings = keyFindingsText.split('\n').map((s) => s.trim()).filter(Boolean);
      const faqs = faqsText
        .split('\n')
        .map((line) => {
          const [q, ...rest] = line.split('|');
          const a = rest.join('|').trim();
          return q?.trim() && a ? { question: q.trim(), answer: a } : null;
        })
        .filter(Boolean);

      const res = await authFetch('/api/superadmin/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId,
          title,
          slug,
          category,
          status,
          description,
          readTime,
          authorName,
          authorRole,
          authorBio,
          keyFindings,
          content,
          faqs,
          ctaTitle,
          ctaDescription,
          ctaButtonText,
          ctaButtonUrl,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
      toast.success('Blog post saved');
      await loadPosts();
    } catch {
      toast.error('Could not save blog post');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await authFetch(`/api/superadmin/blog?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast.success('Deleted');
      if (editingId === id) resetForm();
      await loadPosts();
    } catch {
      toast.error('Failed to delete post');
    }
  }

  async function handleCopyEmailHtml() {
    const html = buildRetentionEmailHtml({
      title: title || STUDY_TEMPLATE.title,
      slug: slug || STUDY_TEMPLATE.slug,
      description: description || STUDY_TEMPLATE.description,
    });
    await navigator.clipboard.writeText(html);
    toast.success('Copied Subscriber Retention Email HTML');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileText className="size-5 text-emerald-600" />
            Blog CMS &amp; Subscriber Newsletter
          </h2>
          <p className="text-xs text-muted-foreground">
            Publish Data Studies &amp; SEO Guides live to /blog/[slug] and copy subscriber retention email HTML.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadTemplate}>
            <Sparkles className="size-3.5 mr-1.5" />
            Load Study Template
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleCopyEmailHtml}>
            <Mail className="size-3.5 mr-1.5" />
            Copy Retention Email HTML
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={resetForm}>
            <Plus className="size-3.5 mr-1.5" />
            New Post
          </Button>
        </div>
      </div>

      {/* Existing Posts */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Published &amp; Draft Articles ({posts.length})
        </h3>
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
            <Loader2 className="size-4 animate-spin" /> Loading posts...
          </div>
        ) : posts.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No CMS articles yet. Click &ldquo;Load Study Template&rdquo; above to publish your first Data Study.
          </p>
        ) : (
          <div className="space-y-2">
            {posts.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                      {p.status}
                    </span>
                    <span className="font-bold truncate">{p.title}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">/blog/{p.slug} · {p.category}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a href={`/blog/${p.slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline">
                    View <ExternalLink className="size-3" />
                  </a>
                  <Button type="button" size="sm" variant="outline" onClick={() => editPost(p)} className="h-7 text-[11px]">
                    Edit
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void handleDelete(p.id)} className="h-7 text-red-600">
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Editor Form */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold">Title</label>
            <input className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Why Google Business Profiles Slip..." />
          </div>
          <div>
            <label className="text-xs font-bold">Slug</label>
            <input className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs font-mono" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="profile-decay-study" />
          </div>
          <div>
            <label className="text-xs font-bold">Category</label>
            <input className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-bold">Status</label>
            <select className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" value={status} onChange={(e) => setStatus(e.target.value as any)}>
              <option value="published">Published (Live)</option>
              <option value="draft">Draft</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold">Subtitle / Meta Description</label>
          <textarea className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>

        <div>
          <label className="text-xs font-bold">Key Findings (1 bullet per line)</label>
          <textarea className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" rows={3} value={keyFindingsText} onChange={(e) => setKeyFindingsText(e.target.value)} />
        </div>

        <div>
          <label className="text-xs font-bold">Article Body (Markdown — use ## Headings for auto Table of Contents &amp; GFM tables)</label>
          <textarea className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs font-mono" rows={10} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>

        <div>
          <label className="text-xs font-bold">FAQs (format: Question | Answer, 1 per line)</label>
          <textarea className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" rows={3} value={faqsText} onChange={(e) => setFaqsText(e.target.value)} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold">Author Name</label>
            <input className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" value={authorName} onChange={(e) => setAuthorName(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-bold">Author Role</label>
            <input className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs" value={authorRole} onChange={(e) => setAuthorRole(e.target.value)} />
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="button" disabled={saving} onClick={() => void handleSave()} className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
            {saving ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : null}
            {editingId ? 'Update Article' : 'Save & Publish Article'}
          </Button>
        </div>
      </div>
    </div>
  );
}
