import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Action, Card, ErrorNotice, Loading, colors, ui } from '../ui';
import { useResource } from '../../hooks/use-resource';
import type { BgosPageAnalyticsSummary } from '../../types/bgos-contracts';

export function MobilePageAnalyticsTab({
  accent,
  active,
}: {
  accent: string;
  active: boolean;
}) {
  const [days, setDays] = useState<7 | 30>(30);
  const res = useResource<{ analytics: BgosPageAnalyticsSummary }>(
    `/api/bgos/business-page/analytics?days=${days}`,
    0,
    active,
  );
  const stats = res.data?.analytics;

  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={ui.heading}>Business Page Analytics</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>
              Views, link clicks, WhatsApp taps &amp; lead conversions
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Action label="7D" secondary={days !== 7} compact onPress={() => setDays(7)} />
            <Action label="30D" secondary={days !== 30} compact onPress={() => setDays(30)} />
          </View>
        </View>
      </Card>

      <ErrorNotice message={res.error} retry={res.refresh} />
      {res.loading ? <Loading /> : null}

      {stats ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {[
              { label: 'Page Views', value: String(stats.views) },
              { label: 'Total Clicks', value: String(stats.totalClicks) },
              { label: 'WhatsApp + Calls', value: String(stats.whatsappClicks + stats.callClicks) },
              { label: 'Conversion Rate', value: `${stats.conversionRate}%` },
            ].map((item) => (
              <Card key={item.label} style={{ flexBasis: '47%', flexGrow: 1 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.muted }}>{item.label}</Text>
                <Text style={{ fontSize: 22, fontWeight: '800', color: accent, marginTop: 4 }}>{item.value}</Text>
              </Card>
            ))}
          </View>

          {stats.dailySeries?.length > 0 ? (
            <Card>
              <Text style={ui.heading}>Daily Views &amp; Clicks (Last 10 Days)</Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 84, gap: 6, marginTop: 10 }}>
                {(() => {
                  const recent = stats.dailySeries.slice(-10);
                  const maxVal = Math.max(1, ...recent.map((d) => Math.max(d.views || 0, d.clicks || 0)));
                  return recent.map((d) => {
                    const vH = Math.max(4, Math.round(((d.views || 0) / maxVal) * 64));
                    const cH = Math.max(d.clicks > 0 ? 6 : 2, Math.round(((d.clicks || 0) / maxVal) * 64));
                    return (
                      <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 64 }}>
                          <View style={{ width: 6, height: vH, borderRadius: 3, backgroundColor: '#CBD5E1' }} />
                          <View style={{ width: 6, height: cH, borderRadius: 3, backgroundColor: accent }} />
                        </View>
                        <Text style={{ fontSize: 9, color: colors.muted }}>{d.date.slice(8)}</Text>
                      </View>
                    );
                  });
                })()}
              </View>
            </Card>
          ) : null}

          <Card>
            <Text style={ui.heading}>Top Clicked Links (CTR)</Text>
            {stats.topLinks.length === 0 ? (
              <Text style={{ fontSize: 12.5, color: colors.muted }}>No custom link clicks recorded yet.</Text>
            ) : (
              stats.topLinks.map((lnk) => {
                const ctr = stats.views > 0 ? Math.min(100, Math.round((lnk.clicks / stats.views) * 1000) / 10) : 0;
                return (
                  <View
                    key={lnk.linkId}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink, flex: 1 }}>{lnk.title}</Text>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: accent }}>
                      {lnk.clicks}{stats.views > 0 ? ` (${ctr}%)` : ''}
                    </Text>
                  </View>
                );
              })
            )}
          </Card>

          <Card>
            <Text style={ui.heading}>Traffic Sources</Text>
            {stats.sources.length === 0 ? (
              <Text style={{ fontSize: 12.5, color: colors.muted }}>No traffic sources tracked yet.</Text>
            ) : (
              stats.sources.map((src) => (
                <View
                  key={src.source}
                  style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink, textTransform: 'capitalize' }}>
                    {src.source}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink }}>{src.count}</Text>
                </View>
              ))
            )}
          </Card>
        </>
      ) : null}
    </>
  );
}
