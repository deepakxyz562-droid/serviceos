import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Screen, Card, BottomSheetModal, Action, Field, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import type {
  BgosBusinessMode,
  BgosDeliveryZone,
  BgosDeskModules,
  BgosOrderDeskSettings,
  BgosOrderStatus,
  BgosProduct,
  BgosProductOrder,
} from '../src/types/bgos-contracts';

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

interface OrdersResponse {
  orders: BgosProductOrder[];
  pendingCount: number;
  activeCount: number;
  unpaidCount?: number;
  todaySales?: number;
  lowStockCount?: number;
  topItemName?: string | null;
  currency: string;
  whatsappConnected: boolean;
  orderDeskSettings?: BgosOrderDeskSettings;
  uiCopy?: UiCopy;
  availability?: {
    canAcceptNow: boolean;
    isPaused: boolean;
    isClosedNow: boolean;
    allowNextDayPreOrder: boolean;
    scheduledFor: 'today' | 'tomorrow';
    reason?: string;
  };
}

interface EodReportResponse {
  period: string;
  currency: string;
  businessName: string;
  summary: {
    totalOrders: number;
    totalSales: number;
    upiPaid: number;
    cashPaid: number;
    pendingPayment: number;
    topItems: Array<{ name: string; qty: number; revenue: number }>;
    lowStockItems: Array<{ id: string; name: string; stockQty: number; unit?: string | null }>;
  };
}

type DeskSection = 'queue' | 'stock' | 'zones' | 'staff';

const MODE_PRESETS: Array<{ key: BgosBusinessMode; title: string; hint: string }> = [
  { key: 'order_desk', title: 'Order Desk', hint: 'Cake, Bakery, Cafe, Boutique, Gift Store' },
  { key: 'booking_desk', title: 'Bookings Desk', hint: 'Parlour, Salon, Spa, Cleaning, Repair' },
  { key: 'admission_desk', title: 'Admissions Desk', hint: 'Coaching Center, College, Academy' },
  { key: 'quote_desk', title: 'Supply & Stock Desk', hint: 'Plyshop, Paint Shop, Hardware, Wholesale' },
];

const DEFAULT_UI_COPY: UiCopy = {
  mode: 'order_desk',
  deskTitle: 'Order Desk',
  deskSubtitle: 'WhatsApp menu orders, live stock, staff 1-tap accept & UPI tracking',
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
};

function timeAgo(iso: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function getPaymentChip(order: BgosProductOrder): { label: string; bg: string; fg: string } {
  if (order.paymentStatus === 'paid') {
    const m = (order.paymentMethod || 'upi').toUpperCase();
    return { label: `PAID · ${m}`, bg: '#DCFCE7', fg: '#166534' };
  }
  const m = (order.paymentMethod || '').toLowerCase();
  if (m.includes('upi') || m.includes('online')) {
    return { label: 'UPI · Verify', bg: '#FEF3C7', fg: '#B45309' };
  }
  return { label: 'COD · Unpaid', bg: '#FFF7ED', fg: '#C2410C' };
}

export default function OrdersScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [section, setSection] = useState<DeskSection>('queue');
  const [filter, setFilter] = useState<'pending' | 'confirmed' | 'ready' | 'unpaid' | 'all'>('pending');
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [products, setProducts] = useState<BgosProduct[]>([]);
  const [staffCandidates, setStaffCandidates] = useState<StaffCandidate[]>([]);
  const [storeUrl, setStoreUrl] = useState<string>('https://bgos.site');

  // Stock filter
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

  // Modals
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [pauseReasonDraft, setPauseReasonDraft] = useState('Rush hour — back in 30 mins');
  const [markPaidOrder, setMarkPaidOrder] = useState<BgosProductOrder | null>(null);
  const [payMethodDraft, setPayMethodDraft] = useState<'upi' | 'cash'>('upi');
  const [payRefDraft, setPayRefDraft] = useState('');
  const [modulesModalOpen, setModulesModalOpen] = useState(false);
  const [eodOpen, setEodOpen] = useState(false);
  const [eodPeriod, setEodPeriod] = useState<'today' | 'yesterday' | 'week'>('today');
  const [eodData, setEodData] = useState<EodReportResponse | null>(null);
  const [eodLoading, setEodLoading] = useState(false);

  // Delivery Zone draft
  const [zoneNameDraft, setZoneNameDraft] = useState('');
  const [zoneFeeDraft, setZoneFeeDraft] = useState('');
  const [freeAboveDraft, setFreeAboveDraft] = useState('');
  const [openTimeDraft, setOpenTimeDraft] = useState('09:00');
  const [closeTimeDraft, setCloseTimeDraft] = useState('22:00');
  const [savingConfig, setSavingConfig] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ordersRes, prodRes, cfgRes] = await Promise.all([
        apiRequest<OrdersResponse>('/api/bgos/orders'),
        apiRequest<{ products?: BgosProduct[]; storeUrl?: string; canonicalUrl?: string }>('/api/bgos/products').catch(() => null),
        apiRequest<{
          orderDeskSettings?: BgosOrderDeskSettings;
          staffCandidates?: StaffCandidate[];
        }>('/api/bgos/order-desk/config').catch(() => null),
      ]);
      setData(ordersRes);
      if (prodRes?.products) setProducts(prodRes.products);
      if (prodRes?.storeUrl) setStoreUrl(prodRes.storeUrl);
      else if (prodRes?.canonicalUrl) setStoreUrl(`${prodRes.canonicalUrl.replace(/\/+$/, '')}/store`);
      if (cfgRes?.staffCandidates) setStaffCandidates(cfgRes.staffCandidates);
      const desk = cfgRes?.orderDeskSettings || ordersRes.orderDeskSettings;
      if (desk) {
        setOpenTimeDraft(desk.openTime || '09:00');
        setCloseTimeDraft(desk.closeTime || '22:00');
        setFreeAboveDraft(
          desk.freeDeliveryAbove !== null && desk.freeDeliveryAbove !== undefined
            ? String(desk.freeDeliveryAbove)
            : '',
        );
        if (desk.pauseReason) setPauseReasonDraft(desk.pauseReason);
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to load Order Desk');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadEodReport = useCallback(async (period: 'today' | 'yesterday' | 'week') => {
    setEodLoading(true);
    try {
      const res = await apiRequest<EodReportResponse>(`/api/bgos/order-desk/reports?period=${period}`);
      setEodData(res);
    } catch (e: any) {
      Alert.alert('Report Error', e?.message || 'Could not load sales report');
    } finally {
      setEodLoading(false);
    }
  }, []);

  const deskSettings = data?.orderDeskSettings;
  const uiCopy = data?.uiCopy || DEFAULT_UI_COPY;
  const modules: BgosDeskModules = deskSettings?.modules || {
    catalogOrdering: true,
    slotBooking: false,
    inventoryStock: true,
    deliveryZones: true,
    pauseAndPreOrder: true,
    staffEscalation: true,
  };
  const currencySymbol = data?.currency === 'USD' ? '$' : '₹';

  const saveDeskConfig = async (patch: Partial<BgosOrderDeskSettings>) => {
    setSavingConfig(true);
    try {
      await apiRequest('/api/bgos/order-desk/config', {
        method: 'POST',
        body: patch,
      });
      await loadAll();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not save settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const updateOrderStatus = async (
    orderId: string,
    status: BgosOrderStatus,
    notifyCustomerWhatsapp = true,
  ) => {
    setUpdatingId(orderId);
    try {
      await apiRequest('/api/bgos/orders', {
        method: 'PATCH',
        body: { orderId, status, notifyCustomerWhatsapp },
      });
      await loadAll();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not update order');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmMarkPaid = async () => {
    if (!markPaidOrder) return;
    setUpdatingId(markPaidOrder.id);
    try {
      await apiRequest('/api/bgos/orders', {
        method: 'PATCH',
        body: {
          orderId: markPaidOrder.id,
          paymentStatus: 'paid',
          paymentMethod: payMethodDraft,
          paymentRef: payRefDraft.trim() || undefined,
        },
      });
      setMarkPaidOrder(null);
      setPayRefDraft('');
      await loadAll();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not mark paid');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleEscalateOrder = async (orderId: string) => {
    setUpdatingId(orderId);
    try {
      await apiRequest('/api/bgos/orders', {
        method: 'PATCH',
        body: { orderId, escalateToNextStaff: true },
      });
      Alert.alert('Escalated', 'Sent order alert to next staff member on WhatsApp.');
      await loadAll();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not escalate order');
    } finally {
      setUpdatingId(null);
    }
  };

  const adjustStock = async (params: {
    productId: string;
    variantId?: string;
    stockDelta?: number;
    inStock?: boolean;
    stockQty?: number;
  }) => {
    const busyKey = `${params.productId}:${params.variantId || 'base'}`;
    setStockBusyId(busyKey);
    try {
      const res = await apiRequest<{ products?: BgosProduct[] }>('/api/bgos/products', {
        method: 'PATCH',
        body: { quickStockAdjust: params },
      });
      if (res?.products) setProducts(res.products);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not update stock');
    } finally {
      setStockBusyId(null);
    }
  };

  const allOrders = data?.orders || [];
  const filteredOrders = useMemo(() => {
    return allOrders.filter((o) => {
      if (filter === 'all') return true;
      if (filter === 'unpaid') return o.status !== 'cancelled' && o.paymentStatus !== 'paid';
      return o.status === filter;
    });
  }, [allOrders, filter]);

  const stockStats = useMemo(() => {
    let low = 0;
    let out = 0;
    for (const p of products) {
      if (!p.inStock) out += 1;
      const th = typeof p.lowStockAt === 'number' ? p.lowStockAt : 3;
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        if (p.variants.some((v) => typeof v.stockQty === 'number' && v.stockQty > 0 && v.stockQty <= th)) {
          low += 1;
        }
      } else if (typeof p.stockQty === 'number' && p.stockQty > 0 && p.stockQty <= th) {
        low += 1;
      }
    }
    return { total: products.length, low, out };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !(p.category || '').toLowerCase().includes(q)) {
        return false;
      }
      if (stockFilter === 'out') return !p.inStock;
      if (stockFilter === 'low') {
        const th = typeof p.lowStockAt === 'number' ? p.lowStockAt : 3;
        if (Array.isArray(p.variants) && p.variants.length > 0) {
          return p.variants.some((v) => typeof v.stockQty === 'number' && v.stockQty <= th);
        }
        return typeof p.stockQty === 'number' && p.stockQty <= th;
      }
      return true;
    });
  }, [products, stockSearch, stockFilter]);

  const statusBadgeFor = (st: BgosOrderStatus) => {
    switch (st) {
      case 'pending':
        return { label: uiCopy.newTabLabel, bg: '#FEF3C7', fg: '#92400E' };
      case 'confirmed':
        return { label: uiCopy.packingTabLabel, bg: '#DBEAFE', fg: '#1E40AF' };
      case 'ready':
        return { label: uiCopy.readyTabLabel, bg: '#EDE9FE', fg: '#5B21B6' };
      case 'completed':
        return { label: uiCopy.doneTabLabel, bg: '#DCFCE7', fg: '#166534' };
      default:
        return { label: 'Cancelled', bg: '#FEE2E2', fg: '#991B1B' };
    }
  };

  const isPaused = Boolean(deskSettings?.isPaused);

  return (
    <Screen
      title={uiCopy.deskTitle}
      subtitle={uiCopy.deskSubtitle}
      onRefresh={loadAll}
    >
      {/* ── Top Dukaan-Style Live Store Status + Quick Actions Bar ── */}
      <Card
        style={{
          marginBottom: 12,
          backgroundColor: isPaused ? '#FFFBEB' : '#F0FDF4',
          borderColor: isPaused ? '#FDE68A' : '#BBF7D0',
          gap: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 5,
                  backgroundColor: isPaused ? '#D97706' : '#16A34A',
                }}
              />
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: '800',
                  color: isPaused ? '#92400E' : '#14532D',
                }}
              >
                {isPaused ? uiCopy.statusPausedLabel : uiCopy.statusOpenLabel}
              </Text>
            </View>
            <Text
              style={{
                fontSize: 11.5,
                color: isPaused ? '#B45309' : '#166534',
                marginTop: 2,
              }}
              numberOfLines={1}
            >
              {isPaused
                ? deskSettings?.pauseReason || 'Temporarily paused'
                : `Hours ${deskSettings?.openTime || '09:00'}–${deskSettings?.closeTime || '22:00'} • Pre-Order: ${
                    deskSettings?.allowNextDayPreOrder !== false ? 'ON' : 'OFF'
                  }`}
            </Text>
          </View>

          {modules.pauseAndPreOrder ? (
            <Pressable
              onPress={() => {
                if (isPaused) {
                  void saveDeskConfig({ isPaused: false, pauseReason: '' });
                } else {
                  setPauseModalOpen(true);
                }
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: isPaused ? '#16A34A' : '#FFFFFF',
                borderWidth: 1,
                borderColor: isPaused ? '#15803D' : '#FCD34D',
                paddingHorizontal: 11,
                paddingVertical: 7,
                borderRadius: 10,
              }}
            >
              <MaterialIcons
                name={isPaused ? 'play-circle-filled' : 'pause-circle-filled'}
                size={16}
                color={isPaused ? '#FFFFFF' : '#B45309'}
              />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: isPaused ? '#FFFFFF' : '#92400E',
                }}
              >
                {isPaused ? 'Resume' : 'Pause'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() =>
              void Share.share({
                message: `Browse ${uiCopy.catalogLabel} & place your order on WhatsApp or online:\n${storeUrl}`,
                url: storeUrl,
              }).catch(() => {})
            }
            style={{
              flex: 1,
              backgroundColor: colors.brand,
              paddingVertical: 8,
              borderRadius: 9,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            <MaterialIcons name="share" size={15} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
              Share Store Link
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setEodOpen(true);
              void loadEodReport(eodPeriod);
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#CBD5E1',
              paddingHorizontal: 11,
              paddingVertical: 8,
              borderRadius: 9,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <MaterialIcons name="bar-chart" size={16} color="#0F172A" />
            <Text style={{ color: '#0F172A', fontSize: 12, fontWeight: '700' }}>EOD Report</Text>
          </Pressable>
          <Pressable
            onPress={() => setModulesModalOpen(true)}
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#CBD5E1',
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 9,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="tune" size={17} color="#0F172A" />
          </Pressable>
        </View>
      </Card>

      {/* ── Vyapar-Style 4-Tile KPI Strip ── */}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Pressable
          onPress={() => {
            setEodOpen(true);
            void loadEodReport('today');
          }}
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 12,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 10,
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.muted }}>Today Sale</Text>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#047857', marginTop: 2 }}>
            {currencySymbol}
            {Math.round(data?.todaySales || 0).toLocaleString()}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setSection('queue');
            setFilter('pending');
          }}
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 12,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 10,
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.muted }}>
            {uiCopy.newTabLabel}
          </Text>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#D97706', marginTop: 2 }}>
            {data?.pendingCount || 0}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setSection('queue');
            setFilter('unpaid');
          }}
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 12,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 10,
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.muted }}>Unpaid</Text>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#DC2626', marginTop: 2 }}>
            {data?.unpaidCount || 0}
          </Text>
        </Pressable>

        {modules.inventoryStock ? (
          <Pressable
            onPress={() => {
              setSection('stock');
              setStockFilter('low');
            }}
            style={{
              flex: 1,
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              padding: 10,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.muted }}>Low Stock</Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#B91C1C', marginTop: 2 }}>
              {stockStats.low + stockStats.out}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* ── Desk Main Tabs ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginBottom: 12, maxHeight: 42 }}
        contentContainerStyle={{ gap: 8 }}
      >
        {(
          [
            { key: 'queue' as const, label: `Queue (${allOrders.length})` },
            ...(modules.catalogOrdering || modules.inventoryStock
              ? [{ key: 'stock' as const, label: `${uiCopy.catalogLabel} (${products.length})` }]
              : []),
            ...(modules.deliveryZones || modules.pauseAndPreOrder
              ? [{ key: 'zones' as const, label: 'Zones & Hours' }]
              : []),
            ...(modules.staffEscalation
              ? [{ key: 'staff' as const, label: 'Staff Alerts' }]
              : []),
          ]
        ).map((t) => {
          const active = section === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setSection(t.key)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 20,
                backgroundColor: active ? colors.ink : '#FFFFFF',
                borderWidth: 1,
                borderColor: active ? colors.ink : '#E2E8F0',
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: active ? '#FFFFFF' : colors.ink,
                }}
              >
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* ── SECTION 1: LIVE QUEUE (Orders / Bookings / Enquiries) ── */}
      {section === 'queue' ? (
        <>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            {(
              [
                { key: 'pending', label: `${uiCopy.newTabLabel} (${allOrders.filter((o) => o.status === 'pending').length})` },
                { key: 'confirmed', label: `${uiCopy.packingTabLabel} (${allOrders.filter((o) => o.status === 'confirmed').length})` },
                { key: 'ready', label: `${uiCopy.readyTabLabel} (${allOrders.filter((o) => o.status === 'ready').length})` },
                { key: 'unpaid', label: `Unpaid (${allOrders.filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'paid').length})` },
                { key: 'all', label: `All (${allOrders.length})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setFilter(tab.key)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 10,
                    backgroundColor: active ? colors.brand : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: active ? colors.brand : '#E2E8F0',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : colors.ink,
                    }}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {loading && !data ? (
            <View style={{ padding: 40, alignItems: 'center' }}>
              <ActivityIndicator size="large" color={colors.brand} />
            </View>
          ) : filteredOrders.length === 0 ? (
            <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
              <MaterialIcons name="inventory-2" size={32} color={colors.muted} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.ink }}>
                No items in this view
              </Text>
              <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center' }}>
                WhatsApp AI Bot &amp; Storefront orders appear here with instant staff alerts.
              </Text>
            </Card>
          ) : (
            <View style={{ gap: 12 }}>
              {filteredOrders.map((order) => {
                const badge = statusBadgeFor(order.status);
                const payChip = getPaymentChip(order);
                const isUpdating = updatingId === order.id;

                return (
                  <Card key={order.id} style={{ gap: 10 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>
                            #{order.orderNumber} • {order.customerName}
                          </Text>
                          {order.scheduledFor === 'tomorrow' ? (
                            <View
                              style={{
                                backgroundColor: '#DBEAFE',
                                paddingHorizontal: 6,
                                paddingVertical: 2,
                                borderRadius: 5,
                              }}
                            >
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#1E40AF' }}>
                                📅 {uiCopy.preOrderLabel}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                          {order.customerPhone} • {timeAgo(order.createdAt)} •{' '}
                          {order.deliveryZoneName
                            ? `${order.deliveryZoneName} (+${currencySymbol}${order.deliveryFee || 0})`
                            : order.fulfillment}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <View
                          style={{
                            backgroundColor: payChip.bg,
                            paddingHorizontal: 7,
                            paddingVertical: 4,
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: payChip.fg }}>
                            {payChip.label}
                          </Text>
                        </View>
                        <View
                          style={{
                            backgroundColor: badge.bg,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: badge.fg }}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View
                      style={{
                        backgroundColor: '#F8FAFC',
                        borderRadius: 10,
                        padding: 10,
                        gap: 4,
                      }}
                    >
                      {order.items.map((item, idx) => (
                        <Text key={idx} style={{ fontSize: 12.5, color: colors.ink, fontWeight: '600' }}>
                          {item.quantity}× {item.name}
                          {item.variantLabel ? ` (${item.variantLabel})` : ''}
                          {item.lineTotal ? ` — ${currencySymbol}${item.lineTotal}` : ''}
                        </Text>
                      ))}
                      {order.deliveryFee ? (
                        <Text style={{ fontSize: 11.5, color: '#475569' }}>
                          Delivery ({order.deliveryZoneName || 'Zone'}): {currencySymbol}
                          {order.deliveryFee}
                        </Text>
                      ) : null}
                      {order.totalAmount > 0 && (
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink, marginTop: 4 }}>
                          Total: {currencySymbol}
                          {order.totalAmount}
                          {order.paymentRef ? `  •  UTR: ${order.paymentRef}` : ''}
                        </Text>
                      )}
                      {order.address ? (
                        <Text style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                          📍 {order.address}
                        </Text>
                      ) : null}
                      {order.assignedStaffName ? (
                        <Text style={{ fontSize: 11, color: '#0369A1', fontWeight: '700', marginTop: 3 }}>
                          👤 {uiCopy.staffRoleLabel}: {order.assignedStaffName}
                          {(order.escalationStep || 0) > 0 ? ' (Escalated)' : ''}
                        </Text>
                      ) : null}
                    </View>

                    <View style={{ flexDirection: 'row', gap: 7, flexWrap: 'wrap' }}>
                      {order.status === 'pending' && (
                        <Pressable
                          disabled={isUpdating}
                          onPress={() => updateOrderStatus(order.id, 'confirmed', true)}
                          style={{
                            flex: 1,
                            minWidth: 110,
                            backgroundColor: '#1D4ED8',
                            paddingVertical: 9,
                            borderRadius: 10,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                            {isUpdating ? '...' : `✓ ${uiCopy.acceptBtnLabel}`}
                          </Text>
                        </Pressable>
                      )}
                      {order.status === 'confirmed' && (
                        <Pressable
                          disabled={isUpdating}
                          onPress={() => updateOrderStatus(order.id, 'ready', true)}
                          style={{
                            flex: 1,
                            minWidth: 110,
                            backgroundColor: '#4F46E5',
                            paddingVertical: 9,
                            borderRadius: 10,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                            {isUpdating ? '...' : uiCopy.readyBtnLabel}
                          </Text>
                        </Pressable>
                      )}
                      {order.status === 'ready' && (
                        <Pressable
                          disabled={isUpdating}
                          onPress={() => updateOrderStatus(order.id, 'completed', true)}
                          style={{
                            flex: 1,
                            minWidth: 110,
                            backgroundColor: '#059669',
                            paddingVertical: 9,
                            borderRadius: 10,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                            {isUpdating ? '...' : uiCopy.doneBtnLabel}
                          </Text>
                        </Pressable>
                      )}

                      {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
                        <Pressable
                          disabled={isUpdating}
                          onPress={() => {
                            setMarkPaidOrder(order);
                            setPayMethodDraft(
                              (order.paymentMethod || '').toLowerCase().includes('cash') ? 'cash' : 'upi',
                            );
                            setPayRefDraft(order.paymentRef || '');
                          }}
                          style={{
                            backgroundColor: '#ECFDF5',
                            borderWidth: 1,
                            borderColor: '#6EE7B7',
                            paddingHorizontal: 11,
                            paddingVertical: 9,
                            borderRadius: 10,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ color: '#047857', fontSize: 12, fontWeight: '800' }}>
                            {currencySymbol} Mark Paid
                          </Text>
                        </Pressable>
                      )}

                      {order.status === 'pending' && modules.staffEscalation && (
                        <Pressable
                          disabled={isUpdating}
                          onPress={() => void handleEscalateOrder(order.id)}
                          style={{
                            backgroundColor: '#FFFBEB',
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                            paddingHorizontal: 10,
                            paddingVertical: 9,
                            borderRadius: 10,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ color: '#B45309', fontSize: 11.5, fontWeight: '800' }}>
                            Escalate
                          </Text>
                        </Pressable>
                      )}

                      <Pressable
                        onPress={() => router.push('/inbox' as any)}
                        style={{
                          backgroundColor: '#DCFCE7',
                          paddingHorizontal: 11,
                          paddingVertical: 9,
                          borderRadius: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexDirection: 'row',
                          gap: 4,
                        }}
                      >
                        <MaterialIcons name="chat" size={15} color="#166534" />
                        <Text style={{ color: '#166534', fontSize: 11.5, fontWeight: '800' }}>
                          Takeover
                        </Text>
                      </Pressable>
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </>
      ) : null}

      {/* ── SECTION 2: VYAPAR/DUKAAN MENU, VARIANTS & STOCK ADJUSTER ── */}
      {section === 'stock' ? (
        <View style={{ gap: 10 }}>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
                Stock &amp; Menu Sync ({stockStats.total} items)
              </Text>
              <Pressable
                onPress={() => router.push('/products-management')}
                style={{
                  backgroundColor: colors.brandSoft,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.brandDark }}>
                  + Add / Edit
                </Text>
              </Pressable>
            </View>

            <TextInput
              value={stockSearch}
              onChangeText={setStockSearch}
              placeholder="Search items or categories..."
              placeholderTextColor="#94A3B8"
              style={{
                borderWidth: 1,
                borderColor: '#CBD5E1',
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 8,
                fontSize: 13,
                backgroundColor: '#F8FAFC',
                color: colors.ink,
              }}
            />

            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(
                [
                  { k: 'all', l: `All (${stockStats.total})` },
                  { k: 'low', l: `Low Stock (${stockStats.low})` },
                  { k: 'out', l: `Out of Stock (${stockStats.out})` },
                ] as const
              ).map((f) => {
                const active = stockFilter === f.k;
                return (
                  <Pressable
                    key={f.k}
                    onPress={() => setStockFilter(f.k)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: active ? colors.ink : '#F1F5F9',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '700',
                        color: active ? '#FFFFFF' : colors.ink,
                      }}
                    >
                      {f.l}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {filteredProducts.length === 0 ? (
            <Card style={{ alignItems: 'center', paddingVertical: 24, gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>
                No matching items
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.muted }}>
                Add items in Products &amp; Catalog to sync stock with WhatsApp Bot.
              </Text>
            </Card>
          ) : (
            filteredProducts.map((prod) => {
              const hasVars = Array.isArray(prod.variants) && prod.variants.length > 0;
              const isBusy = stockBusyId === `${prod.id}:base`;
              return (
                <Card key={prod.id} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>
                        {prod.name}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.muted }}>
                        {prod.category} • {currencySymbol}
                        {prod.price ?? 0}
                        {prod.unit ? ` / ${prod.unit}` : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Switch
                        disabled={isBusy}
                        value={prod.inStock !== false}
                        onValueChange={(val) => void adjustStock({ productId: prod.id, inStock: val })}
                        trackColor={{ true: colors.brand }}
                      />
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '800',
                          color: prod.inStock !== false ? '#047857' : '#B91C1C',
                        }}
                      >
                        {prod.inStock !== false ? 'In Stock' : 'Out of Stock'}
                      </Text>
                    </View>
                  </View>

                  {hasVars ? (
                    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9', paddingTop: 6 }}>
                      {prod.variants!.map((v) => {
                        const vBusy = stockBusyId === `${prod.id}:${v.id}`;
                        const vLow =
                          typeof v.stockQty === 'number' &&
                          v.stockQty > 0 &&
                          v.stockQty <= (prod.lowStockAt ?? 3);
                        return (
                          <View
                            key={v.id}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              backgroundColor: '#F8FAFC',
                              paddingHorizontal: 10,
                              paddingVertical: 7,
                              borderRadius: 8,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>
                                {v.label} — {currencySymbol}
                                {v.price}
                              </Text>
                              {vLow ? (
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B45309' }}>
                                  ⚠️ Low stock
                                </Text>
                              ) : !v.inStock ? (
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B91C1C' }}>
                                  Out of stock
                                </Text>
                              ) : null}
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Pressable
                                disabled={vBusy}
                                onPress={() =>
                                  void adjustStock({ productId: prod.id, variantId: v.id, stockDelta: -1 })
                                }
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 7,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#CBD5E1',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <MaterialIcons name="remove" size={16} color={colors.ink} />
                              </Pressable>
                              <Text style={{ minWidth: 26, textAlign: 'center', fontWeight: '800', fontSize: 13 }}>
                                {typeof v.stockQty === 'number' ? v.stockQty : v.inStock ? '∞' : '0'}
                              </Text>
                              <Pressable
                                disabled={vBusy}
                                onPress={() =>
                                  void adjustStock({ productId: prod.id, variantId: v.id, stockDelta: 1 })
                                }
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 7,
                                  backgroundColor: colors.brandSoft,
                                  borderWidth: 1,
                                  borderColor: '#86EFAC',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <MaterialIcons name="add" size={16} color={colors.brandDark} />
                              </Pressable>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor: '#F8FAFC',
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        borderRadius: 8,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.muted }}>
                        Available Stock ({prod.unit || 'qty'})
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Pressable
                          disabled={isBusy}
                          onPress={() => void adjustStock({ productId: prod.id, stockDelta: -1 })}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 7,
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <MaterialIcons name="remove" size={16} color={colors.ink} />
                        </Pressable>
                        <Text style={{ minWidth: 28, textAlign: 'center', fontWeight: '800', fontSize: 13 }}>
                          {typeof prod.stockQty === 'number' ? prod.stockQty : prod.inStock ? '∞' : '0'}
                        </Text>
                        <Pressable
                          disabled={isBusy}
                          onPress={() => void adjustStock({ productId: prod.id, stockDelta: 1 })}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 7,
                            backgroundColor: colors.brandSoft,
                            borderWidth: 1,
                            borderColor: '#86EFAC',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <MaterialIcons name="add" size={16} color={colors.brandDark} />
                        </Pressable>
                      </View>
                    </View>
                  )}
                </Card>
              );
            })
          )}
        </View>
      ) : null}

      {/* ── SECTION 3: DELIVERY ZONES, FEES & AFTER-HOURS PRE-ORDER ── */}
      {section === 'zones' ? (
        <View style={{ gap: 12 }}>
          {modules.deliveryZones ? (
            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.ink }}>
                Delivery Zones &amp; Area Fees
              </Text>
              <Text style={{ fontSize: 12, color: colors.muted }}>
                Customers pick their area in WhatsApp chat and the zone fee is automatically added to total.
              </Text>

              {(deskSettings?.deliveryZones || []).map((z) => (
                <View
                  key={z.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: '#F8FAFC',
                    borderRadius: 9,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                  }}
                >
                  <View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>{z.name}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.brandDark, fontWeight: '700' }}>
                      Delivery Fee: {z.fee > 0 ? `${currencySymbol}${z.fee}` : 'Free'}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      const nextZones = (deskSettings?.deliveryZones || []).filter((x) => x.id !== z.id);
                      void saveDeskConfig({ deliveryZones: nextZones });
                    }}
                    style={{ padding: 6 }}
                  >
                    <MaterialIcons name="delete-outline" size={19} color="#DC2626" />
                  </Pressable>
                </View>
              ))}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={zoneNameDraft}
                  onChangeText={setZoneNameDraft}
                  placeholder="Area (e.g. Boring Road)"
                  placeholderTextColor="#94A3B8"
                  style={{
                    flex: 2,
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 9,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontSize: 12.5,
                    color: colors.ink,
                  }}
                />
                <TextInput
                  value={zoneFeeDraft}
                  onChangeText={setZoneFeeDraft}
                  placeholder={`Fee (${currencySymbol})`}
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 9,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontSize: 12.5,
                    color: colors.ink,
                  }}
                />
                <Pressable
                  disabled={savingConfig || !zoneNameDraft.trim()}
                  onPress={() => {
                    const nextZone: BgosDeliveryZone = {
                      id: `zone_${Date.now()}`,
                      name: zoneNameDraft.trim(),
                      fee: Math.max(0, Number(zoneFeeDraft) || 0),
                      active: true,
                    };
                    setZoneNameDraft('');
                    setZoneFeeDraft('');
                    void saveDeskConfig({
                      deliveryZones: [...(deskSettings?.deliveryZones || []), nextZone],
                    });
                  }}
                  style={{
                    backgroundColor: colors.brand,
                    paddingHorizontal: 14,
                    borderRadius: 9,
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 }}>Add</Text>
                </Pressable>
              </View>

              <Field
                label={`Free Delivery Above (${currencySymbol}) — optional`}
                value={freeAboveDraft}
                onChangeText={setFreeAboveDraft}
                keyboardType="numeric"
                placeholder="e.g. 499"
              />
            </Card>
          ) : null}

          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.ink }}>
              Store Hours &amp; Next-Day Pre-Order
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>
                  Accept Next-Day Pre-Orders after closing
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>
                  When closed or paused, customers can still pre-order for tomorrow.
                </Text>
              </View>
              <Switch
                value={deskSettings?.allowNextDayPreOrder !== false}
                onValueChange={(val) => void saveDeskConfig({ allowNextDayPreOrder: val })}
                trackColor={{ true: colors.brand }}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Open (HH:MM)"
                  value={openTimeDraft}
                  onChangeText={setOpenTimeDraft}
                  placeholder="09:00"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Close (HH:MM)"
                  value={closeTimeDraft}
                  onChangeText={setCloseTimeDraft}
                  placeholder="22:00"
                />
              </View>
            </View>
            <Action
              label={savingConfig ? 'Saving...' : 'Save Hours & Delivery Rules'}
              icon="save"
              disabled={savingConfig}
              onPress={() =>
                void saveDeskConfig({
                  openTime: openTimeDraft,
                  closeTime: closeTimeDraft,
                  freeDeliveryAbove: freeAboveDraft.trim() ? Number(freeAboveDraft) : null,
                })
              }
            />
          </Card>
        </View>
      ) : null}

      {/* ── SECTION 4: STAFF WHATSAPP 1-TAP ACCEPT & 5-MIN ESCALATION ── */}
      {section === 'staff' ? (
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.ink }}>
              Staff WhatsApp Escalation Chain
            </Text>
            <Pressable onPress={() => router.push('/team-management')}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.brand }}>+ Manage Team</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 12, color: colors.muted, lineHeight: 17 }}>
            New orders are sent with a 1-Tap &quot;Accept Order&quot; WhatsApp button. If unaccepted within{' '}
            {deskSettings?.escalationMinutes || 5} mins, it automatically moves to the next staff member and alerts the owner.
          </Text>

          {staffCandidates.filter((s) => Boolean(s.phone)).length === 0 ? (
            <View style={{ padding: 14, backgroundColor: '#FFFBEB', borderRadius: 10, gap: 6 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#92400E' }}>
                No team members with WhatsApp phone numbers yet.
              </Text>
              <Text style={{ fontSize: 11.5, color: '#B45309' }}>
                Add staff phone numbers under Team Management so orders go to your team automatically.
              </Text>
            </View>
          ) : (
            staffCandidates.map((member) => {
              const selectedIds = deskSettings?.staffRoutingUserIds || [];
              const enabled = selectedIds.length === 0 ? Boolean(member.phone) : selectedIds.includes(member.id);
              return (
                <View
                  key={member.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: '#F8FAFC',
                    borderRadius: 10,
                    padding: 10,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
                      {member.name} ({member.role})
                    </Text>
                    <Text style={{ fontSize: 11.5, color: member.phone ? colors.muted : '#DC2626' }}>
                      {member.phone || 'Phone missing — update in Team Management'}
                    </Text>
                  </View>
                  <Switch
                    disabled={!member.phone || savingConfig}
                    value={enabled}
                    onValueChange={(val) => {
                      const baseList =
                        selectedIds.length > 0
                          ? selectedIds
                          : staffCandidates.filter((s) => s.phone).map((s) => s.id);
                      const nextList = val
                        ? Array.from(new Set([...baseList, member.id]))
                        : baseList.filter((id) => id !== member.id);
                      void saveDeskConfig({ staffRoutingUserIds: nextList });
                    }}
                    trackColor={{ true: colors.brand }}
                  />
                </View>
              );
            })
          )}
        </Card>
      ) : null}

      {/* ── PAUSE ORDERS MODAL ── */}
      <BottomSheetModal
        visible={pauseModalOpen}
        onClose={() => setPauseModalOpen(false)}
        title={uiCopy.pauseBtnLabel}
        footer={
          <Action
            label={savingConfig ? 'Pausing...' : 'Confirm Pause'}
            icon="pause"
            disabled={savingConfig}
            onPress={() => {
              setPauseModalOpen(false);
              void saveDeskConfig({ isPaused: true, pauseReason: pauseReasonDraft });
            }}
          />
        }
      >
        <Text style={{ fontSize: 12.5, color: colors.muted }}>
          Customers messaging on WhatsApp or opening your storefront will see this note immediately.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {['Rush hour — back in 30 mins', 'Out of stock for today', 'Closed early today'].map((preset) => (
            <Pressable
              key={preset}
              onPress={() => setPauseReasonDraft(preset)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: pauseReasonDraft === preset ? colors.brandSoft : '#F1F5F9',
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.ink }}>{preset}</Text>
            </Pressable>
          ))}
        </View>
        <Field
          label="Custom Pause Message"
          value={pauseReasonDraft}
          onChangeText={setPauseReasonDraft}
          placeholder="Back in 30 mins"
        />
      </BottomSheetModal>

      {/* ── MARK PAID MODAL (Vyapar UPI/Cash Verify) ── */}
      <BottomSheetModal
        visible={Boolean(markPaidOrder)}
        onClose={() => setMarkPaidOrder(null)}
        title={`Mark Paid — #${markPaidOrder?.orderNumber || ''}`}
        footer={
          <Action
            label={updatingId ? 'Saving...' : `Confirm Paid (${currencySymbol}${markPaidOrder?.totalAmount || 0})`}
            icon="check-circle"
            disabled={Boolean(updatingId)}
            onPress={() => void handleConfirmMarkPaid()}
          />
        }
      >
        <Text style={{ fontSize: 12.5, color: colors.muted }}>
          Verify UPI payment in your bank app or confirm cash received before marking paid.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(
            [
              { k: 'upi' as const, label: 'UPI / Online Verified' },
              { k: 'cash' as const, label: 'Cash Collected' },
            ]
          ).map((pm) => {
            const active = payMethodDraft === pm.k;
            return (
              <Pressable
                key={pm.k}
                onPress={() => setPayMethodDraft(pm.k)}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: 10,
                  borderWidth: 1.5,
                  borderColor: active ? colors.brand : '#E2E8F0',
                  backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: active ? colors.brandDark : colors.ink }}>
                  {pm.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Field
          label="UPI UTR / Payment Ref (Optional)"
          value={payRefDraft}
          onChangeText={setPayRefDraft}
          placeholder="e.g. 431988120911"
        />
      </BottomSheetModal>

      {/* ── BUSINESS MODE & MODULE SWITCHER MODAL ── */}
      <BottomSheetModal
        visible={modulesModalOpen}
        onClose={() => setModulesModalOpen(false)}
        title="Business Mode & Modules"
      >
        <Text style={{ fontSize: 12, color: colors.muted }}>
          Choose the workflow that matches your business. Labels &amp; WhatsApp flows adapt automatically.
        </Text>
        <View style={{ gap: 8 }}>
          {MODE_PRESETS.map((m) => {
            const active = uiCopy.mode === m.key;
            return (
              <Pressable
                key={m.key}
                onPress={() => {
                  setModulesModalOpen(false);
                  void saveDeskConfig({ mode: m.key });
                }}
                style={{
                  padding: 11,
                  borderRadius: 11,
                  borderWidth: 1.5,
                  borderColor: active ? colors.brand : '#E2E8F0',
                  backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
                  {m.title} {active ? '✓' : ''}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>{m.hint}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink, marginTop: 8 }}>
          Active Feature Toggles
        </Text>
        {(
          [
            { k: 'catalogOrdering' as const, label: 'WhatsApp Menu & Catalog Orders' },
            { k: 'inventoryStock' as const, label: 'Stock Quantity & Low-Stock Alerts' },
            { k: 'deliveryZones' as const, label: 'Delivery Zones & Area Fees' },
            { k: 'pauseAndPreOrder' as const, label: 'Pause Switch & Next-Day Pre-Order' },
            { k: 'staffEscalation' as const, label: 'Staff WhatsApp 1-Tap & 5-Min Escalation' },
          ]
        ).map((mod) => (
          <View
            key={mod.k}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink }}>{mod.label}</Text>
            <Switch
              value={modules[mod.k]}
              onValueChange={(val) =>
                void saveDeskConfig({ modules: { ...modules, [mod.k]: val } })
              }
              trackColor={{ true: colors.brand }}
            />
          </View>
        ))}
      </BottomSheetModal>

      {/* ── VYAPAR-STYLE EOD SALES & TOP ITEMS REPORT MODAL ── */}
      <Modal
        visible={eodOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEodOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              padding: 18,
              maxHeight: '85%',
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
                Sales &amp; Top Items Report
              </Text>
              <Pressable onPress={() => setEodOpen(false)}>
                <MaterialIcons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['today', 'yesterday', 'week'] as const).map((p) => {
                const active = eodPeriod === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => {
                      setEodPeriod(p);
                      void loadEodReport(p);
                    }}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 16,
                      backgroundColor: active ? colors.ink : '#F1F5F9',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : colors.ink }}>
                      {p === 'today' ? 'Today' : p === 'yesterday' ? 'Yesterday' : 'Last 7 Days'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {eodLoading || !eodData ? (
              <View style={{ padding: 30, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={colors.brand} />
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, backgroundColor: '#ECFDF5', padding: 12, borderRadius: 12 }}>
                    <Text style={{ fontSize: 11, color: '#065F46', fontWeight: '700' }}>Total Sales</Text>
                    <Text style={{ fontSize: 18, fontWeight: '800', color: '#047857' }}>
                      {currencySymbol}
                      {eodData.summary.totalSales.toLocaleString()}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#065F46' }}>
                      {eodData.summary.totalOrders} orders
                    </Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#EFF6FF', padding: 12, borderRadius: 12, gap: 2 }}>
                    <Text style={{ fontSize: 11, color: '#1E40AF', fontWeight: '700' }}>UPI: {currencySymbol}{eodData.summary.upiPaid}</Text>
                    <Text style={{ fontSize: 11, color: '#1E40AF', fontWeight: '700' }}>Cash: {currencySymbol}{eodData.summary.cashPaid}</Text>
                    <Text style={{ fontSize: 11, color: '#B45309', fontWeight: '700' }}>Unpaid: {currencySymbol}{eodData.summary.pendingPayment}</Text>
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
                    Top Selling Items
                  </Text>
                  {eodData.summary.topItems.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.muted }}>No sales recorded in this period.</Text>
                  ) : (
                    eodData.summary.topItems.map((it, i) => (
                      <View
                        key={i}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          backgroundColor: '#F8FAFC',
                          padding: 9,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink, flex: 1 }}>
                          {i + 1}. {it.name} ({it.qty}×)
                        </Text>
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.brandDark }}>
                          {currencySymbol}
                          {it.revenue.toLocaleString()}
                        </Text>
                      </View>
                    ))
                  )}
                </View>

                {eodData.summary.lowStockItems.length > 0 ? (
                  <View style={{ gap: 5 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#B91C1C' }}>
                      Low / Out-of-Stock Refill List
                    </Text>
                    {eodData.summary.lowStockItems.map((ls) => (
                      <Text key={ls.id} style={{ fontSize: 12, color: '#991B1B' }}>
                        • {ls.name}: {ls.stockQty} {ls.unit || 'left'}
                      </Text>
                    ))}
                  </View>
                ) : null}

                <Action
                  label="Share EOD Summary on WhatsApp"
                  icon="share"
                  onPress={() => {
                    const topTxt = eodData.summary.topItems
                      .slice(0, 5)
                      .map((it, idx) => `${idx + 1}. ${it.name} (${it.qty}x - ${currencySymbol}${it.revenue})`)
                      .join('\n');
                    void Share.share({
                      message:
                        `📊 *${eodData.businessName} — Sales Summary (${eodPeriod.toUpperCase()})*\n` +
                        `• Total Sales: ${currencySymbol}${eodData.summary.totalSales} (${eodData.summary.totalOrders} orders)\n` +
                        `• UPI Paid: ${currencySymbol}${eodData.summary.upiPaid} | Cash: ${currencySymbol}${eodData.summary.cashPaid} | Unpaid: ${currencySymbol}${eodData.summary.pendingPayment}\n` +
                        (topTxt ? `\n🏆 *Top Items:*\n${topTxt}` : ''),
                    }).catch(() => {});
                  }}
                />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
