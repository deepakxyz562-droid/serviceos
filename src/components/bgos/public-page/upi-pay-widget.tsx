'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, CreditCard, ExternalLink } from 'lucide-react';
import { buildUpiDeepLink } from '@/lib/upi-qr';

export interface UpiPayWidgetProps {
  businessName: string;
  upiId?: string;
  paymentUrl?: string;
  note?: string;
  defaultAmount?: number | null;
  allowAmountEdit?: boolean;
  accent: string;
  accentText: string;
}

/**
 * Shared UPI payment widget used across Pay/UPI modal, storefront order checkout,
 * and appointment booking confirmations.
 */
export function UpiPayWidget({
  businessName,
  upiId,
  paymentUrl,
  note,
  defaultAmount,
  allowAmountEdit = true,
  accent,
  accentText,
}: UpiPayWidgetProps) {
  const [amountInput, setAmountInput] = useState(
    defaultAmount && defaultAmount > 0 ? String(defaultAmount) : '',
  );
  const [qrUrl, setQrUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  useEffect(() => {
    setAmountInput(defaultAmount && defaultAmount > 0 ? String(defaultAmount) : '');
  }, [defaultAmount, upiId]);

  const numericAmount = Number(amountInput);
  const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;

  const upiDeepLink = useMemo(() => {
    if (!upiId) return null;
    return buildUpiDeepLink({
      upiId,
      payeeName: businessName,
      amount: hasValidAmount ? numericAmount : undefined,
      currency: 'INR',
      note,
    });
  }, [upiId, businessName, hasValidAmount, numericAmount, note]);

  useEffect(() => {
    if (!upiDeepLink) {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiDeepLink, { width: 320, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [upiDeepLink]);

  const handleCopyUpi = async () => {
    if (!upiId || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {}
  };

  return (
    <div className="space-y-3 text-left">
      {upiId && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
          {qrUrl && (
            <div className="mx-auto inline-block rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
              <img
                src={qrUrl}
                alt={`UPI QR for ${businessName}`}
                className="h-44 w-44 object-contain"
              />
            </div>
          )}

          {allowAmountEdit && (
            <div className="text-left">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Amount in ₹ (optional)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Enter amount (or scan open QR)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <span className="truncate font-mono font-semibold text-slate-800">
              {upiId}
            </span>
            <button
              type="button"
              onClick={handleCopyUpi}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
            >
              {copiedUpi ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy UPI ID
                </>
              )}
            </button>
          </div>

          {upiDeepLink && (
            <div className="space-y-1.5">
              <a
                href={upiDeepLink}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold shadow-sm transition-opacity hover:opacity-95"
                style={{ backgroundColor: accent, color: accentText }}
              >
                <CreditCard className="h-4 w-4" />
                Pay via GPay / PhonePe / Paytm
              </a>
              <p className="text-[11px] leading-snug text-slate-500">
                Opens your installed UPI app on mobile. On desktop or inside WhatsApp browser, scan the QR or copy the UPI ID above.
              </p>
            </div>
          )}
        </div>
      )}

      {paymentUrl && (
        <a
          href={paymentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-50"
        >
          <ExternalLink className="h-4 w-4" />
          Open Payment Link
        </a>
      )}
    </div>
  );
}
