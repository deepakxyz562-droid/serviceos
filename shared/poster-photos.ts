/**
 * Canonical verified poster/template photography resolver.
 * Maps any S3 category folder, industry hint, or missing S3 URL cleanly to a
 * guaranteed-existing local WebP asset under /images/bgos/templates/ or
 * /images/bgos/festivals/ so poster cards never render 404 images.
 */

export const VERIFIED_TEMPLATE_PHOTOS = {
  automotive: '/images/bgos/templates/automotive.webp',
  cafe: '/images/bgos/templates/cafe.webp',
  coaching: '/images/bgos/templates/coaching.webp',
  dental: '/images/bgos/templates/dental.webp',
  diwali: '/images/bgos/templates/diwali.webp',
  fashion: '/images/bgos/templates/fashion.webp',
  fitness: '/images/bgos/templates/fitness.webp',
  physio: '/images/bgos/templates/physio.webp',
  plumbing: '/images/bgos/templates/plumbing.webp',
  property: '/images/bgos/templates/property.webp',
  restaurant: '/images/bgos/templates/restaurant.webp',
  salon: '/images/bgos/templates/salon.webp',
  security: '/images/bgos/templates/security.webp',
  holi: '/images/bgos/festivals/holi/Holi_festival_powder_celebration_82503e61.webp',
  eid: '/images/bgos/festivals/eid/Family_gathering_for_Eid_festival_53ab509a.webp',
  christmas: '/images/bgos/festivals/christmas/Christmas_tree_in_living_room_c022c5a1.webp',
  newYear: '/images/bgos/festivals/new_year/Mardi_Gras_parade_with_confetti_ba872494.webp',
  sweets: '/images/bgos/festivals/diwali/Diwali_sweets_platter_on_thali_12c3a62c.webp',
} as const;

export function resolveTemplatePhoto(hintOrUrl?: string | null): string {
  const raw = String(hintOrUrl || '').trim();

  // Keep valid non-404 local/data/external URLs, but replace broken S3 category_library or truncated URLs
  if (
    raw &&
    !raw.includes('serviceos-assets-prod.s3.ap-south-1.amazonaws.com/bgos-business-images/category_library') &&
    !raw.includes('Ganesh_visarjan_procession_in_water_94fce9d3') &&
    !raw.includes('Kathak_dancer_mudra_closeup_82281a81') &&
    !raw.endsWith('...') &&
    (raw.startsWith('/images/bgos/') || raw.startsWith('data:image/') || raw.startsWith('https://'))
  ) {
    return raw;
  }

  const hay = raw.toLowerCase();
  if (/diwali|deepavali|navratri|dussehra|puja|festive/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.diwali;
  if (/holi|colors/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.holi;
  if (/eid|ramadan/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.eid;
  if (/christmas|holiday|xmas/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.christmas;
  if (/new_year|new year|kickoff|independence|republic/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.diwali;
  if (/sweet|mithai|gift|hamper|florist/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.sweets;
  if (/cafe|coffee|bakery|bistro|tea/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.cafe;
  if (/restaurant|food|hotel|hospitality|catering|dining|bar|lounge/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.restaurant;
  if (/salon|beauty|spa|makeup|bridal|parlour|barber|skincare/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.salon;
  if (/dental|dentist|orthodont/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.dental;
  if (/physio|clinic|doctor|health|medical|hospital|pharmacy|wellness|eye/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.physio;
  if (/fitness|gym|yoga|sports|pilates/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.fitness;
  if (/auto|car|garage|mechanic|bike|transport|towing|tyre/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.automotive;
  if (/plumb|hvac|ac_|electrical|repair|cleaning|pest|hardware|paint|plywood|timber|waterproof|construction|roofing/.test(hay)) {
    return VERIFIED_TEMPLATE_PHOTOS.plumbing;
  }
  if (/real_estate|property|builder|interior|architect|flat|plot/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.property;
  if (/coach|education|school|tuition|institute|training|college|learning/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.coaching;
  if (/fashion|apparel|boutique|saree|clothing|jewellery|jewelry|gold|retail|shopping|grocery|supermarket|mall|showroom|store/.test(hay)) {
    return VERIFIED_TEMPLATE_PHOTOS.fashion;
  }
  if (/security|facility|cctv/.test(hay)) return VERIFIED_TEMPLATE_PHOTOS.security;
  if (/it_software|software|saas|agency|tech|marketing|consulting|corporate|professional|b2b/.test(hay)) {
    return VERIFIED_TEMPLATE_PHOTOS.coaching;
  }

  return VERIFIED_TEMPLATE_PHOTOS.cafe;
}
