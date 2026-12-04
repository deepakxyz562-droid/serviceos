'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Smartphone } from 'lucide-react';
import {
  buildAppSpecificUpiLinks,
  buildUpiDeepLink,
  detectUpiPlatform,
  type UpiDevicePlatform,
} from '@/lib/upi-qr';

export interface UpiAppButtonsProps {
  upiId: string;
  payeeName?: string;
  amount?: number;
  currency?: string;
  note?: string;
  onAppClick?: () => void;
  accent?: string;
  accentText?: string;
  title?: string;
  androidOtherLabel?: string;
}

const APP_STYLES: Record<'gpay' | 'phonepe' | 'paytm' | 'bhim', { chip: string; box: string }> = {
  gpay: {
    chip: 'bg-slate-900 text-white',
    box: 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50',
  },
  phonepe: {
    chip: 'bg-purple-700 text-white',
    box: 'border-purple-200 bg-purple-50/75 text-purple-900 hover:bg-purple-100/80',
  },
  paytm: {
    chip: 'bg-sky-600 text-white',
    box: 'border-sky-200 bg-sky-50/75 text-sky-900 hover:bg-sky-100/80',
  },
  bhim: {
    chip: 'bg-emerald-700 text-white',
    box: 'border-emerald-200 bg-emerald-50/75 text-emerald-900 hover:bg-emerald-100/80',
  },
};

/**
 * Renders dedicated GPay / PhonePe / Paytm / BHIM 1-tap launch buttons using
 * app-specific iOS schemes (`tez://`, `phonepe://`, `paytmmp://`, `bhim://`) so iOS
 * never hands generic `upi://pay` links to WhatsApp Payments, plus Android Intent URIs.
 */
export function UpiAppButtons({
  upiId,
  payeeName,
  amount,
  currency = 'INR',
  note,
  onAppClick,
  accent,
  accentText,
  title = 'Pay directly via UPI App',
  androidOtherLabel = 'Other UPI App (GPay / PhonePe / Any)',
}: UpiAppButtonsProps) {
  const [platform, setPlatform] = useState<UpiDevicePlatform>('other');

  useEffect(() => {
    setPlatform(detectUpiPlatform());
  }, []);

  const appLinks = useMemo(
    () =>
      buildAppSpecificUpiLinks(
        { upiId, payeeName, amount, currency, note },
        platform,
      ),
    [upiId, payeeName, amount, currency, note, platform],
  );

  const genericDeepLink = useMemo(
    () => buildUpiDeepLink({ upiId, payeeName, amount, currency, note }),
    [upiId, payeeName, amount, currency, note],
  );

  return (
    <div className="space-y-2 text-left">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
        {title}
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {appLinks.map((app) => {
          const style = APP_STYLES[app.id];
          return (
            <a
              key={app.id}
              href={app.href}
              onClick={() => onAppClick?.()}
              aria-label={`Pay with ${app.label}`}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold shadow-2xs transition active:scale-[0.98] ${style.box}`}
            >
              <span
                className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-md px-1 text-[10px] font-black ${style.chip}`}
              >
                {app.label[0]}
              </span>
              <span>{app.label}</span>
            </a>
          );
        })}
      </div>

      {platform === 'android' && (
        <a
          href={genericDeepLink}
          onClick={() => onAppClick?.()}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-xs transition-opacity hover:opacity-95"
          style={
            accent && accentText
              ? { backgroundColor: accent, color: accentText }
              : { backgroundColor: '#0f172a', color: '#ffffff' }
          }
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>{androidOtherLabel}</span>
        </a>
      )}

      <p className="text-center text-[11px] leading-snug text-slate-500">
        {platform === 'ios'
          ? 'Tap your installed UPI app above, or use Copy UPI ID / Save QR to pay from Photos.'
          : 'Tap an app above on mobile, or scan the QR / copy the UPI ID on desktop.'}
      </p>
    </div>
  );
}
