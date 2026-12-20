import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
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
  pending: { label: 'New / Pending', bg: '#FEF3C7', fg: '#92400E' },
  confirmed: { label: 'Packing', bg: '#DBEAFE', fg: '#1E40AF' },
  ready: { label: 'Ready / Out', bg: '#E0E7FF', fg: '#3730A3' },
  completed: { label: 'Delivered', bg: '#DCFCE7', fg: '#166534' },
  cancelled: { label: 'Cancelled', bg: '#FEE2E2', fg: '#991B1B' },
};

export default function OrdersScreen() {
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'active' | 'all' | 'completed'>('active');
  const [data, setData] = useState<OrdersResponse | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<OrdersResponse>('/api/bgos/orders');
      setData(res);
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

  const orders = (data?.orders || []).filter((o) => {
    if (filter === 'active') {
      return o.status === 'pending' || o.status === 'confirmed' || o.status === 'ready';
    }
    if (filter === 'completed') return o.status === 'completed';
    return true;
  });

  const currencySymbol = data?.currency === 'USD' ? '$' : '₹';

  return (
    <Screen
      title="Orders & Packing"
      subtitle="Incoming Digital Menu & WhatsApp AI orders."
      onRefresh={loadOrders}
    >
      {/* Summary & Filter */}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: '#B45309' }}>
            {data?.pendingCount ?? 0}
          </Text>
          <Text style={{ fontSize: 11, color: colors.muted }}>Pending</Text>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.brand }}>
            {data?.activeCount ?? 0}
          </Text>
          <Text style={{ fontSize: 11, color: colors.muted }}>Ready to Pack</Text>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>
            {data?.orders?.length ?? 0}
          </Text>
          <Text style={{ fontSize: 11, color: colors.muted }}>Total Orders</Text>
        </Card>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
        {(
          [
            { key: 'active', label: 'Active' },
            { key: 'completed', label: 'Delivered' },
            { key: 'all', label: 'All' },
          ] as const
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setFilter(tab.key)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: active ? colors.brand : '#FFFFFF',
                borderWidth: 1,
                borderColor: active ? colors.brand : '#E2E8F0',
              }}
            >
              <Text
                style={{
                  fontSize: 12.5,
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
            No orders in this view
          </Text>
          <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center' }}>
            Orders placed from your Digital Menu link or WhatsApp AI Agent will appear here ready to pack.
          </Text>
        </Card>
      ) : (
        <View style={{ gap: 12 }}>
          {orders.map((order) => {
            const badge = STATUS_BADGE[order.status] || STATUS_BADGE.pending;
            const isUpdating = updatingId === order.id;
            return (
              <Card key={order.id} style={{ gap: 10 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <View>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>
                      #{order.orderNumber} • {order.customerName}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.muted }}>
                      {order.customerPhone} • {order.fulfillment}
                    </Text>
                  </View>
                  <View
                    style={{
                      backgroundColor: badge.bg,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: badge.fg }}>
                      {badge.label}
                    </Text>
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
                  {order.notes ? (
                    <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                      {order.notes}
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
