import { NextRequest, NextResponse } from 'next/server';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { UNIVERSAL_VERTICALS, normalizeCategoryContext } from '@/lib/designs/category-taxonomy';

export const dynamic = 'force-dynamic';

const postLimiter = new RateLimiter(15 * 60 * 1000, 35);

function cleanField(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(postLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    businessName?: string;
    category?: string;
    city?: string;
    offer?: string;
    postType?: 'whats_new' | 'offer' | 'event';
  };

  const businessName = cleanField(body.businessName, 100);
  const category = cleanField(body.category, 80);
  const city = cleanField(body.city, 60);
  const offer = cleanField(body.offer, 160);
  const postType = body.postType === 'offer' || body.postType === 'event' ? body.postType : 'whats_new';

  if (!category && !businessName) {
    return NextResponse.json({ error: 'Please enter a business name or category.' }, { status: 400 });
  }

  const ctx = normalizeCategoryContext(`${category} ${businessName}`);
  const vertical = UNIVERSAL_VERTICALS[ctx.verticalKey] || UNIVERSAL_VERTICALS.specialty_local_services;
  const biz = businessName || `Your ${ctx.detectedSubject} Store`;
  const loc = city ? ` in ${city}` : '';
  const trade = category || vertical.label;
  const offerLine = offer || vertical.defaultOfferCopy.headline;

  const fallbackPosts = [
    {
      format: postType === 'offer' ? 'Weekend Special Offer' : "What's New Update",
      ctaType: 'BOOK',
      body: `${offerLine} at ${biz}${loc}! Looking for reliable ${trade.toLowerCase()} with transparent pricing and quick service? Visit us this week or tap below to reserve your slot directly via WhatsApp.`,
      imagePrompt: `Clean bright editorial photograph showcasing ${trade.toLowerCase()} storefront work for ${biz}${loc}, warm natural light, welcoming service counter, zero overlaid clutter.`,
    },
    {
      format: 'Local Trust & Proof Post',
      ctaType: 'CALL',
      body: `Why customers${loc} choose ${biz} for ${trade.toLowerCase()}: ${vertical.defaultOfferCopy.bullets.slice(0, 3).join(' · ')}. Need advice or pricing today? Call or message our team directly.`,
      imagePrompt: `Close-up high-resolution lifestyle photo of happy staff preparing ${ctx.detectedSubject.toLowerCase()} service at ${biz}, crisp studio clarity, warm professional colors.`,
    },
    {
      format: 'Festival / Seasonal Engagement Post',
      ctaType: 'LEARN_MORE',
      body: `Celebrate the season with ${biz}${loc}! Book ahead for ${trade.toLowerCase()} slots and check our live bio storefront for instant timing, directions, and member specials.`,
      imagePrompt: `Festive local shop showcase banner for ${biz}${loc}, featuring subtle celebration lighting and authentic ${trade.toLowerCase()} craftsmanship.`,
    },
  ];

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (apiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.7,
          max_tokens: 520,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'You write high-converting Google Business Profile posts (under 90 words each, zero excessive hashtags, natural local SEO keywords).',
            },
            {
              role: 'user',
              content: `Return JSON {"posts":[{"format":"...","ctaType":"BOOK|CALL|ORDER|LEARN_MORE","body":"...","imagePrompt":"..."}]} with 3 variations for Business="${biz}", Category="${trade}", City="${city || 'local area'}", Highlight="${offerLine}", Type="${postType}".`,
            },
          ],
        }),
      });
      clearTimeout(timer);

      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const parsed = JSON.parse(json.choices?.[0]?.message?.content || '{}') as {
          posts?: Array<{ format?: string; ctaType?: string; body?: string; imagePrompt?: string }>;
        };
        if (Array.isArray(parsed.posts) && parsed.posts.length > 0) {
          return NextResponse.json({
            vertical: vertical.label,
            posts: parsed.posts.slice(0, 3).map((p, i) => ({
              format: cleanField(p.format, 50) || fallbackPosts[i]?.format || 'GBP Update',
              ctaType: cleanField(p.ctaType, 20) || 'LEARN_MORE',
              body: cleanField(p.body, 480) || fallbackPosts[i]?.body || '',
              imagePrompt: cleanField(p.imagePrompt, 260) || fallbackPosts[i]?.imagePrompt || '',
            })),
            engine: 'ai',
          });
        }
      }
    } catch {
      // Fallback cleanly if LLM times out
    }
  }

  return NextResponse.json({
    vertical: vertical.label,
    posts: fallbackPosts,
    engine: 'smart-template',
  });
}
