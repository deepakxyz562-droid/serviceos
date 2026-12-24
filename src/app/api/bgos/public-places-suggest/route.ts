import { NextRequest, NextResponse } from 'next/server';
import { cache } from '@/lib/cache';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { getGooglePlacesKeyInfo } from '@/lib/gbp/keyword-planner-free';
import {
  buildCategoryKeywordSuggestions,
  extractLocationParts,
} from '@/lib/bgos/public-audit-helpers';

export const dynamic = 'force-dynamic';

const suggestLimiter = new RateLimiter(60_000, 60);

export interface PublicPlaceSuggestion {
  placeId: string;
  name: string;
  address: string;
  city: string;
  region: string;
  country: string;
  category?: string;
  suggestedKeywords: string[];
}

interface RawSuggestPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  primaryTypeDisplayName?: { text?: string };
}

export async function GET(request: NextRequest) {
  const blocked = applyRateLimit(suggestLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 120);
  if (q.length < 3) {
    return NextResponse.json({ suggestions: [] });
  }

  const cacheKey = `bgos:places-suggest:v1:${q.toLowerCase()}`;
  const cached = cache.get<PublicPlaceSuggestion[]>(cacheKey);
  if (cached) {
    return NextResponse.json({ suggestions: cached });
  }

  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (!apiKey) {
    return NextResponse.json({ suggestions: [] });
  }

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.primaryTypeDisplayName',
      },
      body: JSON.stringify({ textQuery: q, pageSize: 5 }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return NextResponse.json({ suggestions: [] });
    }
    const json = (await res.json().catch(() => ({}))) as { places?: RawSuggestPlace[] };
    const places = Array.isArray(json.places) ? json.places : [];

    const suggestions: PublicPlaceSuggestion[] = places
      .filter((p) => p.id && p.displayName?.text)
      .map((p) => {
        const placeId = (p.id || '').replace(/^places\//, '').trim();
        const name = (p.displayName?.text || '').trim();
        const address = (p.formattedAddress || '').trim();
        const category = p.primaryTypeDisplayName?.text?.trim();
        const loc = extractLocationParts(address);
        return {
          placeId,
          name,
          address,
          city: loc.city,
          region: loc.region,
          country: loc.country,
          category,
          suggestedKeywords: buildCategoryKeywordSuggestions({
            category,
            businessName: name,
            city: loc.city,
            region: loc.region,
          }),
        };
      });

    cache.set(cacheKey, suggestions, 5 * 60 * 1000);
    return NextResponse.json({ suggestions });
  } catch {
    return NextResponse.json({ suggestions: [] });
  }
}
