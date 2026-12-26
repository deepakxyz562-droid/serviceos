import { db } from '@/lib/db';
import { mapIndustryToPluralSlug } from '@/lib/seo/plural-industry-slugs';
import { serializeUrlSet } from '@/lib/sitemap-builder';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

const BASE_URL = 'https://fieseros.com';

const PRIORITY_CITIES = [
  // Australia (primary target market)
  'sydney',
  'melbourne',
  'brisbane',
  'perth',
  'adelaide',
  'gold-coast',
  'canberra',
  'newcastle',
  'hobart',
  // Canada, UK, US priority markets
  'toronto',
  'vancouver',
  'calgary',
  'ottawa',
  'london',
  'manchester',
  'austin',
  'dallas',
  'houston',
  'phoenix',
];

const PRIORITY_INDUSTRIES = [
  'plumbing',
  'electrical',
  'hvac',
  'roofing',
  'landscaping',
  'cleaning',
  'painting',
  'pest-control',
];

/**
 * GET /sitemap-hubs.xml
 * Tier 2 priority city × trade hubs (AU, CA, UK, US) with active listings.
 */
export async function GET() {
  const now = new Date().toISOString();
  const activePairs = new Set<string>();

  try {
    const rows = await db.tenant.findMany({
      where: {
        publicProfileEnabled: true,
        suspendedAt: null,
        city: { not: null },
        industry: { in: PRIORITY_INDUSTRIES },
      },
      select: { city: true, industry: true },
      take: 5000,
    });

    const priorityCitySet = new Set(PRIORITY_CITIES);
    for (const row of rows) {
      if (!row.city || !row.industry) continue;
      const citySlug = row.city
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .trim();
      if (priorityCitySet.has(citySlug)) {
        activePairs.add(`${row.industry}|${citySlug}`);
      }
    }
  } catch (err) {
    console.error('[sitemap-hubs] failed to load priority city hubs:', err);
  }

  const entries: Array<{ url: string; lastModified: string }> = [];
  for (const industry of PRIORITY_INDUSTRIES) {
    const plural = mapIndustryToPluralSlug(industry);
    entries.push({ url: `${BASE_URL}/${plural}`, lastModified: now });
    for (const citySlug of PRIORITY_CITIES) {
      if (activePairs.size === 0 || activePairs.has(`${industry}|${citySlug}`)) {
        entries.push({ url: `${BASE_URL}/${plural}/${citySlug}`, lastModified: now });
      }
    }
  }

  return serveXmlResponse(serializeUrlSet(entries));
}
