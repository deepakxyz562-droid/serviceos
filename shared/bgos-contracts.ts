export interface BgosPageVisibility {
  published: boolean;
  showAbout?: boolean;
  showServices: boolean;
  showProducts?: boolean;
  showPhotos: boolean;
  showReviews: boolean;
  showFaqs: boolean;
  showInquiryForm: boolean;
  showHours: boolean;
  showChatbot: boolean;
  showCustomLinks?: boolean;
  showSocialLinks?: boolean;
  showMediaEmbeds?: boolean;
  showPayments?: boolean;
  showVipSignup?: boolean;
}

export type BgosPageTheme = 'classic' | 'link_hub' | 'bio_card' | 'dark_luxe' | 'minimal_warm';
export type BgosPageWallpaper =
  | 'default'
  | 'lavender_aura'
  | 'emerald_glow'
  | 'sunset_blush'
  | 'midnight_glass';
export type BgosButtonStyle = 'rounded' | 'pill' | 'outline' | 'soft';
export type BgosCustomLinkIcon =
  | 'link'
  | 'whatsapp'
  | 'phone'
  | 'calendar'
  | 'shopping_bag'
  | 'gift'
  | 'file_text'
  | 'video'
  | 'map_pin'
  | 'sparkles'
  | 'credit_card'
  | 'star'
  | 'globe'
  | 'mail'
  | 'utensils'
  | 'app_store'
  | 'play_store'
  | 'app_gallery'
  | 'spotify'
  | 'threads'
  | 'pinterest'
  | 'instagram'
  | 'youtube';

export interface BgosCustomLink {
  id: string;
  title: string;
  subtitle?: string;
  url: string;
  icon?: BgosCustomLinkIcon;
  badge?: string;
  featured?: boolean;
  enabled: boolean;
  startAt?: string | null;
  endAt?: string | null;
  order: number;
}

export interface BgosMediaEmbed {
  id: string;
  type: 'youtube' | 'instagram' | 'vimeo';
  title: string;
  url: string;
  embedUrl: string;
  thumbnailUrl?: string | null;
  enabled: boolean;
  order: number;
}

export interface BgosPagePaymentConfig {
  enabled: boolean;
  label: string;
  upiId?: string;
  paymentUrl?: string;
  note?: string;
  suggestedAmount?: number | null;
}

export type BgosLoyaltyPresetKey =
  | 'cafe'
  | 'salon'
  | 'clinic'
  | 'retail'
  | 'fitness'
  | 'custom';

export interface BgosLoyaltyConfig {
  enabled: boolean;
  presetKey: BgosLoyaltyPresetKey;
  stampsRequired: number;
  rewardTitle: string;
  rewardCodePrefix: string;
  cooldownHours: number;
  reviewPromptMinVisits: number;
  showStampCard: boolean;
  showInstagramFollow: boolean;
  showGoogleReview: boolean;
  showWhatsappChat: boolean;
  sendWhatsappReceipt: boolean;
}

export interface BgosPageAnalyticsSummary {
  days: number;
  views: number;
  totalClicks: number;
  whatsappClicks: number;
  callClicks: number;
  bookingClicks: number;
  directionsClicks: number;
  upiClicks: number;
  inquirySubmissions: number;
  conversionRate: number;
  sources: Array<{ source: string; count: number }>;
  topLinks: Array<{ linkId: string; title: string; clicks: number }>;
  dailySeries: Array<{ date: string; views: number; clicks: number }>;
}

export type BgosFulfillmentMode = 'pickup' | 'delivery' | 'food_order' | 'in_store';

export type BgosBusinessMode =
  | 'order_desk'
  | 'booking_desk'
  | 'admission_desk'
  | 'quote_desk';

export interface BgosDeskModules {
  catalogOrdering: boolean;
  slotBooking: boolean;
  inventoryStock: boolean;
  deliveryZones: boolean;
  pauseAndPreOrder: boolean;
  staffEscalation: boolean;
}

export interface BgosProductVariant {
  id: string;
  label: string;
  price: number;
  stockQty?: number | null;
  inStock: boolean;
}

export interface BgosProduct {
  id: string;
  name: string;
  description: string;
  price: number | null;
  category: string;
  imageUrl?: string | null;
  inStock: boolean;
  stockQty?: number | null;
  lowStockAt?: number | null;
  unit?: string | null;
  variants?: BgosProductVariant[];
  fulfillmentModes?: BgosFulfillmentMode[];
  updatedAt?: string;
}

export interface BgosDeliveryZone {
  id: string;
  name: string;
  fee: number;
  minOrder?: number | null;
  active?: boolean;
}

export interface BgosOrderDeskSettings {
  mode: BgosBusinessMode;
  autoDetected?: boolean;
  isPaused: boolean;
  pauseReason?: string;
  allowNextDayPreOrder: boolean;
  openTime: string;
  closeTime: string;
  closedDays: string[];
  deliveryZones: BgosDeliveryZone[];
  freeDeliveryAbove?: number | null;
  escalationMinutes: number;
  staffRoutingUserIds: string[];
  modules: BgosDeskModules;
}

export interface BgosStoreOffer {
  enabled: boolean;
  title: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrderAmount?: number | null;
}

export interface BgosStoreSettings {
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  foodOrderingEnabled: boolean;
  inStoreShoppingEnabled: boolean;
  orderActionUrl?: string;
  deliveryRadius?: string;
  minOrderAmount?: number | null;
  upiId?: string;
  offer?: BgosStoreOffer;
}

export interface BgosSocialProfiles {
  facebook?: string;
  instagram?: string;
  linkedin?: string;
  twitter?: string;
  youtube?: string;
  threads?: string;
  spotify?: string;
  pinterest?: string;
}

export type BgosOrderStatus = 'pending' | 'confirmed' | 'ready' | 'completed' | 'cancelled';

export interface BgosOrderItem {
  productId?: string;
  variantId?: string;
  variantLabel?: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
}

export type BgosOrderPaymentStatus = 'unpaid' | 'detection_pending' | 'paid';

export interface BgosProductOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  fulfillment: BgosFulfillmentMode;
  address?: string | null;
  notes?: string | null;
  items: BgosOrderItem[];
  totalAmount: number;
  currency: string;
  status: BgosOrderStatus;
  leadStatus: string;
  paymentStatus?: BgosOrderPaymentStatus;
  paymentMethod?: string | null;
  paymentRef?: string | null;
  markedPaidAt?: string | null;
  deliveryZoneName?: string | null;
  deliveryFee?: number | null;
  scheduledFor?: 'today' | 'tomorrow';
  assignedStaffId?: string | null;
  assignedStaffName?: string | null;
  escalationStep?: number;
  staffAlertSentAt?: string | null;
  escalatedAt?: string | null;
  whatsappUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BgosLaunchOfferSummary {
  enabled: boolean;
  isActiveNow: boolean;
  introActiveNow: boolean;
  introUsdActiveNow?: boolean;
  introEligible: boolean;
  targetPlan: 'starter';
  badgeText: string;
  headline: string;
  subheadline: string;
  usdHeadline?: string;
  usdSubheadline?: string;
  regularPriceInr: number;
  regularPriceUsd: number;
  trialDays: number;
  introOfferEnabled: boolean;
  introOfferUsdEnabled?: boolean;
  introPriceInr: number;
  introPriceUsd: number;
  introMonths: number;
  introLabel: string;
  ongoingPriceInr: number;
  ongoingPriceUsd: number;
  effectiveStarterMonthlyInr: number;
  effectiveStarterMonthlyUsd: number;
  savingsPercentInr: number;
  savingsPercentUsd?: number;
  popupTitle: string;
  popupSubtitle: string;
  usdPopupTitle?: string;
  usdPopupSubtitle?: string;
  showBanner: boolean;
  showPopupOnHome: boolean;
  expiresAt: string | null;
}

export interface BgosWorkspace {
  name: string;
  mode: 'local' | 'agency';
  publicSlug?: string;
  websiteTemplate?: string;
  locale?: {
    country: string;
    countryName: string;
    callingCode: string;
    timeZone: string;
    locale: string;
  };
  links: { profile: string | null; booking: string | null; form: string | null; review: string | null; brochure?: string | null };
  automations: {
    profileAssistant: boolean;
    offlineReply: boolean;
    whatsappConnected?: boolean;
    bookingReminderHours?: 'none' | '1h' | '24h' | '2d';
    followUp?: { enabled: boolean; delayMinutes: number; languageMode: string };
    leadAutoWelcome?: { enabled: boolean; message?: string; sendBrochure?: boolean };
    gbp?: Record<string, boolean>;
  };
  bookingPageConfig?: {
    businessName?: string;
    phone?: string;
    whatsapp?: string;
    email?: string;
    website?: string;
    address?: string;
    tagline?: string;
    headline?: string;
    seoDescription?: string;
    coverImage?: string | null;
    logoUrl?: string | null;
    accentColor?: string;
    publicSlug?: string;
    onlineBookingEnabled?: boolean;
    theme?: BgosPageTheme;
    wallpaper?: BgosPageWallpaper;
    buttonStyle?: BgosButtonStyle;
    customLinks?: BgosCustomLink[];
    mediaEmbeds?: BgosMediaEmbed[];
    paymentConfig?: BgosPagePaymentConfig;
    loyaltyConfig?: Partial<BgosLoyaltyConfig>;
    pageVisibility?: Partial<BgosPageVisibility>;
  };
  gbpServices?: string[];
  hasSeededDummyServices?: boolean;
  products?: BgosProduct[];
  storeSettings?: BgosStoreSettings;
  orderDeskSettings?: BgosOrderDeskSettings;
  socialProfiles?: BgosSocialProfiles;
  intakeForm?: { id: string; name: string; slug: string } | null;
  plan: { code: string; status: string };
  launchOffer?: BgosLaunchOfferSummary;
  features?: { whatsappRepeatCampaigns: boolean };
  billing?: {
    region: 'india' | 'international';
    currency: 'INR' | 'USD';
    countryCode: string;
    startingPriceLabel: string;
  };
  usage?: { contacts: number; forms: number; usedLeadCredits: number; leadCreditLimit: number };
}
export interface BgosConversation {
  id: string; externalConversationId?: string; customerName: string; customerPhone?: string; channel: string; lastMessage: string;
  lastMessageTime: string; unreadCount: number; aiPaused: boolean; status: string;
}
export interface BgosMessage {
  id: string; content: string; sender: 'customer' | 'agent' | 'system'; timestamp: string;
  delivery?: { status: string; reason?: string; error?: string };
}
