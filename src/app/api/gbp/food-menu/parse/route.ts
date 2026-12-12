import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { callAI, loadAiKeyChain } from '@/lib/ai-client';
import { normalizeFoodMenuDocument } from '@/lib/gbp/food-menu';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MENU_EXTRACTION_PROMPT = `You are a structured restaurant menu parser for Google Business Profile Food Menus.
Return ONLY valid JSON matching this exact structure (no markdown code fences):
{
  "menuName": "Main Menu",
  "sections": [
    {
      "name": "Starters",
      "items": [
        {
          "name": "Paneer Tikka",
          "description": "Char-grilled cottage cheese marinated in spiced yogurt and served hot.",
          "price": 260,
          "dietary": ["VEGETARIAN"],
          "isSpicy": false
        }
      ]
    }
  ]
}
Allowed dietary values: "VEGETARIAN", "VEGAN", "GLUTEN_FREE", "HALAL", "KOSHER".
Extract every real section and dish accurately. If prices are missing for an item, use null. Keep descriptions appetizing and concise (under 220 characters).`;

async function extractMenuFromImageVision(params: {
  base64Data: string;
  mimeType: string;
  businessName: string;
  city: string;
  currencyCode: string;
}): Promise<string | null> {
  const chain = await loadAiKeyChain();

  // 1. Try Gemini Vision
  for (const key of chain.gemini || []) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key.plaintext)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `${MENU_EXTRACTION_PROMPT}\nBusiness: ${params.businessName}${params.city ? ` (${params.city})` : ''}. Currency: ${params.currencyCode}. Read this printed/digital menu image completely.`,
                  },
                  {
                    inlineData: {
                      mimeType: params.mimeType || 'image/jpeg',
                      data: params.base64Data,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(45000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as any;
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text === 'string' && text.trim()) return text;
      }
    } catch {
      // Try next key or OpenAI
    }
  }

  // 2. Fallback to OpenAI Vision
  for (const key of chain.openai || []) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key.plaintext}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `${MENU_EXTRACTION_PROMPT}\nBusiness: ${params.businessName}. Currency: ${params.currencyCode}.`,
                },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:${params.mimeType || 'image/jpeg'};base64,${params.base64Data}`,
                  },
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (res.ok) {
        const json = (await res.json()) as any;
        const text = json?.choices?.[0]?.message?.content;
        if (typeof text === 'string' && text.trim()) return text;
      }
    } catch {
      // Try next key
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      imageDataUrl?: string;
      imageBase64?: string;
      mimeType?: string;
      menuText?: string;
      cuisineHint?: string;
    };

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        name: true,
        city: true,
        country: true,
        currency: true,
        industry: true,
        brandProfile: { select: { businessName: true, industry: true, location: true } },
      },
    });
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const businessName = tenant.brandProfile?.businessName || tenant.name || 'Restaurant';
    const city = tenant.city || tenant.brandProfile?.location || '';
    const currencyCode = (tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD')).toUpperCase();

    let rawJsonText: string | null = null;

    const rawImgInput = (body.imageDataUrl || body.imageBase64 || '').trim();
    if (rawImgInput) {
      const dataUrlMatch = rawImgInput.match(/^data:([^;]+);base64,(.+)$/i);
      const mimeType = dataUrlMatch ? dataUrlMatch[1] : body.mimeType || 'image/jpeg';
      const base64Data = dataUrlMatch ? dataUrlMatch[2] : rawImgInput;

      if (base64Data.length > 10_000_000) {
        return NextResponse.json({ error: 'Menu image is too large (max ~7MB).' }, { status: 400 });
      }

      rawJsonText = await extractMenuFromImageVision({
        base64Data,
        mimeType,
        businessName,
        city,
        currencyCode,
      });

      if (!rawJsonText) {
        return NextResponse.json(
          { error: 'Could not extract items from this menu photo. Try pasting the menu text or uploading a clearer photo.' },
          { status: 422 },
        );
      }
    } else {
      const pasted = (body.menuText || '').trim();
      const cuisine = (body.cuisineHint || tenant.brandProfile?.industry || tenant.industry || 'Restaurant').trim();
      const prompt = pasted
        ? `${MENU_EXTRACTION_PROMPT}\nBusiness: ${businessName} (${city}). Currency: ${currencyCode}.\nParse and structure this pasted menu into clean sections and dishes:\n"""\n${pasted.slice(0, 12000)}\n"""`
        : `${MENU_EXTRACTION_PROMPT}\nGenerate a practical starter menu (3 sections, 4 popular dishes each) tailored for "${businessName}" (${cuisine}${city ? ` in ${city}` : ''}) in currency ${currencyCode}.`;

      const aiRes = await callAI({
        messages: [{ role: 'user', content: prompt }],
        json: true,
        temperature: 0.3,
        maxTokens: 2500,
        usageContext: { tenantId: user.tenantId, feature: 'gbp_food_menu_parse' },
      });
      rawJsonText = aiRes.content;
    }

    const cleaned = rawJsonText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    const normalized = normalizeFoodMenuDocument(parsed, currencyCode);

    return NextResponse.json({
      success: true,
      menu: normalized,
      message: `Extracted ${normalized.sections.length} section(s) cleanly. Review and save or push to Google Maps.`,
    });
  } catch (err) {
    console.error('[api/gbp/food-menu/parse]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to parse menu' },
      { status: 500 },
    );
  }
}
