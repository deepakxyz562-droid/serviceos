'use client';

import { useEffect, useState } from 'react';
import { Sparkles, ArrowRight, CheckCircle2, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { BgosLaunchOfferSummary } from '../../../shared/bgos-contracts';
import { detectClientDeviceLocale } from '@/lib/client-auth';

const SESSION_POPUP_KEY = 'bgos_launch_offer_popup_seen';

export function BgosLaunchOfferBanner({
  isPaidUser,
  onOpenBilling,
}: {
  isPaidUser?: boolean;
  onOpenBilling: () => void;
}) {
  const [offer, setOffer] = useState<BgosLaunchOfferSummary | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [isIndia, setIsIndia] = useState(() => {
    const loc = detectClientDeviceLocale();
    return !loc.countryCode || loc.countryCode === 'IN';
  });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/bgos/workspace', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((ws) => {
        if (!cancelled && ws?.billing?.region) {
          setIsIndia(ws.billing.region === 'india');
        }
      })
      .catch(() => {});
    fetch('/api/bgos/launch-offer', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.offer) return;
        const loaded = data.offer as BgosLaunchOfferSummary;
        setOffer(loaded);
        if (
          !isPaidUser &&
          loaded.isActiveNow &&
          loaded.showPopupOnHome &&
          typeof window !== 'undefined' &&
          !window.sessionStorage.getItem(SESSION_POPUP_KEY)
        ) {
          window.sessionStorage.setItem(SESSION_POPUP_KEY, '1');
          setPopupOpen(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isPaidUser]);

  if (!offer || !offer.isActiveNow || !offer.showBanner || isPaidUser) {
    return null;
  }

  const displayRegular = isIndia ? `₹${offer.regularPriceInr}/mo` : `$${offer.regularPriceUsd}/mo`;
  const displayHeadline = isIndia ? offer.headline : offer.usdHeadline || `${offer.trialDays} Days Free + $${offer.ongoingPriceUsd}/mo Launch Price`;
  const displaySubheadline = isIndia ? offer.subheadline : offer.usdSubheadline || `Regular $${offer.regularPriceUsd}/mo · Lock in $${offer.ongoingPriceUsd}/mo after trial`;
  const displayPopupTitle = isIndia ? offer.popupTitle : offer.usdPopupTitle || 'Special International Launch Price';
  const displayPopupSubtitle = isIndia ? offer.popupSubtitle : offer.usdPopupSubtitle || `Start with ${offer.trialDays} Days Free, then lock in BGOS Starter for $${offer.ongoingPriceUsd}/mo (Regular $${offer.regularPriceUsd}/mo).`;
  const useIntroPrice = isIndia ? offer.introActiveNow : Boolean(offer.introUsdActiveNow);
  const displayMainPrice = isIndia
    ? `₹${useIntroPrice ? offer.introPriceInr : offer.ongoingPriceInr}`
    : `$${useIntroPrice ? offer.introPriceUsd : offer.ongoingPriceUsd}`;
  const displayPriceSuffix = useIntroPrice
    ? `for ${offer.introMonths} ${offer.introMonths === 1 ? 'month' : 'months'} · then ${isIndia ? `₹${offer.ongoingPriceInr}` : `$${offer.ongoingPriceUsd}`}/mo`
    : '/month';
  const savingsPct = isIndia ? offer.savingsPercentInr : (offer.savingsPercentUsd ?? 16);

  return (
    <>
      <div className="rounded-3xl border border-amber-300/80 bg-gradient-to-r from-amber-50 via-emerald-50/80 to-amber-50 dark:from-amber-950/35 dark:via-emerald-950/25 dark:to-amber-950/35 dark:border-amber-800/60 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="size-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Tag className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                <Sparkles className="size-3" />
                {offer.badgeText}
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 line-through">
                Regular {displayRegular}
              </span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 mt-1">
              {displayHeadline}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {displaySubheadline}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl border-amber-400 bg-white/80 dark:bg-slate-900 text-amber-900 dark:text-amber-200 font-bold"
            onClick={() => setPopupOpen(true)}
          >
            View Offer
          </Button>
          <Button
            type="button"
            size="sm"
            className="rounded-xl bg-[#009F50] hover:bg-[#008A45] text-white font-bold"
            onClick={onOpenBilling}
          >
            Claim Offer <ArrowRight className="size-3.5 ml-1" />
          </Button>
        </div>
      </div>

      <Dialog open={popupOpen} onOpenChange={setPopupOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 text-[11px] font-extrabold text-amber-700 dark:text-amber-300 mb-1">
              <Sparkles className="size-3.5" />
              {offer.badgeText}
            </div>
            <DialogTitle className="text-xl font-black">{displayPopupTitle}</DialogTitle>
            <DialogDescription className="text-sm">{displayPopupSubtitle}</DialogDescription>
          </DialogHeader>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-900 p-4 space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                BGOS Starter Offer
              </span>
              <span className="text-xs font-semibold text-muted-foreground line-through">
                Reg. {displayRegular}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-[#009F50]">{displayMainPrice}</span>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {displayPriceSuffix}
              </span>
            </div>
            <ul className="space-y-1.5 pt-1 text-xs text-slate-700 dark:text-slate-200">
              {offer.trialDays > 0 && (
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[#009F50] shrink-0" />
                  <span>{offer.trialDays}-Day Free Trial included first</span>
                </li>
              )}
              <li className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-[#009F50] shrink-0" />
                <span>Google Business Profile SEO, Reviews &amp; AI Chatbot</span>
              </li>
              {savingsPct > 0 && (
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[#009F50] shrink-0" />
                  <span>Save {savingsPct}% vs. standard {displayRegular} rate</span>
                </li>
              )}
            </ul>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setPopupOpen(false)}>
              Maybe Later
            </Button>
            <Button
              type="button"
              className="bg-[#009F50] hover:bg-[#008A45] text-white font-bold"
              onClick={() => {
                setPopupOpen(false);
                onOpenBilling();
              }}
            >
              Claim Offer Now <ArrowRight className="size-4 ml-1" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
