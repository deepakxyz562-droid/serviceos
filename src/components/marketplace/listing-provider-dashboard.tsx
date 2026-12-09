'use client';

/**
 * ListingProviderDashboard
 * ==========================
 * A simplified 2-tab dashboard for "listing only" providers
 * (signupMode = 'listing_only', listingTier = 'claimed_free'). These
 * providers don't have the CRM / paid features, so they see:
 *
 *   Tab 1 — Marketplace Page:
 *            • BusinessDetailsCard — edit core identity (business name,
 *              phone, email, category). These fields are NOT editable
 *              anywhere else for listing-only users (the standalone
 *              Settings page is hidden from them).
 *            • PublicHubTab — edit the public profile (cover image,
 *              tagline, description, city, hours, photos, FAQs, service
 *              areas, marketplace opt-in toggle).
 *   Tab 2 — Services: create/edit services shown on their marketplace page.
 *
 * Plus an upsell banner: "Want online bookings, quote inbox, and emergency
 * dispatch? Upgrade to the full CRM — 14-day free trial."
 *
 * The full 6-tab ProviderMarketplaceDashboard is for CRM-trial / paid
 * providers only.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Store,
  Zap,
  ArrowRight,
  Loader2,
  Check,
  Building2,
  Phone,
  Mail,
  Wrench,
  Info,
  ShieldCheck,
  Globe,
  MapPin,
  TrendingUp,
  Eye,
  MessageSquare,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { PublicHubTab } from '@/components/settings/public-hub-tab';
import { ServiceCatalogView } from '@/components/views/service-catalog-view';
import { VerificationComplianceSection } from '@/components/settings/sections/verification-compliance-section';
import { authFetch } from '@/lib/client-auth';
import { toast } from 'sonner';
import { cn, normalizeWebsiteUrl } from '@/lib/utils';
import {
  VERTICALS,
  getIndustriesByVertical,
  type Industry,
} from '@/lib/industry-catalog';

interface TenantSnapshot {
  id: string;
  name: string;
  industry: string | null;
  slug: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  address: string | null;
  description: string | null;
  emergencyServiceAvailable: boolean;
  website: string | null;
  marketplaceOptIn: boolean;
  growthStats?: {
    profileViews30d: number;
    googleViews30d: number;
    enquiries30d: number;
  };
}

const COUNTRY_OPTIONS = [
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'CA', label: 'Canada' },
  { code: 'AU', label: 'Australia' },
  { code: 'IN', label: 'India' },
  { code: 'NZ', label: 'New Zealand' },
  { code: 'IE', label: 'Ireland' },
];

export interface ListingProviderDashboardProps {
  hideHeader?: boolean;
  className?: string;
}

export function ListingProviderDashboard({ hideHeader = false, className }: ListingProviderDashboardProps = {}) {
  const [tab, setTab] = useState('page');
  const auth = useAppStore((s) => s.auth);
  const setCurrentView = useAppStore((s) => s.setCurrentView);

  // Fetch a fresh tenant snapshot so BusinessDetailsCard edits current data.
  // (PublicHubTab manages its own city + marketplaceOptIn state internally;
  //  this snapshot feeds the BusinessDetailsCard: name, phone, email, industry.)
  const [tenantSnap, setTenantSnap] = useState<TenantSnapshot | null>(null);
  const [loadingSnap, setLoadingSnap] = useState(true);
  const [snapError, setSnapError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoadingSnap(true);
    setSnapError(null);
    try {
      const endpoint = auth?.tenant?.id
        ? `/api/tenants/${auth.tenant.id}`
        : '/api/tenants/me';
      const res = await authFetch(endpoint);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to load business settings');
      }
      const raw = await res.json();
      const data = raw?.tenant ?? raw;
      if (!data?.id) {
        throw new Error('Tenant record not found');
      }
      setTenantSnap({
        id: data.id,
        name: data.name || '',
        industry: data.industry || null,
        slug: data.slug || '',
        phone: data.phone || null,
        email: data.email || null,
        city: data.city || null,
        state: data.state || null,
        postalCode: data.postalCode || null,
        country: data.country || null,
        address: data.address || null,
        description: data.description || null,
        emergencyServiceAvailable: Boolean(data.emergencyServiceAvailable),
        website: data.website || null,
        marketplaceOptIn: data.marketplaceOptIn ?? true,
        growthStats: data.growthStats,
      });
    } catch (err) {
      setSnapError(err instanceof Error ? err.message : 'Failed to load business settings');
    } finally {
      setLoadingSnap(false);
    }
  }, [auth?.tenant?.id]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  return (
    <div className={cn('space-y-6 w-full', !hideHeader && 'p-3 sm:p-4 lg:p-6', className)}>
      {/* Header */}
      {!hideHeader && (
        <div className="flex items-start gap-3 flex-wrap">
          <div className="flex items-center justify-center size-10 rounded-lg bg-emerald-600 shadow-sm shadow-emerald-500/20 shrink-0">
            <Store className="size-5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold tracking-tight">Marketplace</h1>
              <Badge variant="outline" className="text-emerald-700 border-emerald-300 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-400 dark:border-emerald-800">
                Free Listing
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Manage your public marketplace page. Customers can find you and call you directly.
            </p>
          </div>
        </div>
      )}

      {/* Upsell banner */}
      <Card className="border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/30 dark:border-emerald-900/40">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="size-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Zap className="size-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-emerald-900 dark:text-emerald-100">
              Get more customers with the full CRM
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
              Online bookings, quote inbox, emergency dispatch, AI Receptionist, invoicing & more. 14-day free trial, no credit card.
            </p>
          </div>
          <Button
            className="bg-emerald-600 hover:bg-emerald-700 gap-1.5 shrink-0"
            onClick={() => setCurrentView('billing')}
          >
            Upgrade to CRM <ArrowRight className="size-4" />
          </Button>
        </CardContent>
      </Card>

      {/* Business Growth Summary (Last 30 Days) */}
      {tenantSnap && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <TrendingUp className="size-4 text-emerald-600" />
                <CardTitle className="text-sm font-semibold">Business Growth (Last 30 Days)</CardTitle>
              </div>
              {(!tenantSnap.city || !tenantSnap.website || !tenantSnap.description) && (
                <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  Complete city, website &amp; description below to improve ranking
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Eye className="size-3.5 text-emerald-600" />
                Profile Views (30d)
              </div>
              <div className="mt-1 text-xl font-bold">
                {tenantSnap.growthStats?.profileViews30d ?? 0}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {tenantSnap.growthStats?.googleViews30d ?? 0} from Google Search
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <MessageSquare className="size-3.5 text-emerald-600" />
                Enquiries &amp; Leads (30d)
              </div>
              <div className="mt-1 text-xl font-bold">
                {tenantSnap.growthStats?.enquiries30d ?? 0}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Direct customer leads tracked
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Store className="size-3.5 text-emerald-600" />
                Marketplace Status
              </div>
              <div className="mt-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                {tenantSnap.marketplaceOptIn ? 'Listed & Active' : 'Public Page Only'}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Keep profile details &amp; hours current
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="page" className="gap-1.5">
            <Store className="size-3.5" /> Marketplace Page
          </TabsTrigger>
          <TabsTrigger value="services" className="gap-1.5">
            <Wrench className="size-3.5" /> Services
          </TabsTrigger>
          <TabsTrigger value="verification" className="gap-1.5">
            <ShieldCheck className="size-3.5" /> Verification
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Marketplace Page
            • BusinessDetailsCard — core identity (name/phone/email/category)
            • PublicHubTab — public profile content (city, opt-in, images, etc.) */}
        <TabsContent value="page" className="mt-4 space-y-4">
          {loadingSnap && !tenantSnap ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin mr-2" /> Loading…
            </div>
          ) : tenantSnap ? (
            <>
              <BusinessDetailsCard
                key={[
                  tenantSnap.id,
                  tenantSnap.name,
                  tenantSnap.phone,
                  tenantSnap.email,
                  tenantSnap.industry,
                  tenantSnap.city || '',
                  tenantSnap.state || '',
                  tenantSnap.postalCode || '',
                  tenantSnap.country || '',
                  tenantSnap.address || '',
                  tenantSnap.description || '',
                  String(tenantSnap.emergencyServiceAvailable),
                  tenantSnap.website || '',
                ].join('|')}
                tenant={tenantSnap}
                onSaved={loadSnapshot}
              />
              <PublicHubTab
                tenantId={tenantSnap.id}
                industry={tenantSnap.industry || ''}
                slug={tenantSnap.slug}
                onSaved={loadSnapshot}
                isListingOnly
              />
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-3">
              <p className="text-sm">{snapError || 'Unable to load marketplace page settings.'}</p>
              <Button variant="outline" size="sm" onClick={() => void loadSnapshot()}>
                Retry
              </Button>
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Services — listing-only users can create/edit services.
            Services appear on their public marketplace page. They are NOT
            bookable until the user upgrades to CRM (the booking panel only
            renders for claimed + valid-subscription tenants). This lets
            listing users showcase what they offer without receiving online
            bookings. */}
        <TabsContent value="services" className="mt-4">
          <Card className="mb-3 border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/30">
            <CardContent className="p-3 flex items-start gap-2.5">
              <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-blue-900 dark:text-blue-100">
                  Services you add appear on your public marketplace page.
                </p>
                <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                  Online booking is disabled on the free plan — customers will call you to book. Upgrade to CRM to enable online bookings and quote requests.
                </p>
              </div>
            </CardContent>
          </Card>
          <ServiceCatalogView />
        </TabsContent>

        {/* Tab 3: Verification — lets listing-only users complete marketplace
            eligibility requirements (insurance, licence, KYC, payment setup). */}
        <TabsContent value="verification" className="mt-4">
          {loadingSnap && !tenantSnap ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin mr-2" /> Loading…
            </div>
          ) : tenantSnap ? (
            <VerificationComplianceSection tenantId={tenantSnap.id} />
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-3">
              <p className="text-sm">{snapError || 'Unable to load verification settings.'}</p>
              <Button variant="outline" size="sm" onClick={() => void loadSnapshot()}>
                Retry
              </Button>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── Business Details Card ─────────────────────────────────────────────────────
// Compact editor for the 4 core-identity fields that are NOT covered by
// PublicHubTab: business name, phone, email, category/industry.
//
// (city + marketplace-opt-in are intentionally excluded here because they are
//  already editable inside PublicHubTab's "Location & Service Areas" and
//  "Public Business Hub" sections — duplicating them would cause two forms
//  to fight over the same fields on save.)

function BusinessDetailsCard({
  tenant,
  onSaved,
}: {
  tenant: TenantSnapshot;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(tenant.name);
  const [phone, setPhone] = useState(tenant.phone || '');
  const [email, setEmail] = useState(tenant.email || '');
  const [industry, setIndustry] = useState(tenant.industry || '');
  const [city, setCity] = useState(tenant.city || '');
  const [state, setState] = useState(tenant.state || '');
  const [postalCode, setPostalCode] = useState(tenant.postalCode || '');
  const [country, setCountry] = useState(tenant.country || 'US');
  const [address, setAddress] = useState(tenant.address || '');
  const [description, setDescription] = useState(tenant.description || '');
  const [emergencyServiceAvailable, setEmergencyServiceAvailable] = useState(
    Boolean(tenant.emergencyServiceAvailable),
  );
  const [website, setWebsite] = useState(tenant.website || '');

  const industriesByVertical = (() => {
    const map: Record<string, Industry[]> = {};
    for (const v of VERTICALS) {
      map[v.id] = getIndustriesByVertical(v.id);
    }
    return map;
  })();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      toast.error('Business name and phone are required');
      return;
    }
    const normalizedWebsite = normalizeWebsiteUrl(website);
    if (website.trim() && !normalizedWebsite) {
      toast.error('Please enter a valid website URL (e.g. https://example.com)');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(`/api/tenants/${tenant.id}?XTransformPort=3000`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          industry,
          city: city.trim() || null,
          state: state.trim() || null,
          postalCode: postalCode.trim() || null,
          country: country.trim() || 'US',
          address: address.trim() || null,
          description: description.trim() || null,
          emergencyServiceAvailable,
          website: normalizedWebsite,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save business details');
        setSaving(false);
        return;
      }
      toast.success('Business details saved');
      onSaved();
    } catch {
      toast.error('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Business details</CardTitle>
        <CardDescription>
          Your name, phone, email, and category. These power your &ldquo;Call now&rdquo; button and public URL.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          {/* Business name */}
          <div className="space-y-1.5">
            <Label htmlFor="lpd-name" className="flex items-center gap-1.5">
              <Building2 className="size-3.5 text-muted-foreground" />
              Business name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="lpd-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          {/* Category / Industry */}
          <div className="space-y-1.5">
            <Label htmlFor="lpd-industry">Category</Label>
            <Select value={industry} onValueChange={setIndustry}>
              <SelectTrigger id="lpd-industry">
                <SelectValue placeholder="Select your trade / industry" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {VERTICALS.map((v) => {
                  const items = industriesByVertical[v.id] || [];
                  if (items.length === 0) return null;
                  return (
                    <div key={v.id}>
                      <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {v.name}
                      </div>
                      {items.map((ind) => (
                        <SelectItem key={ind.id} value={ind.id}>
                          {ind.name}
                        </SelectItem>
                      ))}
                    </div>
                  );
                })}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              Sets the first part of your public URL: <code className="text-[10px]">/{industry || 'industry'}/{tenant.city || 'city'}/{tenant.slug}</code>
            </p>
          </div>

          {/* Phone + Email */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="lpd-phone" className="flex items-center gap-1.5">
                <Phone className="size-3.5 text-muted-foreground" />
                Phone <span className="text-destructive">*</span>
              </Label>
              <Input
                id="lpd-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <p className="text-[11px] text-muted-foreground">
                Shown as your &ldquo;Call now&rdquo; button on the marketplace.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lpd-email" className="flex items-center gap-1.5">
                <Mail className="size-3.5 text-muted-foreground" />
                Email
              </Label>
              <Input
                id="lpd-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          {/* City + Website */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="lpd-city" className="flex items-center gap-1.5">
                <MapPin className="size-3.5 text-muted-foreground" />
                City
              </Label>
              <Input
                id="lpd-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Dundee"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lpd-website" className="flex items-center gap-1.5">
                <Globe className="size-3.5 text-muted-foreground" />
                Website
              </Label>
              <Input
                id="lpd-website"
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.com"
              />
            </div>
          </div>

          {/* Street Address */}
          <div className="space-y-1.5">
            <Label htmlFor="lpd-address">Street Address</Label>
            <Input
              id="lpd-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 121 London Road North, Merstham"
            />
          </div>

          {/* Region / State, Postal Code, Country */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="lpd-state">County / State / Region</Label>
              <Input
                id="lpd-state"
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="e.g. Surrey or TX"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lpd-postal-code">Postal / ZIP Code</Label>
              <Input
                id="lpd-postal-code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="e.g. RH1 3AL"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lpd-country">Country</Label>
              <Select value={country} onValueChange={setCountry}>
                <SelectTrigger id="lpd-country">
                  <SelectValue placeholder="Select country" />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRY_OPTIONS.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.label}
                    </SelectItem>
                  ))}
                  {country && !COUNTRY_OPTIONS.some((c) => c.code === country) && (
                    <SelectItem value={country}>{country}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* About / Business Description */}
          <div className="space-y-1.5">
            <Label htmlFor="lpd-description">About / Business Description</Label>
            <Textarea
              id="lpd-description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe your services, areas served, qualifications, and pricing transparency..."
            />
          </div>

          {/* Emergency Service Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="space-y-0.5">
              <Label htmlFor="lpd-emergency" className="text-sm font-medium cursor-pointer">
                24-Hour / Emergency Service Available
              </Label>
              <p className="text-xs text-muted-foreground">
                Displays emergency availability in Quick Facts on your public listing.
              </p>
            </div>
            <Switch
              id="lpd-emergency"
              checked={emergencyServiceAvailable}
              onCheckedChange={setEmergencyServiceAvailable}
            />
          </div>

          {/* Save */}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="submit" disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
              {saving ? (
                <><Loader2 className="size-4 animate-spin mr-2" /> Saving…</>
              ) : (
                <><Check className="size-4 mr-2" /> Save details</>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default ListingProviderDashboard;
