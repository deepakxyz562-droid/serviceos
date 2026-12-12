'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type {
  FoodDietaryTag,
  FoodMenuDish,
  FoodMenuSection,
  GbpFoodMenuDocument,
} from '@/lib/gbp/food-menu';

interface FoodMenuApiResponse {
  isFoodBusiness: boolean;
  foodBusinessLabel: string | null;
  googleMenusSupported: boolean;
  category: string;
  currencyCode: string;
  connectedToGoogle: boolean;
  itemCount: number;
  menu: GbpFoodMenuDocument;
  googleFetchWarning?: string;
}

const DIETARY_LABELS: Array<{ key: FoodDietaryTag; label: string }> = [
  { key: 'VEGETARIAN', label: 'Veg' },
  { key: 'VEGAN', label: 'Vegan' },
  { key: 'GLUTEN_FREE', label: 'Gluten-Free' },
  { key: 'HALAL', label: 'Halal' },
];

export function GbpFoodMenuPanel({
  onMenuSynced,
}: {
  onMenuSynced?: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState<Omit<FoodMenuApiResponse, 'menu'> | null>(null);
  const [menu, setMenu] = useState<GbpFoodMenuDocument | null>(null);
  const [newSectionName, setNewSectionName] = useState('');
  const [pasteMenuText, setPasteMenuText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);
  const [syncToBgosPage, setSyncToBgosPage] = useState(true);
  const [parsingAi, setParsingAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshingGoogle, setRefreshingGoogle] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMenu = useCallback(async (refreshGoogle = false) => {
    if (refreshGoogle) setRefreshingGoogle(true);
    else setLoading(true);

    try {
      const res = await authFetch(`/api/gbp/food-menu${refreshGoogle ? '?refresh=true' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as FoodMenuApiResponse;
      setMeta({
        isFoodBusiness: data.isFoodBusiness,
        foodBusinessLabel: data.foodBusinessLabel,
        googleMenusSupported: data.googleMenusSupported,
        category: data.category,
        currencyCode: data.currencyCode,
        connectedToGoogle: data.connectedToGoogle,
        itemCount: data.itemCount,
        googleFetchWarning: data.googleFetchWarning,
      });
      setMenu(data.menu);
      if (refreshGoogle) {
        toast.success(
          data.itemCount > 0
            ? `Loaded ${data.itemCount} menu dish(es) cleanly.`
            : 'Checked Google Business Profile — no dishes found yet.',
        );
      }
    } catch {
      if (refreshGoogle) toast.error('Could not refresh menu from Google.');
    } finally {
      setLoading(false);
      setRefreshingGoogle(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu(false);
  }, [loadMenu]);

  if (loading || !meta || !menu) {
    return null;
  }

  // Strictly hide Food Menu Manager for non-food businesses
  if (!meta.isFoodBusiness) {
    return null;
  }

  const currencySymbol = meta.currencyCode === 'INR' ? '₹' : `${meta.currencyCode} `;
  const totalDishes = menu.sections.reduce((acc, s) => acc + s.items.length, 0);

  const updateSections = (updater: (sections: FoodMenuSection[]) => FoodMenuSection[]) => {
    setMenu((prev) => (prev ? { ...prev, sections: updater(prev.sections) } : prev));
  };

  const handleAddSection = () => {
    const clean = newSectionName.trim();
    if (!clean) return;
    updateSections((secs) => [
      ...secs,
      {
        id: `sec_${Date.now()}`,
        name: clean,
        items: [
          {
            id: `dish_${Date.now()}`,
            name: '',
            description: '',
            price: null,
            currencyCode: meta.currencyCode,
            dietary: ['VEGETARIAN'],
            available: true,
          },
        ],
      },
    ]);
    setNewSectionName('');
  };

  const handleAddDish = (secId: string) => {
    updateSections((secs) =>
      secs.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              items: [
                ...sec.items,
                {
                  id: `dish_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  name: '',
                  description: '',
                  price: null,
                  currencyCode: meta.currencyCode,
                  dietary: [],
                  available: true,
                },
              ],
            }
          : sec,
      ),
    );
  };

  const handleUpdateDish = (secId: string, dishId: string, patch: Partial<FoodMenuDish>) => {
    updateSections((secs) =>
      secs.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              items: sec.items.map((item) => (item.id === dishId ? { ...item, ...patch } : item)),
            }
          : sec,
      ),
    );
  };

  const handleToggleDietary = (secId: string, dishId: string, tag: FoodDietaryTag) => {
    updateSections((secs) =>
      secs.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              items: sec.items.map((item) => {
                if (item.id !== dishId) return item;
                const current = new Set(item.dietary || []);
                if (current.has(tag)) current.delete(tag);
                else current.add(tag);
                return { ...item, dietary: Array.from(current) };
              }),
            }
          : sec,
      ),
    );
  };

  const handleRemoveDish = (secId: string, dishId: string) => {
    updateSections((secs) =>
      secs.map((sec) =>
        sec.id === secId ? { ...sec, items: sec.items.filter((i) => i.id !== dishId) } : sec,
      ),
    );
  };

  const handleRemoveSection = (secId: string) => {
    updateSections((secs) => secs.filter((s) => s.id !== secId));
  };

  const handleParseWithAi = async (payload: { imageDataUrl?: string; menuText?: string }) => {
    setParsingAi(true);
    try {
      const res = await authFetch('/api/gbp/food-menu/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        menu?: GbpFoodMenuDocument;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.menu) {
        throw new Error(json.error || 'Could not parse menu');
      }
      setMenu(json.menu);
      setShowImportBox(false);
      setPasteMenuText('');
      toast.success(json.message || 'Menu structured with AI! Review and push to Google Maps.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Menu AI parsing failed');
    } finally {
      setParsingAi(false);
    }
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void handleParseWithAi({ imageDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSave = async (pushToGoogle: boolean) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/gbp/food-menu', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          menu,
          pushToGoogle,
          syncToBgosPage,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        menu?: GbpFoodMenuDocument;
        message?: string;
        warning?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to save menu');
      }
      if (json.menu) setMenu(json.menu);
      if (json.warning) {
        toast.warning(json.warning);
      } else {
        toast.success(json.message || 'Menu saved!');
      }
      await onMenuSynced?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save menu');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-2xl border border-emerald-200/80 bg-white dark:bg-slate-900 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50">
                <UtensilsCrossed className="size-3 mr-1" />
                {meta.foodBusinessLabel || 'Restaurant Menu Detected'}
              </Badge>
              {menu.syncedToGoogle && (
                <Badge className="bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-50">
                  <CheckCircle2 className="size-3 mr-1" /> Synced to Google Maps
                </Badge>
              )}
              <span className="text-xs text-slate-500 font-medium">
                {menu.sections.length} section(s) · {totalDishes} dish(es)
              </span>
            </div>
            <CardTitle className="mt-2 text-base font-bold text-slate-900 dark:text-white">
              Google Business Profile Food Menu Manager
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Sync structured menu sections, prices, and Veg/Vegan tags directly to Google Maps ({meta.category}) and your bgos.site QR menu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoFile}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={parsingAi}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 text-xs rounded-xl gap-1.5"
            >
              {parsingAi ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5 text-[#009F50]" />}
              Scan Menu Photo (AI)
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={parsingAi}
              onClick={() => setShowImportBox((v) => !v)}
              className="h-8 text-xs rounded-xl gap-1.5"
            >
              <Wand2 className="size-3.5 text-[#009F50]" />
              AI Text / Starter Menu
            </Button>
            {meta.connectedToGoogle && (
              <Button
                size="sm"
                variant="outline"
                disabled={refreshingGoogle}
                onClick={() => void loadMenu(true)}
                className="h-8 text-xs rounded-xl gap-1"
              >
                <RefreshCw className={`size-3.5 ${refreshingGoogle ? 'animate-spin' : ''}`} />
                Pull Google
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {showImportBox && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <Sparkles className="size-3.5" /> Paste Printed Menu Text or Leave Blank to Generate Starter Dishes
              </span>
            </div>
            <Textarea
              rows={4}
              value={pasteMenuText}
              onChange={(e) => setPasteMenuText(e.target.value)}
              placeholder="e.g.&#10;Starters&#10;Paneer Tikka - 260 (Char-grilled cottage cheese)&#10;Crispy Corn - 190&#10;Main Course&#10;Dal Makhani - 320"
              className="text-xs bg-white dark:bg-slate-900"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={parsingAi}
                onClick={() => void handleParseWithAi({ menuText: pasteMenuText })}
                className="h-8 text-xs bg-[#009F50] hover:bg-[#008A45] text-white font-semibold rounded-xl"
              >
                {parsingAi ? <Loader2 className="size-3.5 animate-spin mr-1" /> : <Sparkles className="size-3.5 mr-1" />}
                {pasteMenuText.trim() ? 'Parse Pasted Menu' : 'Generate AI Starter Menu'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowImportBox(false)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Section Adder */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={newSectionName}
            onChange={(e) => setNewSectionName(e.target.value)}
            placeholder="Add menu section (e.g. Starters, Main Course, Beverages)..."
            className="h-8 text-xs max-w-sm"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSection();
              }
            }}
          />
          <Button size="sm" variant="outline" onClick={handleAddSection} className="h-8 text-xs rounded-xl gap-1">
            <Plus className="size-3.5" /> Add Section
          </Button>
        </div>

        {/* Sections & Dishes */}
        {menu.sections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No menu sections yet
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Upload a photo of your menu card with AI Scan, generate a starter menu, or add your first section above.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {menu.sections.map((sec) => (
              <div
                key={sec.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <Input
                    value={sec.name}
                    onChange={(e) =>
                      updateSections((secs) =>
                        secs.map((s) => (s.id === sec.id ? { ...s, name: e.target.value } : s)),
                      )
                    }
                    className="h-8 text-sm font-bold bg-white dark:bg-slate-950 max-w-xs"
                  />
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAddDish(sec.id)}
                      className="h-7 text-[11px] rounded-lg gap-1"
                    >
                      <Plus className="size-3" /> Add Dish
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleRemoveSection(sec.id)}
                      className="h-7 text-[11px] text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {sec.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px_auto] gap-2 items-center">
                        <Input
                          value={item.name}
                          onChange={(e) => handleUpdateDish(sec.id, item.id, { name: e.target.value })}
                          placeholder="Dish name (e.g. Paneer Tikka)"
                          className="h-8 text-xs font-semibold"
                        />
                        <div className="relative flex items-center">
                          <span className="text-[11px] text-slate-400 mr-1 font-semibold">
                            {currencySymbol}
                          </span>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={item.price ?? ''}
                            onChange={(e) =>
                              handleUpdateDish(sec.id, item.id, {
                                price: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            placeholder="Price"
                            className="h-8 text-xs"
                          />
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleRemoveDish(sec.id, item.id)}
                          className="h-8 px-2 text-rose-500 hover:text-rose-600 justify-self-end"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>

                      <Input
                        value={item.description || ''}
                        onChange={(e) => handleUpdateDish(sec.id, item.id, { description: e.target.value })}
                        placeholder="Short dish description (ingredients, portion, local specialty)..."
                        className="h-7 text-xs text-slate-600"
                      />

                      <div className="flex flex-wrap items-center gap-1.5">
                        {DIETARY_LABELS.map((d) => {
                          const active = item.dietary?.includes(d.key);
                          return (
                            <button
                              key={d.key}
                              type="button"
                              onClick={() => handleToggleDietary(sec.id, item.id, d.key)}
                              className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border transition-colors ${
                                active
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateDish(sec.id, item.id, { isSpicy: !item.isSpicy })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border transition-colors ${
                            item.isSpicy
                              ? 'bg-rose-100 text-rose-700 border-rose-300'
                              : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Spicy
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Footer Save & Push Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToBgosPage}
              onChange={(e) => setSyncToBgosPage(e.target.checked)}
              className="rounded border-slate-300 text-[#009F50] focus:ring-[#009F50]"
            />
            <span>Also publish Digital QR Menu onto my bgos.site storefront</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="h-8 text-xs rounded-xl gap-1.5"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              Save Draft
            </Button>
            <Button
              size="sm"
              disabled={saving || totalDishes === 0}
              onClick={() => void handleSave(true)}
              className="h-8 text-xs bg-[#009F50] hover:bg-[#008A45] text-white font-semibold rounded-xl gap-1.5"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              Push Menu to Google Maps
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
