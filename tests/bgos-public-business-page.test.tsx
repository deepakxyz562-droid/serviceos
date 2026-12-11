import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { BgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { BgosPublicBusinessPage } from '@/components/bgos/bgos-public-business-page';
import {
  computeProductBagSummary,
  getAccentContrastColor,
  getTodayHoursSummary,
  resolveHeroBannerImage,
} from '@/components/bgos/public-page/profile-helpers';

const baseProfile: BgosPublicBusinessProfile = {
  tenantId: 'ten_fieseros_1',
  slug: 'fieseros',
  canonicalUrl: 'https://bgos.site/fieseros',
  businessName: 'Fieseros Home Services',
  tagline: 'Fast residential & commercial repairs across Brisbane.',
  description: 'Trusted licensed technicians with transparent upfront pricing.',
  category: 'Home Services',
  additionalCategories: ['Electrical', 'Plumbing'],
  logoUrl: null,
  coverImage: null,
  accentColor: '#009F50',
  phone: '+61 400 111 222',
  whatsappPhone: '+61 400 111 222',
  whatsappDigits: '61400111222',
  email: 'hello@fieseros.com',
  website: 'https://fieseros.com',
  address: '1/7 Macbarry Pl, Rocklea',
  city: 'Brisbane',
  state: 'QLD',
  postalCode: '4106',
  country: 'AU',
  currency: 'AUD',
  timeZone: 'UTC',
  latitude: -27.54,
  longitude: 153.01,
  googlePlaceId: 'ChIJ123',
  mapsUrl: 'https://maps.google.com/?cid=123',
  reviewUrl: 'https://g.page/r/123/review',
  rating: 4.9,
  reviewCount: 42,
  openNow: true,
  hours: [
    { day: 'Sunday', shortDay: 'Sun', open: true, openTime: '09:00', closeTime: '17:00' },
    { day: 'Monday', shortDay: 'Mon', open: true, openTime: '08:00', closeTime: '20:00' },
    { day: 'Tuesday', shortDay: 'Tue', open: true, openTime: '08:00', closeTime: '20:00' },
    { day: 'Wednesday', shortDay: 'Wed', open: true, openTime: '08:00', closeTime: '20:00' },
    { day: 'Thursday', shortDay: 'Thu', open: true, openTime: '08:00', closeTime: '20:00' },
    { day: 'Friday', shortDay: 'Fri', open: true, openTime: '08:00', closeTime: '20:00' },
    { day: 'Saturday', shortDay: 'Sat', open: false, openTime: '09:00', closeTime: '17:00' },
  ],
  services: [
    {
      id: 'svc_1',
      name: 'Emergency Callout Inspection',
      description:
        'Complete diagnostic inspection with full safety testing, thermal scan, and itemized repair quote prepared onsite by our licensed senior technician team.',
      duration: 60,
      price: 120,
      category: 'Inspection',
      isInquiryOnly: false,
    },
  ],
  products: [
    {
      id: 'prod_1',
      name: 'Annual Maintenance Plan',
      description: 'Two scheduled preventative visits each year.',
      price: 249,
      category: 'Membership',
      imageUrl: 'https://example.com/plan.jpg',
      inStock: true,
    },
  ],
  activities: [
    {
      id: 'act_1',
      type: 'offer',
      title: '15% Off Spring Tune-Up',
      summary: 'Valid for bookings made this month.',
      imageUrl: null,
      startDate: null,
      endDate: null,
      couponCode: 'SPRING15',
      actionType: 'BOOK',
      actionUrl: null,
      searchUrl: null,
      publishedAt: '2026-11-01T00:00:00Z',
    },
  ],
  storeSettings: {
    pickupEnabled: true,
    deliveryEnabled: true,
    foodOrderingEnabled: false,
    inStoreShoppingEnabled: true,
  },
  gallery: [
    { url: 'https://example.com/photo-1.jpg', caption: 'Service van' },
    { url: 'https://example.com/photo-2.jpg', caption: 'Team at work' },
  ],
  reviews: [
    {
      id: 'rev_1',
      rating: 5,
      comment: 'Arrived within 30 minutes and solved the issue cleanly.',
      authorName: 'Sarah M.',
      source: 'google',
      createdAt: '2026-10-15T10:00:00Z',
      replyText: 'Thank you Sarah!',
    },
  ],
  faqs: [
    {
      question: 'Do you offer same-day service?',
      answer: 'Yes, same-day dispatch is available across metro Brisbane.',
    },
  ],
  serviceAreas: ['Rocklea', 'Brisbane South'],
  socialLinks: { facebook: 'https://facebook.com/fieseros' },
  bookingEnabled: true,
  pageVisibility: {
    published: true,
    showServices: true,
    showProducts: true,
    showPhotos: true,
    showReviews: true,
    showFaqs: true,
    showInquiryForm: true,
    showHours: true,
    showChatbot: true,
  },
  intakeFormSlug: 'fast-quote',
  hideFieserosBranding: true,
  marketplaceOptIn: false,
  isGoogleVerified: true,
  seoTitle: 'Fieseros Home Services',
  seoDescription: 'Trusted Brisbane home services.',
};

describe('BGOS Public Business Page (Mobile-First UI/UX)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ slots: [] }),
    }) as any;
  });

  afterEach(() => {
    cleanup();
  });

  it('computes today opening/closing summary and accent contrast cleanly', () => {
    // 2026-11-29 is Sunday in UTC -> Sunday is 09:00-17:00
    const sundayNoon = new Date('2026-11-29T12:00:00Z');
    const openSummary = getTodayHoursSummary(baseProfile.hours, true, 'UTC', sundayNoon);
    expect(openSummary).toEqual({
      isOpen: true,
      statusLabel: 'Open Now',
      detailLabel: 'Closes 5:00 PM',
      todayRangeLabel: '9:00 AM – 5:00 PM',
    });

    const sundayEvening = new Date('2026-11-29T19:00:00Z');
    const closedSummary = getTodayHoursSummary(baseProfile.hours, false, 'UTC', sundayEvening);
    expect(closedSummary).toEqual({
      isOpen: false,
      statusLabel: 'Closed',
      detailLabel: 'Opens tomorrow 8:00 AM',
      todayRangeLabel: '9:00 AM – 5:00 PM',
    });

    expect(getAccentContrastColor('#009F50')).toBe('#ffffff');
    expect(getAccentContrastColor('#FACC15')).toBe('#0f172a');
  });

  it('promotes first gallery photo as hero banner fallback and summarizes product bag', () => {
    expect(resolveHeroBannerImage(baseProfile)).toEqual({
      url: 'https://example.com/photo-1.jpg',
      isFromGallery: true,
    });
    expect(
      resolveHeroBannerImage({ ...baseProfile, coverImage: 'https://example.com/cover.jpg' }),
    ).toEqual({
      url: 'https://example.com/cover.jpg',
      isFromGallery: false,
    });

    const bag = computeProductBagSummary(baseProfile.products, { prod_1: 2 });
    expect(bag.count).toBe(2);
    expect(bag.subtotal).toBe(498);
  });

  it('renders sticky section nav, mobile dock, Quick Form link, bag bar, and swipeable photo lightbox', () => {
    render(<BgosPublicBusinessPage profile={baseProfile} />);

    // Sticky navigation pills
    const nav = screen.getByRole('navigation', { name: /page sections/i });
    expect(nav).toHaveTextContent('Overview');
    expect(nav).toHaveTextContent('About Us');
    expect(nav).toHaveTextContent('Services');
    expect(nav).toHaveTextContent('Photos');
    expect(nav).toHaveTextContent('Reviews');

    // Hero title sits cleanly outside any negative-margin overlap wrapper
    const heroHeading = screen.getByRole('heading', { level: 1, name: /fieseros home services/i });
    expect(heroHeading.closest('.-mt-10, .-mt-12, .sm\\:-mt-12, .sm\\:-mt-14')).toBeNull();

    // About Us appears before Photos and Customer Reviews in document order
    const aboutHeading = screen.getByRole('heading', { level: 2, name: /about fieseros home services/i });
    const photosHeading = screen.getByRole('heading', { level: 2, name: /photos/i });
    const reviewsHeading = screen.getByRole('heading', { level: 2, name: /customer reviews/i });
    expect(
      Boolean(aboutHeading.compareDocumentPosition(photosHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(aboutHeading.compareDocumentPosition(reviewsHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Cover photo count button stays layered above gradient overlay
    const coverPhotoBtn = screen.getByRole('button', { name: /2 photos/i });
    expect(coverPhotoBtn.className).toContain('z-10');

    // Quick Form link wired from intakeFormSlug
    const quickFormLink = screen.getByRole('link', { name: /quick form/i });
    expect(quickFormLink).toHaveAttribute('href', '/f/fast-quote');

    // Mobile floating chat launcher hides on small screens to avoid bottom dock collision
    const floatingChatBtn = screen.getByRole('button', {
      name: /chat with fieseros home services/i,
    });
    expect(floatingChatBtn.className).toContain('hidden sm:inline-flex');

    // Add product -> floating mobile Review Bag CTA appears
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }));
    expect(screen.getByText(/review bag \(1 item\)/i)).toBeInTheDocument();

    // Open Photo Lightbox -> navigate to second photo
    fireEvent.click(screen.getByRole('button', { name: /2 photos/i }));
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next photo/i }));
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
  });

  it('respects pageVisibility toggles cleanly', () => {
    render(
      <BgosPublicBusinessPage
        profile={{
          ...baseProfile,
          pageVisibility: {
            ...baseProfile.pageVisibility,
            showAbout: false,
            showServices: false,
            showProducts: false,
            showReviews: false,
            showChatbot: false,
          },
        }}
      />,
    );

    const nav = screen.getByRole('navigation', { name: /page sections/i });
    expect(nav).not.toHaveTextContent('About Us');
    expect(nav).not.toHaveTextContent('Services');
    expect(nav).not.toHaveTextContent('Products');
    expect(nav).not.toHaveTextContent('Reviews');
    expect(screen.queryByRole('heading', { level: 2, name: /about fieseros home services/i })).toBeNull();
  });

  it('renders a helpful About Us fallback when description is empty and cleans up duplicate/clinical boilerplate', async () => {
    const { filterSeededFaqs, sanitizeBusinessCopy } = await import('@/lib/bgos-business-sanitizers');
    expect(
      sanitizeBusinessCopy(
        'Caken Crust specializes in cake shop consultations, tailored treatments, and ongoing support in Patna.',
        { city: 'Patna', country: 'IN', category: 'Cake shop' },
      ),
    ).toBe(
      'Caken Crust specializes in cake shop custom offerings, personalized guidance, and attentive local support in Patna.',
    );

    expect(
      filterSeededFaqs([
        {
          question: 'What services services does Caken Crust offer in Patna?',
          answer: 'We provide custom cakes.',
        },
      ]),
    ).toEqual([
      {
        question: 'What services does Caken Crust offer in Patna?',
        answer: 'We provide custom cakes.',
      },
    ]);

    render(
      <BgosPublicBusinessPage
        profile={{
          ...baseProfile,
          businessName: 'Caken Crust',
          category: 'Cake shop',
          city: 'Patna',
          state: 'Bihar',
          description: '',
        }}
      />,
    );

    expect(screen.getAllByText('About Us').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('heading', { level: 2, name: /about caken crust/i })).toBeInTheDocument();
    expect(screen.getByText(/caken crust is a trusted cake shop serving patna/i)).toBeInTheDocument();
  });

  it('renders custom links, hero social icons, UPI payment sheet trigger, and Option B free fallback cleanly', () => {
    const richProfile: BgosPublicBusinessProfile = {
      ...baseProfile,
      theme: 'link_hub',
      buttonStyle: 'pill',
      customLinks: [
        {
          id: 'lnk_rate',
          title: 'View Our Rate Card',
          subtitle: 'Updated packages',
          url: 'https://example.com/rates',
          icon: 'file_text',
          badge: 'NEW',
          featured: true,
          enabled: true,
          order: 0,
        },
      ],
      paymentConfig: {
        enabled: true,
        label: 'Pay via UPI',
        upiId: 'fieseros@okhdfcbank',
      },
      socialLinks: {
        instagram: 'https://instagram.com/fieseros',
        youtube: 'https://youtube.com/@fieseros',
      },
    };

    const { rerender } = render(<BgosPublicBusinessPage profile={richProfile} />);

    expect(screen.getByRole('heading', { level: 2, name: /important links/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view our rate card/i })).toHaveAttribute(
      'href',
      'https://example.com/rates',
    );
    expect(screen.getAllByRole('link', { name: /instagram/i })[0]).toHaveAttribute(
      'href',
      'https://instagram.com/fieseros',
    );
    expect(screen.getByRole('button', { name: /pay via upi/i })).toBeInTheDocument();

    // Option B: expired trial downgrades public page to Free Basic Link Card
    rerender(
      <BgosPublicBusinessPage
        profile={{
          ...richProfile,
          trialExpired: true,
        }}
      />,
    );

    expect(screen.getByRole('link', { name: /view our rate card/i })).toBeInTheDocument();
    expect(screen.getByText(/powered by/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: /about fieseros/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay via upi/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: /request a callback/i })).not.toBeInTheDocument();
  });

  it('opens UPI modal with %20 deep link from Hero button, UPI custom link, and order confirmation', async () => {
    global.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/inquiry')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            orderNumber: 'ORD-789123',
            message: 'Order ORD-789123 received!',
          }),
        };
      }
      return { ok: true, json: async () => ({ slots: [] }) };
    }) as any;

    const upiProfile: BgosPublicBusinessProfile = {
      ...baseProfile,
      customLinks: [
        {
          id: 'lnk_upi',
          title: 'Advance Booking UPI',
          url: 'upi://pay?pa=advance%40okaxis&am=150.00&tn=Booking%20Fee&cu=INR',
          icon: 'credit_card',
          enabled: true,
          order: 0,
        },
      ],
      paymentConfig: {
        enabled: true,
        label: 'Pay Now / UPI',
        upiId: 'fieseros@okhdfcbank',
        suggestedAmount: 299,
      },
    };

    render(<BgosPublicBusinessPage profile={upiProfile} />);

    // 1. Clicking Hero Pay Now / UPI on iPhone Safari opens dedicated GPay/PhonePe/Paytm/BHIM schemes (never generic upi:// to WhatsApp)
    const uaGetter = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15');

    try {
      fireEvent.click(screen.getByRole('button', { name: /pay now \/ upi/i }));
      const gpayLink = await screen.findByRole('link', { name: /pay with gpay/i });
      const phonePeLink = screen.getByRole('link', { name: /pay with phonepe/i });
      const paytmLink = screen.getByRole('link', { name: /pay with paytm/i });
      const bhimLink = screen.getByRole('link', { name: /pay with bhim/i });

      expect(gpayLink.getAttribute('href')).toMatch(/^tez:\/\/upi\/pay\?/);
      expect(gpayLink.getAttribute('href')).toContain('pa=fieseros%40okhdfcbank');
      expect(gpayLink.getAttribute('href')).toContain('pn=Fieseros%20Home%20Services');
      expect(gpayLink.getAttribute('href')).toContain('am=299.00');
      expect(phonePeLink.getAttribute('href')).toMatch(/^phonepe:\/\/pay\?/);
      expect(paytmLink.getAttribute('href')).toMatch(/^paytmmp:\/\/pay\?/);
      expect(bhimLink.getAttribute('href')).toMatch(/^bhim:\/\/upi\/pay\?/);
      expect(screen.queryByRole('link', { name: /other upi app/i })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /close payment sheet/i }));

      // 2. Clicking custom upi:// link opens UPI modal parsed with that link's VPA & amount
      fireEvent.click(screen.getByRole('link', { name: /advance booking upi/i }));
      const customGpayLink = await screen.findByRole('link', { name: /pay with gpay/i });
      expect(customGpayLink.getAttribute('href')).toContain('pa=advance%40okaxis');
      expect(customGpayLink.getAttribute('href')).toContain('am=150.00');
      fireEvent.click(screen.getByRole('button', { name: /close payment sheet/i }));

      // 3. Placing a product bag order reveals UPI payment option on confirmation screen alongside WhatsApp copy
      fireEvent.click(screen.getByRole('button', { name: /^add$/i }));
      fireEvent.click(screen.getByRole('button', { name: /review bag \(1 item\)/i }));

      const orderDialog = screen.getByRole('dialog');
      fireEvent.change(within(orderDialog).getByPlaceholderText('Full name'), {
        target: { value: 'Rahul Sharma' },
      });
      fireEvent.change(within(orderDialog).getByPlaceholderText('+91 98765 43210'), {
        target: { value: '+919876543210' },
      });
      fireEvent.click(within(orderDialog).getByRole('button', { name: /place order & pay/i }));

      expect(await within(orderDialog).findByText(/complete payment via upi/i)).toBeInTheDocument();
      const orderGpayLink = within(orderDialog).getByRole('link', { name: /pay with gpay/i });
      expect(orderGpayLink.getAttribute('href')).toMatch(/^tez:\/\/upi\/pay\?/);
      expect(orderGpayLink.getAttribute('href')).toContain('pa=fieseros%40okhdfcbank');
      expect(orderGpayLink.getAttribute('href')).toContain('am=249.00');
      expect(orderGpayLink.getAttribute('href')).toContain('tn=Order%20ORD-789123');
      expect(within(orderDialog).getByRole('link', { name: /send copy on whatsapp/i })).toBeInTheDocument();
    } finally {
      uaGetter.mockRestore();
    }
  });

  it('uses Android package Intent URIs and OS chooser link on Android browsers', async () => {
    const uaGetter = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36');

    try {
      render(
        <BgosPublicBusinessPage
          profile={{
            ...baseProfile,
            paymentConfig: {
              enabled: true,
              label: 'Pay Now / UPI',
              upiId: 'fieseros@okhdfcbank',
            },
          }}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /pay now \/ upi/i }));
      const gpayLink = await screen.findByRole('link', { name: /pay with gpay/i });
      expect(gpayLink.getAttribute('href')).toContain(
        'intent://pay?pa=fieseros%40okhdfcbank',
      );
      expect(gpayLink.getAttribute('href')).toContain(
        'package=com.google.android.apps.nbu.paisa.user',
      );
      const otherUpi = screen.getByRole('link', { name: /other upi app/i });
      expect(otherUpi.getAttribute('href')).toMatch(/^upi:\/\/pay\?/);
    } finally {
      uaGetter.mockRestore();
    }
  });

  it('renders centered Bio Card layout with per-link share actions, VIP alerts signup, and Free Bio Card pill', async () => {
    global.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/inquiry')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            message: 'Subscribed! You will receive updates.',
          }),
        };
      }
      return { ok: true, json: async () => ({ slots: [] }) };
    }) as any;

    const bioProfile: BgosPublicBusinessProfile = {
      ...baseProfile,
      businessName: 'Fest Club',
      tagline: 'Be first. Be special.',
      theme: 'bio_card',
      wallpaper: 'lavender_aura',
      buttonStyle: 'pill',
      socialLinks: {
        instagram: 'https://instagram.com/festclub',
        threads: 'https://threads.net/@festclub',
      },
      customLinks: [
        {
          id: 'lnk_ios',
          title: 'Fest Club on App Store',
          url: 'https://apps.apple.com/app/fest-club',
          icon: 'app_store',
          enabled: true,
          order: 0,
        },
        {
          id: 'lnk_gp',
          title: 'Fest Club on Google Play',
          url: 'https://play.google.com/store/apps/details?id=club.fest',
          icon: 'play_store',
          enabled: true,
          order: 1,
        },
      ],
    };

    const { rerender } = render(<BgosPublicBusinessPage profile={bioProfile} />);

    // Bio Card omits the chunky top nav bar & renders centered heading + stacked pill links + share button
    expect(screen.queryByRole('navigation', { name: /page sections/i })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /fest club/i })).toBeInTheDocument();
    expect(screen.getByText('Be first. Be special.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /fest club on app store/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy or share fest club on app store/i })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /threads/i })[0]).toHaveAttribute(
      'href',
      'https://threads.net/@festclub',
    );

    // 1-Tap VIP Signup submits without requiring Name + Phone together
    fireEvent.change(screen.getByLabelText(/whatsapp number or email for vip updates/i), {
      target: { value: 'vip@festclub.in' },
    });
    fireEvent.click(screen.getByRole('button', { name: /join free/i }));
    expect(await screen.findByText(/subscribed!/i)).toBeInTheDocument();

    // Option B Free Link Card in Bio Card mode keeps link stack + floating bgos.site/slug pill, hides VIP Alerts
    rerender(<BgosPublicBusinessPage profile={{ ...bioProfile, trialExpired: true }} />);
    expect(screen.getByText(`bgos.site/${bioProfile.slug}`)).toBeInTheDocument();
    expect(screen.queryByLabelText(/whatsapp number or email for vip updates/i)).not.toBeInTheDocument();
  });

  it('applies profile.accentColor (#DC2626) inside Localo website templates', () => {
    render(
      <BgosPublicBusinessPage
        profile={{
          ...baseProfile,
          accentColor: '#DC2626',
          websiteTemplate: 'clean',
          websiteAccentColor: '#009F50',
        }}
      />,
    );

    const bookBtn = screen.getByRole('link', { name: /book appointment/i });
    expect(bookBtn.getAttribute('style') || '').toMatch(/rgb\(220,\s*38,\s*38\)|#DC2626/i);
  });
});
