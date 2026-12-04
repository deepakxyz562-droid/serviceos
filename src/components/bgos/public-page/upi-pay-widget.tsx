'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
import { buildUpiDeepLink } from '@/lib/upi-qr';
import { UpiAppButtons } from '@/components/payments/upi-app-buttons';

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
  const effectiveAmount = hasValidAmount ? numericAmount : undefined;

  const upiQrPayload = useMemo(() => {
    if (!upiId) return null;
    return buildUpiDeepLink({
      upiId,
      payeeName: businessName,
      amount: effectiveAmount,
      currency: 'INR',
      note,
    });
  }, [upiId, businessName, effectiveAmount, note]);

  useEffect(() => {
    if (!upiQrPayload) {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiQrPayload, { width: 320, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [upiQrPayload]);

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

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <span className="min-w-0 flex-1 truncate text-left font-mono font-semibold text-slate-800">
              {upiId}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {qrUrl && (
                <a
                  href={qrUrl}
                  download={`${businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'upi'}-qr.png`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3 w-3" />
                  Save QR
                </a>
              )}
              <button
                type="button"
                onClick={handleCopyUpi}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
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
          </div>

          <UpiAppButtons
            upiId={upiId}
            payeeName={businessName}
            amount={effectiveAmount}
            currency="INR"
            note={note}
            accent={accent}
            accentText={accentText}
          />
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
