export interface BgosDictionaryTerm {
  id: string;
  term: string;
  category: 'Google Maps SEO' | 'Reviews & Reputation' | 'Link-in-Bio & Web' | 'WhatsApp & Loyalty' | 'AI Search & MCP';
  shortDefinition: string;
  whyItMatters: string;
  howBgosHelps: string;
  relatedHref?: string;
  relatedLabel?: string;
}

export const BGOS_DICTIONARY_TERMS: BgosDictionaryTerm[] = [
  {
    id: 'google-business-profile',
    term: 'Google Business Profile (GBP)',
    category: 'Google Maps SEO',
    shortDefinition:
      'Google’s free official listing controlling how a local shop, clinic, or restaurant appears on Google Search and Google Maps.',
    whyItMatters:
      'An accurate, active GBP often captures more phone calls, direction taps, and bookings than a traditional website homepage.',
    howBgosHelps:
      'BGOS audits your GBP completeness live and automates posts, service descriptions, photos, and review responses from mobile or desktop.',
    relatedHref: '/tools/gbp-audit',
    relatedLabel: 'Run Free GBP Audit',
  },
  {
    id: 'local-map-pack',
    term: 'Google Local 3-Pack (Map Pack)',
    category: 'Google Maps SEO',
    shortDefinition:
      'The top 3 pinned map listings shown above standard blue organic results for local intent queries like "dentist near me".',
    whyItMatters:
      'Most mobile searchers pick directly from the top 3 pins without scrolling down to traditional websites.',
    howBgosHelps:
      'Tracks neighborhood ranking across grid coordinates and pushes keyword-aligned GBP updates and review signals weekly.',
    relatedHref: '/tools/local-rank-checker',
    relatedLabel: 'Check Your Map Rank',
  },
  {
    id: 'geo-grid-rank-tracking',
    term: 'Geo-Grid Rank Tracking',
    category: 'Google Maps SEO',
    shortDefinition:
      'Measuring a business’s Google Maps position across a grid of GPS points (such as 3x3 or 5x5 pins) every 500m to 2km around the store.',
    whyItMatters:
      'Standing inside your own shop always exaggerates your rank because Google biases toward your current GPS pin.',
    howBgosHelps:
      'Visualizes strong vs weak neighborhoods so you know exactly which suburbs need fresh local posts and customer reviews.',
    relatedHref: '/tools/local-rank-checker',
    relatedLabel: 'Try Free Rank Checker',
  },
  {
    id: 'primary-secondary-categories',
    term: 'Primary & Secondary GBP Categories',
    category: 'Google Maps SEO',
    shortDefinition:
      'Official Google classifications (chosen from 4,000+ supported categories) telling Google what a business sells or treats.',
    whyItMatters:
      'Primary category is one of the strongest relevance levers in Google Maps rankings; picking a vague label hides high-intent searches.',
    howBgosHelps:
      'Dynamically adapts post playbooks, keywords, and secondary category suggestions across all 4,000+ GBP categories.',
    relatedHref: '/tools/category-finder',
    relatedLabel: 'Open Category Finder',
  },
  {
    id: 'nap-consistency',
    term: 'NAP Consistency',
    category: 'Google Maps SEO',
    shortDefinition:
      'Keeping exact Name, Address, and Phone number formatting identical across Google Business Profile, your website, and directories.',
    whyItMatters:
      'Conflicting phone numbers or mismatched suite names dilute Google’s entity trust and hurt Map Pack stability.',
    howBgosHelps:
      'Syncs verified GBP business identity onto your bgos.site bio storefront and JSON-LD schema automatically.',
    relatedHref: '/tools/schema-generator',
    relatedLabel: 'Generate LocalBusiness Schema',
  },
  {
    id: 'localbusiness-schema',
    term: 'LocalBusiness Schema (JSON-LD)',
    category: 'Google Maps SEO',
    shortDefinition:
      'Machine-readable structured script added to a webpage so Google Search and AI engines verify address, hours, rating, and menu details.',
    whyItMatters:
      'Clean JSON-LD helps Google Search, rich snippets, and AI Overviews accurately cite your storefront.',
    howBgosHelps:
      'Built into every bgos.site page automatically—and available standalone via our free Schema Generator.',
    relatedHref: '/tools/schema-generator',
    relatedLabel: 'Free Schema Generator',
  },
  {
    id: 'service-area-business',
    term: 'Service Area Business (SAB)',
    category: 'Google Maps SEO',
    shortDefinition:
      'Businesses like plumbers, home cleaners, or mobile technicians that serve customers at the customer’s address rather than a walk-in storefront.',
    whyItMatters:
      'SAB listings require proper city/service-area configuration so they rank in target zones without violating GBP address guidelines.',
    howBgosHelps:
      'Supports booking forms, instant quote requests, and service-area keywords cleanly inside BGOS.',
  },
  {
    id: 'review-velocity',
    term: 'Google Review Velocity',
    category: 'Reviews & Reputation',
    shortDefinition:
      'The steady pace at which a business earns new, genuine Google reviews month after month rather than in one risky spike.',
    whyItMatters:
      'Recent reviews (published within the last 30 days) weigh heavily in both Google Map rankings and buyer trust.',
    howBgosHelps:
      'Combines counter QR review standees, WhatsApp post-visit nudges, and check-in triggers to grow steady weekly reviews.',
    relatedHref: '/tools/review-link-generator',
    relatedLabel: 'Create Free Review QR',
  },
  {
    id: 'review-response-speed',
    term: 'Owner Review Response Speed',
    category: 'Reviews & Reputation',
    shortDefinition:
      'How quickly a business owner replies publicly to 1–5 star customer reviews on Google.',
    whyItMatters:
      'Searchers read recent owner replies to judge responsiveness, and natural replies reinforce neighborhood & service keywords.',
    howBgosHelps:
      'Replies to 4–5 star reviews in ~12 seconds while routing 1–3 star reviews to private owner approval first.',
    relatedHref: '/tools/review-reply-generator',
    relatedLabel: 'Try AI Reply Generator',
  },
  {
    id: 'low-star-escalation',
    term: 'Low-Star Review Escalation Guardrail',
    category: 'Reviews & Reputation',
    shortDefinition:
      'Workflow that holds 1–3 star customer feedback for human approval before posting a public apology or resolution message.',
    whyItMatters:
      'Prevents robotic automated answers on sensitive customer complaints and protects store reputation.',
    howBgosHelps:
      'Alerts the owner via push & WhatsApp immediately and drafts a calm service-recovery response ready to edit in one tap.',
  },
  {
    id: 'qr-review-standee',
    term: 'Counter QR Review Standee',
    category: 'Reviews & Reputation',
    shortDefinition:
      'Printable acrylic/countertop QR code placed beside the UPI payment scanner linking customers straight to Google’s write-a-review box.',
    whyItMatters:
      'Asking verbally fails when customers walk away; scanning at the checkout counter captures feedback while satisfaction is highest.',
    howBgosHelps:
      'Generates branded review QR standees and printable PNGs in seconds.',
    relatedHref: '/tools/review-link-generator',
    relatedLabel: 'Generate Counter QR',
  },
  {
    id: 'link-in-bio-storefront',
    term: 'Link-in-Bio Business Storefront',
    category: 'Link-in-Bio & Web',
    shortDefinition:
      'A mobile-first micro-site (such as bgos.site/yourname) uniting WhatsApp chat, Instagram, product menu, UPI pay, and booking in one URL.',
    whyItMatters:
      'Instagram bios, Google Profiles, and WhatsApp statuses give you one main link—turning it into a booking storefront captures direct leads.',
    howBgosHelps:
      'Launch a custom bgos.site handle with or without a Google Business Profile connected.',
    relatedHref: '/link-in-bio',
    relatedLabel: 'Claim Your Free Handle',
  },
  {
    id: 'zero-commission-ordering',
    term: 'Zero-Commission Direct Ordering',
    category: 'Link-in-Bio & Web',
    shortDefinition:
      'Accepting food, cake, or service orders directly through your own storefront and WhatsApp without paying 20–30% aggregator marketplace cuts.',
    whyItMatters:
      'Repeat neighborhood customers cost near-zero to serve directly once they know your WhatsApp and direct menu link.',
    howBgosHelps:
      'Order Desk + bgos.site menus let customers browse, pick delivery/pickup, and pay directly via 0% fee UPI or card.',
  },
  {
    id: 'google-food-menu-sync',
    term: 'Structured Google Food Menu Sync',
    category: 'Link-in-Bio & Web',
    shortDefinition:
      'Publishing itemized dishes, prices, descriptions, and Veg/Non-Veg attributes directly to Google Business Profile instead of uploading blurry photos.',
    whyItMatters:
      'Allows Google Maps to match dish-level queries ("butter chicken", "chocolate truffle cake") directly to your restaurant.',
    howBgosHelps:
      'AI Menu Scan reads printed menu photos and syncs dishes to both Google Business Profile and bgos.site.',
  },
  {
    id: 'embeddable-review-widget',
    term: 'Embeddable Review & Check-in Widget',
    category: 'Link-in-Bio & Web',
    shortDefinition:
      'A lightweight HTML badge embedded on WordPress, Shopify, or custom websites showing star rating and a direct booking button.',
    whyItMatters:
      'Lifts external website conversion rates with real social proof while driving traffic between your website and bgos.site page.',
    howBgosHelps:
      'Copy-paste HTML widget builder ready free in 30 seconds.',
    relatedHref: '/tools/review-badge-widget',
    relatedLabel: 'Create Embed Widget',
  },
  {
    id: 'smart-counter-loyalty-qr',
    term: 'Smart Counter Loyalty QR & Digital Stamp Card',
    category: 'WhatsApp & Loyalty',
    shortDefinition:
      'A browser-based check-in QR placed beside the payment QR that awards digital visit stamps (e.g., 5 visits = reward) without forcing an app download.',
    whyItMatters:
      'One-time UPI payers become trackable repeat regulars, and happy 3rd-visit customers can be gently nudged to leave a Google review.',
    howBgosHelps:
      'Built into every bgos.site page under Loyalty Check-in, tracking regulars and lapsed 14-day visitors automatically.',
  },
  {
    id: 'upi-intent-pay-link',
    term: 'UPI Intent Pay Link',
    category: 'WhatsApp & Loyalty',
    shortDefinition:
      'A mobile link that opens GPay, PhonePe, Paytm, or BHIM pre-filled with the shop’s UPI ID and order amount for instant zero-fee settlement.',
    whyItMatters:
      'Eliminates card gateway fees and checkout drop-offs for Indian SMBs selling locally over WhatsApp or Bio Cards.',
    howBgosHelps:
      'Embeds 0% commission UPI pay buttons inside your bgos.site Bio Card and WhatsApp order flows.',
  },
  {
    id: 'whatsapp-order-desk',
    term: 'WhatsApp AI Order & Booking Desk',
    category: 'WhatsApp & Loyalty',
    shortDefinition:
      'Automated chat flow triggered when a buyer messages "Hi" on WhatsApp—showing live menu/services, taking cart selections, and routing orders to staff.',
    whyItMatters:
      'Customers already live in WhatsApp; instant interactive replies prevent late-night order loss and staff bottlenecks.',
    howBgosHelps:
      'Adapts flows to any business category (orders, salon appointments, coaching demos, repair quotes) with one-tap staff takeover.',
  },
  {
    id: 'missed-call-text-back',
    term: 'Missed-Call WhatsApp Rescue',
    category: 'WhatsApp & Loyalty',
    shortDefinition:
      'Instantly messaging a customer on WhatsApp when a busy clinic or shop misses their phone call.',
    whyItMatters:
      'Over half of callers who reach voicemail immediately call the next Google Maps listing unless acknowledged within 60 seconds.',
    howBgosHelps:
      'Follows up leads automatically and books slots directly into your BGOS calendar.',
  },
  {
    id: 'lapsed-customer-winback',
    term: 'Lapsed Customer Win-Back Campaign',
    category: 'WhatsApp & Loyalty',
    shortDefinition:
      'Automated slow-weekday WhatsApp offer sent to walk-in regulars who have not visited in 14+ days.',
    whyItMatters:
      'Re-engaging existing local customers costs a fraction of paid Meta or Google Ads.',
    howBgosHelps:
      'Auto-segments Regulars vs Lapsed 14-Day QR visitors inside BGOS WhatsApp Campaigns.',
  },
  {
    id: 'ai-overviews-citation',
    term: 'Google AI Overviews & LLM Citations',
    category: 'AI Search & MCP',
    shortDefinition:
      'Being recommended by name inside Google AI Overviews, ChatGPT, Perplexity, and Gemini when buyers ask for the best local business nearby.',
    whyItMatters:
      'AI search synthesizes structured facts—complete categories, consistent reviews, clear service text, and open web mentions—into one shortlist.',
    howBgosHelps:
      'Publishes clean JSON-LD schema, structured FAQ content, and llms.txt endpoints for AI crawlers.',
    relatedHref: '/tools/schema-generator',
    relatedLabel: 'Build AI-Ready Schema',
  },
  {
    id: 'llms-txt-standard',
    term: 'llms.txt Machine Profile',
    category: 'AI Search & MCP',
    shortDefinition:
      'A clean plain-text endpoint summarizing a business’s offerings, hours, pricing, and contact links specifically for AI assistants.',
    whyItMatters:
      'Makes it effortless for LLM agents and search crawlers to read accurate shop facts without HTML noise.',
    howBgosHelps:
      'Automatically exposed on public bgos.site storefronts at /<slug>/llms.txt.',
  },
  {
    id: 'social-media-mcp',
    term: 'Model Context Protocol (MCP) for Local Marketing',
    category: 'AI Search & MCP',
    shortDefinition:
      'An open protocol letting AI assistants like Claude, ChatGPT, and Cursor safely inspect analytics and draft/publish GBP or social posts.',
    whyItMatters:
      'Turns AI chat assistants into direct execution tools for agencies and solo founders.',
    howBgosHelps:
      'Supported via BGOS AI Assistants and Developers documentation.',
    relatedHref: '/ai-assistants',
    relatedLabel: 'Explore BGOS MCP',
  },
  {
    id: 'utm-referral-attribution',
    term: 'Partner Referral & UTM Attribution (?ref=)',
    category: 'AI Search & MCP',
    shortDefinition:
      'URL parameters identifying which agency, creator, QR poster, or free SEO tool sent a visitor or subscriber.',
    whyItMatters:
      'Measures true channel ROI and credits recurring affiliate payouts accurately.',
    howBgosHelps:
      'Available across BGOS Partner & Affiliate links and tracked on free tool conversion flows.',
    relatedHref: '/affiliate',
    relatedLabel: 'Join 30% Affiliate Program',
  },
];
