'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  QrCode,
  Printer,
  Download,
  Share2,
  Sparkles,
  Loader2,
  Palette,
  Check,
  Star,
  Gift,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';

interface LoyaltyVisitor {
  customerId: string;
  name: string;
  phone: string;
  stamps: number;
  stampsRequired: number;
  visitCount: number;
  daysSinceLastVisit?: number | null;
  isRegular?: boolean;
  isLapsed14d?: boolean;
  activeCoupons: Array<{ code: string; rewardTitle: string; status: string }>;
}

interface LoyaltySummary {
  totalMembers: number;
  totalVisits: number;
  repeatVisitors: number;
  regularsCount?: number;
  lapsed14dCount?: number;
  activeCouponsCount: number;
}

interface StandeeTemplate {
  id: string;
  name: string;
  themeColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  cardBorder: string;
}

interface StandeeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessName?: string;
}

export function GbpStandeeModal({ open, onOpenChange, businessName }: StandeeModalProps) {
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Standee data
  const [standeeData, setStandeeData] = useState<{
    businessName: string;
    tagline: string;
    rating: number;
    totalReviews: number;
    phone: string;
    address: string;
    reviewUrl: string;
    smartReviewUrl?: string;
    directReviewUrl?: string;
    reviewMode?: 'ai' | 'direct';
    qrDataUrl: string;
    defaultSvg: string;
    templates: StandeeTemplate[];
    sizes: Array<{ id: string; name: string }>;
  } | null>(null);

  // Customization
  const [selectedTemplateId, setSelectedTemplateId] = useState('google_verified');
  const [selectedSize, setSelectedSize] = useState<'a5' | 'table_tent' | 'square_badge'>('a5');
  const [qrTarget, setQrTarget] = useState<'review' | 'checkin' | 'store' | 'page' | 'maps'>('review');
  const [reviewMode, setReviewMode] = useState<'ai' | 'direct'>('ai');
  const [headline, setHeadline] = useState('Scan to Review Us on Google');
  const [subheadline, setSubheadline] = useState('Your feedback helps our local team grow!');
  const [showRating, setShowRating] = useState(true);
  const [showContact, setShowContact] = useState(true);

  // Current preview SVG
  const [previewSvg, setPreviewSvg] = useState<string>('');
  const [printableHtml, setPrintableHtml] = useState<string>('');

  // Studio Tab + Counter Loyalty State
  const [studioTab, setStudioTab] = useState<'standee' | 'loyalty'>('standee');
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true);
  const [stampsRequired, setStampsRequired] = useState(5);
  const [rewardTitle, setRewardTitle] = useState('Special Loyalty Reward on 5th Visit');
  const [reviewPromptMinVisits, setReviewPromptMinVisits] = useState(3);
  const [showIgFollow, setShowIgFollow] = useState(true);
  const [showGoogleReview, setShowGoogleReview] = useState(true);
  const [showWhatsappChat, setShowWhatsappChat] = useState(true);
  const [sendWhatsappReceipt, setSendWhatsappReceipt] = useState(true);
  const [savingLoyalty, setSavingLoyalty] = useState(false);
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);
  const [visitorFilter, setVisitorFilter] = useState<'all' | 'regulars' | 'lapsed' | 'coupons'>('all');
  const [loyaltySummary, setLoyaltySummary] = useState<LoyaltySummary | null>(null);
  const [loyaltyVisitors, setLoyaltyVisitors] = useState<LoyaltyVisitor[]>([]);

  const loadLoyaltyData = async () => {
    try {
      const res = await authFetch('/api/bgos/loyalty');
      if (!res.ok) return;
      const d = await res.json();
      if (d?.loyaltyConfig) {
        setLoyaltyEnabled(d.loyaltyConfig.enabled !== false);
        setStampsRequired(Number(d.loyaltyConfig.stampsRequired || 5));
        setRewardTitle(String(d.loyaltyConfig.rewardTitle || 'Special Loyalty Reward on 5th Visit'));
        setReviewPromptMinVisits(Number(d.loyaltyConfig.reviewPromptMinVisits || 3));
        setShowIgFollow(d.loyaltyConfig.showInstagramFollow !== false);
        setShowGoogleReview(d.loyaltyConfig.showGoogleReview !== false);
        setShowWhatsappChat(d.loyaltyConfig.showWhatsappChat !== false);
        setSendWhatsappReceipt(d.loyaltyConfig.sendWhatsappReceipt !== false);
      }
      if (d?.summary) setLoyaltySummary(d.summary);
      if (Array.isArray(d?.visitors)) setLoyaltyVisitors(d.visitors);
    } catch {}
  };

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [res] = await Promise.all([
        authFetch('/api/bgos/qr/standee'),
        loadLoyaltyData(),
      ]);
      if (!res.ok) throw new Error('Failed to load standee studio');
      const data = await res.json();
      setStandeeData(data);
      if (data.reviewMode === 'direct' || data.reviewMode === 'ai') {
        setReviewMode(data.reviewMode);
      }
      setPreviewSvg(data.defaultSvg || '');
    } catch (err: unknown) {
      toast.error('Could not load standee details.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveLoyalty = async () => {
    setSavingLoyalty(true);
    try {
      const res = await authFetch('/api/bgos/workspace', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingPageConfig: {
            loyaltyConfig: {
              enabled: loyaltyEnabled,
              stampsRequired: Math.min(20, Math.max(2, Number(stampsRequired) || 5)),
              rewardTitle: rewardTitle.trim() || 'Special Loyalty Reward',
              reviewPromptMinVisits: Math.min(20, Math.max(1, Number(reviewPromptMinVisits) || 3)),
              showStampCard: true,
              showInstagramFollow: showIgFollow,
              showGoogleReview,
              showWhatsappChat,
              sendWhatsappReceipt,
            },
          },
        }),
      });
      if (!res.ok) throw new Error('Failed');
      toast.success('Digital Stamp Card & review rules saved!');
      await loadLoyaltyData();
    } catch {
      toast.error('Could not save loyalty settings.');
    } finally {
      setSavingLoyalty(false);
    }
  };

  const handleRedeemCoupon = async (customerId: string, code: string) => {
    setRedeemingCode(code);
    try {
      const res = await authFetch('/api/bgos/loyalty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'redeem', customerId, code }),
      });
      if (!res.ok) throw new Error('Failed');
      toast.success(`Coupon ${code} redeemed!`);
      await loadLoyaltyData();
    } catch {
      toast.error('Could not redeem coupon.');
    } finally {
      setRedeemingCode(null);
    }
  };

  useEffect(() => {
    if (open) {
      loadInitialData();
    }
  }, [open]);

  // Re-generate preview when options change
  useEffect(() => {
    if (!open || !standeeData) return;

    const timer = setTimeout(async () => {
      try {
        const res = await authFetch('/api/bgos/qr/standee', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target: qrTarget,
            templateId: selectedTemplateId,
            size: selectedSize,
            reviewMode,
            saveReviewMode: true,
            headline,
            subheadline,
            showRating,
            showContact,
          }),
        });
        if (res.ok) {
          const result = await res.json();
          if (result.svg) setPreviewSvg(result.svg);
          if (result.html) setPrintableHtml(result.html);
        }
      } catch {}
    }, 250);

    return () => clearTimeout(timer);
  }, [qrTarget, selectedTemplateId, selectedSize, reviewMode, headline, subheadline, showRating, showContact, open, standeeData]);

  const handlePrint = () => {
    if (!printableHtml && !previewSvg) {
      toast.error('Standee not ready yet.');
      return;
    }

    const htmlToPrint = printableHtml || `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;">${previewSvg}</body></html>`;
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(htmlToPrint);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 500);
      toast.success('Print window opened!');
    } else {
      toast.error('Pop-up blocked. Please allow pop-ups to print standees.');
    }
  };

  const handleDownloadSvg = () => {
    if (!previewSvg) return;
    const blob = new Blob([previewSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(standeeData?.businessName || 'google-review').toLowerCase().replace(/\s+/g, '-')}-standee.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('Print-ready SVG downloaded.');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl p-6 sm:p-7">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <QrCode className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Printable QR Standee Studio
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Design countertop table tents and review stickers featuring your verified live Google rating.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {loading && !standeeData ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            <Tabs value={studioTab} onValueChange={(v) => setStudioTab(v as 'standee' | 'loyalty')}>
              <TabsList className="grid w-full grid-cols-2 rounded-xl bg-slate-100 p-1">
                <TabsTrigger value="standee" className="gap-1.5 rounded-lg text-xs font-semibold">
                  <QrCode className="size-3.5" />
                  QR Standee Studio
                </TabsTrigger>
                <TabsTrigger value="loyalty" className="gap-1.5 rounded-lg text-xs font-semibold">
                  <Gift className="size-3.5" />
                  Stamp Card &amp; Repeat Visitors ({loyaltySummary?.totalMembers || 0})
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {studioTab === 'loyalty' ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
                {/* Loyalty Rules Config */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 md:col-span-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Digital Stamp Card Rules</p>
                      <p className="text-[11px] text-slate-500">
                        Place Counter Rewards QR beside your UPI QR
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={loyaltyEnabled}
                      onChange={(e) => setLoyaltyEnabled(e.target.checked)}
                      className="size-4 rounded border-slate-300 text-primary"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Stamps for Reward</label>
                      <Input
                        type="number"
                        min={2}
                        max={20}
                        value={stampsRequired}
                        onChange={(e) => setStampsRequired(Number(e.target.value) || 5)}
                        className="mt-1 h-8 rounded-lg bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Review Prompt Visit #</label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        value={reviewPromptMinVisits}
                        onChange={(e) => setReviewPromptMinVisits(Number(e.target.value) || 3)}
                        className="mt-1 h-8 rounded-lg bg-white text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">Reward Title</label>
                    <Input
                      value={rewardTitle}
                      onChange={(e) => setRewardTitle(e.target.value)}
                      placeholder="e.g. Free Coffee / ₹200 Off on 5th Visit"
                      className="mt-1 h-8 rounded-lg bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs">
                    <label className="flex cursor-pointer items-center justify-between">
                      <span>Show WhatsApp Chat Button</span>
                      <input type="checkbox" checked={showWhatsappChat} onChange={(e) => setShowWhatsappChat(e.target.checked)} />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between">
                      <span>Show Instagram Follow</span>
                      <input type="checkbox" checked={showIgFollow} onChange={(e) => setShowIgFollow(e.target.checked)} />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between">
                      <span>Nudge Google Review (Visit {reviewPromptMinVisits}+)</span>
                      <input type="checkbox" checked={showGoogleReview} onChange={(e) => setShowGoogleReview(e.target.checked)} />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between">
                      <span>Auto-Send WhatsApp Stamp Receipt</span>
                      <input type="checkbox" checked={sendWhatsappReceipt} onChange={(e) => setSendWhatsappReceipt(e.target.checked)} />
                    </label>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveLoyalty}
                    disabled={savingLoyalty}
                    className="w-full rounded-xl text-xs font-semibold"
                  >
                    {savingLoyalty ? 'Saving...' : 'Save Stamp Card Rules'}
                  </Button>
                </div>

                {/* Visitor Analytics & Coupon Redemption */}
                <div className="space-y-3 md:col-span-7">
                  <div className="grid grid-cols-4 gap-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-center">
                      <p className="text-sm font-bold text-slate-900">{loyaltySummary?.totalVisits || 0}</p>
                      <p className="text-[10px] text-slate-500">Total Scans</p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-center">
                      <p className="text-sm font-bold text-emerald-700">{loyaltySummary?.regularsCount || 0}</p>
                      <p className="text-[10px] text-emerald-700">Regulars (3+)</p>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 text-center">
                      <p className="text-sm font-bold text-amber-800">{loyaltySummary?.lapsed14dCount || 0}</p>
                      <p className="text-[10px] text-amber-800">Not Returned</p>
                    </div>
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-center">
                      <p className="text-sm font-bold text-indigo-700">{loyaltySummary?.activeCouponsCount || 0}</p>
                      <p className="text-[10px] text-indigo-700">Coupons</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'All Visitors' },
                        { id: 'regulars', label: 'Regulars (3+)' },
                        { id: 'lapsed', label: 'Not Returned (14d+)' },
                        { id: 'coupons', label: 'Coupons Ready' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setVisitorFilter(f.id)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          visitorFilter === f.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-[290px] space-y-2 overflow-y-auto pr-1">
                    {loyaltyVisitors
                      .filter((v) => {
                        if (visitorFilter === 'regulars') return v.isRegular;
                        if (visitorFilter === 'lapsed') return v.isLapsed14d;
                        if (visitorFilter === 'coupons') return v.activeCoupons.length > 0;
                        return true;
                      })
                      .map((v) => (
                        <div
                          key={v.customerId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-slate-900">{v.name}</span>
                              {v.isRegular && (
                                <Badge variant="secondary" className="bg-emerald-100 px-1.5 py-0 text-[10px] text-emerald-800">
                                  Regular
                                </Badge>
                              )}
                              {v.isLapsed14d && (
                                <Badge variant="secondary" className="bg-amber-100 px-1.5 py-0 text-[10px] text-amber-800">
                                  {v.daysSinceLastVisit}d ago
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {v.phone} • {v.visitCount} visit{v.visitCount === 1 ? '' : 's'} • {v.stamps}/{v.stampsRequired} stamps
                            </p>
                          </div>
                          {v.activeCoupons.length > 0 ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={redeemingCode === v.activeCoupons[0].code}
                              onClick={() => handleRedeemCoupon(v.customerId, v.activeCoupons[0].code)}
                              className="h-7 shrink-0 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold hover:bg-emerald-700"
                            >
                              {redeemingCode === v.activeCoupons[0].code
                                ? '...'
                                : `Redeem ${v.activeCoupons[0].code}`}
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    {loyaltyVisitors.length === 0 && (
                      <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                        <Users className="mx-auto mb-1.5 size-5 text-slate-400" />
                        No counter QR check-ins yet. Print the &quot;Counter Rewards &amp; Follow&quot; standee and place it beside your UPI QR!
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
          <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-12">
            {/* LEFT COLUMN: Controls & Settings */}
            <div className="space-y-4 md:col-span-6">
              {/* Theme Picker */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Palette className="size-3.5 text-primary" />
                  Design Theme
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(standeeData?.templates || []).map((t) => {
                    const isSelected = selectedTemplateId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTemplateId(t.id)}
                        className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs transition ${
                          isSelected
                            ? 'border-primary bg-primary/5 font-semibold text-primary ring-1 ring-primary'
                            : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <span
                          className="size-3.5 shrink-0 rounded-full"
                          style={{ backgroundColor: t.themeColor }}
                        />
                        <span className="truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* QR Destination */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">QR Destination</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      id: 'review' as const,
                      title: 'Google Review',
                      desc: 'Collect 5★ Google reviews',
                      headline: 'Scan to Review Us on Google',
                      subheadline: 'Your feedback helps our local team grow!',
                    },
                    {
                      id: 'checkin' as const,
                      title: 'Counter Rewards & Follow',
                      desc: 'Stamps + IG Follow + Review',
                      headline: 'Scan to Earn Rewards & Follow Us',
                      subheadline: 'Collect visit stamps, unlock coupons & follow on Instagram!',
                    },
                    {
                      id: 'store' as const,
                      title: 'Order & Offer QR',
                      desc: 'Digital menu, cart & promo code',
                      headline: 'Scan to View Menu & Order',
                      subheadline: 'Browse live menu, apply offer & order via COD or UPI!',
                    },
                    {
                      id: 'page' as const,
                      title: 'Book & Order Page',
                      desc: 'Services, catalog & AI chat',
                      headline: 'Scan to Book & Order Online',
                      subheadline: 'Browse services, products & chat instantly!',
                    },
                    {
                      id: 'maps' as const,
                      title: 'Google Maps',
                      desc: 'Directions & profile',
                      headline: 'Scan to Find Us on Google Maps',
                      subheadline: 'Directions, photos, hours & Google profile',
                    },
                  ].map((opt) => {
                    const active = qrTarget === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setQrTarget(opt.id);
                          setHeadline(opt.headline);
                          setSubheadline(opt.subheadline);
                        }}
                        className={`rounded-xl border p-2 text-left transition ${
                          active
                            ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className={`text-xs font-bold ${active ? 'text-emerald-800' : 'text-slate-800'}`}>
                          {opt.title}
                        </div>
                        <div className="text-[10px] text-slate-500 leading-snug">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scan Experience Mode */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-emerald-600" />
                  QR Scan Behavior
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      id: 'ai' as const,
                      title: 'AI 5★ Pre-Written',
                      desc: 'Auto-writes positive review + 1-tap Copy & Google',
                    },
                    {
                      id: 'direct' as const,
                      title: 'Direct Google Link',
                      desc: 'Opens blank Google Maps review popup directly',
                    },
                  ].map((opt) => {
                    const active = reviewMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setReviewMode(opt.id)}
                        className={`rounded-xl border p-2.5 text-left transition ${
                          active
                            ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className={`text-xs font-bold ${active ? 'text-emerald-800' : 'text-slate-800'}`}>
                          {opt.title}
                        </div>
                        <div className="text-[10px] text-slate-500 leading-snug mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Standee Size */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Print Size</label>
                <Tabs value={selectedSize} onValueChange={(v) => setSelectedSize(v as any)} className="w-full">
                  <TabsList className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-1">
                    <TabsTrigger value="a5" className="rounded-lg text-[11px] font-semibold">
                      A5 Standee
                    </TabsTrigger>
                    <TabsTrigger value="table_tent" className="rounded-lg text-[11px] font-semibold">
                      4×6 Table Tent
                    </TabsTrigger>
                    <TabsTrigger value="square_badge" className="rounded-lg text-[11px] font-semibold">
                      Sticker (100mm)
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>

              {/* Custom Headline & Subtitle */}
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Callout Headline</label>
                  <Input
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="Scan to Review Us on Google"
                    className="rounded-xl border-slate-200 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Subtitle Note</label>
                  <Input
                    value={subheadline}
                    onChange={(e) => setSubheadline(e.target.value)}
                    placeholder="Your feedback helps our team grow!"
                    className="rounded-xl border-slate-200 text-xs"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-slate-800">
                  <span className="flex items-center gap-1.5">
                    <Star className="size-3.5 text-amber-500 fill-amber-500" />
                    Show Verified Google Rating ({standeeData?.rating?.toFixed(1) || '5.0'} ★)
                  </span>
                  <input
                    type="checkbox"
                    checked={showRating}
                    onChange={(e) => setShowRating(e.target.checked)}
                    className="size-4 rounded border-slate-300 text-primary focus:ring-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-slate-800">
                  <span>Show Store Phone & Address</span>
                  <input
                    type="checkbox"
                    checked={showContact}
                    onChange={(e) => setShowContact(e.target.checked)}
                    className="size-4 rounded border-slate-300 text-primary focus:ring-primary"
                  />
                </label>
              </div>

              {/* Honest rating note */}
              <div className="rounded-xl border border-amber-200/70 bg-amber-50/60 p-2.5 text-[11px] leading-relaxed text-amber-800">
                <span className="font-bold">Honest Rating Guarantee:</span> BGOS prints your verified live Google rating ({standeeData?.rating?.toFixed(1)} ★ from {standeeData?.totalReviews} reviews). We never fabricate fake 5.0 badges.
              </div>
            </div>

            {/* RIGHT COLUMN: Live SVG Standee Preview */}
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-100/60 p-4 md:col-span-6">
              <span className="mb-2 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Live Standee Preview
              </span>
              <div
                className="max-h-[380px] w-full overflow-hidden rounded-xl border border-slate-300/80 bg-white shadow-md flex items-center justify-center p-2"
                dangerouslySetInnerHTML={{ __html: previewSvg }}
              />
              <span className="mt-2 text-[10px] text-slate-400">
                Rendered at vector 300 DPI for sharp countertop printing
              </span>
            </div>
          </div>
            )}
          </div>
        )}

        <DialogFooter className="mt-4 flex sm:justify-between items-center gap-2 border-t border-slate-100 pt-4">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs"
          >
            Close
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadSvg}
              className="gap-1.5 rounded-xl border-slate-200 text-xs font-semibold hover:bg-slate-50"
            >
              <Download className="size-3.5" />
              Download SVG
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={handlePrint}
              className="gap-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-xs hover:bg-primary/90"
            >
              <Printer className="size-3.5" />
              Print Standee
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
