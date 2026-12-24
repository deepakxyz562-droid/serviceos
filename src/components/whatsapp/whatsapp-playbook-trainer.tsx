'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Globe,
  List,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/client-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type {
  PlaybookFlowState,
  PlaybookTurnMessage,
  WhatsappBusinessPlaybook,
  WhatsappPlaybookItem,
} from '@/lib/whatsapp/business-flow-engine';

interface SimBubble {
  id: string;
  sender: 'customer' | 'bot';
  text: string;
  mediaUrl?: string;
  buttons?: Array<{ id: string; title: string }>;
  list?: PlaybookTurnMessage['interactiveList'];
}

export function WhatsAppPlaybookTrainer() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingCategory, setGeneratingCategory] = useState(false);
  const [searchingCategories, setSearchingCategories] = useState(false);
  const [syncingShopify, setSyncingShopify] = useState(false);
  const [syncingWoo, setSyncingWoo] = useState(false);
  const [syncingGbp, setSyncingGbp] = useState(false);
  const [crawlingUrl, setCrawlingUrl] = useState(false);

  const [playbook, setPlaybook] = useState<WhatsappBusinessPlaybook>({
    enabled: false,
    industry: 'local_business',
    currencySymbol: '₹',
    items: [],
  });
  const [categoryQuery, setCategoryQuery] = useState('');
  const [categoryResults, setCategoryResults] = useState<string[]>([]);
  const [counts, setCounts] = useState({ shopifyProducts: 0, woocommerceProducts: 0, gbpServices: 0, gbpMenuItems: 0 });

  const [shopifyDomain, setShopifyDomain] = useState('');
  const [shopifyToken, setShopifyToken] = useState('');
  const [wooUrl, setWooUrl] = useState('');
  const [wooKey, setWooKey] = useState('');
  const [wooSecret, setWooSecret] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');

  // New quick-add item form
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCategory, setNewCategory] = useState("Today's Special");
  const [newDuration, setNewDuration] = useState('30');

  // Simulator state
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simState, setSimState] = useState<PlaybookFlowState | null>(null);
  const [simOpenListId, setSimOpenListId] = useState<string | null>(null);
  const [simMessages, setSimMessages] = useState<SimBubble[]>([
    {
      id: 'sim_intro',
      sender: 'bot',
      text: 'Click "Test Hi" below or type a message to preview your customer WhatsApp experience live.',
    },
  ]);

  const loadPlaybook = useCallback(async () => {
    try {
      setLoading(true);
      const res = await authFetch('/api/whatsapp/playbook');
      if (res.ok) {
        const data = await res.json();
        if (data.playbook) {
          setPlaybook(data.playbook);
          setCategoryQuery(data.playbook.categoryLabel || data.activeCategory || '');
        } else if (data.activeCategory) {
          setCategoryQuery(data.activeCategory);
        }
        if (data.counts) setCounts(data.counts);
      }
    } catch {
      toast.error('Failed to load WhatsApp bot playbook');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlaybook();
  }, [loadPlaybook]);

  const handleSearchCategories = async (q: string) => {
    setCategoryQuery(q);
    if (q.trim().length < 2) {
      setCategoryResults([]);
      return;
    }
    try {
      setSearchingCategories(true);
      const res = await authFetch(`/api/gbp/categories?query=${encodeURIComponent(q.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setCategoryResults(Array.isArray(data.categories) ? data.categories.slice(0, 8) : []);
      }
    } catch {
      // Ignore transient typeahead errors
    } finally {
      setSearchingCategories(false);
    }
  };

  const handleGenerateForCategory = async (chosenCategory?: string) => {
    const targetCategory = (chosenCategory || categoryQuery || playbook.categoryLabel || '').trim();
    if (!targetCategory) {
      toast.error('Enter or pick your Google Business category first');
      return;
    }
    try {
      setGeneratingCategory(true);
      setCategoryResults([]);
      setCategoryQuery(targetCategory);
      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate_for_category', category: targetCategory }),
      });
      const data = await res.json();
      if (res.ok && data.playbook) {
        setPlaybook(data.playbook);
        toast.success(`Generated WhatsApp flow & starter catalog for "${targetCategory}"`);
        void runSimulation('Hi', undefined, undefined, data.playbook, null, true);
      } else {
        toast.error(data.error || 'Could not generate flow for category');
      }
    } catch {
      toast.error('Network error generating playbook');
    } finally {
      setGeneratingCategory(false);
    }
  };

  const handleSavePlaybook = async () => {
    try {
      setSaving(true);
      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', playbook }),
      });
      const data = await res.json();
      if (res.ok && data.playbook) {
        setPlaybook(data.playbook);
        toast.success('Bot playbook trained & synced to WhatsApp + Knowledge Base!');
      } else {
        toast.error(data.error || 'Failed to save playbook');
      }
    } catch {
      toast.error('Network error saving playbook');
    } finally {
      setSaving(false);
    }
  };

  const handleImportGbp = async () => {
    try {
      setSyncingGbp(true);
      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import_gbp' }),
      });
      const data = await res.json();
      if (res.ok && data.playbook) {
        setPlaybook(data.playbook);
        toast.success(`Imported ${data.importedCount} items from Google Business Profile`);
      } else {
        toast.error(data.error || 'No GBP menu or services found yet');
      }
    } catch {
      toast.error('Failed to import from GBP');
    } finally {
      setSyncingGbp(false);
    }
  };

  const handleSyncShopify = async () => {
    try {
      setSyncingShopify(true);
      if (shopifyDomain.trim()) {
        const syncRes = await authFetch('/api/ecommerce/shopify/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeUrl: shopifyDomain.trim(),
            accessToken: shopifyToken.trim() || undefined,
          }),
        });
        const syncData = await syncRes.json();
        if (!syncRes.ok) {
          toast.error(syncData.error || 'Shopify sync failed');
          return;
        }
        toast.success(`Synced ${syncData.syncedCount || 0} Shopify products`);
      }

      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import_shopify' }),
      });
      const data = await res.json();
      if (res.ok && data.playbook) {
        setPlaybook(data.playbook);
        setCounts((c) => ({ ...c, shopifyProducts: data.importedCount || c.shopifyProducts }));
        toast.success(`Shopify store loaded into WhatsApp flow (${data.importedCount} products)`);
      } else {
        toast.error(data.error || 'Enter your Shopify domain to sync products');
      }
    } catch {
      toast.error('Shopify sync error');
    } finally {
      setSyncingShopify(false);
    }
  };

  const handleSyncWooCommerce = async () => {
    try {
      setSyncingWoo(true);
      if (wooUrl.trim()) {
        const syncRes = await authFetch('/api/ecommerce/woocommerce/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteUrl: wooUrl.trim(),
            consumerKey: wooKey.trim() || undefined,
            consumerSecret: wooSecret.trim() || undefined,
          }),
        });
        const syncData = await syncRes.json();
        if (!syncRes.ok) {
          toast.error(syncData.error || 'WooCommerce sync failed');
          return;
        }
        toast.success(`Synced ${syncData.syncedCount || 0} WooCommerce products`);
      }

      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import_woocommerce' }),
      });
      const data = await res.json();
      if (res.ok && data.playbook) {
        setPlaybook(data.playbook);
        setCounts((c) => ({ ...c, woocommerceProducts: data.importedCount || c.woocommerceProducts }));
        toast.success(`WooCommerce store loaded into WhatsApp flow (${data.importedCount} products)`);
      } else {
        toast.error(data.error || 'Enter your WooCommerce URL to sync products');
      }
    } catch {
      toast.error('WooCommerce sync error');
    } finally {
      setSyncingWoo(false);
    }
  };

  const handleImportWebsite = async () => {
    if (!websiteUrl.trim()) return;
    try {
      setCrawlingUrl(true);
      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import_website', url: websiteUrl.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Trained AI on "${data.title || websiteUrl}" (${data.charCount || 0} chars)`);
        setWebsiteUrl('');
      } else {
        toast.error(data.error || 'Could not crawl website URL');
      }
    } catch {
      toast.error('Failed to train from website');
    } finally {
      setCrawlingUrl(false);
    }
  };

  const handleAddItem = () => {
    if (!newName.trim()) {
      toast.error('Enter item or service name');
      return;
    }
    const priceNum = Number(newPrice || 0);
    const created: WhatsappPlaybookItem = {
      id: `item_${Date.now().toString(36)}`,
      name: newName.trim(),
      price: Number.isFinite(priceNum) ? Math.max(0, priceNum) : 0,
      category: newCategory.trim() || (playbook.industry === 'salon' ? 'Services' : "Today's Menu"),
      durationMins:
        playbook.industry === 'salon' || playbook.industry === 'service'
          ? Math.max(5, Number(newDuration) || 30)
          : undefined,
      isActive: true,
      availableToday: true,
      source: 'manual',
    };
    setPlaybook((prev) => ({
      ...prev,
      items: [created, ...prev.items],
    }));
    setNewName('');
    setNewPrice('');
  };

  const toggleItemToday = (id: string) => {
    setPlaybook((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.id === id
          ? { ...it, availableToday: it.availableToday === false ? true : false, isActive: it.availableToday === false }
          : it,
      ),
    }));
  };

  const updateItemField = (id: string, patch: Partial<WhatsappPlaybookItem>) => {
    setPlaybook((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const removeItem = (id: string) => {
    setPlaybook((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== id),
    }));
  };

  const runSimulation = async (
    textBody: string,
    interactiveId?: string,
    interactiveTitle?: string,
    playbookArg?: WhatsappBusinessPlaybook,
    stateArg?: PlaybookFlowState | null,
    resetChat = false,
  ) => {
    const label = interactiveTitle || textBody;
    if (!label.trim()) return;

    const userBubble: SimBubble = {
      id: `u_${Date.now()}`,
      sender: 'customer',
      text: label,
    };

    if (resetChat) {
      setSimMessages([userBubble]);
    } else {
      setSimMessages((prev) => [...prev, userBubble]);
    }

    setSimOpenListId(null);
    setSimInput('');
    setSimLoading(true);
    try {
      const res = await authFetch('/api/whatsapp/playbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'simulate',
          textBody,
          interactiveId,
          interactiveTitle,
          flowState: stateArg !== undefined ? stateArg : simState,
          playbook: { ...(playbookArg || playbook), enabled: true },
        }),
      });
      const data = await res.json();
      if (res.ok && data.simulation) {
        setSimState(data.simulation.state);
        const out = (data.simulation.outbound || []) as PlaybookTurnMessage[];
        if (!data.simulation.handled || out.length === 0) {
          setSimMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              sender: 'bot',
              text: 'AI Knowledge Base will answer this free-form question using your trained website/menu docs, then guide the customer back to ordering/booking.',
              buttons: [{ id: 'flow_browse', title: 'View Menu / Catalog' }],
            },
          ]);
        } else {
          setSimMessages((prev) => [
            ...prev,
            ...out.map((m, idx) => ({
              id: `b_${Date.now()}_${idx}`,
              sender: 'bot' as const,
              text: m.message,
              mediaUrl: m.mediaUrl,
              buttons: m.interactiveButtons,
              list: m.interactiveList,
            })),
          ]);
        }
      }
    } catch {
      toast.error('Simulator request failed');
    } finally {
      setSimLoading(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-10 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" /> Loading WhatsApp Sales &amp; Booking Flow Studio...
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-emerald-200/80 shadow-sm">
      <CardHeader className="border-b bg-gradient-to-r from-emerald-50/70 to-sky-50/50 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-5 text-emerald-600" />
              Customer Sales &amp; Booking Flow Studio (Train &amp; Go Live)
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              Pick your business type, set today&apos;s menu/services or sync Shopify, and customers can tap &amp; confirm orders or appointments right inside WhatsApp when they say &quot;Hi&quot;.
            </CardDescription>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 rounded-full border bg-white px-3 py-1.5 text-xs font-medium">
              <span>Bot Flow Live</span>
              <Switch
                checked={playbook.enabled}
                onCheckedChange={(checked) => setPlaybook((p) => ({ ...p, enabled: checked }))}
              />
            </label>
            <Button size="sm" onClick={handleSavePlaybook} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
              {saving ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Save className="mr-1.5 size-3.5" />}
              Save &amp; Train Bot
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        {/* Step 1: Generic 4,000+ GBP Category Setup */}
        <div className="space-y-2.5 rounded-xl border bg-muted/20 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              1. Business Category &amp; AI Auto-Setup (All 4,000+ GBP Categories)
            </p>
            {playbook.categoryLabel && (
              <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-[11px] text-emerald-700">
                Active: {playbook.categoryLabel}
              </Badge>
            )}
          </div>
          <div className="relative flex flex-wrap gap-2">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
              <Input
                placeholder="Search any Google Business category (e.g. Bakery, Coaching center, Hardware store, Dentist)..."
                value={categoryQuery}
                onChange={(e) => void handleSearchCategories(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
              {searchingCategories && (
                <Loader2 className="absolute top-2.5 right-2.5 size-3.5 animate-spin text-muted-foreground" />
              )}
              {categoryResults.length > 0 && (
                <div className="absolute top-9 right-0 left-0 z-20 max-h-48 overflow-y-auto rounded-lg border bg-white p-1 shadow-lg">
                  {categoryResults.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => void handleGenerateForCategory(cat)}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50"
                    >
                      <span>{cat}</span>
                      <span className="text-[10px] font-medium text-emerald-700">Select &amp; Setup</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Button
              size="sm"
              onClick={() => void handleGenerateForCategory()}
              disabled={generatingCategory || !categoryQuery.trim()}
              className="h-8 bg-emerald-600 text-xs hover:bg-emerald-700"
            >
              {generatingCategory ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 size-3.5" />
              )}
              AI Auto-Setup Flow
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Automatically detects order vs. slot-booking mode, welcome greeting, and starter items for any business category — or import your real catalog below.
          </p>
        </div>

        {/* Step 2 & 3 Split: Catalog Trainer + Interactive Phone Simulator */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Data Import, Daily Menu / Rate Card Editor */}
          <div className="space-y-4 lg:col-span-7">
            {/* Importers */}
            <div className="space-y-2.5 rounded-xl border bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  2. Sync Catalog / Menu / Knowledge
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" onClick={handleImportGbp} disabled={syncingGbp} className="h-7 text-xs">
                    {syncingGbp ? <Loader2 className="mr-1 size-3 animate-spin" /> : <RefreshCw className="mr-1 size-3" />}
                    Import GBP Menu/Services ({counts.gbpMenuItems + counts.gbpServices})
                  </Button>
                </div>
              </div>

              {/* Shopify 1-click sync */}
              <div className="grid gap-2 sm:grid-cols-12">
                <Input
                  placeholder="Shopify domain (e.g. mystore.myshopify.com)"
                  value={shopifyDomain}
                  onChange={(e) => setShopifyDomain(e.target.value)}
                  className="h-8 text-xs sm:col-span-5"
                />
                <Input
                  type="password"
                  placeholder="Admin Token (optional if public)"
                  value={shopifyToken}
                  onChange={(e) => setShopifyToken(e.target.value)}
                  className="h-8 text-xs sm:col-span-4"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleSyncShopify}
                  disabled={syncingShopify}
                  className="h-8 text-xs sm:col-span-3"
                >
                  {syncingShopify ? <Loader2 className="mr-1 size-3 animate-spin" /> : <ShoppingBag className="mr-1 size-3" />}
                  Sync Shopify ({counts.shopifyProducts})
                </Button>
              </div>

              {/* WooCommerce 1-click sync */}
              <div className="grid gap-2 sm:grid-cols-12">
                <Input
                  placeholder="WooCommerce URL (e.g. https://myshop.com)"
                  value={wooUrl}
                  onChange={(e) => setWooUrl(e.target.value)}
                  className="h-8 text-xs sm:col-span-5"
                />
                <Input
                  placeholder="Consumer Key (ck_... optional)"
                  value={wooKey}
                  onChange={(e) => setWooKey(e.target.value)}
                  className="h-8 text-xs sm:col-span-2"
                />
                <Input
                  type="password"
                  placeholder="Secret (cs_...)"
                  value={wooSecret}
                  onChange={(e) => setWooSecret(e.target.value)}
                  className="h-8 text-xs sm:col-span-2"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleSyncWooCommerce}
                  disabled={syncingWoo}
                  className="h-8 text-xs sm:col-span-3"
                >
                  {syncingWoo ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Store className="mr-1 size-3" />}
                  Sync Woo ({counts.woocommerceProducts})
                </Button>
              </div>

              {/* Website URL training */}
              <div className="flex gap-2">
                <Input
                  placeholder="Website URL to train AI FAQ replies (e.g. https://yourshop.com/menu)"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  className="h-8 text-xs"
                />
                <Button size="sm" variant="outline" onClick={handleImportWebsite} disabled={crawlingUrl || !websiteUrl.trim()} className="h-8 shrink-0 text-xs">
                  {crawlingUrl ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Globe className="mr-1 size-3" />}
                  Train URL
                </Button>
              </div>
            </div>

            {/* Welcome Message & UPI */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium">Greeting when customer says &quot;Hi&quot;</label>
                <Textarea
                  rows={2}
                  value={playbook.welcomeMessage || ''}
                  onChange={(e) => setPlaybook((p) => ({ ...p, welcomeMessage: e.target.value }))}
                  placeholder="Hi! Welcome! Tap below to explore today's menu & prices..."
                  className="text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">UPI ID (Optional Payment Link)</label>
                <Input
                  value={playbook.upiId || ''}
                  onChange={(e) => setPlaybook((p) => ({ ...p, upiId: e.target.value }))}
                  placeholder="merchant@okicici"
                  className="h-8 text-xs"
                />
                <p className="mt-1 text-[10px] text-muted-foreground">Auto-sent with order total after confirmation</p>
              </div>
            </div>

            {/* Today's Menu / Rate Card Item Editor */}
            <div className="space-y-2 rounded-xl border p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold">
                  {playbook.industry === 'salon' || playbook.industry === 'service'
                    ? `Services & Price List (${playbook.items.length})`
                    : playbook.industry === 'shopify'
                      ? `Store Products (${playbook.items.length})`
                      : `Today's Menu & Specials (${playbook.items.filter((i) => i.availableToday !== false && i.isActive).length}/${playbook.items.length} active)`}
                </p>
                <Badge variant="outline" className="text-[10px]">
                  Toggle switch = Today&apos;s Availability
                </Badge>
              </div>

              {/* Add item bar */}
              <div className="grid gap-1.5 sm:grid-cols-12">
                <Input
                  placeholder={playbook.industry === 'salon' ? 'Service name (e.g. Haircut)' : 'Item name (e.g. Veg Thali)'}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="h-8 text-xs sm:col-span-4"
                />
                <Input
                  type="number"
                  placeholder="Price ₹"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="h-8 text-xs sm:col-span-2"
                />
                <Input
                  placeholder="Category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="h-8 text-xs sm:col-span-3"
                />
                {(playbook.industry === 'salon' || playbook.industry === 'service') && (
                  <Input
                    type="number"
                    placeholder="Mins"
                    value={newDuration}
                    onChange={(e) => setNewDuration(e.target.value)}
                    className="h-8 text-xs sm:col-span-1"
                  />
                )}
                <Button
                  size="sm"
                  onClick={handleAddItem}
                  className={`h-8 text-xs ${
                    playbook.industry === 'salon' || playbook.industry === 'service' ? 'sm:col-span-2' : 'sm:col-span-3'
                  }`}
                >
                  <Plus className="mr-1 size-3" /> Add
                </Button>
              </div>

              {/* Item rows */}
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {playbook.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No items yet. Click &quot;Load Preset Flow&quot; above, sync Shopify/GBP, or add items directly.
                  </p>
                ) : (
                  playbook.items.map((item) => {
                    const activeToday = item.isActive && item.availableToday !== false;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                          activeToday ? 'bg-white' : 'bg-muted/40 opacity-65'
                        }`}
                      >
                        <Switch
                          checked={activeToday}
                          onCheckedChange={() => toggleItemToday(item.id)}
                          aria-label={`Toggle ${item.name}`}
                        />
                        <Input
                          value={item.name}
                          onChange={(e) => updateItemField(item.id, { name: e.target.value })}
                          className="h-7 flex-1 border-transparent px-1.5 text-xs focus-visible:border-input"
                        />
                        <Input
                          value={item.category}
                          onChange={(e) => updateItemField(item.id, { category: e.target.value })}
                          className="hidden h-7 w-24 border-transparent px-1.5 text-[11px] text-muted-foreground sm:block focus-visible:border-input"
                        />
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-muted-foreground">{playbook.currencySymbol}</span>
                          <Input
                            type="number"
                            value={item.price}
                            onChange={(e) => updateItemField(item.id, { price: Number(e.target.value) || 0 })}
                            className="h-7 w-16 px-1.5 text-right text-xs"
                          />
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => removeItem(item.id)}
                          className="size-7 text-muted-foreground hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right: Live Interactive WhatsApp Simulator */}
          <div className="lg:col-span-5">
            <div className="flex h-full flex-col overflow-hidden rounded-2xl border bg-[#efeae2] shadow-sm">
              {/* WhatsApp Header */}
              <div className="flex items-center justify-between bg-[#075e54] px-3.5 py-2.5 text-white">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold">
                    AI
                  </div>
                  <div>
                    <p className="text-xs font-semibold leading-tight">
                      {playbook.businessName || 'Your Business'} (Simulator)
                    </p>
                    <p className="text-[10px] text-emerald-100">
                      {playbook.industry.toUpperCase()} Flow · Test before publishing
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void runSimulation('Hi', undefined, undefined, undefined, null, true)}
                    className="h-7 px-2 text-[11px]"
                  >
                    Test &quot;Hi&quot;
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setSimState(null);
                      setSimMessages([
                        {
                          id: 'sim_reset',
                          sender: 'bot',
                          text: 'Simulator reset. Click Test "Hi" or type any customer message.',
                        },
                      ]);
                    }}
                    className="size-7 text-white hover:bg-white/15"
                    title="Reset Simulator"
                  >
                    <RotateCcw className="size-3.5" />
                  </Button>
                </div>
              </div>

              {/* Chat Thread */}
              <div className="flex-1 space-y-2.5 overflow-y-auto p-3" style={{ maxHeight: 390, minHeight: 300 }}>
                {simMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.sender === 'customer' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-xl px-3 py-2 text-xs shadow-xs whitespace-pre-wrap ${
                        msg.sender === 'customer' ? 'bg-[#dcf8c6] text-slate-900' : 'bg-white text-slate-900'
                      }`}
                    >
                      {msg.mediaUrl && (
                        <img
                          src={msg.mediaUrl}
                          alt="Product"
                          className="mb-2 h-28 w-full rounded-lg object-cover"
                        />
                      )}
                      {msg.text}
                    </div>

                    {/* Interactive Quick-Reply Buttons */}
                    {msg.buttons && msg.buttons.length > 0 && (
                      <div className="mt-1.5 flex max-w-[88%] flex-wrap gap-1.5">
                        {msg.buttons.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            disabled={simLoading}
                            onClick={() => void runSimulation(b.title, b.id, b.title)}
                            className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-700 shadow-xs hover:bg-emerald-50"
                          >
                            {b.title}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Interactive List Trigger & Expandable Menu Drawer */}
                    {msg.list && (
                      <div className="mt-1.5 w-[88%]">
                        <button
                          type="button"
                          onClick={() => setSimOpenListId(simOpenListId === msg.id ? null : msg.id)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg border bg-white py-1.5 text-xs font-semibold text-emerald-700 shadow-xs hover:bg-emerald-50"
                        >
                          <List className="size-3.5" /> {msg.list.buttonText}
                        </button>
                        {simOpenListId === msg.id && (
                          <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl border bg-white p-2 shadow-md">
                            {msg.list.sections.map((sec, sIdx) => (
                              <div key={sIdx} className="mb-2 last:mb-0">
                                {sec.title && (
                                  <p className="px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
                                    {sec.title}
                                  </p>
                                )}
                                {sec.rows.map((row) => (
                                  <button
                                    key={row.id}
                                    type="button"
                                    disabled={simLoading}
                                    onClick={() => void runSimulation(row.title, row.id, row.title)}
                                    className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left hover:bg-emerald-50"
                                  >
                                    <span className="text-xs font-semibold text-slate-900">{row.title}</span>
                                    {row.description && (
                                      <span className="text-[10px] text-muted-foreground">{row.description}</span>
                                    )}
                                  </button>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {simLoading && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                    <Loader2 className="size-3 animate-spin" /> Typing...
                  </div>
                )}
              </div>

              {/* Input bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSimulation(simInput);
                }}
                className="flex items-center gap-2 border-t bg-white p-2.5"
              >
                <Input
                  value={simInput}
                  onChange={(e) => setSimInput(e.target.value)}
                  placeholder='Type "Hi", quantity, or address...'
                  className="h-8 text-xs"
                />
                <Button type="submit" size="icon" disabled={simLoading || !simInput.trim()} className="size-8 shrink-0 bg-[#075e54] hover:bg-[#064e46]">
                  <Send className="size-3.5" />
                </Button>
              </form>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
