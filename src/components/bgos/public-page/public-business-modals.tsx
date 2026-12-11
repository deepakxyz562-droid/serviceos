'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  Send,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import type {
  BgosPublicActivity,
  BgosPublicBusinessProfile,
  BgosPublicGalleryItem,
} from '@/lib/bgos-public-business';
import {
  buildWhatsappBagText,
  formatReadableTime,
  getTodayIsoInTz,
  type ProductBagSummary,
} from './profile-helpers';
import { UpiPayWidget } from './upi-pay-widget';

export interface BookingSlotOption {
  startTime?: string;
  time?: string;
  label?: string;
  available?: boolean;
  startIso?: string;
}

interface MobileSheetShellProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  maxWidthClass?: string;
  headerBadge?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Unified accessible bottom sheet (mobile) / centered dialog (desktop).
 * Keeps the drag indicator and close button pinned while content scrolls.
 */
export function MobileSheetShell({
  open,
  title,
  subtitle,
  onClose,
  closeLabel,
  maxWidthClass = 'sm:max-w-lg',
  headerBadge,
  children,
}: MobileSheetShellProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`flex max-h-[92dvh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile bottom-sheet drag indicator */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Sticky Sheet Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1">
            {headerBadge && <div className="mb-1.5">{headerBadge}</div>}
            <h3 className="text-base font-bold text-slate-900 sm:text-lg leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition-colors"
            aria-label={closeLabel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Sheet Body with safe-area padding */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Photo Lightbox Modal ───────────────────────────── */

export function PhotoLightboxModal({
  items,
  activeIndex,
  businessName,
  onClose,
  onChangeIndex,
}: {
  items: BgosPublicGalleryItem[];
  activeIndex: number | null;
  businessName: string;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}) {
  const touchStartX = useRef<number | null>(null);
  const current =
    activeIndex !== null && activeIndex >= 0 && activeIndex < items.length
      ? items[activeIndex]
      : null;

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && items.length > 1) {
        onChangeIndex((activeIndex + 1) % items.length);
      }
      if (e.key === 'ArrowLeft' && items.length > 1) {
        onChangeIndex((activeIndex - 1 + items.length) % items.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, items.length, onChangeIndex, onClose]);

  if (activeIndex === null || !current) return null;

  const hasMultiple = items.length > 1;
  const goPrev = () => onChangeIndex((activeIndex - 1 + items.length) % items.length);
  const goNext = () => onChangeIndex((activeIndex + 1) % items.length);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label={`${businessName} photos`}
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (!hasMultiple || touchStartX.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? null;
        if (endX === null) return;
        const delta = endX - touchStartX.current;
        if (Math.abs(delta) >= 45) {
          if (delta < 0) goNext();
          else goPrev();
        }
        touchStartX.current = null;
      }}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
          {activeIndex + 1} / {items.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          aria-label="Close image preview"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Center Image Stage */}
      <div
        className="relative my-auto flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous photo"
            className="absolute left-1 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80 sm:left-4"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div className="max-h-[70dvh] max-w-4xl overflow-hidden rounded-2xl bg-black">
          <img
            src={current.url}
            alt={current.caption || `${businessName} photo ${activeIndex + 1}`}
            className="max-h-[70dvh] w-auto object-contain"
          />
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next photo"
            className="absolute right-1 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80 sm:right-4"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Caption & Thumbnail Strip */}
      <div
        className="space-y-3 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {current.caption && (
          <p className="mx-auto max-w-xl text-xs text-white/90 sm:text-sm">
            {current.caption}
          </p>
        )}
        {hasMultiple && (
          <div className="mx-auto flex max-w-full items-center justify-start gap-2 overflow-x-auto pb-1 sm:justify-center">
            {items.map((item, idx) => (
              <button
                key={`${item.url}-thumb-${idx}`}
                type="button"
                onClick={() => onChangeIndex(idx)}
                aria-label={`View photo ${idx + 1}`}
                className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                  idx === activeIndex
                    ? 'border-white scale-105 opacity-100'
                    : 'border-transparent opacity-55 hover:opacity-90'
                }`}
              >
                <img
                  src={item.url}
                  alt={item.caption || `Thumbnail ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Activity / Offer Modal ───────────────────────────── */

export function ActivityDetailsModal({
  activity,
  profile,
  accent,
  cleanWaDigits,
  onClose,
  onInquire,
}: {
  activity: BgosPublicActivity | null;
  profile: BgosPublicBusinessProfile;
  accent: string;
  cleanWaDigits: string;
  onClose: () => void;
  onInquire: (prefillMessage: string) => void;
}) {
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);

  return (
    <MobileSheetShell
      open={Boolean(activity)}
      onClose={onClose}
      closeLabel="Close offer details"
      title={activity?.title || ''}
      headerBadge={
        activity ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${
                activity.type === 'offer'
                  ? 'bg-amber-50 text-amber-800 ring-amber-200/80'
                  : activity.type === 'event'
                    ? 'bg-indigo-50 text-indigo-700 ring-indigo-200/80'
                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
              }`}
            >
              <Tag className="h-3 w-3" />
              {activity.type === 'offer'
                ? 'Special Offer'
                : activity.type === 'event'
                  ? 'Event'
                  : 'Business Update'}
            </span>
            {(activity.startDate || activity.endDate) && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                <Calendar className="h-3 w-3 text-slate-400" />
                {activity.startDate || 'Now'}
                {activity.endDate && activity.endDate !== activity.startDate
                  ? ` → ${activity.endDate}`
                  : ''}
              </span>
            )}
          </div>
        ) : undefined
      }
    >
      {activity && (
        <div className="space-y-4">
          {activity.imageUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <img
                src={activity.imageUrl}
                alt={activity.title}
                className="max-h-64 w-full object-cover"
              />
            </div>
          )}

          {activity.couponCode && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/90 p-3.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                  Promo / Coupon Code
                </p>
                <p className="font-mono text-base font-bold text-amber-950">
                  {activity.couponCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!activity.couponCode) return;
                  navigator.clipboard?.writeText(activity.couponCode);
                  setCopiedCoupon(activity.couponCode);
                  setTimeout(() => setCopiedCoupon(null), 2500);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-200/80 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-300/80 transition-colors"
              >
                {copiedCoupon === activity.couponCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Code
                  </>
                )}
              </button>
            </div>
          )}

          {(activity.fullContent || activity.summary) && (
            <div className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {activity.fullContent || activity.summary}
            </div>
          )}

          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              {cleanWaDigits && (
                <a
                  href={`https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(
                    activity.type === 'offer' || activity.actionType === 'ORDER'
                      ? `Hi ${profile.businessName}, I would like to claim the offer: "${activity.title}"${activity.couponCode ? ` (Coupon: ${activity.couponCode})` : ''}. Please share details and pricing.`
                      : `Hi ${profile.businessName}, I would like to learn more about: "${activity.title}".`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  {activity.type === 'offer' || activity.actionType === 'ORDER'
                    ? 'Order / Claim via WhatsApp'
                    : 'Chat on WhatsApp'}
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  const title = activity.title;
                  onClose();
                  onInquire(`Hi, I would like more information regarding: "${title}".`);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
                style={{ backgroundColor: accent }}
              >
                <Send className="h-4 w-4" />
                Inquire Online
              </button>
            </div>

            <a
              href={`/blog/${encodeURIComponent(activity.id)}`}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <span>Open Full Post Page</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>

            {(activity.searchUrl || profile.mapsUrl || profile.googlePlaceId) && (
              <a
                href={
                  activity.searchUrl ||
                  profile.mapsUrl ||
                  `https://www.google.com/maps/place/?q=place_id:${profile.googlePlaceId}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <Globe className="h-3.5 w-3.5 text-blue-600" />
                <span>View Post on Google Maps &amp; Search</span>
                <ExternalLink className="h-3 w-3 text-slate-400" />
              </a>
            )}
          </div>
        </div>
      )}
    </MobileSheetShell>
  );
}

/* ───────────────────────────── Share & QR Modal ───────────────────────────── */

export function ShareQrModal({
  open,
  onClose,
  businessName,
  slug,
  shareUrl,
  whatsappShareUrl,
  qrDataUrl,
  copiedUrl,
  onCopyUrl,
}: {
  open: boolean;
  onClose: () => void;
  businessName: string;
  slug: string;
  shareUrl: string;
  whatsappShareUrl: string;
  qrDataUrl: string;
  copiedUrl: boolean;
  onCopyUrl: () => void;
}) {
  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `${slug}-qr.png`;
    link.click();
  };

  return (
    <MobileSheetShell
      open={open}
      onClose={onClose}
      closeLabel="Close share dialog"
      title={`Share ${businessName}`}
      subtitle="Scan QR code or share 1-tap via WhatsApp"
      maxWidthClass="sm:max-w-sm"
    >
      <div className="space-y-4">
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code for ${businessName}`}
              className="h-48 w-48 rounded-xl bg-white p-2 shadow-sm"
            />
          ) : (
            <div className="flex h-48 w-48 items-center justify-center rounded-xl bg-white">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          )}
          <p className="mt-2.5 max-w-full truncate text-[11px] font-medium text-slate-500">
            {shareUrl}
          </p>
        </div>

        <div className="space-y-2.5">
          <a
            href={whatsappShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            <MessageCircle className="h-4 w-4" />
            Share on WhatsApp
          </a>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onCopyUrl}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied Link
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Save QR
            </button>
          </div>
        </div>
      </div>
    </MobileSheetShell>
  );
}

/* ───────────────────────────── Appointment Booking Modal ───────────────────────────── */

export function BookingModal({
  open,
  onClose,
  profile,
  accent,
  accentText,
  selectedServiceId,
  onSelectServiceId,
  bookingDate,
  onChangeDate,
  slots,
  slotsLoading,
  selectedSlot,
  onSelectSlot,
  bookName,
  onChangeBookName,
  bookPhone,
  onChangeBookPhone,
  bookEmail,
  onChangeBookEmail,
  bookNotes,
  onChangeBookNotes,
  bookSubmitting,
  bookSuccess,
  bookError,
  showPayments = true,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  profile: BgosPublicBusinessProfile;
  accent: string;
  accentText: string;
  selectedServiceId: string;
  onSelectServiceId: (id: string) => void;
  bookingDate: string;
  onChangeDate: (d: string) => void;
  slots: BookingSlotOption[];
  slotsLoading: boolean;
  selectedSlot: string;
  onSelectSlot: (slot: string) => void;
  bookName: string;
  onChangeBookName: (v: string) => void;
  bookPhone: string;
  onChangeBookPhone: (v: string) => void;
  bookEmail: string;
  onChangeBookEmail: (v: string) => void;
  bookNotes: string;
  onChangeBookNotes: (v: string) => void;
  bookSubmitting: boolean;
  bookSuccess: string | null;
  bookError: string | null;
  showPayments?: boolean;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const matchedService = profile.services.find((s) => s.id === selectedServiceId);
  const canPayBooking =
    showPayments &&
    !profile.trialExpired &&
    Boolean(
      profile.paymentConfig?.enabled &&
        (profile.paymentConfig.upiId || profile.paymentConfig.paymentUrl),
    );
  const bookingPayAmount =
    matchedService?.price && matchedService.price > 0
      ? matchedService.price
      : profile.paymentConfig?.suggestedAmount ?? null;

  return (
    <MobileSheetShell
      open={open}
      onClose={onClose}
      closeLabel="Close booking dialog"
      title="Book Appointment"
      subtitle={profile.businessName}
    >
      {bookSuccess ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
          <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-600" />
          <p className="mt-3 text-base font-bold text-emerald-950">You&apos;re Scheduled!</p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-800">{bookSuccess}</p>
          {canPayBooking && (
            <div className="mt-4 space-y-2 border-t border-emerald-200/80 pt-4 text-left">
              <p className="text-center text-xs font-bold uppercase tracking-wide text-emerald-900">
                Optional: Pay Service / Advance via UPI
              </p>
              <UpiPayWidget
                businessName={profile.businessName}
                upiId={profile.paymentConfig?.upiId}
                paymentUrl={profile.paymentConfig?.paymentUrl}
                defaultAmount={bookingPayAmount}
                allowAmountEdit
                note={matchedService ? `Booking: ${matchedService.name}` : profile.paymentConfig?.note}
                accent={accent}
                accentText={accentText}
              />
            </div>
          )}
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl bg-emerald-600 px-6 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {bookError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{bookError}</span>
            </div>
          )}

          {profile.services.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Select Service
              </label>
              <select
                value={selectedServiceId}
                onChange={(e) => onSelectServiceId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              >
                {profile.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.price && s.price > 0
                      ? ` — ${formatCurrency(s.price, profile.currency, { compact: true })}`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Preferred Date *
            </label>
            <input
              type="date"
              required
              min={getTodayIsoInTz(profile.timeZone)}
              value={bookingDate}
              onChange={(e) => onChangeDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Available Time Slots ({profile.timeZone})
            </label>
            {slotsLoading ? (
              <div className="flex items-center gap-2 py-2.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Checking available times...
              </div>
            ) : slots.length > 0 ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {slots.slice(0, 12).map((slot, i) => {
                  const slotVal = slot.startTime || slot.time || slot.label || '';
                  const active = selectedSlot === slotVal;
                  return (
                    <button
                      key={`${slotVal}-${i}`}
                      type="button"
                      onClick={() => onSelectSlot(slotVal)}
                      className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-transparent shadow-sm'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                      style={
                        active ? { backgroundColor: accent, color: accentText } : undefined
                      }
                    >
                      {slot.label || formatReadableTime(slotVal)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                Instant calendar slots are full or flexible for this date — submit below to
                request your preferred callback time.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Your Name *
              </label>
              <input
                type="text"
                required
                value={bookName}
                onChange={(e) => onChangeBookName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Phone Number *
              </label>
              <input
                type="tel"
                required
                value={bookPhone}
                onChange={(e) => onChangeBookPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Email (optional — for calendar invite)
            </label>
            <input
              type="email"
              value={bookEmail}
              onChange={(e) => onChangeBookEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              value={bookNotes}
              onChange={(e) => onChangeBookNotes(e.target.value)}
              placeholder="Anything we should know before your visit?"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={bookSubmitting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: accent, color: accentText }}
          >
            {bookSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Confirming...
              </>
            ) : slots.length > 0 ? (
              'Confirm Appointment'
            ) : (
              'Request Appointment Callback'
            )}
          </button>
        </form>
      )}
    </MobileSheetShell>
  );
}

/* ───────────────────────────── Order Bag Modal ───────────────────────────── */

export function OrderBagModal({
  open,
  onClose,
  profile,
  accent,
  accentText,
  cleanWaDigits,
  bagSummary,
  showPayments = true,
  onAdjustQty,
  onClearBag,
}: {
  open: boolean;
  onClose: () => void;
  profile: BgosPublicBusinessProfile;
  accent: string;
  accentText: string;
  cleanWaDigits: string;
  bagSummary: ProductBagSummary;
  showPayments?: boolean;
  onAdjustQty: (productId: string, delta: number) => void;
  onClearBag: () => void;
}) {
  const canPayOnline =
    showPayments &&
    !profile.trialExpired &&
    Boolean(
      profile.paymentConfig?.enabled &&
        (profile.paymentConfig.upiId || profile.paymentConfig.paymentUrl),
    );
  const [orderFulfillment, setOrderFulfillment] = useState<'pickup' | 'delivery'>(
    profile.storeSettings?.deliveryEnabled && !profile.storeSettings?.pickupEnabled
      ? 'delivery'
      : 'pickup',
  );
  const [orderName, setOrderName] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [orderAddress, setOrderAddress] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState<{
    message: string;
    orderNumber?: string | null;
    totalAmount?: number;
    whatsappUrl?: string | null;
  } | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setOrderError(null);
      if (bagSummary.count > 0) setOrderSuccess(null);
    }
  }, [open, bagSummary.count]);

  const title = orderSuccess
    ? 'Order Confirmation'
    : `Your Order Bag (${bagSummary.count})`;
  const subtitle = orderSuccess
    ? profile.businessName
    : bagSummary.subtotal > 0
      ? `Total: ${formatCurrency(bagSummary.subtotal, profile.currency, { compact: true })}${bagSummary.hasUnpricedItems ? ' + quote items' : ''}`
      : profile.businessName;

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);
    if (!orderName.trim() || !orderPhone.trim()) {
      setOrderError('Please enter your name and phone number.');
      return;
    }
    if (orderFulfillment === 'delivery' && !orderAddress.trim()) {
      setOrderError('Please enter your delivery address.');
      return;
    }
    const minOrder = profile.storeSettings?.minOrderAmount;
    if (
      orderFulfillment === 'delivery' &&
      typeof minOrder === 'number' &&
      minOrder > 0 &&
      bagSummary.subtotal > 0 &&
      bagSummary.subtotal < minOrder
    ) {
      setOrderError(
        `Minimum order for delivery is ${formatCurrency(minOrder, profile.currency, { compact: true })}. You can switch to Store Pickup or add more items.`,
      );
      return;
    }

    const snapshotItems = bagSummary.items.map((entry) => ({
      productId: entry.product.id,
      name: entry.product.name,
      quantity: entry.quantity,
      unitPrice: entry.product.price ?? null,
      lineTotal: entry.lineTotal,
    }));
    const snapshotSubtotal = bagSummary.subtotal;
    setOrderSubmitting(true);
    try {
      const res = await fetch(
        `/api/public/business/${encodeURIComponent(profile.slug)}/inquiry`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: orderName.trim(),
            phone: orderPhone.trim(),
            address: orderFulfillment === 'delivery' ? orderAddress.trim() : 'Store Pickup',
            order: {
              fulfillment: orderFulfillment,
              notes: orderNotes.trim() || undefined,
              items: snapshotItems.map((i) => ({
                productId: i.productId,
                name: i.name,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
              })),
            },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOrderError(data.error || 'Could not place order.');
      } else {
        const waText = buildWhatsappBagText({
          businessName: profile.businessName,
          currency: profile.currency,
          items: bagSummary.items,
          subtotal: snapshotSubtotal,
          fulfillment: orderFulfillment,
          orderNumber: data.orderNumber || null,
          customerName: orderName.trim(),
        });
        onClearBag();
        setOrderSuccess({
          message:
            data.message ||
            `${profile.businessName} received your order and will confirm shortly.`,
          orderNumber: data.orderNumber || null,
          totalAmount: snapshotSubtotal,
          whatsappUrl: cleanWaDigits
            ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waText)}`
            : null,
        });
      }
    } catch {
      setOrderError('Network error — please try again.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  return (
    <MobileSheetShell
      open={open}
      onClose={onClose}
      closeLabel="Close order dialog"
      title={title}
      subtitle={subtitle}
      maxWidthClass="sm:max-w-md"
    >
      {orderSuccess ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <p className="mt-3 text-base font-bold text-emerald-950">
            {orderSuccess.orderNumber
              ? `Order ${orderSuccess.orderNumber} Placed!`
              : 'Order Request Sent!'}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-800">
            {orderSuccess.message}
          </p>
          {canPayOnline && (
            <div className="mt-4 space-y-2 border-t border-emerald-200/80 pt-4 text-left">
              <p className="text-center text-xs font-bold uppercase tracking-wide text-emerald-900">
                Complete Payment via UPI
              </p>
              <UpiPayWidget
                businessName={profile.businessName}
                upiId={profile.paymentConfig?.upiId}
                paymentUrl={profile.paymentConfig?.paymentUrl}
                defaultAmount={
                  orderSuccess.totalAmount && orderSuccess.totalAmount > 0
                    ? orderSuccess.totalAmount
                    : profile.paymentConfig?.suggestedAmount ?? null
                }
                allowAmountEdit={!(orderSuccess.totalAmount && orderSuccess.totalAmount > 0)}
                note={
                  orderSuccess.orderNumber
                    ? `Order ${orderSuccess.orderNumber}`
                    : profile.paymentConfig?.note
                }
                accent={accent}
                accentText={accentText}
              />
            </div>
          )}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {orderSuccess.whatsappUrl ? (
              <a
                href={orderSuccess.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Send Copy on WhatsApp
              </a>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Done
            </button>
          </div>
        </div>
      ) : bagSummary.items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center">
          <p className="text-sm font-semibold text-slate-800">Your order bag is empty</p>
          <p className="mt-1 text-xs text-slate-500">
            Add one or more items from the catalog to place an order.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 min-h-[42px] rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white"
          >
            Browse Products
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmitOrder} className="space-y-4">
          {orderError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{orderError}</span>
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            {bagSummary.items.map((entry) => (
              <div
                key={entry.product.id}
                className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-2 last:border-b-0 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-slate-900">
                    {entry.product.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {entry.lineTotal !== null
                      ? formatCurrency(entry.lineTotal, profile.currency, { compact: true })
                      : 'Quote on request'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => onAdjustQty(entry.product.id, -1)}
                      className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50"
                      aria-label={`Decrease quantity for ${entry.product.name}`}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[24px] text-center text-xs font-semibold text-slate-900">
                      {entry.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustQty(entry.product.id, 1)}
                      className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50"
                      aria-label={`Increase quantity for ${entry.product.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAdjustQty(entry.product.id, -entry.quantity)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Remove ${entry.product.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Fulfillment
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['pickup', 'delivery'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setOrderFulfillment(mode)}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold capitalize ${
                    orderFulfillment === mode
                      ? 'border-transparent'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                  style={
                    orderFulfillment === mode
                      ? { backgroundColor: accent, color: accentText }
                      : undefined
                  }
                >
                  {mode === 'pickup' ? 'Store Pickup' : 'Local Delivery'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Your Name *
              </label>
              <input
                type="text"
                required
                value={orderName}
                onChange={(e) => setOrderName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Phone Number *
              </label>
              <input
                type="tel"
                required
                value={orderPhone}
                onChange={(e) => setOrderPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          {orderFulfillment === 'delivery' && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Delivery Address *
              </label>
              <input
                type="text"
                required
                value={orderAddress}
                onChange={(e) => setOrderAddress(e.target.value)}
                placeholder="House / street / landmark"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Size, spice level, preferred delivery window..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={orderSubmitting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: accent, color: accentText }}
          >
            {orderSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Placing Order...
              </>
            ) : bagSummary.subtotal > 0 ? (
              canPayOnline
                ? `Place Order & Pay (${formatCurrency(bagSummary.subtotal, profile.currency, { compact: true })})`
                : `Place Order (${formatCurrency(bagSummary.subtotal, profile.currency, { compact: true })})`
            ) : (
              'Place Order Request'
            )}
          </button>

          {canPayOnline && (
            <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-indigo-700">
              <CreditCard className="h-3.5 w-3.5" />
              Instant UPI QR &amp; GPay / PhonePe / Paytm link opens right after placing order
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {cleanWaDigits && (
              <a
                href={`https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(
                  buildWhatsappBagText({
                    businessName: profile.businessName,
                    currency: profile.currency,
                    items: bagSummary.items,
                    subtotal: bagSummary.subtotal,
                    fulfillment: orderFulfillment,
                    customerName: orderName,
                  }),
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
                  canPayOnline
                    ? 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Order via WhatsApp
              </a>
            )}
            {profile.storeSettings?.orderActionUrl && (
              <a
                href={profile.storeSettings.orderActionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Order Online
              </a>
            )}
          </div>
        </form>
      )}
    </MobileSheetShell>
  );
}
