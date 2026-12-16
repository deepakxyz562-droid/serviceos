/**
 * JSON-LD structured data generators for Fieseros SEO.
 *
 * These functions return plain objects that are serialized into
 * <script type="application/ld+json"> tags. Google uses this data to
 * understand page content and eligibility for rich results.
 *
 * Reference: https://schema.org / https://developers.google.com/search/docs/appearance/structured-data
 */

const SITE_URL = "https://fieseros.com";
const LOGO_URL = `${SITE_URL}/icon-512.png`;

// ─── Organization schema (site-wide, injected in root layout) ────────────────
//
// Brand-entity signals (SEO fix for "Did you mean: fiesteros" spell-check):
//   Google's spell-check was suggesting "fiesteros" (a real Spanish word for
//   "partygoers") when users searched "Fieseros". This happens because:
//     1. "fiesteros" has higher search volume than the brand "Fieseros"
//     2. The brand is new (founded 2024) with low brand-name search volume
//     3. Google's Knowledge Graph couldn't confidently verify the entity
//
//   Two fixes applied here to strengthen brand-entity recognition:
//     A. `alternateName` — tells Google the brand is also known as "Fieseros
//        CRM" / "Fieseros Software", reinforcing the exact spelling.
//     B. Removed the WRONG GitHub `sameAs` link (was pointing to a personal
//        profile `deepakxyz562-droid`, not a Fieseros org page). A wrong
//        sameAs link actively HURTS entity verification — Google follows the
//        link, sees a different name, and loses confidence in the brand.
//        When a Fieseros GitHub org is created, add it back.

export function getOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Fieseros",
    // alternateName helps Google's Knowledge Graph understand the brand's
    // aliases + reinforces the exact spelling. Prevents spell-check from
    // suggesting "fiesteros" (the Spanish word).
    alternateName: "Fieseros CRM",
    url: SITE_URL,
    logo: LOGO_URL,
    description:
      "Fieseros is the operating system for service businesses — scheduling, dispatch, invoicing, Email, SMS & Push notifications, and field service management.",
    foundingDate: "2024",
    email: "support@fieseros.com",
    address: {
      "@type": "PostalAddress",
      addressLocality: "Wilmington",
      addressRegion: "DE",
      addressCountry: "US",
    },
    // P2-2 (SEO): sameAs links Google's Knowledge Graph to our social profiles.
    // This consolidates entity identity and enables knowledge panel features.
    sameAs: [
      "https://twitter.com/fieseros",
      "https://www.linkedin.com/company/fieseros",
      "https://www.youtube.com/@fieseros",
      "https://www.facebook.com/fieseros",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "support@fieseros.com",
      url: `${SITE_URL}/contact-us`,
      availableLanguage: ["English"],
    },
  };
}

// ─── WebSite schema (helps with sitelinks search box) ────────────────────────

export function getWebsiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Fieseros",
    url: SITE_URL,
    // P2-3 (SEO): SearchAction enables the Google sitelinks search box rich
    // result. The target MUST point to a real, working search results page.
    // Previously this pointed to /?q={search_term_string} which doesn't exist
    // — the actual search lives on the marketplace at /marketplace?search=.
    // Google validates this by fetching the target URL; a 404 disables the
    // sitelinks search box feature.
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/marketplace?search={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

// ─── SiteNavigationElement schema (reinforces primary menu for Google Sitelinks) ──

const PRIMARY_SITE_NAV_ITEMS: Array<{ name: string; path: string; description: string }> = [
  {
    name: "Features",
    path: "/features",
    description: "Explore Fieseros CRM, quoting, scheduling, invoicing, and field service automation.",
  },
  {
    name: "Pricing",
    path: "/pricing",
    description: "Simple plans for solo operators, growing teams, and multi-location service businesses.",
  },
  {
    name: "Marketplace",
    path: "/marketplace",
    description: "Find and book verified local plumbers, electricians, HVAC, and home service pros.",
  },
  {
    name: "AI Receptionist",
    path: "/ai-receptionist",
    description: "24/7 AI call answering, lead capture, and instant appointment booking for service pros.",
  },
  {
    name: "Templates",
    path: "/templates",
    description: "Free quote, invoice, checklist, and service intake form templates.",
  },
  {
    name: "Log In",
    path: "/login",
    description: "Sign in to your Fieseros workspace to manage leads, jobs, quotes, and invoices.",
  },
];

export function getSiteNavigationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Fieseros Primary Navigation",
    itemListElement: PRIMARY_SITE_NAV_ITEMS.map((item, idx) => ({
      "@type": "SiteNavigationElement",
      position: idx + 1,
      name: item.name,
      description: item.description,
      url: `${SITE_URL}${item.path}`,
    })),
  };
}

export interface BreadcrumbItem {
  name?: string;
  url?: string;
  label?: string;
  href?: string;
}

function absolutizeUrl(url?: string): string {
  if (!url) return SITE_URL;
  if (/^https?:\/\//i.test(url)) return url;
  const path = url.startsWith("/") ? url : `/${url}`;
  return `${SITE_URL}${path}`;
}

export function getBreadcrumbSchema(items?: BreadcrumbItem[]) {
  const safeItems = Array.isArray(items) ? items : [];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: safeItems.map((item, i) => {
      const name = item.name || item.label || "Page";
      const url = item.url || item.href || "/";
      return {
        "@type": "ListItem",
        position: i + 1,
        name,
        item: absolutizeUrl(url),
      };
    }),
  };
}

// ─── FAQPage schema (eligibility for FAQ rich results) ───────────────────────

export interface FaqItem {
  question: string;
  answer: string;
}

export function getFaqSchema(faqs?: FaqItem[]) {
  const safeFaqs = Array.isArray(faqs) ? faqs : [];
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: safeFaqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  };
}

// ─── SoftwareApplication schema (for product/feature pages) ──────────────────

export function getSoftwareApplicationSchema(opts?: {
  name?: string;
  description?: string;
  url?: string;
  applicationCategory?: string;
  operatingSystem?: string;
  offers?: { price: string; priceCurrency: string };
  aggregateRating?: { ratingValue: string; reviewCount: string };
}) {
  const name = opts?.name ?? "Fieseros";
  const description =
    opts?.description ??
    "Fieseros is the all-in-one operating platform for service businesses with AI receptionist, smart dispatch, CRM, and payments.";
  const url = opts?.url ?? SITE_URL;

  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name,
    description,
    url,
    applicationCategory: opts?.applicationCategory ?? "BusinessApplication",
    operatingSystem: opts?.operatingSystem ?? "Web",
    browserRequirements: "Requires JavaScript. Requires HTML5.",
    offers: {
      "@type": "Offer",
      price: opts?.offers?.price ?? "0",
      priceCurrency: opts?.offers?.priceCurrency ?? "USD",
    },
    ...(opts?.aggregateRating
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: opts.aggregateRating.ratingValue,
            reviewCount: opts.aggregateRating.reviewCount,
          },
        }
      : {}),
    publisher: {
      "@type": "Organization",
      name: "Fieseros",
      url: SITE_URL,
    },
  };
}

// ─── Product schema (for pricing pages) ──────────────────────────────────────

export function getProductSchema(opts: {
  name: string;
  description: string;
  url: string;
  brand?: string;
  offers?: { price: string; priceCurrency: string; availability?: string };
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: opts.name,
    description: opts.description,
    brand: {
      "@type": "Brand",
      name: opts.brand ?? "Fieseros",
    },
    url: opts.url,
    image: LOGO_URL,
    offers: {
      "@type": "Offer",
      price: opts.offers?.price ?? "0",
      priceCurrency: opts.offers?.priceCurrency ?? "USD",
      availability:
        opts.offers?.availability ??
        "https://schema.org/InStock",
    },
  };
}

// ─── ItemList schema (for "best of" listicle pages) ───────────────────────────

export function getItemListSchema(opts: {
  name: string;
  description: string;
  url: string;
  items: { name: string; url: string; position: number; description?: string }[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: opts.name,
    description: opts.description,
    url: opts.url,
    itemListElement: opts.items.map((item) => ({
      "@type": "ListItem",
      position: item.position,
      name: item.name,
      url: item.url,
      ...(item.description ? { description: item.description } : {}),
    })),
  };
}

// ─── LocalBusiness schema (for public business hub pages) ─────────────────────
// The single most important schema type for service-business directory pages.
// Includes address, geo, opening hours, aggregate rating, and reviews.

export interface LocalBusinessHours {
  days: string[];  // ["Monday", "Tuesday", ...]
  opens: string;   // "09:00"
  closes: string;  // "17:00"
}

export interface LocalBusinessReview {
  authorName: string;
  rating: number;       // 1-5
  comment?: string;
  datePublished?: string;  // ISO date
  url?: string;
}

// ─── Image URL absolutizer ──────────────────────────────────────────────────
//
// WHY THIS EXISTS (Phase 1 review fix):
//   When a business has no owner-uploaded cover image, the data layer falls
//   back to a per-industry default: `/images/industry/hvac.webp` (RELATIVE).
//   Schema.org JSON-LD `image` and `logo` should be ABSOLUTE URLs — Google's
//   structured-data validator warns on relative URLs, and some rich-result
//   types require absolute URLs to be eligible.
//
//   This helper converts relative URLs to absolute using the SITE_URL constant.
//   It preserves already-absolute URLs unchanged (http://, https://, //) and
//   avoids the double-prefix bug (`https://fieseros.comhttps://...`).

/**
 * Convert a relative URL to an absolute one using SITE_URL.
 * Already-absolute URLs (http://, https://, or protocol-relative //) are
 * returned unchanged. Empty/null/undefined are returned unchanged.
 *
 *   absolutizeImageUrl('/images/industry/hvac.webp')
 *     → 'https://fieseros.com/images/industry/hvac.webp'
 *   absolutizeImageUrl('https://example.com/logo.png')
 *     → 'https://example.com/logo.png'  (unchanged)
 *   absolutizeImageUrl('//cdn.example.com/img.png')
 *     → '//cdn.example.com/img.png'  (unchanged — protocol-relative is valid)
 *   absolutizeImageUrl(null) → null
 */
function absolutizeImageUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url;
  // Already absolute (http://, https://, or protocol-relative //)
  if (/^(https?:)?\/\//i.test(url)) return url;
  // Relative path — ensure it starts with "/" so we don't produce
  // "https://fieseros.comimages/..." when a caller passes "images/...".
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${SITE_URL}${path}`;
}

export function getLocalBusinessSchema(opts: {
  name: string;
  description: string;
  url: string;             // canonical URL of the business hub page
  slug: string;            // tenant slug
  industry?: string | null;       // raw industry string from DB
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  logo?: string;
  coverImage?: string;
  images?: string[];
  rating?: number;         // aggregate (0-5)
  reviewCount?: number;
  reviews?: LocalBusinessReview[];
  openingHours?: LocalBusinessHours[];
  priceRange?: string;     // "$", "$$", "$$$"
  sameAs?: string[];       // social links
  hasMap?: string;
  knowsAbout?: string[];
  contactPoint?:
    | Array<{ telephone?: string; contactType?: string; email?: string; url?: string }>
    | { telephone?: string; contactType?: string; email?: string; url?: string };
  /**
   * Business coordinates for the `geo` JSON-LD property (GeoCoordinates).
   * MUST be a valid (latitude, longitude) pair — pass undefined if either
   * coordinate is missing. Never emit partial coordinates (latitude without
   * longitude, or vice versa) — that produces invalid structured data.
   *
   * Per the SEO review: do NOT fabricate coordinates from the address. Only
   * emit geo when the business has real geocoded lat/long on the Tenant row.
   */
  geo?: { latitude: number; longitude: number };
  /** Booking action URL for Google Search / AI Mode ReserveAction */
  bookingUrl?: string;
  /** Active services for Schema.org OfferCatalog */
  services?: Array<{
    name: string;
    description?: string | null;
    price?: number | null;
    currency?: string | null;
    category?: string | null;
  }>;
}) {
  // Map industry string → schema.org @type (falls back to LocalBusiness)
  const industryType = mapIndustryToSchemaType(opts.industry);

  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": industryType,
    "@id": opts.url,
    name: opts.name,
    description: opts.description,
    url: opts.url,
    ...(opts.phone ? { telephone: opts.phone } : {}),
    ...(opts.email ? { email: opts.email } : {}),
    ...(opts.hasMap ? { hasMap: opts.hasMap } : {}),
    ...(opts.knowsAbout && opts.knowsAbout.length > 0 ? { knowsAbout: opts.knowsAbout } : {}),
    ...(opts.contactPoint
      ? {
          contactPoint: Array.isArray(opts.contactPoint)
            ? opts.contactPoint.map((cp) => ({ "@type": "ContactPoint", contactType: "customer service", ...cp }))
            : { "@type": "ContactPoint", contactType: "customer service", ...opts.contactPoint },
        }
      : opts.phone
      ? {
          contactPoint: [
            {
              "@type": "ContactPoint",
              contactType: "customer service",
              telephone: opts.phone,
            },
          ],
        }
      : {}),
    // SEO-3 (review fix): absolutize image URLs. The `logo` and `coverImage`
    // values may be relative (e.g. the industry-default fallback
    // `/images/industry/hvac.webp`). Schema.org requires absolute URLs.
    // Already-absolute URLs (https://...) are passed through unchanged.
    ...(opts.logo ? { logo: absolutizeImageUrl(opts.logo) } : {}),
    ...(opts.images && opts.images.length > 0
      ? { image: opts.images.map(absolutizeImageUrl) }
      : opts.logo
      ? { image: absolutizeImageUrl(opts.logo) }
      : opts.coverImage
      ? { image: absolutizeImageUrl(opts.coverImage) }
      : {}),
    ...(opts.priceRange ? { priceRange: opts.priceRange } : {}),
    ...(opts.sameAs && opts.sameAs.length > 0 ? { sameAs: opts.sameAs } : {}),
    ...(opts.bookingUrl
      ? {
          potentialAction: {
            '@type': 'ReserveAction',
            target: {
              '@type': 'EntryPoint',
              urlTemplate: opts.bookingUrl,
              actionPlatform: [
                'http://schema.org/DesktopWebPlatform',
                'http://schema.org/MobileWebPlatform',
              ],
            },
            result: {
              '@type': 'Reservation',
              name: `Book ${opts.name}`,
            },
          },
        }
      : {}),
    ...(opts.services && opts.services.length > 0
      ? {
          hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: `${opts.name} Services`,
            itemListElement: opts.services.slice(0, 20).map((svc) => ({
              '@type': 'Offer',
              itemOffered: {
                '@type': 'Service',
                name: svc.name,
                ...(svc.description ? { description: svc.description } : {}),
                ...(svc.category ? { serviceType: svc.category } : {}),
              },
              ...(typeof svc.price === 'number' && svc.price > 0
                ? {
                    priceSpecification: {
                      '@type': 'PriceSpecification',
                      price: svc.price,
                      priceCurrency: svc.currency || 'USD',
                    },
                  }
                : {}),
            })),
          },
        }
      : {}),
  };

  // Address → PostalAddress
  if (opts.address || opts.city || opts.state || opts.postalCode) {
    const postalAddress: Record<string, string> = { "@type": "PostalAddress" };
    if (opts.address) postalAddress.streetAddress = opts.address;
    if (opts.city) postalAddress.addressLocality = opts.city;
    if (opts.state) postalAddress.addressRegion = opts.state;
    if (opts.postalCode) postalAddress.postalCode = opts.postalCode;
    if (opts.country) postalAddress.addressCountry = opts.country;
    schema.address = postalAddress;
  }

  // Opening hours → OpeningHoursSpecification
  if (opts.openingHours && opts.openingHours.length > 0) {
    schema.openingHoursSpecification = opts.openingHours.map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: h.days,
      opens: h.opens,
      closes: h.closes,
    }));
  }

  // Aggregate rating
  if (opts.rating && opts.rating > 0 && opts.reviewCount && opts.reviewCount > 0) {
    schema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: String(opts.rating),
      reviewCount: String(opts.reviewCount),
      bestRating: "5",
      worstRating: "1",
    };
  }

  // Individual reviews
  if (opts.reviews && opts.reviews.length > 0) {
    schema.review = opts.reviews.map((r) => ({
      "@type": "Review",
      author: { "@type": "Person", name: r.authorName },
      reviewRating: {
        "@type": "Rating",
        ratingValue: String(r.rating),
        bestRating: "5",
        worstRating: "1",
      },
      ...(r.comment ? { reviewBody: r.comment } : {}),
      ...(r.datePublished ? { datePublished: r.datePublished } : {}),
      ...(r.url ? { url: r.url } : {}),
    }));
  }

  // ── parentOrganization: REMOVED (Phase 1 review fix) ──────────────────────
  // Previously this block emitted:
  //   schema.parentOrganization = { "@type":"Organization", name:"Fieseros", url:SITE_URL }
  // on EVERY business hub page. That was semantically wrong: Fieseros is the
  // marketplace/directory platform listing these independent businesses, NOT
  // their parent company. `parentOrganization` in schema.org implies an
  // ownership/subsidiary relationship (e.g. Instagram → Meta), which would
  // be false for the listed businesses.
  //
  // Removed per the SEO review. No replacement — the Organization schema
  // (getOrganizationSchema) emitted in the root layout already establishes
  // Fieseros as a separate entity, and the BreadcrumbList schema links the
  // business page to the marketplace hierarchy. That's the correct way to
  // express "this business is listed on Fieseros" without implying ownership.

  // Geo coordinates — only emit when BOTH latitude and longitude are valid
  // numbers. Per the SEO review: do NOT emit partial coordinates (lat without
  // lng or vice versa), and do NOT fabricate coordinates from the address.
  // Businesses without geocoded coords simply have no `geo` property — that's
  // fine; the rest of the schema (address, etc.) still describes the location.
  if (
    opts.geo &&
    typeof opts.geo.latitude === 'number' &&
    !Number.isNaN(opts.geo.latitude) &&
    typeof opts.geo.longitude === 'number' &&
    !Number.isNaN(opts.geo.longitude)
  ) {
    schema.geo = {
      "@type": "GeoCoordinates",
      latitude: opts.geo.latitude,
      longitude: opts.geo.longitude,
    };
  }

  return schema;
}

// ─── Service schema (for individual service offerings on a business hub) ──────

export function getServiceSchema(opts: {
  name: string;
  description: string;
  url: string;             // URL of the service page
  providerName?: string;   // defaults to "Fieseros"
  providerUrl?: string;
  serviceType?: string;    // e.g. "Website Development"
  areaServed?: string[];   // list of cities/areas
  offers?: { price: string; priceCurrency: string; description?: string };
}) {
  const providerName = opts.providerName ?? "Fieseros";
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: opts.name,
    description: opts.description,
    url: opts.url,
    serviceType: opts.serviceType ?? opts.name,
    provider: {
      "@type": "LocalBusiness",
      name: providerName,
      url: opts.providerUrl ?? "https://fieseros.com",
    },
  };

  if (opts.areaServed && opts.areaServed.length > 0) {
    schema.areaServed = opts.areaServed.map((a) => ({
      "@type": "City",
      name: a,
    }));
  }

  if (opts.offers) {
    schema.offers = {
      "@type": "Offer",
      price: opts.offers.price,
      priceCurrency: opts.offers.priceCurrency,
      ...(opts.offers.description ? { description: opts.offers.description } : {}),
    };
  }

  return schema;
}

// ─── Service Catalog Schema (for /services page) ──────────────────────────────

export function getServiceCatalogSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "Fieseros Services Catalog",
    description:
      "Professional services for field service businesses including Website Development, Local SEO, and Google Ads management.",
    itemListElement: [
      {
        "@type": "OfferCatalog",
        name: "Website Development",
        description:
          "Mobile-first, SEO-ready websites built for service businesses starting at $999.",
        url: "https://fieseros.com/services/website-development",
      },
      {
        "@type": "OfferCatalog",
        name: "Local SEO & Google Maps",
        description:
          "Local SEO, Google Business Profile optimization, and review management to rank higher on Google.",
        url: "https://fieseros.com/services/seo",
      },
      {
        "@type": "OfferCatalog",
        name: "Google Ads Management",
        description:
          "Targeted Google Ads campaigns to get qualified leads fast for service businesses.",
        url: "https://fieseros.com/services/google-ads",
      },
    ],
  };
}

// ─── Industry → schema.org @type mapping ──────────────────────────────────────
// Maps the free-form Tenant.industry string to a schema.org business subtype.
// Falls back to "LocalBusiness" when no match is found.

export function mapIndustryToSchemaType(industry?: string | null): string {
  if (!industry) return "LocalBusiness";
  const i = industry.toLowerCase().trim();

  if (i.includes("plumb")) return "Plumber";
  if (i.includes("hvac") || i.includes("air cond") || i.includes("heating") || i.includes("cooling")) return "HVACBusiness";
  if (i.includes("electric")) return "Electrician";
  if (i.includes("clean")) return "LocalBusiness"; // schema.org has no CleaningService subtype
  if (i.includes("pest")) return "PestControl";
  if (i.includes("mov")) return "MovingCompany";
  if (i.includes("landscape") || i.includes("lawn") || i.includes("garden")) return "Landscaper";
  if (i.includes("roof")) return "RoofingContractor";
  if (i.includes("paint")) return "HousePainter";
  if (i.includes("auto") || i.includes("car") || i.includes("mechanic")) return "AutoRepair";
  if (i.includes("salon") || i.includes("spa") || i.includes("beauty")) return "HealthAndBeautyBusiness";
  if (i.includes("pet") || i.includes("vet") || i.includes("groom")) return "PetStore";
  if (i.includes("food") || i.includes("restaurant") || i.includes("cater")) return "FoodEstablishment";
  if (i.includes("photo")) return "Photograph";
  if (i.includes("tutor") || i.includes("education") || i.includes("teach")) return "EducationalOrganization";

  return "LocalBusiness";
}

// ─── Industry → URL slug mapping ──────────────────────────────────────────────
// Maps the free-form Tenant.industry string to a URL-safe slug used in
// /{industry}/{city}/{slug} routes.

export function mapIndustryToUrlSlug(industry?: string | null): string {
  if (!industry) return "general";
  const i = industry.toLowerCase().trim();

  if (i.includes("plumb")) return "plumber";
  if (i.includes("hvac") || i.includes("air cond") || i.includes("heating") || i.includes("cooling")) return "hvac";
  if (i.includes("electric")) return "electrician";
  if (i.includes("clean")) return "cleaning";
  if (i.includes("pest")) return "pest-control";
  if (i.includes("mov")) return "movers";
  if (i.includes("landscape") || i.includes("lawn") || i.includes("garden")) return "landscaping";
  if (i.includes("roof")) return "roofing";
  if (i.includes("paint")) return "painting";
  if (i.includes("auto") || i.includes("car") || i.includes("mechanic")) return "auto-repair";
  if (i.includes("salon") || i.includes("spa") || i.includes("beauty")) return "salon";
  if (i.includes("pet") || i.includes("vet") || i.includes("groom")) return "pet-care";
  if (i.includes("food") || i.includes("restaurant") || i.includes("cater")) return "catering";
  if (i.includes("photo")) return "photography";
  if (i.includes("tutor") || i.includes("education") || i.includes("teach")) return "tutoring";
  if (i.includes("handyman") || i.includes("handy")) return "handyman";

  // Fallback: slugify the industry string itself
  return i.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "general";
}

// ─── City → URL slug helper ───────────────────────────────────────────────────
//
// SEO FIX (diacritic transliteration):
//   Previously this function used a simple `[^a-z0-9]+` regex which replaced
//   accented characters (é, è, à, ç) with hyphens — producing broken slugs
//   like "qu-bec" instead of "quebec". This affected 53 URLs / 5,072 GSC
//   impressions (French-Canadian cities: Québec, Montréal, Lévis, etc.).
//
//   The fix uses NFD (Canonical Decomposition) to split accented chars into
//   their base + combining-mark components (é → e + ◌́), then strips the
//   combining marks. This handles French, Spanish, Portuguese, German
//   umlauts, and most Latin-script languages correctly.
//
//   European ligatures (ß, ø, æ, etc.) that NFD doesn't decompose are handled
//   with explicit replacements. These are rare in our primary markets
//   (Canada/USA/UK/Australia) but included for completeness.
//
// SAFETY FOR EXISTING URLs:
//   This change only affects NEWLY-GENERATED city slugs. Existing URLs with
//   broken slugs (e.g. /landscapers/qu-bec/...) are handled by the redirect
//   logic in _getPublicBusinessByUrl: when a visitor hits the old URL, the
//   tenant is found by its business slug (unchanged), the expected city is
//   now "quebec" (from the fixed slugifyCity), and the mismatch triggers a
//   301 redirect to the new canonical URL. NO 404s — link equity is preserved.

export function slugifyCity(city?: string | null): string {
  if (!city) return "unknown";
  return (
    city
      // NFD decomposition: splits accented chars into base + combining marks
      .normalize("NFD")
      // Strip combining diacritical marks (the accents separated by NFD)
      .replace(/[\u0300-\u036f]/g, "")
      // European ligatures that NFD doesn't decompose — explicit transliteration
      .replace(/ß/g, "ss")
      .replace(/[ðÐĐđ]/g, "d")
      .replace(/[þÞ]/g, "th")
      .replace(/[æÆ]/g, "ae")
      .replace(/[œŒ]/g, "oe")
      .replace(/[øØ]/g, "o")
      .replace(/[åÅ]/g, "a")
      .replace(/[łŁ]/g, "l")
      .replace(/ı/g, "i")
      // Lowercase + strip remaining non-ASCII-alphanumeric chars
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "unknown"
  );
}

// ─── BlogPosting schema (for blog articles — rich result eligibility) ───────

export function getBlogPostingSchema(opts: {
  title: string;
  description: string;
  url: string;             // absolute canonical URL of the article
  image?: string;          // absolute URL to cover image
  datePublished: string;   // ISO 8601 date string
  dateModified?: string;   // ISO 8601 date string
  authorName?: string;
  keywords?: string[];
}) {
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: opts.title,
    description: opts.description,
    url: opts.url,
    datePublished: opts.datePublished,
    dateModified: opts.dateModified ?? opts.datePublished,
    author: {
      "@type": "Organization",
      name: opts.authorName ?? "Fieseros",
      url: SITE_URL,
    },
    publisher: {
      "@type": "Organization",
      name: "Fieseros",
      logo: { "@type": "ImageObject", url: LOGO_URL },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": opts.url,
    },
  };

  if (opts.image) {
    schema.image = {
      "@type": "ImageObject",
      url: opts.image,
    };
  }

  if (opts.keywords && opts.keywords.length > 0) {
    schema.keywords = opts.keywords.join(", ");
  }

  return schema;
}

// ─── Business Catalog Schemas (Products & OfferCatalog Services for /b/[slug]) ─

export interface BusinessCatalogSchemaInput {
  businessName: string;
  canonicalUrl: string;
  currency: string;
  fallbackImage?: string;
  products?: Array<{
    id: string;
    name: string;
    description?: string | null;
    price?: number | null;
    category?: string | null;
    imageUrl?: string | null;
    inStock?: boolean;
  }>;
  services?: Array<{
    name: string;
    description?: string | null;
    price?: number | null;
    category?: string | null;
  }>;
}

/**
 * Generates Schema.org `Product` blocks (for Google Merchant / Shopping eligibility)
 * and an `OfferCatalog` block of `Service` items for a public BGOS business page.
 */
export function getBusinessCatalogSchemas(
  opts: BusinessCatalogSchemaInput,
): Record<string, unknown>[] {
  const schemas: Record<string, unknown>[] = [];
  const currency = (opts.currency || "INR").toUpperCase();
  const seller = {
    "@type": "LocalBusiness",
    "@id": opts.canonicalUrl,
    name: opts.businessName,
    url: opts.canonicalUrl,
  };

  for (const prod of (opts.products || []).slice(0, 30)) {
    const rawImg = prod.imageUrl || opts.fallbackImage;
    let img: string | null | undefined;
    if (!rawImg || /^(https?:)?\/\//i.test(rawImg)) {
      img = rawImg;
    } else {
      try {
        img = new URL(rawImg.startsWith("/") ? rawImg : `/${rawImg}`, opts.canonicalUrl).toString();
      } catch {
        img = absolutizeImageUrl(rawImg);
      }
    }
    const hasPrice =
      typeof prod.price === "number" && Number.isFinite(prod.price) && prod.price >= 0;
    schemas.push({
      "@context": "https://schema.org",
      "@type": "Product",
      sku: prod.id,
      name: prod.name,
      ...(prod.description ? { description: prod.description.slice(0, 1000) } : {}),
      ...(prod.category ? { category: prod.category } : {}),
      ...(img ? { image: img } : {}),
      brand: {
        "@type": "Brand",
        name: opts.businessName,
      },
      offers: {
        "@type": "Offer",
        url: `${opts.canonicalUrl}#products`,
        priceCurrency: currency,
        ...(hasPrice ? { price: (prod.price as number).toFixed(2) } : {}),
        availability:
          prod.inStock === false
            ? "https://schema.org/OutOfStock"
            : "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition",
        seller,
      },
    });
  }

  const services = opts.services || [];
  if (services.length > 0) {
    schemas.push({
      "@context": "https://schema.org",
      "@type": "OfferCatalog",
      name: `${opts.businessName} — Services`,
      url: opts.canonicalUrl,
      provider: seller,
      itemListElement: services.slice(0, 30).map((svc, idx) => {
        const hasPrice =
          typeof svc.price === "number" && Number.isFinite(svc.price) && svc.price > 0;
        return {
          "@type": "Offer",
          position: idx + 1,
          ...(hasPrice
            ? { price: (svc.price as number).toFixed(2), priceCurrency: currency }
            : {}),
          itemOffered: {
            "@type": "Service",
            name: svc.name,
            ...(svc.description ? { description: svc.description.slice(0, 500) } : {}),
            ...(svc.category ? { serviceType: svc.category } : {}),
            provider: seller,
          },
        };
      }),
    });
  }

  return schemas;
}
