/**
 * Shared pure helpers for Google AI Mode booking attribution & readiness checks.
 * Client-safe (no server/database imports).
 */

export const GOOGLE_AI_MODE_SOURCE = 'google_ai_mode' as const;
export const GOOGLE_AI_MODE_NOTIFICATION_TITLE = 'New request from Google AI Mode';

export function isGoogleAiModeSource(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return normalized === 'google_ai' || normalized === 'google_ai_mode';
}

export function normalizeGoogleAiModeSource(raw: unknown): typeof GOOGLE_AI_MODE_SOURCE | null {
  return isGoogleAiModeSource(raw) ? GOOGLE_AI_MODE_SOURCE : null;
}

export function appendGoogleAiModeParam(url: string, paramValue = GOOGLE_AI_MODE_SOURCE): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (!parsed.searchParams.has('utm_source')) {
      parsed.searchParams.set('utm_source', paramValue);
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export interface GoogleAiModeReadiness {
  ready: boolean;
  enabled: boolean;
  gbpConnected: boolean;
  addressMatched: boolean;
  bookingPageActive: boolean;
  bookingLinkSynced: boolean;
  aiModeBookingUrl: string;
  syncedUrl: string | null;
}
