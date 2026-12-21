import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  Share,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Screen, Card, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';

interface OrderItem {
  name: string;
  quantity: number;
  unitPrice?: number | null;
  lineTotal?: number | null;
}

interface BgosOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  status: 'pending' | 'confirmed' | 'ready' | 'completed' | 'cancelled';
  fulfillment: string;
  totalAmount: number;
  currency: string;
  address?: string | null;
  notes?: string | null;
  items: OrderItem[];
  createdAt: string;
  whatsappUrl?: string | null;
}

interface OrdersResponse {
  orders: BgosOrderRow[];
  pendingCount: number;
  activeCount: number;
  currency: string;
  whatsappConnected: boolean;
}

const STATUS_BADGE: Record<
  BgosOrderRow['status'],
  { label: string; bg: string; fg: string }
> = {
  pending: { label: 'New', bg: '#FEF3C7', fg: '#92400E' },
  confirmed: { label: 'Packing', bg: '#DBEAFE', fg: '#1E40AF' },
  ready: { label: 'Ready', bg: '#EDE9FE', fg: '#5B21B6' },
  completed: { label: 'Delivered', bg: '#DCFCE7', fg: '#166534' },
  cancelled: { label: 'Cancelled', bg: '#FEE2E2', fg: '#991B1B' },
};

function getPaymentBadge(notes?: string | null): { label: string; bg: string; fg: string } {
  const txt = (notes || '').toLowerCase();
  if (txt.includes('upi') || txt.includes('online')) {
    return { label: 'UPI / Online', bg: '#ECFDF5', fg: '#047857' };
  }
  return { label: 'Cash / COD', bg: '#FFF7ED', fg: '#C2410C' };
}

export default function OrdersScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'pending' | 'confirmed' | 'ready' | 'completed' | 'all'>('pending');
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [storeUrl, setStoreUrl] = useState<string>('https://bgos.site');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const [ordersRes, prodRes] = await Promise.all([
        apiRequest<OrdersResponse>('/api/bgos/orders'),
        apiRequest<{ storeUrl?: string; canonicalUrl?: string }>('/api/bgos/products').catch(() => null),
      ]);
      setData(ordersRes);
      if (prodRes?.storeUrl) setStoreUrl(prodRes.storeUrl);
      else if (prodRes?.canonicalUrl) setStoreUrl(`${prodRes.canonicalUrl.replace(/\/+$/, '')}/store`);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const updateOrderStatus = async (
    orderId: string,
    status: BgosOrderRow['status'],
    notifyCustomerWhatsapp = true,
  ) => {
    setUpdatingId(orderId);
    try {
      await apiRequest('/api/bgos/orders', {
        method: 'PATCH',
        body: JSON.stringify({ orderId, status, notifyCustomerWhatsapp }),
      });
      await loadOrders();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not update order');
    } finally {
      setUpdatingId(null);
    }
  };

  const allOrders = data?.orders || [];
  const orders = allOrders.filter((o) => {
    if (filter === 'all') return true;
    return o.status === filter;
  });

  const currencySymbol = data?.currency === 'USD' ? '$' : '₹';

  return (
    <Screen
      title="Orders & Packing"
      subtitle="Live Digital Menu & WhatsApp AI orders."
      onRefresh={loadOrders}
    >
      {/* Top Digital Menu / Storefront Card */}
      <Card
        style={{
          marginBottom: 12,
          backgroundColor: '#F0FDF4',
          borderColor: '#BBF7D0',
          gap: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#14532D' }}>
              Digital Menu & Storefront
            </Text>
            <Text style={{ fontSize: 11.5, color: '#166534', marginTop: 2 }} numberOfLines={1}>
              {storeUrl.replace(/^https?:\/\//, '')}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/products-management')}
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#BBF7D0',
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 8,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#166534' }}>
              Edit Menu
            </Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => Linking.openURL(storeUrl).catch(() => {})}
            style={{
              flex: 1,
              backgroundColor: colors.brand,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <MaterialIcons name="storefront" size={16} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
              Open Storefront
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void Share.share({
                message: `Browse our Digital Menu & order online:\n${storeUrl}`,
                url: storeUrl,
              }).catch(() => {})
            }
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#BBF7D0',
              paddingHorizontal: 14,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <MaterialIcons name="share" size={16} color="#166534" />
            <Text style={{ color: '#166534', fontSize: 12.5, fontWeight: '700' }}>Share</Text>
          </Pressable>
        </View>
      </Card>

      {/* Pipeline Tabs */}
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {(
          [
            { key: 'pending', label: `New (${allOrders.filter((o) => o.status === 'pending').length})` },
            { key: 'confirmed', label: `Packing (${allOrders.filter((o) => o.status === 'confirmed').length})` },
            { key: 'ready', label: `Ready (${allOrders.filter((o) => o.status === 'ready').length})` },
            { key: 'completed', label: `Done (${allOrders.filter((o) => o.status === 'completed').length})` },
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
                paddingVertical: 7,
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
      ) : orders.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <MaterialIcons name="inventory-2" size={32} color={colors.muted} />
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.ink }}>
            No orders in this stage
          </Text>
          <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center' }}>
            Orders placed from your Digital Menu link or WhatsApp AI Agent appear here automatically.
          </Text>
        </Card>
      ) : (
        <View style={{ gap: 12 }}>
          {orders.map((order) => {
            const badge = STATUS_BADGE[order.status] || STATUS_BADGE.pending;
            const payBadge = getPaymentBadge(order.notes);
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
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>
                      #{order.orderNumber} • {order.customerName}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                      {order.customerPhone} • {order.fulfillment}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <View
                      style={{
                        backgroundColor: payBadge.bg,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: payBadge.fg }}>
                        {payBadge.label}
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
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: badge.fg }}>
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
                      {item.lineTotal ? ` (${currencySymbol}${item.lineTotal})` : ''}
                    </Text>
                  ))}
                  {order.totalAmount > 0 && (
                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink, marginTop: 4 }}>
                      Total: {currencySymbol}{order.totalAmount}
                    </Text>
                  )}
                  {order.address ? (
                    <Text style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                      📍 {order.address}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {order.status === 'pending' && (
                    <Pressable
                      disabled={isUpdating}
                      onPress={() => updateOrderStatus(order.id, 'confirmed', true)}
                      style={{
                        flex: 1,
                        backgroundColor: '#1D4ED8',
                        paddingVertical: 9,
                        borderRadius: 10,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                        {isUpdating ? '...' : 'Start Packing'}
                      </Text>
                    </Pressable>
                  )}
                  {(order.status === 'pending' || order.status === 'confirmed') && (
                    <Pressable
                      disabled={isUpdating}
                      onPress={() => updateOrderStatus(order.id, 'ready', true)}
                      style={{
                        flex: 1,
                        backgroundColor: '#4F46E5',
                        paddingVertical: 9,
                        borderRadius: 10,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                        {isUpdating ? '...' : 'Mark Ready'}
                      </Text>
                    </Pressable>
                  )}
                  {order.status !== 'completed' && order.status !== 'cancelled' && (
                    <Pressable
                      disabled={isUpdating}
                      onPress={() => updateOrderStatus(order.id, 'completed', true)}
                      style={{
                        flex: 1,
                        backgroundColor: '#059669',
                        paddingVertical: 9,
                        borderRadius: 10,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                        {isUpdating ? '...' : 'Delivered'}
                      </Text>
                    </Pressable>
                  )}
                  {order.whatsappUrl && (
                    <Pressable
                      onPress={() => Linking.openURL(order.whatsappUrl!).catch(() => {})}
                      style={{
                        backgroundColor: '#DCFCE7',
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <MaterialIcons name="chat" size={16} color="#166534" />
                    </Pressable>
                  )}
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
