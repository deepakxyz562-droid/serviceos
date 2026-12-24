'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  Minus,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Settings2,
  Share2,
  SlidersHorizontal,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/client-auth';
import { useAppStore } from '@/store/app-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  BgosBusinessMode,
  BgosDeliveryZone,
  BgosDeskModules,
  BgosOrderDeskSettings,
  BgosOrderStatus,
  BgosProduct,
  BgosProductOrder,
} from '../../../shared/bgos-contracts';

interface UiCopy {
  mode: BgosBusinessMode;
  deskTitle: string;
  deskSubtitle: string;
  statusOpenLabel: string;
  statusPausedLabel: string;
  catalogLabel: string;
  newTabLabel: string;
  packingTabLabel: string;
  readyTabLabel: string;
  doneTabLabel: string;
  acceptBtnLabel: string;
  readyBtnLabel: string;
  doneBtnLabel: string;
  pauseBtnLabel: string;
  preOrderLabel: string;
  staffRoleLabel: string;
}

interface StaffCandidate {
  id: string;
  name: string;
  phone: string | null;
  role: string;
}

interface EodSummary {
  totalOrders: number;
  totalSales: number;
  upiPaid: number;
  cashPaid: number;
  pendingPayment: number;
  topItems: Array<{ name: string; qty: number; revenue: number }>;
  lowStockItems: Array<{ id: string; name: string; stockQty: number; unit?: string | null }>;
}

const MODE_OPTIONS: Array<{ key: BgosBusinessMode; title: string; hint: string }> = [
  { key: 'order_desk', title: 'Order Desk', hint: 'Catalog items, variants, stock, pickup & zone delivery' },
  { key: 'booking_desk', title: 'Bookings Desk', hint: 'Appointments, time slots, service rates & staff dispatch' },
  { key: 'admission_desk', title: 'Admissions Desk', hint: 'Courses, batches, enquiries, demo slots & fee tracking' },
  { key: 'quote_desk', title: 'Supply & Stock Desk', hint: 'Bulk/custom rates, sizes, live stock & transport delivery' },
];

export function BgosOrderDesk() {
  const setCurrentView = useAppStore((s) => s.setCurrentView);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<BgosProductOrder[]>([]);
  const [products, setProducts] = useState<BgosProduct[]>([]);
  const [deskSettings, setDeskSettings] = useState<BgosOrderDeskSettings | null>(null);
  const [staffCandidates, setStaffCandidates] = useState<StaffCandidate[]>([]);
  const [uiCopy, setUiCopy] = useState<UiCopy>({
    mode: 'order_desk',
    deskTitle: 'Order Desk',
    deskSubtitle: 'WhatsApp orders, live stock, staff 1-tap accept & UPI tracking',
    statusOpenLabel: 'Store Open (Taking Orders)',
    statusPausedLabel: 'Orders Paused (Busy)',
    catalogLabel: 'Menu & Stock',
    newTabLabel: 'New',
    packingTabLabel: 'Packing',
    readyTabLabel: 'Ready',
    doneTabLabel: 'Delivered',
    acceptBtnLabel: 'Accept Order',
    readyBtnLabel: 'Mark Ready',
    doneBtnLabel: 'Delivered',
    pauseBtnLabel: 'Pause Orders',
    preOrderLabel: 'Next-Day Pre-Order',
    staffRoleLabel: 'Staff',
  });
  const [currency, setCurrency] = useState('INR');
  const [todaySales, setTodaySales] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [unpaidCount, setUnpaidCount] = useState(0);
  const [storeUrl, setStoreUrl] = useState('https://bgos.site');

  const [activeTab, setActiveTab] = useState<'queue' | 'stock' | 'zones' | 'staff' | 'report'>('queue');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'confirmed' | 'ready' | 'unpaid' | 'all'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [stockSearch, setStockSearch] = useState('');

  // Mark Paid modal
  const [markPaidTarget, setMarkPaidTarget] = useState<BgosProductOrder | null>(null);
  const [payMethod, setPayMethod] = useState<'upi' | 'cash'>('upi');
  const [payRef, setPayRef] = useState('');

  // Zone & hours drafts
  const [zoneName, setZoneName] = useState('');
  const [zoneFee, setZoneFee] = useState('');
  const [freeAbove, setFreeAbove] = useState('');
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('22:00');
  const [modulesOpen, setModulesOpen] = useState(false);

  // EOD Report
  const [eodPeriod, setEodPeriod] = useState<'today' | 'yesterday' | 'week'>('today');
  const [eodSummary, setEodSummary] = useState<EodSummary | null>(null);
  const [eodLoading, setEodLoading] = useState(false);

  const symbol = currency === 'USD' ? '$' : '₹';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ordRes, prodRes, cfgRes] = await Promise.all([
        authFetch('/api/bgos/orders').then((r) => r.json()),
        authFetch('/api/bgos/products').then((r) => r.json()).catch(() => ({})),
        authFetch('/api/bgos/order-desk/config').then((r) => r.json()).catch(() => ({})),
      ]);
      if (Array.isArray(ordRes?.orders)) {
        setOrders(ordRes.orders);
        if (!selectedOrderId && ordRes.orders[0]?.id) {
          setSelectedOrderId(ordRes.orders[0].id);
        }
      }
      if (typeof ordRes?.todaySales === 'number') setTodaySales(ordRes.todaySales);
      if (typeof ordRes?.pendingCount === 'number') setPendingCount(ordRes.pendingCount);
      if (typeof ordRes?.unpaidCount === 'number') setUnpaidCount(ordRes.unpaidCount);
      if (ordRes?.currency) setCurrency(ordRes.currency);
      if (ordRes?.uiCopy) setUiCopy(ordRes.uiCopy);
      if (Array.isArray(prodRes?.products)) setProducts(prodRes.products);
      if (prodRes?.storeUrl) setStoreUrl(prodRes.storeUrl);
      const desk = cfgRes?.orderDeskSettings || ordRes?.orderDeskSettings;
      if (desk) {
        setDeskSettings(desk);
        setOpenTime(desk.openTime || '09:00');
        setCloseTime(desk.closeTime || '22:00');
        setFreeAbove(
          desk.freeDeliveryAbove !== null && desk.freeDeliveryAbove !== undefined
            ? String(desk.freeDeliveryAbove)
            : '',
        );
      }
      if (Array.isArray(cfgRes?.staffCandidates)) {
        setStaffCandidates(cfgRes.staffCandidates);
      }
    } catch {
      toast.error('Failed to load Order Desk data');
    } finally {
      setLoading(false);
    }
  }, [selectedOrderId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadReport = useCallback(async (period: 'today' | 'yesterday' | 'week') => {
    setEodLoading(true);
    try {
      const res = await authFetch(`/api/bgos/order-desk/reports?period=${period}`).then((r) => r.json());
      if (res?.summary) setEodSummary(res.summary);
    } catch {
      toast.error('Could not load EOD report');
    } finally {
      setEodLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'report') {
      void loadReport(eodPeriod);
    }
  }, [activeTab, eodPeriod, loadReport]);

  const saveConfig = async (patch: Partial<BgosOrderDeskSettings>) => {
    try {
      const res = await authFetch('/api/bgos/order-desk/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error('Save failed');
      toast.success('Updated Order Desk configuration');
      await loadAll();
    } catch {
      toast.error('Could not save settings');
    }
  };

  const updateOrder = async (
    orderId: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => {
    setBusyOrderId(orderId);
    try {
      const res = await authFetch('/api/bgos/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, ...payload }),
      });
      if (!res.ok) throw new Error('Update failed');
      toast.success(successMsg);
      await loadAll();
    } catch {
      toast.error('Could not update order');
    } finally {
      setBusyOrderId(null);
    }
  };

  const adjustStock = async (params: {
    productId: string;
    variantId?: string;
    stockDelta?: number;
    inStock?: boolean;
  }) => {
    try {
      const res = await authFetch('/api/bgos/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickStockAdjust: params }),
      });
      const json = await res.json();
      if (Array.isArray(json?.products)) {
        setProducts(json.products);
        toast.success('Stock synced to WhatsApp & Storefront');
      }
    } catch {
      toast.error('Failed to adjust stock');
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (queueFilter === 'all') return true;
      if (queueFilter === 'unpaid') return o.status !== 'cancelled' && o.paymentStatus !== 'paid';
      return o.status === queueFilter;
    });
  }, [orders, queueFilter]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || null,
    [orders, selectedOrderId, filteredOrders],
  );

  const lowStockCount = useMemo(() => {
    let n = 0;
    for (const p of products) {
      if (!p.inStock) {
        n += 1;
        continue;
      }
      const th = typeof p.lowStockAt === 'number' ? p.lowStockAt : 3;
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        if (p.variants.some((v) => typeof v.stockQty === 'number' && v.stockQty <= th)) n += 1;
      } else if (typeof p.stockQty === 'number' && p.stockQty <= th) {
        n += 1;
      }
    }
    return n;
  }, [products]);

  const modules: BgosDeskModules = deskSettings?.modules || {
    catalogOrdering: true,
    slotBooking: false,
    inventoryStock: true,
    deliveryZones: true,
    pauseAndPreOrder: true,
    staffEscalation: true,
  };
  const isPaused = Boolean(deskSettings?.isPaused);

  return (
    <div className="space-y-5 p-4 md:p-6 max-w-7xl mx-auto">
      {/* Header & Store Live Status Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Store className="size-5 text-emerald-600" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{uiCopy.deskTitle}</h1>
            <Badge
              variant="outline"
              className={
                isPaused
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-300'
              }
            >
              {isPaused ? uiCopy.statusPausedLabel : uiCopy.statusOpenLabel}
            </Badge>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{uiCopy.deskSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {modules.pauseAndPreOrder ? (
            <Button
              variant={isPaused ? 'default' : 'outline'}
              size="sm"
              className={isPaused ? 'bg-emerald-600 hover:bg-emerald-700' : 'border-amber-300 text-amber-800'}
              onClick={() =>
                void saveConfig({
                  isPaused: !isPaused,
                  pauseReason: !isPaused ? 'Busy right now — back soon' : '',
                })
              }
            >
              {isPaused ? <PlayCircle className="size-4 mr-1.5" /> : <PauseCircle className="size-4 mr-1.5" />}
              {isPaused ? 'Resume Orders' : uiCopy.pauseBtnLabel}
            </Button>
          ) : null}

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              navigator.clipboard?.writeText(storeUrl);
              toast.success('Copied Store / Menu link!');
            }}
          >
            <Share2 className="size-4 mr-1.5" /> Copy Store Link
          </Button>

          <Button variant="outline" size="sm" onClick={() => setModulesOpen(true)}>
            <SlidersHorizontal className="size-4 mr-1.5" /> Mode &amp; Modules
          </Button>

          <Button variant="ghost" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Vyapar KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="cursor-pointer hover:border-emerald-300" onClick={() => setActiveTab('report')}>
          <CardContent className="p-4">
            <div className="text-xs text-slate-500 font-medium">Today&apos;s Sales</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">
              {symbol}{Math.round(todaySales).toLocaleString()}
            </div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-amber-300" onClick={() => { setActiveTab('queue'); setQueueFilter('pending'); }}>
          <CardContent className="p-4">
            <div className="text-xs text-slate-500 font-medium">{uiCopy.newTabLabel} Pending</div>
            <div className="text-2xl font-bold text-amber-600 mt-1">{pendingCount}</div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-rose-300" onClick={() => { setActiveTab('queue'); setQueueFilter('unpaid'); }}>
          <CardContent className="p-4">
            <div className="text-xs text-slate-500 font-medium">Unpaid UPI / COD</div>
            <div className="text-2xl font-bold text-rose-600 mt-1">{unpaidCount}</div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-slate-300" onClick={() => setActiveTab('stock')}>
          <CardContent className="p-4">
            <div className="text-xs text-slate-500 font-medium">Low / Out of Stock</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{lowStockCount}</div>
          </CardContent>
        </Card>
      </div>

      {/* Sub-Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { k: 'queue' as const, label: `Live Queue (${orders.length})` },
          ...(modules.catalogOrdering || modules.inventoryStock
            ? [{ k: 'stock' as const, label: `${uiCopy.catalogLabel} (${products.length})` }]
            : []),
          ...(modules.deliveryZones || modules.pauseAndPreOrder
            ? [{ k: 'zones' as const, label: 'Delivery Zones & Hours' }]
            : []),
          ...(modules.staffEscalation
            ? [{ k: 'staff' as const, label: 'Staff Escalation' }]
            : []),
          { k: 'report' as const, label: 'EOD Sales Report' },
        ].map((t) => (
          <Button
            key={t.k}
            size="sm"
            variant={activeTab === t.k ? 'default' : 'outline'}
            onClick={() => setActiveTab(t.k)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {/* QUEUE TAB */}
      {activeTab === 'queue' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'pending', 'confirmed', 'ready', 'unpaid'] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={queueFilter === f ? 'secondary' : 'ghost'}
                  onClick={() => setQueueFilter(f)}
                >
                  {f === 'pending'
                    ? uiCopy.newTabLabel
                    : f === 'confirmed'
                      ? uiCopy.packingTabLabel
                      : f === 'ready'
                        ? uiCopy.readyTabLabel
                        : f === 'unpaid'
                          ? 'Unpaid'
                          : 'All'}
                </Button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-sm text-slate-500">
                  No orders in this filter yet.
                </CardContent>
              </Card>
            ) : (
              filteredOrders.map((ord) => (
                <Card
                  key={ord.id}
                  onClick={() => setSelectedOrderId(ord.id)}
                  className={`cursor-pointer transition ${
                    selectedOrder?.id === ord.id ? 'ring-2 ring-emerald-500 border-emerald-400' : ''
                  }`}
                >
                  <CardContent className="p-4 flex items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">#{ord.orderNumber}</span>
                        <span className="text-sm font-semibold truncate">{ord.customerName}</span>
                        {ord.scheduledFor === 'tomorrow' ? (
                          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 text-[10px]">
                            Tomorrow Pre-Order
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {ord.items.map((i) => `${i.quantity}× ${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ''}`).join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ord.deliveryZoneName ? `${ord.deliveryZoneName} (+${symbol}${ord.deliveryFee || 0}) • ` : ''}
                        {ord.assignedStaffName ? `Staff: ${ord.assignedStaffName}` : 'Unassigned'}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-bold text-sm">{symbol}{ord.totalAmount}</div>
                      <div className="flex gap-1 justify-end">
                        <Badge variant={ord.paymentStatus === 'paid' ? 'default' : 'outline'} className="text-[10px]">
                          {ord.paymentStatus === 'paid' ? 'PAID' : 'UNPAID'}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px] capitalize">
                          {ord.status}
                        </Badge>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          <div className="lg:col-span-5">
            {selectedOrder ? (
              <Card className="sticky top-4">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">
                      #{selectedOrder.orderNumber} • {selectedOrder.customerName}
                    </CardTitle>
                    <Badge variant={selectedOrder.paymentStatus === 'paid' ? 'default' : 'destructive'}>
                      {selectedOrder.paymentStatus === 'paid' ? 'PAID' : 'PAYMENT PENDING'}
                    </Badge>
                  </div>
                  <CardDescription>
                    {selectedOrder.customerPhone} • {selectedOrder.fulfillment}
                    {selectedOrder.deliveryZoneName ? ` (${selectedOrder.deliveryZoneName})` : ''}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 space-y-1.5 text-sm">
                    {selectedOrder.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>
                          {it.quantity}× {it.name}
                          {it.variantLabel ? ` (${it.variantLabel})` : ''}
                        </span>
                        <span className="font-semibold">
                          {it.lineTotal ? `${symbol}${it.lineTotal}` : ''}
                        </span>
                      </div>
                    ))}
                    {selectedOrder.deliveryFee ? (
                      <div className="flex justify-between text-xs text-slate-500 pt-1 border-t">
                        <span>Delivery ({selectedOrder.deliveryZoneName})</span>
                        <span>{symbol}{selectedOrder.deliveryFee}</span>
                      </div>
                    ) : null}
                    <div className="flex justify-between font-bold pt-2 border-t">
                      <span>Total Payable</span>
                      <span>{symbol}{selectedOrder.totalAmount}</span>
                    </div>
                  </div>

                  {selectedOrder.address ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>Delivery Address:</strong> {selectedOrder.address}
                    </div>
                  ) : null}
                  {selectedOrder.paymentRef ? (
                    <div className="text-xs text-emerald-700 font-semibold">
                      UTR / Ref: {selectedOrder.paymentRef}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    {selectedOrder.status === 'pending' && (
                      <Button
                        disabled={busyOrderId === selectedOrder.id}
                        onClick={() =>
                          void updateOrder(
                            selectedOrder.id,
                            { status: 'confirmed', notifyCustomerWhatsapp: true },
                            'Order accepted & customer notified',
                          )
                        }
                      >
                        <CheckCircle2 className="size-4 mr-1" /> {uiCopy.acceptBtnLabel}
                      </Button>
                    )}
                    {selectedOrder.status === 'confirmed' && (
                      <Button
                        disabled={busyOrderId === selectedOrder.id}
                        onClick={() =>
                          void updateOrder(
                            selectedOrder.id,
                            { status: 'ready', notifyCustomerWhatsapp: true },
                            'Marked ready & customer notified on WhatsApp',
                          )
                        }
                      >
                        <Package className="size-4 mr-1" /> {uiCopy.readyBtnLabel}
                      </Button>
                    )}
                    {selectedOrder.status === 'ready' && (
                      <Button
                        disabled={busyOrderId === selectedOrder.id}
                        onClick={() =>
                          void updateOrder(
                            selectedOrder.id,
                            { status: 'completed', notifyCustomerWhatsapp: true },
                            'Marked delivered / completed',
                          )
                        }
                      >
                        {uiCopy.doneBtnLabel}
                      </Button>
                    )}

                    {selectedOrder.paymentStatus !== 'paid' && selectedOrder.status !== 'cancelled' && (
                      <Button
                        variant="outline"
                        className="border-emerald-400 text-emerald-700"
                        onClick={() => {
                          setMarkPaidTarget(selectedOrder);
                          setPayMethod(
                            (selectedOrder.paymentMethod || '').toLowerCase().includes('cash') ? 'cash' : 'upi',
                          );
                          setPayRef(selectedOrder.paymentRef || '');
                        }}
                      >
                        Mark Paid
                      </Button>
                    )}

                    {selectedOrder.status === 'pending' && modules.staffEscalation && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          void updateOrder(
                            selectedOrder.id,
                            { escalateToNextStaff: true },
                            'Escalated to next staff member on WhatsApp',
                          )
                        }
                      >
                        Escalate Next Staff
                      </Button>
                    )}

                    <Button variant="secondary" onClick={() => setCurrentView('omnichannel')}>
                      <MessageSquare className="size-4 mr-1" /> Takeover Chat
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* STOCK & VARIANTS TAB */}
      {activeTab === 'stock' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">{uiCopy.catalogLabel} — Quick Stock Control</CardTitle>
              <CardDescription>Adjust quantities or toggle Out of Stock to sync WhatsApp Menu instantly</CardDescription>
            </div>
            <Input
              className="max-w-xs"
              placeholder="Search items..."
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
            />
          </CardHeader>
          <CardContent className="space-y-3">
            {products
              .filter((p) => !stockSearch.trim() || p.name.toLowerCase().includes(stockSearch.toLowerCase()))
              .map((p) => (
                <div key={p.id} className="border rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm">{p.name}</div>
                      <div className="text-xs text-slate-500">
                        {p.category} • {symbol}{p.price ?? 0}{p.unit ? ` / ${p.unit}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {!p.variants?.length ? (
                        <div className="flex items-center gap-1.5">
                          <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => void adjustStock({ productId: p.id, stockDelta: -1 })}>
                            <Minus className="size-3.5" />
                          </Button>
                          <span className="min-w-8 text-center font-bold text-sm">
                            {typeof p.stockQty === 'number' ? p.stockQty : p.inStock ? '∞' : 0}
                          </span>
                          <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => void adjustStock({ productId: p.id, stockDelta: 1 })}>
                            <Plus className="size-3.5" />
                          </Button>
                        </div>
                      ) : null}
                      <Switch
                        checked={p.inStock !== false}
                        onCheckedChange={(v) => void adjustStock({ productId: p.id, inStock: v })}
                      />
                    </div>
                  </div>
                  {Array.isArray(p.variants) && p.variants.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t">
                      {p.variants.map((v) => (
                        <div key={v.id} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg text-xs">
                          <span className="font-medium">
                            {v.label} ({symbol}{v.price})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => void adjustStock({ productId: p.id, variantId: v.id, stockDelta: -1 })}>
                              <Minus className="size-3" />
                            </Button>
                            <span className="min-w-6 text-center font-bold">
                              {typeof v.stockQty === 'number' ? v.stockQty : v.inStock ? '∞' : 0}
                            </span>
                            <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => void adjustStock({ productId: p.id, variantId: v.id, stockDelta: 1 })}>
                              <Plus className="size-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
          </CardContent>
        </Card>
      ) : null}

      {/* ZONES & HOURS TAB */}
      {activeTab === 'zones' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Delivery Zones &amp; Fees</CardTitle>
              <CardDescription>Charge different delivery fees per area or pincode</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(deskSettings?.deliveryZones || []).map((z) => (
                <div key={z.id} className="flex items-center justify-between p-2.5 border rounded-lg text-sm">
                  <span><strong>{z.name}</strong> — {z.fee > 0 ? `${symbol}${z.fee}` : 'Free'}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() =>
                      void saveConfig({
                        deliveryZones: (deskSettings?.deliveryZones || []).filter((x) => x.id !== z.id),
                      })
                    }
                  >
                    <Trash2 className="size-4 text-rose-500" />
                  </Button>
                </div>
              ))}
              <div className="flex gap-2">
                <Input placeholder="Zone name" value={zoneName} onChange={(e) => setZoneName(e.target.value)} />
                <Input placeholder={`Fee (${symbol})`} type="number" className="w-28" value={zoneFee} onChange={(e) => setZoneFee(e.target.value)} />
                <Button
                  onClick={() => {
                    if (!zoneName.trim()) return;
                    const newZone: BgosDeliveryZone = {
                      id: `zone_${Date.now()}`,
                      name: zoneName.trim(),
                      fee: Math.max(0, Number(zoneFee) || 0),
                      active: true,
                    };
                    setZoneName('');
                    setZoneFee('');
                    void saveConfig({
                      deliveryZones: [...(deskSettings?.deliveryZones || []), newZone],
                    });
                  }}
                >
                  Add
                </Button>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Free Delivery Above ({symbol})</Label>
                <Input type="number" value={freeAbove} onChange={(e) => setFreeAbove(e.target.value)} placeholder="499" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Store Hours &amp; Next-Day Pre-Order</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <Label className="text-sm">Accept Next-Day Pre-Orders after closing</Label>
                <Switch
                  checked={deskSettings?.allowNextDayPreOrder !== false}
                  onCheckedChange={(v) => void saveConfig({ allowNextDayPreOrder: v })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Open Time</Label>
                  <Input value={openTime} onChange={(e) => setOpenTime(e.target.value)} placeholder="09:00" />
                </div>
                <div>
                  <Label className="text-xs">Close Time</Label>
                  <Input value={closeTime} onChange={(e) => setCloseTime(e.target.value)} placeholder="22:00" />
                </div>
              </div>
              <Button
                onClick={() =>
                  void saveConfig({
                    openTime,
                    closeTime,
                    freeDeliveryAbove: freeAbove.trim() ? Number(freeAbove) : null,
                  })
                }
              >
                Save Hours &amp; Rules
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* STAFF ESCALATION TAB */}
      {activeTab === 'staff' ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Staff WhatsApp 1-Tap &amp; 5-Min Escalation</CardTitle>
            <CardDescription>
              Unaccepted orders automatically forward to the next staff member after{' '}
              {deskSettings?.escalationMinutes || 5} mins and notify the owner.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {staffCandidates.map((m) => {
              const selected = deskSettings?.staffRoutingUserIds || [];
              const checked = selected.length === 0 ? Boolean(m.phone) : selected.includes(m.id);
              return (
                <div key={m.id} className="flex items-center justify-between p-3 border rounded-xl">
                  <div>
                    <div className="font-semibold text-sm">{m.name} ({m.role})</div>
                    <div className="text-xs text-slate-500">{m.phone || 'Add phone number under Team settings'}</div>
                  </div>
                  <Switch
                    disabled={!m.phone}
                    checked={checked}
                    onCheckedChange={(v) => {
                      const base =
                        selected.length > 0
                          ? selected
                          : staffCandidates.filter((s) => s.phone).map((s) => s.id);
                      const next = v ? Array.from(new Set([...base, m.id])) : base.filter((id) => id !== m.id);
                      void saveConfig({ staffRoutingUserIds: next });
                    }}
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {/* EOD REPORT TAB */}
      {activeTab === 'report' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">End-of-Day Sales &amp; Top Items Report</CardTitle>
            </div>
            <div className="flex gap-1.5">
              {(['today', 'yesterday', 'week'] as const).map((p) => (
                <Button key={p} size="sm" variant={eodPeriod === p ? 'default' : 'outline'} onClick={() => setEodPeriod(p)}>
                  {p === 'today' ? 'Today' : p === 'yesterday' ? 'Yesterday' : '7 Days'}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {eodLoading || !eodSummary ? (
              <div className="py-10 flex justify-center"><Loader2 className="size-6 animate-spin" /></div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-emerald-50 text-emerald-900">
                    <div className="text-xs">Total Sales ({eodSummary.totalOrders} orders)</div>
                    <div className="text-xl font-bold">{symbol}{eodSummary.totalSales}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-blue-50 text-blue-900">
                    <div className="text-xs">UPI Paid</div>
                    <div className="text-xl font-bold">{symbol}{eodSummary.upiPaid}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-100 text-slate-900">
                    <div className="text-xs">Cash Paid</div>
                    <div className="text-xl font-bold">{symbol}{eodSummary.cashPaid}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 text-amber-900">
                    <div className="text-xs">Pending Collection</div>
                    <div className="text-xl font-bold">{symbol}{eodSummary.pendingPayment}</div>
                  </div>
                </div>
                <div>
                  <h4 className="font-semibold text-sm mb-2">Top Selling Items</h4>
                  <div className="space-y-1.5">
                    {eodSummary.topItems.map((it, idx) => (
                      <div key={idx} className="flex justify-between text-sm p-2 bg-slate-50 dark:bg-slate-800 rounded-lg">
                        <span>{idx + 1}. {it.name} ({it.qty}×)</span>
                        <span className="font-bold">{symbol}{it.revenue}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* MARK PAID MODAL */}
      <Dialog open={Boolean(markPaidTarget)} onOpenChange={(o) => !o && setMarkPaidTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark Paid — #{markPaidTarget?.orderNumber}</DialogTitle>
            <DialogDescription>Verify UPI payment in your bank app or confirm Cash received.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button variant={payMethod === 'upi' ? 'default' : 'outline'} onClick={() => setPayMethod('upi')}>
                UPI Verified
              </Button>
              <Button variant={payMethod === 'cash' ? 'default' : 'outline'} onClick={() => setPayMethod('cash')}>
                Cash Received
              </Button>
            </div>
            <div>
              <Label className="text-xs">UTR / Reference (Optional)</Label>
              <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="431988120911" />
            </div>
          </div>
          <DialogFooter>
            <Button
              disabled={Boolean(busyOrderId)}
              onClick={() => {
                if (!markPaidTarget) return;
                const target = markPaidTarget;
                setMarkPaidTarget(null);
                void updateOrder(
                  target.id,
                  { paymentStatus: 'paid', paymentMethod: payMethod, paymentRef: payRef.trim() || undefined },
                  'Order marked PAID',
                );
              }}
            >
              Confirm Paid ({symbol}{markPaidTarget?.totalAmount || 0})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* BUSINESS MODE & MODULES MODAL */}
      <Dialog open={modulesOpen} onOpenChange={setModulesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Business Mode &amp; Active Modules</DialogTitle>
            <DialogDescription>Tailor labels, stock, and WhatsApp flows for your business type.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {MODE_OPTIONS.map((m) => (
              <div
                key={m.key}
                onClick={() => {
                  setModulesOpen(false);
                  void saveConfig({ mode: m.key });
                }}
                className={`p-3 rounded-xl border cursor-pointer ${
                  uiCopy.mode === m.key ? 'border-emerald-500 bg-emerald-50/50' : ''
                }`}
              >
                <div className="font-semibold text-sm">{m.title}</div>
                <div className="text-xs text-slate-500">{m.hint}</div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
