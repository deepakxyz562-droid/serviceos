import { NextRequest, NextResponse } from 'next/server';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const replyLimiter = new RateLimiter(15 * 60 * 1000, 35);

type ReplyTone = 'professional' | 'hinglish' | 'recovery' | 'concise';

function sanitizeSnippet(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildFallbackReplies(params: {
  reviewText: string;
  rating: number;
  businessName: string;
  category: string;
  city: string;
  tone: ReplyTone;
}): string[] {
  const { reviewText, rating, businessName, category, city, tone } = params;
  const biz = businessName || 'our team';
  const cat = category || 'service';
  const loc = city ? ` in ${city}` : '';
  const excerptWord =
    reviewText
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .find((w) => w.length >= 5) || cat.toLowerCase();

  if (rating <= 3 || tone === 'recovery') {
    return [
      `Thank you for sharing honest feedback about your experience at ${biz}${loc}. This is below the standard we aim to deliver for ${cat.toLowerCase()}. Please message us directly so our manager can look into the ${excerptWord.toLowerCase()} concern and make it right quickly.`,
      `We appreciate you taking the time to tell us what went wrong, and we sincerely apologize for the inconvenience at ${biz}. Your feedback on our ${cat.toLowerCase()} helps us improve immediately—reach out with your visit details so we can resolve this personally.`,
      `Thank you for bringing this to our attention at ${biz}${loc}. Every customer visit matters to us, and we'd welcome a second chance to provide the smooth experience you expect. Please contact our support desk so we can follow up directly.`,
    ];
  }

  if (tone === 'hinglish') {
    return [
      `Thank you so much for the ${rating}-star review! Humari poori ${biz} team ko khushi hai ki aapko hamari ${cat.toLowerCase()}${loc} pasand aayi. Next visit par phir se welcome hai!`,
      `Dil se shukriya for choosing ${biz}${loc}! Aapka positive feedback aur support humare liye bahut important hai. Looking forward to serving you again soon!`,
      `Bahut-bahut dhanyawad for rating ${biz} ${rating} stars! Hum hamesha best ${cat.toLowerCase()} experience dene ki koshish karte hain. See you again soon!`,
    ];
  }

  if (tone === 'concise') {
    return [
      `Thank you for the ${rating}-star rating and kind words about ${biz}${loc}! We look forward to welcoming you back for ${cat.toLowerCase()} soon.`,
      `Thanks for choosing ${biz}${loc}! We're glad you enjoyed your ${excerptWord.toLowerCase()} experience and appreciate your support.`,
      `Appreciate your ${rating}-star review of ${biz}! Thank you for trusting us with your ${cat.toLowerCase()} needs.`,
    ];
  }

  return [
    `Thank you so much for your ${rating}-star review of ${biz}${loc}! We're thrilled to hear you had a great experience with our ${cat.toLowerCase()} and look forward to welcoming you back soon.`,
    `We truly appreciate you choosing ${biz}${loc} and highlighting our ${excerptWord.toLowerCase()}. Word-of-mouth support from wonderful customers like you keeps our team motivated every single day.`,
    `Thank you for sharing such thoughtful feedback about ${biz}! Delivering reliable, high-quality ${cat.toLowerCase()}${loc} is always our top priority, and we can't wait to serve you again.`,
  ];
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(replyLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    reviewText?: string;
    rating?: number;
    businessName?: string;
    category?: string;
    city?: string;
    tone?: ReplyTone;
  };

  const reviewText = sanitizeSnippet(body.reviewText, 800);
  const businessName = sanitizeSnippet(body.businessName, 100);
  const category = sanitizeSnippet(body.category, 80);
  const city = sanitizeSnippet(body.city, 60);
  const ratingRaw = Number(body.rating ?? 5);
  const rating = Number.isFinite(ratingRaw) ? Math.min(5, Math.max(1, Math.round(ratingRaw))) : 5;
  const tone: ReplyTone =
    body.tone === 'hinglish' || body.tone === 'recovery' || body.tone === 'concise'
      ? body.tone
      : 'professional';

  if (!reviewText && !businessName) {
    return NextResponse.json(
      { error: 'Please paste a customer review or enter your business name.' },
      { status: 400 },
    );
  }

  const fallback = buildFallbackReplies({
    reviewText,
    rating,
    businessName,
    category,
    city,
    tone,
  });

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({
      replies: fallback,
      engine: 'smart-template',
    });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const toneInstruction =
      tone === 'hinglish'
        ? 'Natural warm Hinglish (mix of simple English & polite Hindi words in Latin script).'
        : tone === 'recovery'
          ? 'Calm, empathetic service recovery that apologizes without sounding defensive and invites direct contact.'
          : tone === 'concise'
            ? 'Crisp 1-2 sentence reply under 35 words.'
            : 'Warm, human, professional owner reply naturally weaving the service/category and city without keyword stuffing.';

    const prompt = [
      `Write 3 distinct Google Business Profile review replies as JSON array of 3 strings: {"replies":["...","...","..."]}.`,
      `Business: ${businessName || 'Local Business'}`,
      `Category: ${category || 'Local service'}`,
      `City: ${city || 'Local area'}`,
      `Star Rating: ${rating}/5`,
      `Customer Review: "${reviewText || 'Left a star rating without text.'}"`,
      `Tone: ${toneInstruction}`,
      `Rules: Under 65 words each, zero hashtags, no robotic filler ("valued customer" / "we strive to"), reference concrete details from the review.`,
    ].join('\n');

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
        max_tokens: 420,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'You write concise, natural Google Business review responses for local businesses.',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
    clearTimeout(timeout);

    if (res.ok) {
      const payload = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = payload.choices?.[0]?.message?.content || '';
      const parsed = JSON.parse(raw) as { replies?: unknown[] };
      if (Array.isArray(parsed.replies)) {
        const cleaned = parsed.replies
          .map((item) => sanitizeSnippet(item, 420))
          .filter(Boolean)
          .slice(0, 3);
        if (cleaned.length > 0) {
          return NextResponse.json({ replies: cleaned, engine: 'ai' });
        }
      }
    }
  } catch {
    // Graceful fallback keeps the public tool fast and reliable.
  }

  return NextResponse.json({
    replies: fallback,
    engine: 'smart-template',
  });
}
