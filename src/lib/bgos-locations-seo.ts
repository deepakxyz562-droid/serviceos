import { evaluateSeoPageQuality, type SeoQualityEvaluation } from './bgos-seo-engine';

export type TargetCountrySlug = 'india' | 'australia' | 'usa';

export interface BgosLocationSeoPage {
  countrySlug: TargetCountrySlug;
  countryName: string;
  citySlug?: string;
  cityName?: string;
  primaryKeyword: string;
  targetTitle: string;
  metaDescription: string;
  editorialApproved: boolean;
  localInsights: [string, string, string];
  workflows: [string, string, string];
  suburbsOrDistricts: string[];
  topIndustries: Array<{ slug: string; label: string }>;
  paymentAndMessagingTip: string;
  faqs: Array<{ q: string; a: string }>;
}

interface CitySeed {
  countrySlug: TargetCountrySlug;
  countryName: string;
  citySlug: string;
  cityName: string;
  suburbsOrDistricts: string[];
  localMarketNote: string;
  competitionNote: string;
  topIndustries: Array<{ slug: string; label: string }>;
  paymentAndMessagingTip: string;
}

const COUNTRY_PAGES: BgosLocationSeoPage[] = [
  {
    countrySlug: 'india',
    countryName: 'India',
    primaryKeyword: 'local seo and whatsapp automation software india',
    targetTitle: 'Local SEO, Google Maps & WhatsApp Growth Software in India — BGOS',
    metaDescription:
      'Built for Indian clinics, salons, restaurants, coaching institutes, and plywood/retail shops: rank Top-3 on Google Maps, collect UPI payments with 0% fee, and automate Hinglish reviews.',
    editorialApproved: true,
    localInsights: [
      'Over 80% of local buyer inquiries in Indian metros & Tier-2 cities happen via direct Call or WhatsApp taps inside Google Maps.',
      'Bilingual English + Hinglish review replies signal warmth and trustworthiness to neighborhood shoppers comparing 4.5★+ listings.',
      'Counter UPI + Smart Loyalty QRs convert walk-in QR payers into trackable repeat customers at zero aggregator fee.',
    ],
    workflows: [
      'Launch bgos.site/yourname with instant 0% commission UPI Intent payment buttons and WhatsApp catalog/order desk.',
      'Automate 12-second English & Hinglish review responses while routing 1–3★ alerts privately to owners.',
      'Sync structured Veg/Non-Veg food menus or multi-category retail services directly to Google Business Profile.',
    ],
    suburbsOrDistricts: ['Delhi NCR', 'Mumbai', 'Bengaluru', 'Hyderabad', 'Pune', 'Patna', 'Jaipur', 'Ahmedabad', 'Chennai', 'Kolkata', 'Surat'],
    topIndustries: [
      { slug: 'dentists', label: 'Dental Clinics' },
      { slug: 'restaurants', label: 'Restaurants & Cafes' },
      { slug: 'coaching-centers', label: 'Coaching Centers' },
      { slug: 'plywood-hardware', label: 'Plywood & Hardware' },
      { slug: 'salons', label: 'Salons & Parlors' },
    ],
    paymentAndMessagingTip: 'Supports direct 0% fee UPI (GPay/PhonePe/Paytm) + WhatsApp Business Cloud API & Coexistence.',
    faqs: [
      {
        q: 'Does BGOS support Tier-2 and Tier-3 Indian cities like Patna, Jaipur, and Surat?',
        a: 'Yes! Tier-2 cities often have much lower Map Pack competition, allowing well-optimized clinics, coaching centers, and shops to reach Top-3 rapidly.',
      },
      {
        q: 'Can Indian businesses create a bgos.site page without Google Business verification?',
        a: 'Yes, use Link-in-Bio onboarding to publish a custom bgos.site handle with UPI links immediately.',
      },
      {
        q: 'Does BGOS write Hinglish Google review replies?',
        a: 'Yes—both our Free AI Review Reply tool and 12-second autopilot support warm Hinglish replies.',
      },
    ],
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    primaryKeyword: 'local seo and google maps ranking software australia',
    targetTitle: 'Local SEO & Google Business Automation for Australia — BGOS',
    metaDescription:
      'Help Australian tradies, dental clinics, cafes, gyms, and hospitality brands dominate suburb-by-suburb Google Maps rankings and automate 5-star review velocity.',
    editorialApproved: true,
    localInsights: [
      'Australian consumers heavily inspect review recency and owner responsiveness before calling tradies (plumbers, sparkies, HVAC, roofers).',
      'Suburb-level Geo-Grid tracking matters across sprawling metro corridors in Sydney, Melbourne, Brisbane, and Perth.',
      'Missed calls from worksites cost high-value residential quotes when no instant SMS/WhatsApp follow-up triggers.',
    ],
    workflows: [
      'Keep service-area listings active with weekly suburb-relevant project posts and before/after job photos.',
      'Reply to 4–5 star reviews in seconds while holding low-star customer issues for manager review.',
      'Share one clean bgos.site booking & quote page across Google Maps, Instagram, and email signatures.',
    ],
    suburbsOrDistricts: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Gold Coast', 'Canberra', 'Hobart'],
    topIndustries: [
      { slug: 'plumbers', label: 'Plumbers' },
      { slug: 'electricians', label: 'Electricians' },
      { slug: 'dentists', label: 'Dental Clinics' },
      { slug: 'hvac', label: 'HVAC & Cooling' },
      { slug: 'roofers', label: 'Roofing Contractors' },
    ],
    paymentAndMessagingTip: 'Supports international card plans, global SMS/WhatsApp workflows, and AUD-ready booking portals.',
    faqs: [
      {
        q: 'Does BGOS work for Australian service-area tradies without a walk-in storefront?',
        a: 'Yes—service-area plumbers, electricians, cleaners, and roofers get full GBP optimization, review links, and quote intake pages.',
      },
      {
        q: 'Can Australian agencies manage multiple client suburbs from one account?',
        a: 'Yes, BGOS supports multi-location agency switching and white-glove onboarding via /agencies.',
      },
      {
        q: 'Can AU cafes and restaurants sync structured menus to Google Maps?',
        a: 'Yes, AI Menu Scan works cleanly for any printed or digital hospitality menu.',
      },
    ],
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    primaryKeyword: 'google business profile automation software usa',
    targetTitle: 'Local SEO & AI Review Autopilot for US Businesses — BGOS',
    metaDescription:
      'Built for US home services, dental/medical clinics, restaurants, and local agencies: rank in the Map Pack, reply to reviews in 12s, and connect AI assistants via MCP.',
    editorialApproved: true,
    localInsights: [
      'In competitive US metro ZIP codes, consistent primary + secondary GBP categories and fresh weekly photos separate the Top-3 pack from page 2.',
      'Consumers expect rapid, authentic owner replies without generic corporate templates.',
      'US marketing agencies increasingly rely on MCP integrations to manage multi-location client calendars straight inside Claude, ChatGPT, and Cursor.',
    ],
    workflows: [
      'Use BGOS Category Finder + Website SEO Checker to align on-page JSON-LD schema with exact GBP categories.',
      'Automate 12-second review replies with HIPAA/brand-safe escalation on 1–3 star ratings.',
      'Manage multi-location schedules via BGOS web, mobile apps, or Social Media MCP.',
    ],
    suburbsOrDistricts: ['New York', 'Los Angeles', 'Chicago', 'Austin', 'Miami', 'Houston', 'Dallas', 'Seattle'],
    topIndustries: [
      { slug: 'hvac', label: 'HVAC Contractors' },
      { slug: 'plumbers', label: 'Plumbers' },
      { slug: 'dentists', label: 'Dental Practices' },
      { slug: 'law-firms', label: 'Law Firms' },
      { slug: 'restaurants', label: 'Restaurants' },
    ],
    paymentAndMessagingTip: 'Predictable USD monthly pricing with zero annual enterprise lock-in.',
    faqs: [
      {
        q: 'How does BGOS compare to BrightLocal, Whitespark, or Birdeye for US businesses?',
        a: 'BGOS combines diagnostics, autonomous review/GBP execution, Link-in-Bio, and MCP integration in one affordable plan.',
      },
      {
        q: 'Are healthcare review replies brand-safe for US practices?',
        a: 'Yes—BGOS avoids disclosing visit/treatment specifics in automated replies and holds critical reviews for practice manager review.',
      },
      {
        q: 'Does BGOS provide embeddable badges for WordPress & Webflow client sites?',
        a: 'Yes, generate lightweight HTML rating badges free on /tools/review-badge-widget.',
      },
    ],
  },
];

const CITY_SEEDS: CitySeed[] = [
  // India (11)
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'delhi',
    cityName: 'Delhi',
    suburbsOrDistricts: ['Connaught Place', 'South Delhi (GK & Saket)', 'Dwarka', 'Rohini', 'Lajpat Nagar', 'Karol Bagh'],
    localMarketNote: 'Dense neighborhood competition across South, West, and Central Delhi means visibility can swing sharply between blocks.',
    competitionNote: 'Leading Delhi clinics, bakeries, and coaching hubs pair active weekly GBP posts with rapid bilingual review replies.',
    topIndustries: [
      { slug: 'dentists', label: 'Dental Clinics in Delhi' },
      { slug: 'coaching-centers', label: 'Coaching Centers in Delhi' },
      { slug: 'salons', label: 'Salons in Delhi' },
    ],
    paymentAndMessagingTip: 'High WhatsApp click-to-chat and UPI adoption across every Delhi NCR district.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'mumbai',
    cityName: 'Mumbai',
    suburbsOrDistricts: ['Bandra & Khar', 'Andheri West', 'Powai', 'Lower Parel', 'Thane', 'Borivali'],
    localMarketNote: 'Hyper-local commuting habits in Mumbai push searchers to filter strictly for shops "open now" within 2–3 km.',
    competitionNote: 'High-rent Mumbai restaurants, gyms, and clinics preserve margins by shifting repeat buyers to direct bgos.site menus.',
    topIndustries: [
      { slug: 'restaurants', label: 'Restaurants in Mumbai' },
      { slug: 'real-estate-agents', label: 'Real Estate Agents in Mumbai' },
      { slug: 'salons', label: 'Salons in Mumbai' },
    ],
    paymentAndMessagingTip: 'Zero-commission WhatsApp Order Desk + Counter Loyalty Stamp QRs boost direct neighborhood orders.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'bengaluru',
    cityName: 'Bengaluru',
    suburbsOrDistricts: ['Indiranagar', 'Koramangala', 'Whitefield', 'HSR Layout', 'Jayanagar', 'Yelahanka'],
    localMarketNote: 'Tech-savvy Bengaluru searchers verify Google reviews, structured menus, and website schema before stepping out.',
    competitionNote: 'Cafes, dental studios, fitness spaces, and home-service startups win Koramangala and Whitefield grids with fast review velocity.',
    topIndustries: [
      { slug: 'bakeries', label: 'Bakeries & Cafes in Bengaluru' },
      { slug: 'gyms', label: 'Gyms in Bengaluru' },
      { slug: 'doctors-clinics', label: 'Clinics in Bengaluru' },
    ],
    paymentAndMessagingTip: 'Supports direct UPI links, booking calendars, and MCP automation workflows.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'hyderabad',
    cityName: 'Hyderabad',
    suburbsOrDistricts: ['Jubilee Hills', 'Banjara Hills', 'Gachibowli', 'HITEC City', 'Madhapur', 'Secunderabad'],
    localMarketNote: 'Fast residential & IT corridor growth around Gachibowli and Kondapur creates continuous demand for clinics, eateries, and home trades.',
    competitionNote: 'Structured Google Food Menus and accurate holiday hours prevent missed Map calls across expanding corridors.',
    topIndustries: [
      { slug: 'restaurants', label: 'Restaurants in Hyderabad' },
      { slug: 'dentists', label: 'Dentists in Hyderabad' },
      { slug: 'cleaning-services', label: 'Cleaning Services in Hyderabad' },
    ],
    paymentAndMessagingTip: 'WhatsApp quote & reservation automation captures after-hours IT corridor demand.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'pune',
    cityName: 'Pune',
    suburbsOrDistricts: ['Koregaon Park', 'Baner & Balewadi', 'Viman Nagar', 'Kothrud', 'Hinjewadi', 'Wakad'],
    localMarketNote: 'Pune’s student, startup, and family suburbs drive strong daily search volume for coaching, healthcare, cafes, and salons.',
    competitionNote: 'Neighborhoods like Baner and Viman Nagar reward steady weekly posts and responsive 12-second review replies.',
    topIndustries: [
      { slug: 'dentists', label: 'Dentists in Pune' },
      { slug: 'coaching-centers', label: 'Coaching in Pune' },
      { slug: 'auto-repair', label: 'Auto Garages in Pune' },
    ],
    paymentAndMessagingTip: 'Counter Stamp QR cards help Pune cafes and salons turn student & IT regulars into loyalists.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'patna',
    cityName: 'Patna',
    suburbsOrDistricts: ['Boring Road', 'Kankarbagh', 'Bailey Road', 'Rajendra Nagar', 'Saguna More', 'Patliputra Colony'],
    localMarketNote: 'Fast-digitizing commercial hubs in Patna (Boring Road, Bailey Road, Kankarbagh) reward complete GBP profiles rapidly.',
    competitionNote: 'Many nearby listings miss phone numbers, descriptions, or review replies—fixing those puts Patna businesses into the Top-3 quickly.',
    topIndustries: [
      { slug: 'coaching-centers', label: 'Coaching Centers in Patna' },
      { slug: 'plywood-hardware', label: 'Plywood & Paint Shops in Patna' },
      { slug: 'doctors-clinics', label: 'Clinics in Patna' },
    ],
    paymentAndMessagingTip: 'Hinglish AI review replies and direct WhatsApp catalogs convert Patna local searchers smoothly.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'jaipur',
    cityName: 'Jaipur',
    suburbsOrDistricts: ['Vaishali Nagar', 'Malviya Nagar', 'C-Scheme', 'Mansarovar', 'Raja Park', 'MI Road'],
    localMarketNote: 'Tourism hospitality alongside booming Vaishali Nagar residential zones creates dual demand for local and visitor map searches.',
    competitionNote: 'Boutique hotels, jewelry showrooms, and heritage dining win higher direct inquiries with verified bio links.',
    topIndustries: [
      { slug: 'hotels-resorts', label: 'Boutique Hotels in Jaipur' },
      { slug: 'jewelry-stores', label: 'Jewelry Stores in Jaipur' },
      { slug: 'wedding-planners', label: 'Wedding Planners in Jaipur' },
    ],
    paymentAndMessagingTip: 'Showroom appointment booking + direct 0% fee UPI reduces OTA and broker commissions.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'ahmedabad',
    cityName: 'Ahmedabad',
    suburbsOrDistricts: ['SG Highway', 'Satellite', 'Prahlad Nagar', 'Navrangpura', 'Bopal', 'CG Road'],
    localMarketNote: 'Entrepreneurial retail, textile, dental, and food brands across SG Highway & Bopal compete strongly on trust and pricing speed.',
    competitionNote: 'Adding itemized services, Veg/Jain tags on food menus, and fast review answers converts Ahmedabad families quickly.',
    topIndustries: [
      { slug: 'restaurants', label: 'Restaurants in Ahmedabad' },
      { slug: 'jewelry-stores', label: 'Jewelry Stores in Ahmedabad' },
      { slug: 'plywood-hardware', label: 'Hardware & Timber in Ahmedabad' },
    ],
    paymentAndMessagingTip: 'WhatsApp broadcast win-back campaigns drive high festive return traffic.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'chennai',
    cityName: 'Chennai',
    suburbsOrDistricts: ['T. Nagar', 'Anna Nagar', 'Velachery', 'Adyar', 'OMR', 'Nungambakkam'],
    localMarketNote: 'Strong neighborhood loyalty across Anna Nagar, Adyar, and OMR rewards accurate business hours, clean websites, and review depth.',
    competitionNote: 'Healthcare, optical, tuition, and electronics stores capture consistent organic footfall via Maps.',
    topIndustries: [
      { slug: 'doctors-clinics', label: 'Clinics in Chennai' },
      { slug: 'optical-stores', label: 'Optical Stores in Chennai' },
      { slug: 'coaching-centers', label: 'Coaching in Chennai' },
    ],
    paymentAndMessagingTip: 'Direct WhatsApp appointment slots minimize receptionist phone bottlenecks.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'kolkata',
    cityName: 'Kolkata',
    suburbsOrDistricts: ['Salt Lake', 'Park Street', 'New Town', 'Ballygunge', 'Behala', 'Howrah'],
    localMarketNote: 'Festive seasonality (Durga Puja & winter weddings) plus growing New Town/Salt Lake hubs shape Kolkata local search.',
    competitionNote: 'Sweet shops, bakeries, boutiques, and clinics win spikes with pre-scheduled festive GBP promos.',
    topIndustries: [
      { slug: 'bakeries', label: 'Bakeries & Sweet Shops in Kolkata' },
      { slug: 'tailors-boutiques', label: 'Boutiques in Kolkata' },
      { slug: 'doctors-clinics', label: 'Clinics in Kolkata' },
    ],
    paymentAndMessagingTip: 'Counter Stamp QRs and festive WhatsApp hampers boost peak-season repeat orders.',
  },
  {
    countrySlug: 'india',
    countryName: 'India',
    citySlug: 'surat',
    cityName: 'Surat',
    suburbsOrDistricts: ['Vesu', 'Adajan', 'Piplod', 'City Light', 'Katargam', 'Varachha'],
    localMarketNote: 'High smartphone commerce adoption across Vesu & Adajan makes Surat ideal for WhatsApp catalogs and direct bio shops.',
    competitionNote: 'Textile boutiques, cafes, diamond/jewelry ateliers, and diagnostic labs stand out with structured profiles.',
    topIndustries: [
      { slug: 'tailors-boutiques', label: 'Apparel & Boutiques in Surat' },
      { slug: 'restaurants', label: 'Restaurants in Surat' },
      { slug: 'jewelry-stores', label: 'Jewelry in Surat' },
    ],
    paymentAndMessagingTip: 'WhatsApp inquiry triage + UPI payment links convert social & map clicks rapidly.',
  },

  // Australia (8)
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'sydney',
    cityName: 'Sydney',
    suburbsOrDistricts: ['CBD', 'Parramatta', 'Bondi & Eastern Suburbs', 'Chatswood', 'Surry Hills', 'Penrith'],
    localMarketNote: 'Tight suburb boundaries across Greater Sydney mean a listing ranking #1 in Surry Hills can drop off completely across Parramatta.',
    competitionNote: 'Sydney homeowners scrutinize recent review consistency and licensed trade details before booking.',
    topIndustries: [
      { slug: 'plumbers', label: 'Plumbers in Sydney' },
      { slug: 'electricians', label: 'Electricians in Sydney' },
      { slug: 'dentists', label: 'Dentists in Sydney' },
    ],
    paymentAndMessagingTip: 'Use Geo-Grid checks + instant callback SMS/WhatsApp capture to convert urgent suburb searches.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'melbourne',
    cityName: 'Melbourne',
    suburbsOrDistricts: ['CBD', 'Fitzroy', 'South Yarra', 'St Kilda', 'Box Hill', 'Geelong'],
    localMarketNote: 'Melbourne’s thriving cafe, hospitality, wellness, and residential trade scenes depend heavily on visual GBP photos and fresh reviews.',
    competitionNote: 'Standing out in Fitzroy or South Yarra requires active weekly updates alongside complete service menus.',
    topIndustries: [
      { slug: 'restaurants', label: 'Cafes & Restaurants in Melbourne' },
      { slug: 'salons', label: 'Salons in Melbourne' },
      { slug: 'hvac', label: 'HVAC Contractors in Melbourne' },
    ],
    paymentAndMessagingTip: 'Structured menu sync + bgos.site bio links help diners discover seasonal specials without commission leaks.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'brisbane',
    cityName: 'Brisbane',
    suburbsOrDistricts: ['Newstead', 'South Bank', 'Fortitude Valley', 'Chermside', 'Paddington', 'Sunnybank'],
    localMarketNote: 'Warm sub-tropical weather drives strong year-round search demand for air conditioning, roofing, pest control, and outdoor landscaping.',
    competitionNote: 'Trade businesses that respond promptly to 5-star and critical reviews win steady residential contracts.',
    topIndustries: [
      { slug: 'hvac', label: 'AC & HVAC in Brisbane' },
      { slug: 'roofers', label: 'Roofers in Brisbane' },
      { slug: 'pest-control', label: 'Pest Control in Brisbane' },
    ],
    paymentAndMessagingTip: 'Seasonal storm & cooling promo posts keep Map visibility steady across north & south suburbs.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'perth',
    cityName: 'Perth',
    suburbsOrDistricts: ['Fremantle', 'Subiaco', 'Joondalup', 'Mandurah', 'Victoria Park', 'Canning Vale'],
    localMarketNote: 'Long coastal suburb corridors around Perth make accurate service-area categories and fresh job photos crucial.',
    competitionNote: 'Dental clinics, solar installers, and auto workshops convert high-intent mobile traffic directly via Maps.',
    topIndustries: [
      { slug: 'solar-installers', label: 'Solar Installers in Perth' },
      { slug: 'auto-repair', label: 'Auto Repair in Perth' },
      { slug: 'dentists', label: 'Dentists in Perth' },
    ],
    paymentAndMessagingTip: 'Add pre-filled bgos.site quote intake to capture enquiries across wider metro distances.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'adelaide',
    cityName: 'Adelaide',
    suburbsOrDistricts: ['North Adelaide', 'Glenelg', 'Norwood', 'Marion', 'Port Adelaide', 'Mount Barker'],
    localMarketNote: 'Strong word-of-mouth culture in Adelaide makes authentic Google reviews one of the highest-ROI marketing assets.',
    competitionNote: 'Clinics, vets, and wineries/eateries that reply warmly within minutes convert undecided newcomers rapidly.',
    topIndustries: [
      { slug: 'veterinarians', label: 'Vet Clinics in Adelaide' },
      { slug: 'restaurants', label: 'Restaurants in Adelaide' },
      { slug: 'plumbers', label: 'Plumbers in Adelaide' },
    ],
    paymentAndMessagingTip: 'Counter QR standees turn loyal Adelaide regulars into steady weekly reviews.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'gold-coast',
    cityName: 'Gold Coast',
    suburbsOrDistricts: ['Surfers Paradise', 'Broadbeach', 'Burleigh Heads', 'Southport', 'Robina', 'Coolangatta'],
    localMarketNote: 'Both holiday visitors and growing local estates rely heavily on "near me" Map Pack rankings across Gold Coast precincts.',
    competitionNote: 'Hospitality venues, beauty studios, and cleaners win bookings when opening hours and bio links stay current.',
    topIndustries: [
      { slug: 'hotels-resorts', label: 'Hotels & Stays in Gold Coast' },
      { slug: 'salons', label: 'Salons in Gold Coast' },
      { slug: 'cleaning-services', label: 'Cleaners in Gold Coast' },
    ],
    paymentAndMessagingTip: 'Direct booking bio links help tourist-heavy operators avoid OTA fees.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'canberra',
    cityName: 'Canberra',
    suburbsOrDistricts: ['Braddon', 'Belconnen', 'Woden', 'Kingston', 'Gungahlin', 'Tuggeranong'],
    localMarketNote: 'Distinct town centers across the ACT mean optimizing listings for exact town-center search behavior.',
    competitionNote: 'Legal advisors, accountants, gyms, and clinics build clear authority via structured GBP FAQs and Schema.',
    topIndustries: [
      { slug: 'accountants', label: 'Accountants in Canberra' },
      { slug: 'gyms', label: 'Gyms in Canberra' },
      { slug: 'law-firms', label: 'Law Firms in Canberra' },
    ],
    paymentAndMessagingTip: 'Use free Website SEO Checker + LocalBusiness JSON-LD for strong search visibility.',
  },
  {
    countrySlug: 'australia',
    countryName: 'Australia',
    citySlug: 'hobart',
    cityName: 'Hobart',
    suburbsOrDistricts: ['Battery Point', 'Sandy Bay', 'Glenorchy', 'Kingston', 'Bellerive', 'North Hobart'],
    localMarketNote: 'Growing hospitality, heritage lodging, and residential trades across Tasmania compete on authentic customer stories.',
    competitionNote: 'Detailed owner review replies help boutique businesses stand out to both locals and travelers.',
    topIndustries: [
      { slug: 'hotels-resorts', label: 'Boutique Stays in Hobart' },
      { slug: 'bakeries', label: 'Bakeries in Hobart' },
      { slug: 'electricians', label: 'Electricians in Hobart' },
    ],
    paymentAndMessagingTip: 'Zero-login QR review posters catch satisfied travelers before checkout.',
  },

  // USA (8)
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'new-york',
    cityName: 'New York',
    suburbsOrDistricts: ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island', 'Williamsburg'],
    localMarketNote: 'Block-by-block competition in NYC makes Multi-Point Geo-Grid rank monitoring and high review velocity essential.',
    competitionNote: 'Top Manhattan and Brooklyn dentists, restaurants, and law offices pair daily customer trust with structured schema.',
    topIndustries: [
      { slug: 'dentists', label: 'Dentists in New York' },
      { slug: 'restaurants', label: 'Restaurants in New York' },
      { slug: 'law-firms', label: 'Law Firms in New York' },
    ],
    paymentAndMessagingTip: 'High-volume NYC listings benefit from automated 12-second review replies + private 1–3★ alerts.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'los-angeles',
    cityName: 'Los Angeles',
    suburbsOrDistricts: ['Santa Monica', 'Hollywood', 'Beverly Hills', 'Pasadena', 'Silver Lake', 'Burbank'],
    localMarketNote: 'Spread-out LA neighborhoods behave like distinct cities on Google Maps—requiring clear service descriptions and photo updates.',
    competitionNote: 'Salons, auto detailing studios, clinics, and real estate teams win local clicks with standout visuals.',
    topIndustries: [
      { slug: 'salons', label: 'Salons in Los Angeles' },
      { slug: 'auto-repair', label: 'Auto Detailing in Los Angeles' },
      { slug: 'real-estate-agents', label: 'Real Estate in Los Angeles' },
    ],
    paymentAndMessagingTip: 'Pair Link-in-Bio booking cards with Instagram Reels traffic cleanly.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'chicago',
    cityName: 'Chicago',
    suburbsOrDistricts: ['Lincoln Park', 'Wicker Park', 'Loop', 'Naperville', 'Evanston', 'Oak Park'],
    localMarketNote: 'Extreme seasonal swings drive dramatic spikes in furnace repair, roof inspection, and summer AC tune-ups.',
    competitionNote: 'Pre-scheduled seasonal GBP posts and quick quote intake beat slower legacy directories.',
    topIndustries: [
      { slug: 'hvac', label: 'HVAC Contractors in Chicago' },
      { slug: 'roofers', label: 'Roofing in Chicago' },
      { slug: 'cleaning-services', label: 'Cleaning Services in Chicago' },
    ],
    paymentAndMessagingTip: 'Embed BGOS Review Widgets directly onto neighborhood service landing pages.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'austin',
    cityName: 'Austin',
    suburbsOrDistricts: ['Downtown Austin', 'South Congress', 'Domain / North', 'Round Rock', 'Cedar Park', 'Westlake'],
    localMarketNote: 'Rapid population growth across Austin and Round Rock fuels high demand for home trades, gyms, and specialty food.',
    competitionNote: 'New residents rely overwhelmingly on Google Maps + AI search shortlists when picking providers.',
    topIndustries: [
      { slug: 'plumbers', label: 'Plumbers in Austin' },
      { slug: 'gyms', label: 'Gyms in Austin' },
      { slug: 'solar-installers', label: 'Solar Pros in Austin' },
    ],
    paymentAndMessagingTip: 'Strong JSON-LD Schema + llms.txt helps Austin brands surface inside ChatGPT & AI Overviews.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'miami',
    cityName: 'Miami',
    suburbsOrDistricts: ['Brickell', 'Wynwood', 'Coral Gables', 'Miami Beach', 'Doral', 'Coconut Grove'],
    localMarketNote: 'Hospitality, aesthetic clinics, marine/property services, and bilingual searches shape South Florida map visibility.',
    competitionNote: 'Fast, warm owner replies and updated service menus convert local and seasonal visitors effortlessly.',
    topIndustries: [
      { slug: 'dentists', label: 'Cosmetic Dentists in Miami' },
      { slug: 'restaurants', label: 'Restaurants in Miami' },
      { slug: 'hotels-resorts', label: 'Boutique Stays in Miami' },
    ],
    paymentAndMessagingTip: 'Convert Instagram & Maps traffic directly on mobile via bgos.site booking hubs.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'houston',
    cityName: 'Houston',
    suburbsOrDistricts: ['Katy', 'The Woodlands', 'Sugar Land', 'Midtown', 'Galleria', 'Clear Lake'],
    localMarketNote: 'Vast metro geography across Katy, Sugar Land, and The Woodlands demands sharp GBP category + suburb precision.',
    competitionNote: 'AC repair, roofing, medical clinics, and moving companies rely on consistent 5-star review velocity.',
    topIndustries: [
      { slug: 'hvac', label: 'AC & HVAC in Houston' },
      { slug: 'movers-packers', label: 'Movers in Houston' },
      { slug: 'doctors-clinics', label: 'Medical Clinics in Houston' },
    ],
    paymentAndMessagingTip: 'Automate follow-up invites so field crews never forget post-job reviews.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'dallas',
    cityName: 'Dallas',
    suburbsOrDistricts: ['Uptown', 'Plano', 'Frisco', 'Irving', 'Fort Worth', 'Bishop Arts'],
    localMarketNote: 'High commercial & residential expansion in DFW rewards multi-location visibility tracking across Plano, Frisco, and Dallas proper.',
    competitionNote: 'Home contractors and dental/vet groups gain strong ROI combining local rank tracking with automated review management.',
    topIndustries: [
      { slug: 'roofers', label: 'Roofers in Dallas' },
      { slug: 'veterinarians', label: 'Vets in Dallas' },
      { slug: 'landscaping', label: 'Landscaping in Dallas' },
    ],
    paymentAndMessagingTip: 'Multi-location BGOS workspaces keep DFW branches synced cleanly.',
  },
  {
    countrySlug: 'usa',
    countryName: 'USA',
    citySlug: 'seattle',
    cityName: 'Seattle',
    suburbsOrDistricts: ['Capitol Hill', 'Ballard', 'Bellevue', 'Kirkland', 'Fremont', 'Tacoma'],
    localMarketNote: 'High-research Seattle & Eastside buyers check detailed reviews, technical website SEO speed, and transparent booking upfront.',
    competitionNote: 'Specialty cafes, clinics, contractors, and accountants build lasting authority with structured content and review care.',
    topIndustries: [
      { slug: 'accountants', label: 'CPAs in Seattle' },
      { slug: 'bakeries', label: 'Cafes & Bakeries in Seattle' },
      { slug: 'plumbers', label: 'Plumbers in Seattle' },
    ],
    paymentAndMessagingTip: 'Clean schema markup + MCP social scheduling saves busy owners hours weekly.',
  },
];

const BUILT_CITY_PAGES: BgosLocationSeoPage[] = CITY_SEEDS.map((city) => ({
  countrySlug: city.countrySlug,
  countryName: city.countryName,
  citySlug: city.citySlug,
  cityName: city.cityName,
  primaryKeyword: `local seo software in ${city.cityName.toLowerCase()} ${city.countryName.toLowerCase()}`,
  targetTitle: `Local SEO & Google Maps Growth in ${city.cityName}, ${city.countryName} — BGOS`,
  metaDescription: `Rank higher on Google Maps in ${city.cityName} (${city.countryName}), automate 12-second review replies, and capture direct bookings across ${city.suburbsOrDistricts.slice(0, 3).join(', ')}.`,
  editorialApproved: true,
  localInsights: [
    city.localMarketNote,
    city.competitionNote,
    `Customers across ${city.suburbsOrDistricts.slice(0, 4).join(', ')} compare recent reviews and clear booking links before calling.`,
  ],
  workflows: [
    `Run a live Google Business Profile Score Audit tailored for ${city.cityName} to fix missing phone, category, or description gaps.`,
    `Publish weekly ${city.cityName}-focused updates and automate 12-second review replies with low-star owner alerts.`,
    `Turn searchers into direct customers via bgos.site Bio Cards, Loyalty Check-In QRs, and WhatsApp intake.`,
  ],
  suburbsOrDistricts: city.suburbsOrDistricts,
  topIndustries: city.topIndustries,
  paymentAndMessagingTip: city.paymentAndMessagingTip,
  faqs: [
    {
      q: `How fast can a local business improve Google Maps visibility in ${city.cityName}?`,
      a: `Fixing missing GBP fields, optimizing primary/secondary categories, and publishing consistent weekly photos/reviews often improves local relevance across ${city.suburbsOrDistricts[0]} and nearby neighborhoods within weeks.`,
    },
    {
      q: `Can I check my live ${city.cityName} Map Pack rank before signing up?`,
      a: `Yes—use BGOS Free Local Rank Checker and GBP Audit tools right from your browser with zero login required.`,
    },
    {
      q: `Does BGOS support multiple neighborhoods across ${city.cityName}?`,
      a: `Yes, Geo-Grid visibility snapshots and category-adaptive AI posts work across single or multi-branch ${city.cityName} businesses.`,
    },
  ],
}));

export const BGOS_LOCATION_SEO_PAGES: BgosLocationSeoPage[] = [
  ...COUNTRY_PAGES,
  ...BUILT_CITY_PAGES,
];

export function findCountryLocationSeo(countrySlug: string): BgosLocationSeoPage | undefined {
  return BGOS_LOCATION_SEO_PAGES.find(
    (p) => p.countrySlug === countrySlug.toLowerCase() && !p.citySlug,
  );
}

export function findCityLocationSeo(
  countrySlug: string,
  citySlug: string,
): BgosLocationSeoPage | undefined {
  return BGOS_LOCATION_SEO_PAGES.find(
    (p) =>
      p.countrySlug === countrySlug.toLowerCase() &&
      p.citySlug === citySlug.toLowerCase(),
  );
}

export function getCitiesForCountry(countrySlug: string): BgosLocationSeoPage[] {
  return BGOS_LOCATION_SEO_PAGES.filter(
    (p) => p.countrySlug === countrySlug.toLowerCase() && Boolean(p.citySlug),
  );
}

export function evaluateLocationQuality(page: BgosLocationSeoPage): SeoQualityEvaluation {
  return evaluateSeoPageQuality({
    slug: page.citySlug ? `${page.countrySlug}-${page.citySlug}` : page.countrySlug,
    editorialApproved: page.editorialApproved,
    primaryKeyword: page.primaryKeyword,
    title: page.targetTitle,
    description: page.metaDescription,
    problems: page.localInsights,
    workflows: page.workflows,
    faqs: page.faqs,
    uniqueCopyBlocks: [
      page.countryName,
      page.cityName || '',
      page.paymentAndMessagingTip,
      ...page.suburbsOrDistricts,
      ...page.topIndustries.map((i) => i.label),
    ],
  });
}
