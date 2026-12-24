'use client';

import { useEffect, useState } from 'react';
import { Check, Gift, Instagram, Loader2, MessageCircle, Sparkles, Star } from 'lucide-react';
import type { BgosLoyaltyConfig } from '../../../../shared/bgos-contracts';

interface ActiveCoupon {
  code: string;
  rewardTitle: string;
  issuedAt: string;
  status: 'active' | 'redeemed';
}

interface CheckinState {
  stamps: number;
  stampsRequired: number;
  visitCount: number;
  lastCheckinAt: string | null;
  rewardTitle: string;
  activeCoupons: ActiveCoupon[];
  customerName?: string;
}

interface CounterCheckinCardProps {
  slug: string;
  businessName: string;
  accent: string;
  loyaltyConfig: BgosLoyaltyConfig;
  instagramUrl?: string | null;
  whatsappUrl?: string | null;
  googleReviewUrl?: string | null;
  isCheckinMode?: boolean;
  qrToken?: string | null;
  qrVerified?: boolean;
  onCheckedIn?: () => void;
}

export function CounterCheckinCard({
  slug,
  businessName,
  accent,
  loyaltyConfig,
  instagramUrl,
  whatsappUrl,
  googleReviewUrl,
  isCheckinMode = false,
  qrToken = null,
  qrVerified = false,
  onCheckedIn,
}: CounterCheckinCardProps) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [justUnlocked, setJustUnlocked] = useState<ActiveCoupon | null>(null);
  const [state, setState] = useState<CheckinState>({
    stamps: 0,
    stampsRequired: loyaltyConfig.stampsRequired || 5,
    visitCount: 0,
    lastCheckinAt: null,
    rewardTitle: loyaltyConfig.rewardTitle || 'Special Loyalty Reward',
    activeCoupons: [],
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedPhone = window.localStorage.getItem(`bgos_checkin_phone_${slug}`);
    const savedName = window.localStorage.getItem(`bgos_checkin_name_${slug}`);
    if (savedName) setName(savedName);
    if (savedPhone) {
      setPhone(savedPhone);
      fetch(`/api/public/business/${encodeURIComponent(slug)}/checkin?phone=${encodeURIComponent(savedPhone)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && typeof data.stamps === 'number') {
            setState({
              stamps: data.stamps,
              stampsRequired: data.stampsRequired || loyaltyConfig.stampsRequired,
              visitCount: data.visitCount || 0,
              lastCheckinAt: data.lastCheckinAt || null,
              rewardTitle: data.rewardTitle || loyaltyConfig.rewardTitle,
              activeCoupons: Array.isArray(data.activeCoupons) ? data.activeCoupons : [],
              customerName: data.customerName,
            });
          }
        })
        .catch(() => {});
    }
  }, [slug, loyaltyConfig.stampsRequired, loyaltyConfig.rewardTitle]);

  async function handleCheckin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setJustUnlocked(null);
    if (!phone.trim()) {
      setError('Please enter your WhatsApp or mobile number');
      return;
    }

    setLoading(true);
    try {
      if (!qrVerified || !qrToken) {
        const checkRes = await fetch(
          `/api/public/business/${encodeURIComponent(slug)}/checkin?phone=${encodeURIComponent(phone.trim())}`,
        );
        const checkData = await checkRes.json();
        if (!checkRes.ok) {
          setError(checkData?.error || 'Could not check stamp balance');
          return;
        }
        setState({
          stamps: checkData.stamps ?? 0,
          stampsRequired: checkData.stampsRequired ?? loyaltyConfig.stampsRequired,
          visitCount: checkData.visitCount ?? 0,
          lastCheckinAt: checkData.lastCheckinAt || null,
          rewardTitle: checkData.rewardTitle || loyaltyConfig.rewardTitle,
          activeCoupons: Array.isArray(checkData.activeCoupons) ? checkData.activeCoupons : [],
          customerName: checkData.customerName,
        });
        setStatusMessage('Showing your current stamp card. Scan the in-store QR code at the counter to collect a new stamp.');
        return;
      }

      const res = await fetch(`/api/public/business/${encodeURIComponent(slug)}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim(), name: name.trim() || undefined, qrToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Could not record check-in');
        return;
      }

      if (typeof window !== 'undefined') {
        window.localStorage.setItem(`bgos_checkin_phone_${slug}`, phone.trim());
        if (name.trim()) {
          window.localStorage.setItem(`bgos_checkin_name_${slug}`, name.trim());
        }
      }

      setState({
        stamps: data.stamps ?? 0,
        stampsRequired: data.stampsRequired ?? loyaltyConfig.stampsRequired,
        visitCount: data.visitCount ?? 0,
        lastCheckinAt: data.lastCheckinAt || null,
        rewardTitle: data.rewardTitle || loyaltyConfig.rewardTitle,
        activeCoupons: Array.isArray(data.activeCoupons) ? data.activeCoupons : [],
        customerName: data.customerName,
      });

      if (data.justUnlockedCoupon) {
        setJustUnlocked(data.justUnlockedCoupon);
        setStatusMessage('🎉 Congratulations! You unlocked a reward coupon!');
      } else if (data.alreadyCheckedIn) {
        setStatusMessage('You already collected your stamp for this visit. Come back next visit!');
      } else {
        setStatusMessage(`✅ Visit #${data.visitCount} stamped! ${Math.max(0, (data.stampsRequired || 5) - (data.stamps || 0))} more to unlock your reward.`);
        onCheckedIn?.();
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const stampsTotal = Math.max(2, state.stampsRequired || loyaltyConfig.stampsRequired || 5);
  const reviewMinVisits = Math.max(1, loyaltyConfig.reviewPromptMinVisits ?? 3);
  const showStampCard = loyaltyConfig.enabled && loyaltyConfig.showStampCard !== false;
  const showIg = Boolean(loyaltyConfig.showInstagramFollow !== false && instagramUrl);
  const showWa = Boolean(loyaltyConfig.showWhatsappChat !== false && whatsappUrl);
  const showReviewPrompt = Boolean(
    loyaltyConfig.showGoogleReview !== false &&
      googleReviewUrl &&
      state.visitCount >= reviewMinVisits,
  );

  if (!showStampCard && !showIg && !showWa && !showReviewPrompt) return null;

  return (
    <section
      id="bgos-loyalty-checkin"
      className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-6 ${
        isCheckinMode ? 'border-emerald-300 ring-2 ring-emerald-500/15' : 'border-slate-200/90'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: `${accent}15`, color: accent }}
          >
            <Sparkles className="h-3 w-3" />
            {isCheckinMode ? 'Counter Rewards & Check-In' : 'Loyalty Stamp Card'}
          </span>
          <h2 className="mt-1.5 text-base font-bold text-slate-900 sm:text-lg">
            {businessName} Rewards
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Collect {stampsTotal} visit stamps to unlock: <strong className="text-slate-700">{state.rewardTitle}</strong>
          </p>
        </div>
        {state.visitCount > 0 && (
          <div className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-right border border-slate-200/70">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Visits</p>
            <p className="text-sm font-bold text-slate-900">{state.visitCount}</p>
          </div>
        )}
      </div>

      {showStampCard && (
        <>
          {/* Visual Stamp Grid */}
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-2.5">
              <span>Your Progress</span>
              <span className="font-bold text-slate-900">
                {state.stamps} / {stampsTotal} stamps
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: stampsTotal }).map((_, idx) => {
                const filled = idx < state.stamps;
                const isLast = idx === stampsTotal - 1;
                return (
                  <div
                    key={idx}
                    className={`flex h-10 items-center justify-center rounded-xl border text-xs font-bold transition ${
                      filled
                        ? 'border-transparent text-white shadow-sm'
                        : 'border-dashed border-slate-300 bg-white text-slate-400'
                    }`}
                    style={filled ? { backgroundColor: accent } : undefined}
                  >
                    {filled ? (
                      <Check className="h-4 w-4" />
                    ) : isLast ? (
                      <Gift className="h-4 w-4 text-amber-500" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Coupons */}
          {(justUnlocked || state.activeCoupons.length > 0) && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Gift className="h-4 w-4 text-amber-600" />
                Active Reward Coupon{(state.activeCoupons.length || 1) > 1 ? 's' : ''}
              </div>
              <div className="mt-2 space-y-2">
                {(justUnlocked ? [justUnlocked, ...state.activeCoupons.filter((c) => c.code !== justUnlocked.code)] : state.activeCoupons).map((coupon) => (
                  <div
                    key={coupon.code}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-white px-3 py-2"
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-900">{coupon.rewardTitle}</p>
                      <p className="text-[11px] text-slate-500">Show this code at counter to redeem</p>
                    </div>
                    <span className="rounded-md bg-amber-100 px-2.5 py-1 font-mono text-xs font-bold text-amber-900">
                      {coupon.code}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Check-in Form */}
          <form onSubmit={handleCheckin} className="mt-3.5 space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="WhatsApp / Mobile Number *"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                required
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your Name (optional)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
              />
            </div>

            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
            {statusMessage && (
              <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
                {statusMessage}
              </p>
            )}

            {!qrVerified && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Scan the counter QR code inside <strong>{businessName}</strong> to collect a new visit stamp. Enter your number below to view your existing stamps.
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {loading
                ? 'Please wait...'
                : qrVerified
                  ? 'Collect Today’s Stamp'
                  : 'Check My Stamp Balance'}
            </button>
          </form>
        </>
      )}

      {/* 3rd+ Visit Google Review Nudge */}
      {showReviewPrompt && googleReviewUrl && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-amber-900">
                ⭐ Visit #{state.visitCount} — Loved your experience?
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800">
                You&apos;re one of our valued regulars! Share a quick 5-second Google Review to support {businessName}.
              </p>
            </div>
          </div>
          <a
            href={googleReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-amber-600 transition"
          >
            <Star className="h-3.5 w-3.5 fill-white" />
            Rate {businessName} on Google
          </a>
        </div>
      )}

      {/* 1-Tap Social & WhatsApp Links */}
      {(showIg || showWa) && (
        <div className="mt-4 pt-3.5 border-t border-slate-100 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {showWa && whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/70 transition"
            >
              <MessageCircle className="h-4 w-4" />
              Message on WhatsApp
            </a>
          )}
          {showIg && instagramUrl && (
            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl border border-pink-200 bg-pink-50/70 px-3 py-2.5 text-xs font-semibold text-pink-700 hover:bg-pink-100/70 transition"
            >
              <Instagram className="h-4 w-4" />
              Follow on Instagram
            </a>
          )}
        </div>
      )}
    </section>
  );
}
