import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
  Avatar,
  Card,
  Empty,
  ErrorNotice,
  Loading,
  Screen,
  SearchPill,
  colors,
  ui,
} from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { withProtectedRoute } from '../src/components/navigation/protected-route';

type ResponseItem = {
  id: string;
  form: { name: string };
  respondentName: string;
  respondent?: string;
  createdAt: string;
  data: Record<string, unknown>;
};

function summarizeResponsePreview(data: Record<string, unknown>): string {
  const entries = Object.entries(data || {}).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim() !== '',
  );
  if (entries.length === 0) return 'Tap to view submission details';
  return entries
    .slice(0, 2)
    .map(([key, val]) => `${key}: ${typeof val === 'string' ? val : JSON.stringify(val)}`)
    .join(' · ');
}

function ResponsesScreen() {
  const resource = useResource<{ responses: ResponseItem[] }>('/api/forms/responses?limit=100', 15000);
  const [selected, setSelected] = useState<ResponseItem | null>(null);
  const [search, setSearch] = useState('');

  const responses = resource.data?.responses || [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return responses;
    return responses.filter((r) => {
      const hay = `${r.respondentName || ''} ${r.form?.name || ''} ${JSON.stringify(r.data || {})}`.toLowerCase();
      return hay.includes(q);
    });
  }, [responses, search]);

  return (
    <Screen
      title="Form Submissions"
      subtitle="Customer inquiries & form entries"
      showBack={true}
      scrollable={false}
    >
      <FlatList
        data={filtered}
        keyExtractor={(r) => r.id}
        initialNumToRender={14}
        maxToRenderPerBatch={12}
        windowSize={6}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 64 }}
        refreshControl={
          <RefreshControl
            refreshing={resource.loading}
            onRefresh={() => void resource.refresh()}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 4 }}>
            <ErrorNotice message={resource.error} retry={resource.refresh} />
            <SearchPill
              value={search}
              onChangeText={setSearch}
              placeholder="Search respondent, form name or answer…"
            />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#64748B' }}>
              {filtered.length} {filtered.length === 1 ? 'submission' : 'submissions'}
            </Text>
          </View>
        }
        ListEmptyComponent={
          resource.loading ? (
            <Loading />
          ) : !resource.error ? (
            <Empty
              title="No form submissions yet"
              detail="Share your AI Chatbot or booking forms with customers to collect inquiries here."
            />
          ) : undefined
        }
        renderItem={({ item: r }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelected(r)}
            style={({ pressed }) => ({
              backgroundColor: pressed ? '#F8FAFC' : '#FFFFFF',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              paddingHorizontal: 13,
              paddingVertical: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            })}
          >
            <Avatar name={r.respondentName || 'Visitor'} size={42} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text numberOfLines={1} style={{ fontSize: 14.5, fontWeight: '800', color: '#0F172A', flex: 1 }}>
                  {r.respondentName || 'Anonymous Visitor'}
                </Text>
                <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '500' }}>
                  {new Date(r.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                </Text>
              </View>
              <Text numberOfLines={1} style={{ fontSize: 12.5, color: '#475569' }}>
                {summarizeResponsePreview(r.data)}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <View style={{ backgroundColor: '#E8F8EF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                  <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: '700', color: '#047857' }}>
                    {r.form?.name || 'Form'}
                  </Text>
                </View>
              </View>
            </View>
            <MaterialIcons name="chevron-right" size={19} color="#94A3B8" />
          </Pressable>
        )}
      />

      <Modal visible={!!selected} onRequestClose={() => setSelected(null)} animationType="slide">
        <Screen
          title={selected?.respondentName || 'Submission Details'}
          subtitle={`${selected?.form?.name || 'Form'} · ${selected?.createdAt ? new Date(selected.createdAt).toLocaleString() : ''}`}
          showBack={true}
          onBack={() => setSelected(null)}
        >
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {Object.entries(selected?.data || {}).length === 0 ? (
              <View style={{ padding: 18 }}>
                <Text style={ui.body}>No fields recorded in this submission.</Text>
              </View>
            ) : (
              Object.entries(selected?.data || {}).map(([key, value], idx, arr) => (
                <View
                  key={key}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderBottomWidth: idx === arr.length - 1 ? 0 : 1,
                    borderBottomColor: '#F1F5F9',
                    gap: 3,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    {key}
                  </Text>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: '#0F172A', lineHeight: 20 }}>
                    {typeof value === 'string' ? value : JSON.stringify(value)}
                  </Text>
                </View>
              ))
            )}
          </Card>
        </Screen>
      </Modal>
    </Screen>
  );
}

export default withProtectedRoute(ResponsesScreen);
