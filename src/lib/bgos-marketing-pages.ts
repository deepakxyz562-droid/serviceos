export interface BgosComparisonRow {
  capability: string;
  bgos: string;
  competitor: string;
}

export interface BgosSeoPageEntry {
  slug: string;
  title: string;
  subtitle: string;
  badge: string;
  highlights: string[];
  ctaLabel: string;
  ctaHref: string;
  competitorName?: string;
  honestCaveat?: string;
  comparisonMatrix?: BgosComparisonRow[];
}

export const BGOS_COMPARISON_PAGES: BgosSeoPageEntry[] = [
  {
    slug: 'best-ai-agent-for-google-business-profile',
    title: 'The Best AI Agents for Your Google Business Profile',
    subtitle:
      'Compare autonomous AI agents that reply to Google reviews, publish local posts, monitor rankings, and capture leads 24/7.',
    badge: 'Buyer Guide',
    highlights: [
      'Autonomous Google review replies in seconds with brand-safe tone',
      '30-day AI social & GBP post calendar with image generation',
      'WhatsApp Growth Concierge + 24/7 WhatsApp Sales Agent built in',
      'Hosted local SEO website & Link-in-Bio at bgos.site/yourname',
    ],
    ctaLabel: 'Run Free GBP Audit',
    ctaHref: '/tools/gbp-audit',
  },
  {
    slug: 'bgos-vs-semrush-gbp-ai-agent',
    title: 'BGOS vs Semrush Local & GBP AI Agent',
    subtitle:
      'Built specifically for local service businesses and agencies that want execution—not just SEO spreadsheets.',
    badge: 'Comparison',
    highlights: [
      'All-in-one GBP posting, review replies, WhatsApp CRM & booking page',
      'Native iOS & Android mobile app included',
      'Built-in Social Media MCP for Claude, ChatGPT, Cursor & Grok',
      'Predictable local-business pricing with zero enterprise bloat',
    ],
    ctaLabel: 'Compare Plans',
    ctaHref: '/pricing',
  },
  {
    slug: 'bgos-vs-merchynt-paige',
    title: 'BGOS vs Paige (Merchynt)',
    subtitle:
      'Get autonomous Google Business optimization plus WhatsApp AI Sales, Link-in-Bio, and multi-platform publishing.',
    badge: 'Comparison',
    competitorName: 'Paige by Merchynt',
    honestCaveat:
      'Paige focuses closely on automated GBP tasking for US/global agencies. Choose BGOS if you also want native WhatsApp Order/Booking bots, GBP-free Link-in-Bio pages, UPI/QR loyalty stamps, and iOS/Android mobile apps.',
    comparisonMatrix: [
      { capability: 'AI GBP Posts & Review Replies', bgos: 'Included + 1–3★ Guardrails', competitor: 'Included' },
      { capability: 'Multi-Channel Publishing', bgos: 'GBP, IG, FB, Threads, LinkedIn + MCP', competitor: 'Primarily GBP + selected social' },
      { capability: 'WhatsApp AI Agent & Review Invites', bgos: 'Built-in 24/7 WhatsApp Desk', competitor: 'No native WhatsApp bot' },
      { capability: 'Hosted Bio Card & Counter Loyalty QR', bgos: 'bgos.site/name + 5-visit Stamp Card', competitor: 'Audit links / GBP focus' },
      { capability: 'Native iOS & Android Mobile App', bgos: 'Included', competitor: 'Web-focused workflow' },
    ],
    highlights: [
      'Multi-channel publishing: GBP, Facebook, Instagram, Threads & LinkedIn',
      '24/7 WhatsApp Chat AI Agent + automated 5/day review invites',
      'Free Link-in-Bio & instant booking page included',
      'Full mobile app for managing leads, reviews, and campaigns on the go',
    ],
    ctaLabel: 'Start Free Trial',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'bgos-vs-localo',
    title: 'BGOS vs Localo',
    subtitle:
      'Beyond rank grids: turn Google Maps visibility into real WhatsApp leads, bookings, and 5-star reviews.',
    badge: 'Comparison',
    competitorName: 'Localo',
    honestCaveat:
      'Localo excels at visual rank tracking, competitor citations, and European/multi-language agency reporting. Choose BGOS when you need Google Maps optimization combined with a WhatsApp AI Order/Booking Desk, Link-in-Bio storefronts, 0% UPI links, and mobile apps.',
    comparisonMatrix: [
      { capability: 'Google Rank Audit & Tracking', bgos: 'Free Audit + Geo-Grid Monitoring', competitor: 'Deep Geo-Grid + Citation Tracker' },
      { capability: 'AI Review Replies', bgos: '12s Reply + Hinglish & Low-Star Hold', competitor: 'AI Review Responder Included' },
      { capability: 'WhatsApp Lead & Order Desk', bgos: 'Built-in 24/7 Order & Slot Bot', competitor: 'Not built in' },
      { capability: 'Link-in-Bio Without GBP', bgos: 'Instant bgos.site/name + Short Links', competitor: 'Requires GBP focus' },
      { capability: 'Counter Loyalty Stamp QR', bgos: '5-Visit Browser Card + 3rd-Visit Review Nudge', competitor: 'Print Review Poster' },
      { capability: 'Native iOS & Android Apps', bgos: 'Included', competitor: 'Web app primary' },
    ],
    highlights: [
      'Live local rank checker & GBP audit included free',
      'Automated AI review replies + WhatsApp review request campaigns',
      'Full lead CRM with Callback, Confirmed & Missed Follow-Up queues',
      'AI poster & 30-day campaign studio built into web and mobile',
    ],
    ctaLabel: 'Check Local Rank',
    ctaHref: '/tools/local-rank-checker',
  },
  {
    slug: 'bgos-vs-whitespark',
    title: 'BGOS vs Whitespark',
    subtitle:
      'Pair Google Maps ranking tools with automated AI review replies, social scheduling, WhatsApp conversion, and Link-in-Bio pages.',
    badge: 'Comparison',
    competitorName: 'Whitespark',
    honestCaveat:
      'Whitespark is a top-tier specialist for manual US/Canada citation building services and modular rank tracking. Choose BGOS when you want all-in-one AI execution across GBP posts, review automation, WhatsApp lead rescue, and customer loyalty in a single subscription.',
    comparisonMatrix: [
      { capability: 'Citation Building Service', bgos: 'On-page Schema + NAP Sync + Directory Readiness', competitor: 'Managed Yext-free Citation Cleanup' },
      { capability: 'AI GBP Posts & Review Autopilot', bgos: 'Automated across all 4,000+ categories', competitor: 'Separate tools / manual writing' },
      { capability: 'WhatsApp Sales & Order Bot', bgos: 'Built-in 24/7 WhatsApp & Missed-Call Rescue', competitor: 'Not included' },
      { capability: 'Hosted Bio Card + Counter QR', bgos: 'bgos.site Storefront + Digital Stamp Card', competitor: 'Reputation Builder SMS/Email' },
      { capability: 'Pricing Model', bgos: 'All-in-one unified plan starting free', competitor: 'Modular per-product subscriptions' },
    ],
    highlights: [
      '10 free browser SEO tools including Website SEO Audit, Review Reply AI & Category Finder',
      'Unified GBP posting, 12-second review replies, and WhatsApp lead CRM in one tool',
      'Includes free bgos.site storefront with 0% commission booking and UPI pay links',
      'Built for local businesses and agencies across India, Australia, and the USA',
    ],
    ctaLabel: 'Compare Free Tools',
    ctaHref: '/tools',
  },
  {
    slug: 'bgos-vs-birdeye',
    title: 'BGOS vs Birdeye',
    subtitle:
      'Enterprise-grade review automation, WhatsApp messaging, and social publishing without enterprise annual lock-in.',
    badge: 'Comparison',
    competitorName: 'Birdeye',
    honestCaveat:
      'Birdeye is built for large 100+ location enterprise healthcare and auto groups with deep EHR/PMS integrations. Choose BGOS for transparent self-serve pricing, WhatsApp-first commerce, and fast mobile-first execution for 1–50 location brands.',
    comparisonMatrix: [
      { capability: 'Contract & Pricing Transparency', bgos: 'Public monthly/annual plans starting free', competitor: 'Custom enterprise quotes / annual contract' },
      { capability: 'WhatsApp Business Automation', bgos: 'Order Desk, Coexistence & Bulk Review Invites', competitor: 'Enterprise messaging add-ons' },
      { capability: 'Social Media MCP for AI Agents', bgos: 'Included JSON-RPC MCP (/api/mcp/social)', competitor: 'Internal AI features only' },
      { capability: 'Link-in-Bio & Counter Stamp QR', bgos: 'bgos.site + UPI Pay + Digital Stamp Card', competitor: 'Microsite / Webchat add-ons' },
    ],
    highlights: [
      'Transparent monthly pricing with no long-term enterprise lock-in',
      'Direct WhatsApp Cloud API + Growth Concierge in WhatsApp',
      'AI-generated GBP posts, offers, events & social scheduling',
      'Built-in Social Media MCP & REST API access',
    ],
    ctaLabel: 'See Pricing',
    ctaHref: '/pricing',
  },
  {
    slug: 'bgos-vs-yext',
    title: 'BGOS vs Yext',
    subtitle:
      'Own your Google Business presence, website, and customer reviews without paying per-listing enterprise fees.',
    badge: 'Comparison',
    highlights: [
      'You keep 100% ownership of your Google Business Profile and website',
      'AI SEO auto-optimizer for categories, services, and descriptions',
      'Automated review replies and customer review invite flows',
      'Instant Link-in-Bio + booking portal at bgos.site',
    ],
    ctaLabel: 'Run Free Audit',
    ctaHref: '/tools/gbp-audit',
  },
  {
    slug: 'bgos-vs-moz-local',
    title: 'BGOS vs Moz Local',
    subtitle:
      'Move from passive citation monitoring to active AI-driven Google Maps growth and customer conversion.',
    badge: 'Comparison',
    highlights: [
      'Active AI posting, review replies, and Q&A/profile protection',
      '24/7 WhatsApp & web AI chatbot to capture inbound leads',
      'Mobile app for instant approvals and review responses',
      'Free schema generator, review link maker, and rank checker',
    ],
    ctaLabel: 'Explore Free Tools',
    ctaHref: '/tools',
  },
  {
    slug: 'bgos-vs-brightlocal',
    title: 'BGOS vs BrightLocal',
    subtitle:
      'Combine local SEO diagnostics with autonomous AI agents that execute posts, replies, and lead follow-ups.',
    badge: 'Comparison',
    highlights: [
      'Not just reporting—AI agents execute your weekly GBP & social work',
      'WhatsApp 5/day bulk review invites with Meta-approved templates',
      'Friday weekly performance digest via Email and WhatsApp',
      'Multi-platform social scheduler + MCP server for AI assistants',
    ],
    ctaLabel: 'Try BGOS Free',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'bgos-vs-google-business-profile-agency',
    title: 'BGOS vs a Traditional GBP Agency',
    subtitle:
      'Get 24/7 autonomous execution, instant review replies, and transparent results without $1,500/month retainers.',
    badge: 'Comparison',
    highlights: [
      'Instant 12-second AI review replies instead of waiting days',
      '30-day content calendar generated and scheduled in one tap',
      'Full visibility in your mobile app and weekly WhatsApp reports',
      'Predictable SaaS pricing starting free',
    ],
    ctaLabel: 'View Plans',
    ctaHref: '/pricing',
  },
];

export const BGOS_GUIDE_PAGES: BgosSeoPageEntry[] = [
  {
    slug: 'reply-to-1-star-google-review',
    title: 'How to Reply to a 1-Star Google Review',
    subtitle:
      'Proven frameworks and AI-ready templates to de-escalate negative feedback and win trust from future customers.',
    badge: 'Local SEO Guide',
    highlights: [
      'Acknowledge calmly without arguing or disclosing private customer details',
      'Move resolution offline with a direct support contact or callback',
      'Respond within 24 hours—BGOS AI drafts and publishes compliant replies in seconds',
      'Use automated 5/day review invites to build a 5-star buffer',
    ],
    ctaLabel: 'Try Review Link Generator',
    ctaHref: '/tools/review-link-generator',
  },
  {
    slug: 'check-local-rank-google-maps',
    title: 'How to Check Your Local Rank on Google Maps',
    subtitle:
      'Measure how your business ranks across your city and fix the exact GBP gaps holding back calls and directions.',
    badge: 'Local SEO Guide',
    highlights: [
      'Check map pack rankings across target service keywords',
      'Optimize primary & secondary GBP categories and service descriptions',
      'Keep your profile active weekly with local posts and fresh photos',
      'Track calls, website clicks, and direction requests in one dashboard',
    ],
    ctaLabel: 'Open Local Rank Checker',
    ctaHref: '/tools/local-rank-checker',
  },
  {
    slug: 'ai-assistants',
    title: 'Connect AI Assistants (Claude, ChatGPT, Cursor, Grok)',
    subtitle:
      'Use the BGOS Social Media MCP server to draft, schedule, bulk-plan, and publish posts straight from your favorite AI assistant.',
    badge: 'AI Assistants',
    highlights: [
      'Streamable HTTP / JSON-RPC 2.0 MCP endpoint at https://bgos.site/api/mcp/social',
      'Scoped Bearer API keys (social:read, social:write, social:publish, social:analytics)',
      'Works with Claude, ChatGPT, Cursor, Gemini, Hermes, Muse, and Grok',
      'Supports Google Business, Facebook, Instagram, Threads, and LinkedIn',
    ],
    ctaLabel: 'Open MCP & API Settings',
    ctaHref: '/app?product=bgos&auth=login',
  },
  {
    slug: 'developers',
    title: 'BGOS Developers — Social Media MCP & REST API',
    subtitle:
      'Integrate BGOS multi-platform publishing, bulk scheduling, and analytics into any workflow or AI agent.',
    badge: 'Developers',
    highlights: [
      'MCP Server: POST https://bgos.site/api/mcp/social (JSON-RPC 2.0)',
      'REST API: /api/v1/social/accounts, /posts, /bulk-schedule, /analytics',
      'Secure SHA-256 hashed API keys with granular scopes',
      'Anti-burst rate limiting & subscription entitlement enforcement',
    ],
    ctaLabel: 'Generate API Key',
    ctaHref: '/app?product=bgos&auth=login',
  },
];

export const BGOS_FEATURE_PAGES: BgosSeoPageEntry[] = [
  {
    slug: 'local-agent',
    title: 'Local Agent — Autonomous Google Business Profile Growth',
    subtitle:
      'Keep your Google Business Profile active with AI local posts, keyword optimization, photo syncing, and review replies.',
    badge: 'BGOS Agent',
    highlights: [
      'AI Keyword Planner & local SEO post writer',
      '1-tap Google Business review replies & auto-reply',
      'Profile protection against unauthorized edits',
      'Weekly performance report via Email and WhatsApp',
    ],
    ctaLabel: 'Run Free GBP Audit',
    ctaHref: '/tools/gbp-audit',
  },
  {
    slug: 'social-agent',
    title: 'Social Agent — Multi-Platform Publishing & MCP',
    subtitle:
      'Create, approve, and schedule posts across Google Business, Facebook, Instagram, Threads, and LinkedIn from one place.',
    badge: 'BGOS Agent',
    highlights: [
      '30-day autonomous campaign planner & bulk CSV scheduler',
      'AI caption + poster studio with brand kit support',
      'Connect Claude, ChatGPT, Cursor & Grok via Social Media MCP',
      'Anti-burst publishing guardrails for account safety',
    ],
    ctaLabel: 'Start Publishing',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'web-agent',
    title: 'Website Agent — Instant SEO Website & Link-in-Bio',
    subtitle:
      'Launch a fast, mobile-first local business website with booking, services, reviews, and UPI/QR payments at bgos.site/yourname.',
    badge: 'BGOS Agent',
    highlights: [
      'Auto-populated from your Google Business Profile',
      'Built-in LocalBusiness JSON-LD schema for Google search',
      'Link-in-Bio cards, WhatsApp CTA, and online appointment booking',
      'Custom QR standee generator for walk-in customers',
    ],
    ctaLabel: 'Preview Link-in-Bio',
    ctaHref: '/link-in-bio',
  },
  {
    slug: 'ads-agent',
    title: 'Ads Agent — Local Lead & Conversion Tracking',
    subtitle:
      'Capture inbound leads from Google, Meta, and your website directly into your BGOS CRM with instant WhatsApp follow-up.',
    badge: 'BGOS Agent',
    highlights: [
      'Sync Google Ads & Meta Lead Ads straight into CRM',
      'Instant automated WhatsApp greeting for new leads',
      'Smart queues: Callback Requested, Confirmed, Missed Follow-Up',
      'Track lead status from Interested to Purchased',
    ],
    ctaLabel: 'Explore Features',
    ctaHref: '/features',
  },
  {
    slug: 'growth-manager',
    title: 'Growth Manager — Virtual CMO & Weekly Action Feed',
    subtitle:
      'Your always-on AI Growth Manager prioritizes the highest-impact SEO fixes, review replies, and campaigns each week.',
    badge: 'BGOS Agent',
    highlights: [
      'Prioritized 1-click Growth Actions feed in web and mobile',
      'Live Marketing Score & competitor gap benchmarking',
      'Friday weekly WhatsApp & email performance digest',
      'WhatsApp Growth Concierge at +91 8210883772',
    ],
    ctaLabel: 'Run Growth Audit',
    ctaHref: '/tools/gbp-audit',
  },
  {
    slug: 'bgos-ai-assistant',
    title: 'BGOS AI Assistant — 24/7 WhatsApp & Web Sales Agent',
    subtitle:
      'Answer customer pricing, plan, and booking questions 24/7 on WhatsApp and automatically capture qualified leads.',
    badge: 'BGOS Agent',
    highlights: [
      'Trained automatically on your services, pricing, and FAQs',
      'Captures callback requests & buying intent into CRM',
      'Supports coexistence mode and dedicated WhatsApp numbers',
      'Seamless human handoff in your unified inbox',
    ],
    ctaLabel: 'Get Started Free',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'reel-builder',
    title: 'Reel & Poster Studio — Branded Visuals in Seconds',
    subtitle:
      'Turn business photos and AI prompts into scroll-stopping social graphics and posters tailored to your brand.',
    badge: 'Content Studio',
    highlights: [
      'Industry-specific templates for clinics, salons, fitness & local services',
      'Automatic business logo, colors, and verified phone overlay',
      'One-tap photo replacement from GBP or media library',
      'Ready for Instagram, Facebook, Threads, and Google Business',
    ],
    ctaLabel: 'Try BGOS Studio',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'reviews',
    title: 'Reviews Answered — 1-Tap AI Replies & 5/Day Bulk Invites',
    subtitle:
      'Never miss a Google review again. Reply in seconds with AI and grow your 5-star count safely via WhatsApp & SMS.',
    badge: 'Feature',
    highlights: [
      'AI-drafted SEO-friendly replies matched to star rating',
      'Safe 5/day bulk review invite queue in local business hours',
      'Meta-approved WhatsApp template support + SMS fallback',
      'Instant WhatsApp & push alerts when new reviews arrive',
    ],
    ctaLabel: 'Create Review Link',
    ctaHref: '/tools/review-link-generator',
  },
  {
    slug: 'posts-and-frames',
    title: 'Posts & Frames — Branded GBP & Social Updates',
    subtitle:
      'Publish consistent, branded updates, offers, and events across your Google Business Profile and social channels.',
    badge: 'Feature',
    highlights: [
      'Supports Standard, Offer, and Event Google Business posts',
      'Auto-transcodes WebP images to JPEG for maximum compatibility',
      'Built-in approval workflow before anything goes live',
      'Safe anti-burst scheduling queue',
    ],
    ctaLabel: 'Start Posting',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'content-studio',
    title: 'Content Studio — 30-Day AI Campaigns & Media Library',
    subtitle:
      'Generate a full 30-day local content calendar in one click, edit copy or swap photos, and approve in bulk.',
    badge: 'Feature',
    highlights: [
      '30-day autonomous campaign generator',
      'Bulk CSV/spreadsheet scheduler (up to 50 posts per batch)',
      'Unified media library combining GBP photos, uploads, and AI art',
      'Mobile & web calendar views',
    ],
    ctaLabel: 'Launch Content Studio',
    ctaHref: '/app?product=bgos&auth=register',
  },
  {
    slug: 'social-inbox',
    title: 'Social & WhatsApp Inbox — Every Customer in One Place',
    subtitle:
      'Respond to WhatsApp, web chat, and customer inquiries from one unified team inbox with AI assistance.',
    badge: 'Feature',
    highlights: [
      '24/7 AI first-response with instant human takeover',
      'Automatic lead creation and callback intent tagging',
      'Direct call & WhatsApp follow-up shortcuts',
      'Works seamlessly on BGOS iOS, Android, and Web',
    ],
    ctaLabel: 'Open BGOS App',
    ctaHref: '/app?product=bgos&auth=login',
  },
  {
    slug: 'articles',
    title: 'Local SEO Articles & Blog Publishing',
    subtitle:
      'Publish local authority articles and guides that help your business rank for high-intent local searches.',
    badge: 'Feature',
    highlights: [
      'Built-in blog CMS on your BGOS business site',
      'Automatic sitemap and IndexNow submission',
      'AI-assisted local SEO topic ideation',
      'Clean mobile reading experience',
    ],
    ctaLabel: 'Read BGOS Blog',
    ctaHref: '/blog',
  },
  {
    slug: 'campaign-builder',
    title: 'Campaign Builder — WhatsApp & Social Campaigns',
    subtitle:
      'Run targeted WhatsApp comeback broadcasts, festival offers, and 30-day social campaigns on autopilot.',
    badge: 'Feature',
    highlights: [
      'Meta-approved WhatsApp template campaigns',
      'Customer segmentation & 60-day comeback blasts',
      '30-day and 1-year social autopilot modes',
      'Live delivery and engagement analytics',
    ],
    ctaLabel: 'Explore Pricing',
    ctaHref: '/pricing',
  },
  {
    slug: 'ad-creatives',
    title: 'Ad Creatives — High-Converting Local Visuals',
    subtitle:
      'Generate crisp promotional posters and offer creatives tailored to your local industry and seasonal events.',
    badge: 'Feature',
    highlights: [
      'Festival & seasonal offer templates',
      'Custom headline, badge, and CTA overlays',
      'Instant export and direct publishing',
      'Consistent brand colors and typography',
    ],
    ctaLabel: 'Get Started Free',
    ctaHref: '/app?product=bgos&auth=register',
  },
];

export function findComparisonBySlug(slug: string): BgosSeoPageEntry | undefined {
  return BGOS_COMPARISON_PAGES.find((p) => p.slug === slug);
}

export function findGuideBySlug(slug: string): BgosSeoPageEntry | undefined {
  return BGOS_GUIDE_PAGES.find((p) => p.slug === slug);
}

export function findFeatureBySlug(slug: string): BgosSeoPageEntry | undefined {
  return BGOS_FEATURE_PAGES.find((p) => p.slug === slug);
}
