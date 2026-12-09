'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Sparkles, Loader2, Save, Tag } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { authFetch } from '@/lib/api';
import type { BgosLaunchOfferConfig, BgosLaunchOfferResolved } from '@/lib/bgos-launch-offer';

export function BgosLaunchOfferCard() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<BgosLaunchOfferConfig | null>(null);

  const { data, isLoading } = useQuery<{ offer: BgosLaunchOfferResolved }>({
    queryKey: ['superadmin-bgos-launch-offer'],
    queryFn: async () => {
      const res = await authFetch('/api/superadmin/bgos-launch-offer');
      if (!res.ok) throw new Error('Failed to load BGOS launch offer');
      return res.json();
    },
  });

  useEffect(() => {
    if (data?.offer && !draft) {
      setDraft(data.offer);
    }
  }, [data?.offer, draft]);

  const saveMutation = useMutation({
    mutationFn: async (payload: BgosLaunchOfferConfig) => {
      const res = await authFetch('/api/superadmin/bgos-launch-offer', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Failed to save BGOS launch offer');
      return json as { offer: BgosLaunchOfferResolved };
    },
    onSuccess: (res) => {
      setDraft(res.offer);
      queryClient.setQueryData(['superadmin-bgos-launch-offer'], { offer: res.offer });
      toast.success('BGOS launch offer & app banner updated');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Could not update launch offer');
    },
  });

  if (isLoading || !draft) {
    return (
      <Card className="card-shadow">
        <CardContent className="p-5 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading BGOS Launch Offer &amp; In-App Banner settings…
        </CardContent>
      </Card>
    );
  }

  const applyPreset = (preset: '333_3mo' | '111_1mo' | '499_anchor') => {
    if (preset === '333_3mo') {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              enabled: true,
              regularPriceInr: 999,
              trialDays: 7,
              introOfferEnabled: true,
              introPriceInr: 333,
              introMonths: 3,
              ongoingPriceInr: 499,
              badgeText: 'LIMITED-TIME LAUNCH OFFER',
              headline: '7 Days Free + ₹333 Intro Offer',
              subheadline: 'Regular ₹999/mo · Lock in ₹499/mo after intro offer',
              popupTitle: 'Special Business Growth Offer',
              popupSubtitle:
                'Start with 7 Days Free, then unlock 3 months of BGOS Starter for ₹333 (Reg. ₹999/mo). Continue at ₹499/mo before this offer ends.',
            }
          : prev,
      );
    } else if (preset === '111_1mo') {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              enabled: true,
              regularPriceInr: 999,
              trialDays: 7,
              introOfferEnabled: true,
              introPriceInr: 111,
              introMonths: 1,
              ongoingPriceInr: 499,
              badgeText: 'FIRST MONTH SPECIAL OFFER',
              headline: '7 Days Free + ₹111 First Month',
              subheadline: 'Regular ₹999/mo · Continues at ₹499/mo after 1st month',
              popupTitle: 'Launch Offer: First Month at ₹111',
              popupSubtitle:
                'Try BGOS free for 7 days, pay only ₹111 for your first month (Reg. ₹999/mo), then continue at ₹499/mo while this offer is live.',
            }
          : prev,
      );
    } else {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              enabled: true,
              regularPriceInr: 999,
              trialDays: 7,
              introOfferEnabled: false,
              ongoingPriceInr: 499,
              badgeText: 'LAUNCH DISCOUNT ACTIVE',
              headline: '7 Days Free + 50% Launch Off',
              subheadline: 'Regular ₹999/mo · Now ₹499/mo for early adopters',
              popupTitle: 'Save 50% on BGOS Starter',
              popupSubtitle:
                'Start your 7-day free trial and lock in ₹499/mo instead of the regular ₹999/mo price.',
            }
          : prev,
      );
    }
  };

  return (
    <Card className="card-shadow border-emerald-500/25">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-emerald-600" />
              <CardTitle className="text-base">
                BGOS Anchored Pricing, Trial Offer &amp; In-App Sales Banner
              </CardTitle>
              <Badge variant={draft.enabled ? 'default' : 'secondary'}>
                {draft.enabled ? 'Offer Live' : 'Reverted to ₹999'}
              </Badge>
            </div>
            <CardDescription className="mt-1">
              Controls anchored regular pricing (e.g. ₹999/mo), intro offer checkout (₹111 / ₹333),
              and the live banner &amp; pop-up shown on BGOS Web &amp; Mobile.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="bgos-offer-enabled" className="text-xs font-medium">
              Offer Active
            </Label>
            <Switch
              id="bgos-offer-enabled"
              checked={draft.enabled}
              onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked })}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => applyPreset('333_3mo')}>
            <Tag className="size-3.5 mr-1.5" />
            Preset: ₹999 → 7d Free + ₹333 (3 Mo) → ₹499/mo
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => applyPreset('111_1mo')}>
            <Tag className="size-3.5 mr-1.5" />
            Preset: ₹999 → 7d Free + ₹111 (1 Mo) → ₹499/mo
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => applyPreset('499_anchor')}>
            <Tag className="size-3.5 mr-1.5" />
            Preset: ₹999 → ₹499/mo (No Intro)
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Regular Price (₹/mo)</Label>
            <Input
              type="number"
              value={draft.regularPriceInr}
              onChange={(e) => setDraft({ ...draft, regularPriceInr: Number(e.target.value) || 999 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Free Trial (Days)</Label>
            <Input
              type="number"
              value={draft.trialDays}
              onChange={(e) => setDraft({ ...draft, trialDays: Number(e.target.value) || 0 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Intro Price (₹)</Label>
            <Input
              type="number"
              disabled={!draft.introOfferEnabled}
              value={draft.introPriceInr}
              onChange={(e) => setDraft({ ...draft, introPriceInr: Number(e.target.value) || 333 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Intro Months</Label>
            <Input
              type="number"
              disabled={!draft.introOfferEnabled}
              value={draft.introMonths}
              onChange={(e) => setDraft({ ...draft, introMonths: Number(e.target.value) || 1 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Ongoing Rate (₹/mo)</Label>
            <Input
              type="number"
              value={draft.ongoingPriceInr}
              onChange={(e) => setDraft({ ...draft, ongoingPriceInr: Number(e.target.value) || 499 })}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="space-y-1">
            <Label className="text-xs">Intl Regular ($/mo)</Label>
            <Input
              type="number"
              value={draft.regularPriceUsd}
              onChange={(e) => setDraft({ ...draft, regularPriceUsd: Number(e.target.value) || 19 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Intl Price ($/mo)</Label>
            <Input
              type="number"
              value={draft.ongoingPriceUsd}
              onChange={(e) => setDraft({ ...draft, ongoingPriceUsd: Number(e.target.value) || 16 })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Intl Headline</Label>
            <Input
              value={draft.usdHeadline}
              onChange={(e) => setDraft({ ...draft, usdHeadline: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Intl Subheadline</Label>
            <Input
              value={draft.usdSubheadline}
              onChange={(e) => setDraft({ ...draft, usdSubheadline: e.target.value })}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="flex items-center gap-2 text-xs font-medium">
            <Switch
              checked={draft.introOfferEnabled}
              onCheckedChange={(checked) => setDraft({ ...draft, introOfferEnabled: checked })}
            />
            Enable Intro Offer Checkout
          </label>
          <label className="flex items-center gap-2 text-xs font-medium">
            <Switch
              checked={draft.showBanner}
              onCheckedChange={(checked) => setDraft({ ...draft, showBanner: checked })}
            />
            Show Top Sales Banner
          </label>
          <label className="flex items-center gap-2 text-xs font-medium">
            <Switch
              checked={draft.showPopupOnHome}
              onCheckedChange={(checked) => setDraft({ ...draft, showPopupOnHome: checked })}
            />
            Show Offer Pop-up Modal
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Badge Text</Label>
            <Input
              value={draft.badgeText}
              onChange={(e) => setDraft({ ...draft, badgeText: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Banner Headline</Label>
            <Input
              value={draft.headline}
              onChange={(e) => setDraft({ ...draft, headline: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Banner Subheadline</Label>
            <Input
              value={draft.subheadline}
              onChange={(e) => setDraft({ ...draft, subheadline: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Pop-up Title</Label>
            <Input
              value={draft.popupTitle}
              onChange={(e) => setDraft({ ...draft, popupTitle: e.target.value })}
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Pop-up Description</Label>
          <Textarea
            rows={2}
            value={draft.popupSubtitle}
            onChange={(e) => setDraft({ ...draft, popupSubtitle: e.target.value })}
          />
        </div>

        {/* Live Preview of Mobile/Web Offer Banner */}
        <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500 text-white">
                {draft.badgeText}
              </span>
              <span className="text-xs line-through text-muted-foreground">
                ₹{draft.regularPriceInr}/mo
              </span>
            </div>
            <p className="text-sm font-bold text-foreground">{draft.headline}</p>
            <p className="text-xs text-muted-foreground">{draft.subheadline}</p>
          </div>
          <Button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate(draft)}
          >
            {saveMutation.isPending ? (
              <Loader2 className="size-4 animate-spin mr-1.5" />
            ) : (
              <Save className="size-4 mr-1.5" />
            )}
            Save Launch Offer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
