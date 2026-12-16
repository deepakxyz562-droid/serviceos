'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Sparkles, Star } from 'lucide-react';

interface ReviewQrClientProps {
  code: string;
  businessName: string;
  logoUrl: string | null;
  category: string;
  city: string | null;
  tagline: string;
  rating: number;
  totalReviews: number;
  reviewDestinationUrl: string;
  mapsDestinationUrl: string;
  initialReviewText: string;
}

function copyTextFallback(text: string): boolean {
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function ReviewQrClient({
  code,
  businessName,
  logoUrl,
  category,
  city,
  tagline,
  rating,
  totalReviews,
  reviewDestinationUrl,
  mapsDestinationUrl,
  initialReviewText,
}: ReviewQrClientProps) {
  const [reviewText, setReviewText] = useState(initialReviewText);
  const [rewriting, setRewriting] = useState(false);
  const [copiedAndOpening, setCopiedAndOpening] = useState(false);
  const [copiedOnly, setCopiedOnly] = useState(false);

  const initials = businessName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  async function writeToClipboard(text: string): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        /* fallback below for Safari / in-app QR scanners */
      }
    }
    return copyTextFallback(text);
  }

  async function handleRewrite() {
    if (rewriting) return;
    setRewriting(true);
    try {
      const res = await fetch('/api/reviews/ai-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          previousText: reviewText,
          action: 'rewrite',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reviewText?: string;
      };
      if (json.ok && json.reviewText) {
        setReviewText(json.reviewText);
      }
    } catch {
      /* keep current review text if offline */
    } finally {
      setRewriting(false);
    }
  }

  async function handleCopyOnly() {
    const clean = reviewText.trim();
    if (!clean) return;
    await writeToClipboard(clean);
    setCopiedOnly(true);
    setTimeout(() => setCopiedOnly(false), 2000);
  }

  async function handleCopyAndOpenGoogle() {
    const clean = reviewText.trim();
    if (clean) {
      await writeToClipboard(clean);
    }
    setCopiedAndOpening(true);

    // Fire-and-forget anonymous QR conversion log
    fetch('/api/reviews/ai-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, action: 'log_copy' }),
      keepalive: true,
    }).catch(() => {});

    // Use same-tab redirect after clipboard confirmation so iOS Camera / Android Lens don't block popups
    setTimeout(() => {
      window.location.href = reviewDestinationUrl;
    }, 350);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-8 text-slate-900">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-lg shadow-slate-200/60 overflow-hidden">
        {/* Top Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#4285F4] via-[#34A853] to-[#FBBC05]" />

        <div className="p-6 space-y-5">
          {/* Business Identity */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={businessName}
                className="h-14 w-14 rounded-2xl object-cover border border-slate-200 bg-white shadow-xs"
              />
            ) : (
              <div className="h-14 w-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-lg font-extrabold text-emerald-700">
                {initials || 'B'}
              </div>
            )}

            <div className="space-y-1">
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                {businessName}
              </h1>
              <p className="text-xs font-medium text-slate-500">
                {[category, city].filter(Boolean).join(' · ') || tagline}
              </p>
            </div>

            {totalReviews > 0 ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700">
                <Star className="size-3.5 fill-amber-400 text-amber-400" />
                <span>{rating.toFixed(1)}</span>
                <span className="text-slate-400">•</span>
                <span>{totalReviews} Google reviews</span>
              </div>
            ) : null}
          </div>

          {/* Pre-selected 5 Stars Visual */}
          <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl px-4 py-3 flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-1.5" aria-label="5 out of 5 stars selected">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className="size-7 fill-[#FBBC05] text-[#F59E0B] drop-shadow-2xs"
                />
              ))}
            </div>
            <span className="text-xs font-bold text-amber-900">
              5★ Positive Review Ready to Post
            </span>
          </div>

          {/* Pre-written Editable Review Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Sparkles className="size-3.5 text-emerald-600" />
                <span>AI Pre-Written Review</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyOnly()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  {copiedOnly ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRewrite()}
                  disabled={rewriting}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-700 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`size-3 ${rewriting ? 'animate-spin' : ''}`} />
                  <span>{rewriting ? 'Writing...' : 'Rewrite'}</span>
                </button>
              </div>
            </div>

            <textarea
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              rows={4}
              aria-label="Pre-written positive Google review"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-3 text-sm leading-relaxed text-slate-800 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 resize-none"
            />
          </div>

          {/* Primary 1-Tap CTA */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleCopyAndOpenGoogle()}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#009F50] hover:bg-[#008944] active:scale-[0.99] text-white font-extrabold text-sm shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {copiedAndOpening ? (
                <>
                  <Check className="size-4" />
                  <span>Copied! Opening Google...</span>
                </>
              ) : (
                <>
                  <Copy className="size-4" />
                  <span>Copy Review &amp; Post 5★ on Google</span>
                  <ExternalLink className="size-4 opacity-90" />
                </>
              )}
            </button>

            <p className="text-center text-[11px] font-medium text-slate-500">
              Review is copied automatically — on Google, tap{' '}
              <span className="font-bold text-slate-700">★★★★★ → Paste → Post</span>.
            </p>
          </div>

          {/* Quiet policy-compliant fallback link */}
          <div className="pt-2 border-t border-slate-100 text-center">
            <a
              href={mapsDestinationUrl}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-600 underline underline-offset-2"
            >
              Open Google Maps directly without copying
            </a>
          </div>
        </div>
      </div>

      <p className="mt-5 text-[11px] font-medium text-slate-400">
        Powered by BGOS AI Review Assistant
      </p>
    </div>
  );
}
