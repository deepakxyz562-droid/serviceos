import QRCode from 'qrcode';

/**
 * UPI QR code generator.
 * =====================
 * Builds a UPI deep-link URL (upi://pay?...) and returns a base64 data URL
 * of the QR code PNG. The QR can be scanned by any UPI app (PhonePe, Google
 * Pay, Paytm, BHIM, etc.) in India.
 *
 * Format: upi://pay?pa=VPA&pn=PayeeName&am=Amount&cu=INR&tn=Note
 *
 * For non-India users, UPI is not applicable — return null.
 */

export interface UpiQrParams {
  /** UPI ID / VPA (e.g. "yourname@okhdfcbank") */
  upiId: string;
  /** Payee name (business name) */
  payeeName?: string;
  /** Amount to pay */
  amount?: number;
  /** Currency — must be INR for UPI */
  currency?: string;
  /** Transaction note (invoice number, etc.) */
  note?: string;
}

/**
 * Sanitizes and normalizes a UPI ID or VPA string.
 * - Strips `upi://pay?pa=` deep link wrapper if pasted
 * - Removes leading/trailing and internal whitespace/zero-width chars
 * - Strips leading '+' (e.g. +919876543210@paytm -> 919876543210@paytm)
 * - Converts to lowercase
 */
export function sanitizeUpiId(text?: string | null): string {
  if (!text) return '';
  let clean = text.trim();
  // If user pasted a full upi URI: upi://pay?pa=...
  if (clean.includes('pa=')) {
    try {
      const match = clean.match(/[?&]pa=([^&]+)/);
      if (match && match[1]) {
        clean = decodeURIComponent(match[1]);
      }
    } catch {}
  }
  // Remove spaces, tabs, zero-width characters
  clean = clean.replace(/[\s\u200B-\u200D\uFEFF]/g, '');
  // Remove leading '+' from phone numbers before handle
  if (clean.startsWith('+')) {
    clean = clean.slice(1);
  }
  return clean.toLowerCase();
}

/**
 * Validates UPI ID / VPA format according to NPCI specs.
 * A valid UPI ID must have a username part and a PSP handle separated by '@'.
 * Supports dots, hyphens, and alphanumeric in both username and bank handle.
 * Examples: 'deepakchandra076-1@okhdfbank', '9876543210@paytm', 'merchant@sbi.co.in'
 */
export function isValidUpiId(text?: string | null): boolean {
  if (!text) return false;
  const clean = sanitizeUpiId(text);
  if (!clean) return false;
  // Standard NPCI UPI VPA format
  if (/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(clean)) {
    const [user, handle] = clean.split('@');
    return Boolean(user && handle && user.length >= 2 && handle.length >= 2 && !handle.startsWith('.') && !handle.endsWith('.'));
  }
  return false;
}

/**
 * Build the upi:// deep-link URL according to NPCI UPI specifications.
 * Uses encodeURIComponent so spaces become %20 (NPCI-compliant) instead of '+'.
 */
export function buildUpiDeepLink(params: UpiQrParams): string {
  const { upiId, payeeName, amount, currency = 'INR', note } = params;
  const cleanUpi = sanitizeUpiId(upiId);
  const pairs: string[] = [`pa=${encodeURIComponent(cleanUpi)}`];
  if (payeeName?.trim()) {
    pairs.push(`pn=${encodeURIComponent(payeeName.trim())}`);
  }
  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    pairs.push(`am=${encodeURIComponent(amount.toFixed(2))}`);
  }
  // NPCI strictly requires cu=INR on all UPI payment URIs
  pairs.push(`cu=${encodeURIComponent(currency || 'INR')}`);
  if (note?.trim()) {
    pairs.push(`tn=${encodeURIComponent(note.trim())}`);
  }
  return `upi://pay?${pairs.join('&')}`;
}

export interface ParsedUpiDeepLink {
  upiId: string;
  payeeName?: string;
  amount?: number;
  note?: string;
}

/** Parse a `upi://pay?...` URI into structured payment fields when valid. */
export function parseUpiDeepLink(rawUrl: string): ParsedUpiDeepLink | null {
  if (!rawUrl || !/^upi:\/\/pay\?/i.test(rawUrl.trim())) return null;
  try {
    const queryIdx = rawUrl.indexOf('?');
    const query = queryIdx >= 0 ? rawUrl.slice(queryIdx + 1) : '';
    const params = new URLSearchParams(query);
    const upiId = sanitizeUpiId(params.get('pa'));
    if (!upiId || !isValidUpiId(upiId)) return null;
    const rawAmount = Number(params.get('am'));
    const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined;
    const payeeName = params.get('pn')?.trim() || undefined;
    const note = params.get('tn')?.trim() || undefined;
    return { upiId, payeeName, amount, note };
  } catch {
    return null;
  }
}

/**
 * Generate a UPI QR code as a base64 data URL (PNG).
 * Returns null if the UPI ID is empty or currency is not INR.
 */
export async function generateUpiQrDataUrl(params: UpiQrParams): Promise<string | null> {
  const { upiId, currency = 'INR' } = params;
  if (!upiId || currency !== 'INR') return null;

  const deepLink = buildUpiDeepLink(params);
  try {
    const dataUrl = await QRCode.toDataURL(deepLink, {
      width: 200,
      margin: 1,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
    return dataUrl;
  } catch (err) {
    console.error('[upi-qr] failed to generate:', err);
    return null;
  }
}
