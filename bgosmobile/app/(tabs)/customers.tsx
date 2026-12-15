import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Screen, SegmentedBar } from '../../src/components/ui';
import { InboxView } from '../inbox';
import { LeadsView } from '../leads';
import { AppointmentsView } from '../appointments';

type CustomerSegment = 'inbox' | 'leads' | 'appointments';

const SEGMENTS: Array<{
  key: CustomerSegment;
  label: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
}> = [
  { key: 'inbox', label: 'Inbox', icon: 'chat' },
  { key: 'leads', label: 'Leads', icon: 'people-outline' },
  { key: 'appointments', label: 'Bookings', icon: 'event' },
];

/**
 * Customers Tab — Unifies daily revenue & communication workflows:
 * Omnichannel Inbox, CRM Leads Pipeline, and Appointments Calendar.
 */
export default function CustomersScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [segment, setSegment] = useState<CustomerSegment>(() => {
    const raw = String(params.tab || '').toLowerCase();
    if (raw === 'leads') return 'leads';
    if (raw === 'appointments' || raw === 'bookings') return 'appointments';
    return 'inbox';
  });

  useEffect(() => {
    const raw = String(params.tab || '').toLowerCase();
    if (raw === 'leads' || raw === 'appointments' || raw === 'inbox') {
      setSegment(raw);
    } else if (raw === 'bookings') {
      setSegment('appointments');
    }
  }, [params.tab]);

  return (
    <Screen
      title="Customers"
      headerIcon="people"
      subtitle="Inbox chats, CRM leads & appointments"
      showBack={false}
      scrollable={false}
    >
      {/* Top 3-way Segment Switcher */}
      <View
        style={{
          backgroundColor: '#FFFFFF',
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: '#E2E8F0',
        }}
      >
        <SegmentedBar items={SEGMENTS} value={segment} onChange={setSegment} />
      </View>

      <View style={{ flex: 1 }}>
        {segment === 'inbox' && <InboxView embedded />}
        {segment === 'leads' && <LeadsView embedded />}
        {segment === 'appointments' && <AppointmentsView embedded />}
      </View>
    </Screen>
  );
}
