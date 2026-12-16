import { describe, expect, it } from 'vitest';
import {
  appendGoogleAiModeParam,
  GOOGLE_AI_MODE_SOURCE,
  isGoogleAiModeSource,
  normalizeGoogleAiModeSource,
} from './google-ai-mode';
import {
  computeGoogleAiModeReadiness,
  resolveTenantPublicUrls,
} from './gbp/place-actions-sync';

describe('Google AI Mode helpers & readiness', () => {
  it('normalizes google_ai and google_ai_mode consistently', () => {
    expect(isGoogleAiModeSource('google_ai')).toBe(true);
    expect(isGoogleAiModeSource('google_ai_mode')).toBe(true);
    expect(isGoogleAiModeSource('GOOGLE-AI-MODE')).toBe(true);
    expect(isGoogleAiModeSource('instagram')).toBe(false);
    expect(normalizeGoogleAiModeSource('google_ai')).toBe(GOOGLE_AI_MODE_SOURCE);
    expect(normalizeGoogleAiModeSource('bgos_business_page')).toBeNull();
  });

  it('appends utm_source=google_ai_mode without overriding existing utm_source', () => {
    expect(appendGoogleAiModeParam('https://bgos.site/acme/book')).toBe(
      'https://bgos.site/acme/book?utm_source=google_ai_mode',
    );
    expect(appendGoogleAiModeParam('https://bgos.site/acme/book?utm_source=custom')).toBe(
      'https://bgos.site/acme/book?utm_source=custom',
    );
  });

  it('defaults resolveTenantPublicUrls bookingUrl to Google AI Mode tagged booking page', () => {
    const urls = resolveTenantPublicUrls({ name: 'Acme HVAC', slug: 'acme-hvac' });
    expect(urls.bookingUrl).toBe('https://bgos.site/acme-hvac/book?utm_source=google_ai_mode');
    expect(urls.aiModeBookingUrl).toBe('https://bgos.site/acme-hvac/book?utm_source=google_ai_mode');
  });

  it('computes Google AI Mode readiness across GBP, address, booking page, and synced link', () => {
    const notSynced = computeGoogleAiModeReadiness({
      gbpConnected: true,
      address: '123 Main St, Austin TX',
      publicProfileEnabled: true,
      bookingEnabled: true,
      aiModeEnabled: false,
      liveGoogleAppointmentLink: 'https://example.com/book',
      savedBookingUrl: null,
      aiModeBookingUrl: 'https://bgos.site/acme/book?utm_source=google_ai_mode',
    });
    expect(notSynced.bookingLinkSynced).toBe(false);
    expect(notSynced.ready).toBe(false);

    const readyState = computeGoogleAiModeReadiness({
      gbpConnected: true,
      address: '123 Main St, Austin TX',
      publicProfileEnabled: true,
      bookingEnabled: true,
      aiModeEnabled: true,
      liveGoogleAppointmentLink: 'https://bgos.site/acme/book?utm_source=google_ai_mode',
      savedBookingUrl: null,
      aiModeBookingUrl: 'https://bgos.site/acme/book?utm_source=google_ai_mode',
    });
    expect(readyState.bookingLinkSynced).toBe(true);
    expect(readyState.ready).toBe(true);
  });
});
