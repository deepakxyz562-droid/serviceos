export interface BgosTemplateSnippet {
  label: string;
  useCase: string;
  copyText: string;
}

export interface BgosTemplatePack {
  slug: string;
  title: string;
  category: 'Google Business Posts' | 'Review Replies' | 'QR & Print' | 'Industry Social & WhatsApp';
  description: string;
  relatedToolHref: string;
  relatedToolLabel: string;
  relatedIndustryHref?: string;
  relatedIndustryLabel?: string;
  snippets: BgosTemplateSnippet[];
}

export const BGOS_TEMPLATE_PACKS: BgosTemplatePack[] = [
  {
    slug: 'google-post-templates',
    title: 'Google Business Profile Post Templates',
    category: 'Google Business Posts',
    description:
      'Copy-paste weekly What’s New, Offer, and Event Google Business post scripts that increase map clicks and calls.',
    relatedToolHref: '/tools/post-generator',
    relatedToolLabel: 'Open AI Google Post Generator',
    snippets: [
      {
        label: 'Weekend Special Offer Post',
        useCase: 'Drive Friday–Sunday footfall & calls',
        copyText:
          'Weekend Special at [Business Name] in [City]! Book your [Service/Combo] before Sunday evening to enjoy [Offer % or Bonus]. Walk-ins welcome or tap WhatsApp below to lock your slot in 30 seconds.',
      },
      {
        label: 'Trust & Fresh Arrival Showcase',
        useCase: 'Keep profile signals active mid-week',
        copyText:
          'New [Product/Treatment/Batch] now available at [Business Name]! Looking for reliable [Category] near [Neighborhood]? See transparent rates, verified customer photos, and book direct on bgos.site/[handle].',
      },
      {
        label: 'Seasonal Preventive Maintenance Check',
        useCase: 'Home trades, HVAC, auto & clinics',
        copyText:
          'Don’t wait for a sudden breakdown! Schedule a complete [Inspection/Checkup] with [Business Name] across [City] this week—upfront written quote before any work begins.',
      },
    ],
  },
  {
    slug: 'review-reply-templates',
    title: '5-Star & Negative Google Review Reply Templates',
    category: 'Review Replies',
    description:
      'Human-sounding English, Hinglish, and calm 1-star service recovery templates ready to customize or automate in 12 seconds.',
    relatedToolHref: '/tools/review-reply-generator',
    relatedToolLabel: 'Open AI Review Reply Generator',
    snippets: [
      {
        label: '5-Star Service-Specific Praise Reply',
        useCase: 'Build neighborhood keyword relevance naturally',
        copyText:
          'Thank you so much for your 5-star review of [Business Name] in [City]! We are delighted you enjoyed our [Specific Service/Dish] and warm hospitality. Looking forward to welcoming you back soon!',
      },
      {
        label: 'Hinglish Warm Owner Reply',
        useCase: 'Friendly Indian SMB customer rapport',
        copyText:
          'Dil se shukriya for the 5-star rating! Humari poori [Business Name] team ko bahut khushi hui ki aapko hamari [Service] pasand aayi. Phir milte hain jald hi!',
      },
      {
        label: 'Calm 1–2 Star Recovery Template',
        useCase: 'De-escalate publicly & resolve privately',
        copyText:
          'Thank you for sharing honest feedback about your visit to [Business Name]. This falls short of our usual standards. Please share your visit details at [Support Contact/WhatsApp] so our manager can resolve this personally right away.',
      },
    ],
  },
  {
    slug: 'review-qr-standees',
    title: 'Counter Google Review QR Standee Templates',
    category: 'QR & Print',
    description:
      'Checkout counter headlines, billing-desk scripts, and review prompts engineered for acrylic tabletop QR posters.',
    relatedToolHref: '/tools/qr-standee-maker',
    relatedToolLabel: 'Customize Printable QR Standee',
    snippets: [
      {
        label: 'Checkout Counter Tabletop Card Headline',
        useCase: 'Place right next to UPI payment scanner',
        copyText:
          'Loved Your Experience Today? Open your phone camera, scan this QR, and share a 10-second Google review—it helps small local teams grow!',
      },
      {
        label: 'Invoice / Receipt Footer Nudge',
        useCase: 'Digital bills & WhatsApp PDFs',
        copyText:
          'Thank you for choosing [Business Name]! Rate your visit in 1 tap: https://search.google.com/local/writereview?placeid=[PLACE_ID]',
      },
      {
        label: 'Dining Table Tent Card',
        useCase: 'Cafes, bakeries & family dining',
        copyText:
          'Enjoying your meal? Scan to leave us a 5-star review or collect a Loyalty Stamp toward a free treat on your 5th visit!',
      },
    ],
  },
  {
    slug: 'restaurant-social-media-posts',
    title: 'Restaurant, Cafe & Bakery Post Templates',
    category: 'Industry Social & WhatsApp',
    description:
      'Zero-commission direct ordering prompts, weekend chef specials, and birthday cake WhatsApp broadcast templates.',
    relatedToolHref: '/tools/post-generator',
    relatedToolLabel: 'Generate Custom Restaurant Posts',
    relatedIndustryHref: '/industries/restaurants',
    relatedIndustryLabel: 'Restaurant SEO Playbook',
    snippets: [
      {
        label: 'Zero-Commission Direct Order Promo',
        useCase: 'Shift repeat delivery app buyers to bgos.site / WhatsApp',
        copyText:
          'Skip extra app fees tonight! Order fresh straight from [Restaurant Name] at bgos.site/[handle] or message "Hi" on WhatsApp for priority pickup and hot neighborhood delivery.',
      },
      {
        label: 'Birthday & Custom Cake Pre-Booking',
        useCase: 'Bakeries & patisseries',
        copyText:
          'Celebrating a birthday this week? Custom Belgian Truffle, Biscoff & Eggless Photo Cakes crafted fresh every morning—WhatsApp your weight & flavor to lock a pickup slot!',
      },
      {
        label: 'Lunch Combo / Thali Traffic Booster',
        useCase: 'Increase weekday 12–3 PM table turns',
        copyText:
          'Fresh Weekday Express Lunch Bowl ([Veg/Non-Veg]) served hot 12 PM – 3 PM at [Price]. Tap Directions on Google or pre-order on WhatsApp before you arrive!',
      },
    ],
  },
  {
    slug: 'salon-instagram-posts',
    title: 'Salon, Spa & Beauty Parlor Marketing Templates',
    category: 'Industry Social & WhatsApp',
    description:
      'Fill Tuesday–Thursday empty chairs, promote bridal trials, and run lapsed-visitor WhatsApp comeback offers.',
    relatedToolHref: '/tools/festival-marketing-calendar',
    relatedToolLabel: 'View Salon Festival Ideas',
    relatedIndustryHref: '/industries/salons',
    relatedIndustryLabel: 'Salon Growth Playbook',
    snippets: [
      {
        label: 'Mid-Week Chair Filler Offer',
        useCase: 'Boost Tuesday–Thursday afternoon bookings',
        copyText:
          'Mid-Week Glow Hours (Tue–Thu, 11 AM – 4 PM): Book Hair Spa + Blowout or Cleanup and enjoy a complimentary express scalp massage! Reply YES on WhatsApp to reserve your chair.',
      },
      {
        label: 'Bridal Trial & Festive Booking Reel Caption',
        useCase: 'Instagram + GBP photo updates',
        copyText:
          'Soft-glam HD Airbrush Bridal look crafted at [Salon Name] in [City]. Booking dates open for upcoming wedding seasons—tap bgos.site/[handle] for packages & trial slots!',
      },
      {
        label: '14-Day Lapsed Regular Comeback WhatsApp',
        useCase: 'Re-activate past stamp card visitors',
        copyText:
          'Hi [Name], we missed seeing you at [Salon Name]! Flash this message before Sunday for a VIP loyalty touch-up perk on your next haircut or facial.',
      },
    ],
  },
  {
    slug: 'clinic-patient-communication-templates',
    title: 'Dental & Medical Clinic Patient Communication Templates',
    category: 'Industry Social & WhatsApp',
    description:
      'HIPAA/privacy-aware review prompts, OPD confirmation messages, and preventive checkup reminders.',
    relatedToolHref: '/tools/google-rating-calculator',
    relatedToolLabel: 'Plan Clinic Rating Target',
    relatedIndustryHref: '/industries/dentists',
    relatedIndustryLabel: 'Dental SEO Playbook',
    snippets: [
      {
        label: 'Polite Post-Visit Feedback WhatsApp',
        useCase: 'Send 2 hours after checkup completion',
        copyText:
          'Hi [First Name], thank you for visiting [Clinic Name] today! If you had a smooth experience with our doctors and front desk, a 20-second Google review helps neighboring families find trusted care: [Review Link]',
      },
      {
        label: 'Appointment Slot Reminder',
        useCase: 'Cut morning OPD no-shows cleanly',
        copyText:
          'Reminder: Your consultation at [Clinic Name] is scheduled for [Time] today. Reply 1 to confirm or 2 to reschedule seamlessly.',
      },
      {
        label: '6-Month Hygiene Checkup Follow-Up',
        useCase: 'Dental scaling & preventive care retention',
        copyText:
          'Time for your 6-month gentle dental polish & checkup at [Clinic Name]! Message us here for morning or late-evening family slots.',
      },
    ],
  },
  {
    slug: 'home-services-whatsapp-templates',
    title: 'Plumber, Electrician & HVAC WhatsApp Quote Templates',
    category: 'Industry Social & WhatsApp',
    description:
      'Missed-call rescue auto-replies, photo quote requests, and post-repair Google review scripts for field pros.',
    relatedToolHref: '/tools/whatsapp-link-generator',
    relatedToolLabel: 'Create Pre-Filled WhatsApp Link',
    relatedIndustryHref: '/industries/plumbers',
    relatedIndustryLabel: 'Plumbers SEO Playbook',
    snippets: [
      {
        label: 'Missed-Call Instant Rescue SMS/WhatsApp',
        useCase: 'Stop callers dialing the next Map listing',
        copyText:
          'Sorry we missed your call while on a job! This is [Business Name]. Please reply with a quick photo or short note of the repair needed + your area, and our technician will confirm availability within 5 minutes.',
      },
      {
        label: 'Job Completion Sign-Off + Review Request',
        useCase: 'Trigger steady weekly 5-star reviews',
        copyText:
          'Glad we could get your [Repair/Install] running smoothly today! Here is your warranty note & quick 1-tap Google review link: [Review Link]',
      },
      {
        label: 'Pre-Season AMC Checkup Broadcast',
        useCase: 'Repeat HVAC, pest & water-purifier revenue',
        copyText:
          'Peak weather check: Book your annual [AC / Waterproofing / Pest] preventive tune-up before rush slots fill up—reply BOOK for priority neighborhood scheduling.',
      },
    ],
  },
  {
    slug: 'festival-offer-templates',
    title: 'Festival Campaign & Seasonal Offer Templates',
    category: 'Industry Social & WhatsApp',
    description:
      'Ready-to-run WhatsApp & Google Business offer copy for Diwali, Holi, Eid, Christmas, and New Year.',
    relatedToolHref: '/tools/festival-marketing-calendar',
    relatedToolLabel: 'Browse 365-Day Festival Calendar',
    snippets: [
      {
        label: 'Early-Bird Festive Hamper / Combo Offer',
        useCase: 'Capture pre-festival orders 10 days early',
        copyText:
          'Early-Bird [Festival] Celebration at [Business Name]! Pre-book festive combos before [Date] to unlock bonus savings & guaranteed priority slot.',
      },
      {
        label: 'Festive Extended Store Hours Announcement',
        useCase: 'Reduce customer confusion & capture late shoppers',
        copyText:
          'Open late all [Festival] week until [Closing Time] at [Business Name], [City]! Check directions on Google Maps or reserve directly at bgos.site/[handle].',
      },
      {
        label: 'Post-Festival Appreciation & VIP Stamp',
        useCase: 'Keep holiday buyers returning in slower months',
        copyText:
          'Thank you for celebrating [Festival] with [Business Name]! Scan your Loyalty Card on your next visit for an exclusive post-season thank-you reward.',
      },
    ],
  },
];

export function findTemplatePackBySlug(slug: string): BgosTemplatePack | undefined {
  return BGOS_TEMPLATE_PACKS.find((t) => t.slug === slug);
}
