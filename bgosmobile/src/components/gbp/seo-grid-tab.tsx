import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Card, colors, ui } from '../ui';
import { GeoGridMap, type GeoGridPointItem } from './geo-grid-map';

export interface RankingsResponse {
  configured?: boolean;
  provider?: 'google_places_grid' | 'none';
  placesConfigured?: boolean;
  placesKeySource?: string;
  geminiConfigured?: boolean;
  hasGoogleConnection?: boolean;
  nativeDiscovery?: {
    updatedAt: string;
    totalViews: number;
    mapsImpressions: number;
    searchImpressions: number;
    callClicks: number;
    directionRequests: number;
    websiteClicks: number;
    keywords: Array<{ keyword: string; count: number }>;
  } | null;
  presence?: {
    mode: 'no_website' | 'bgos_hosted' | 'custom_domain';
    hostedCanonicalUrl: string;
    canonicalUrl: string | null;
    domain: string | null;
  };
  autoDefaults?: {
    placeId: string | null;
    centerLat: number | null;
    centerLng: number | null;
    suggestedKeywords: string[];
  };
  businessSummary?: {
    name: string;
    category?: string | null;
    address?: string | null;
    photoUrl?: string | null;
    placeId?: string | null;
    mapsUrl?: string | null;
  } | null;
  trackedKeywordsWithRanks?: Array<{
    keyword: string;
    avgRank: number | null;
    deepCenterRank?: number | null;
    hasGridScan: boolean;
    scanId: string | null;
    top3Pct?: number | null;
    visibilityPct?: number | null;
    lastScannedAt?: string | null;
  }>;
  gridScans?: Array<{
    id: string;
    date: string;
    keyword: string;
    placeId?: string;
    gridSize: 3 | 5;
    radiusKm: number;
    centerLat?: number | null;
    centerLng?: number | null;
    avgRank: number | null;
    local1kmRank?: number | null;
    deepCenterRank?: number | null;
    deepTotalScanned?: number | null;
    placeDiagnostics?: {
      reasons?: string[];
      categoryMismatch?: boolean;
    } | null;
    top3Pct: number;
    rankedPoints?: number;
    totalPoints?: number;
    visibilityPct?: number;
    areaDifficulty?: 'LOW' | 'MEDIUM' | 'HIGH';
    totalCompetitorsCount?: number;
    competitors?: Array<{
      rank: number;
      placeId?: string | null;
      name: string;
      rating: number | null;
      reviewCount?: number | null;
      category?: string | null;
      address?: string | null;
      appearances: number;
      avgPinRank?: number | null;
    }>;
    providerMode?: string;
    points: GeoGridPointItem[];
  }>;
  organicScans?: Array<{
    id: string;
    keyword: string;
    organicRank: number | null;
    aiOverviewPresent: boolean;
    aiOverviewCited: boolean;
    citedDomains: string[];
    providerMode?: string;
  }>;
}

export function SeoGridTab({
  data,
  gridKeyword,
  setGridKeyword,
  gridSize,
  setGridSize,
  radiusKm,
  setRadiusKm,
  scanningGrid,
  scanningOrganic,
  nativeBusy,
  savingLocation,
  onRunGridScan,
  onRunOrganicCheck,
  onRefreshNative,
  onSaveGeoConfig,
  onGoToAudit,
}: {
  data?: RankingsResponse;
  gridKeyword: string;
  setGridKeyword: (val: string) => void;
  gridSize: 3 | 5;
  setGridSize: (sz: 3 | 5) => void;
  radiusKm: number;
  setRadiusKm: (r: number) => void;
  scanningGrid: boolean;
  scanningOrganic: boolean;
  nativeBusy: boolean;
  savingLocation: boolean;
  onRunGridScan: (keywordOverride?: string) => void;
  onRunOrganicCheck: () => void;
  onRefreshNative: () => void;
  onSaveGeoConfig: (placeId: string, lat: number, lng: number) => Promise<void>;
  onGoToAudit: () => void;
}) {
  const scans = useMemo(() => data?.gridScans || [], [data?.gridScans]);
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [selectedCompKey, setSelectedCompKey] = useState<string | null>(null);
  const [showAllComps, setShowAllComps] = useState(false);
  const [showLocationForm, setShowLocationForm] = useState(false);
  const [placeInput, setPlaceInput] = useState(data?.autoDefaults?.placeId || '');
  const [latInput, setLatInput] = useState(
    data?.autoDefaults?.centerLat != null ? String(data.autoDefaults.centerLat) : '',
  );
  const [lngInput, setLngInput] = useState(
    data?.autoDefaults?.centerLng != null ? String(data.autoDefaults.centerLng) : '',
  );

  useEffect(() => {
    if (data?.autoDefaults?.placeId && !placeInput) setPlaceInput(data.autoDefaults.placeId);
    if (data?.autoDefaults?.centerLat != null && !latInput) setLatInput(String(data.autoDefaults.centerLat));
    if (data?.autoDefaults?.centerLng != null && !lngInput) setLngInput(String(data.autoDefaults.centerLng));
  }, [data?.autoDefaults, placeInput, latInput, lngInput]);

  useEffect(() => {
    if (scans.length > 0 && (!selectedScanId || !scans.some((s) => s.id === selectedScanId))) {
      setSelectedScanId(scans[0].id);
    }
  }, [scans, selectedScanId]);

  const activeGrid = useMemo(
    () => scans.find((s) => s.id === selectedScanId) || scans[0] || null,
    [scans, selectedScanId],
  );

  useEffect(() => {
    setSelectedCompKey(null);
    setShowAllComps(false);
  }, [activeGrid?.id]);

  const compKeyOf = (c: { placeId?: string | null; name: string }) =>
    c.placeId ? c.placeId.replace(/^places\//, '').trim() : c.name.trim().toLowerCase();

  const selectedCompetitor = useMemo(() => {
    if (!selectedCompKey || !activeGrid?.competitors) return null;
    return activeGrid.competitors.find((c) => compKeyOf(c) === selectedCompKey) || null;
  }, [activeGrid?.competitors, selectedCompKey]);

  const displayPoints = useMemo(() => {
    const base = activeGrid?.points || [];
    if (!selectedCompetitor) return base;
    const selPid = selectedCompetitor.placeId
      ? selectedCompetitor.placeId.replace(/^places\//, '').trim()
      : '';
    const selName = selectedCompetitor.name.trim().toLowerCase();
    return base.map((pt) => {
      const match = (pt.topCompetitors || []).find((c) => {
        const cPid = c.placeId ? c.placeId.replace(/^places\//, '').trim() : '';
        if (selPid && cPid) return selPid === cPid;
        return c.name.trim().toLowerCase() === selName;
      });
      return {
        ...pt,
        rank: match && match.rank > 0 && match.rank <= 60 ? match.rank : null,
      };
    });
  }, [activeGrid?.points, selectedCompetitor]);

  const missingGeoLocation =
    !data?.autoDefaults?.placeId ||
    data?.autoDefaults?.centerLat == null ||
    data?.autoDefaults?.centerLng == null;

  const isNoWebsite = data?.presence?.mode === 'no_website';
  const discovery = data?.nativeDiscovery;

  const quickChips = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const k of discovery?.keywords || []) {
      const clean = k?.keyword?.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    }
    for (const k of data?.autoDefaults?.suggestedKeywords || []) {
      const clean = k?.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    }
    return out.slice(0, 8);
  }, [discovery?.keywords, data?.autoDefaults?.suggestedKeywords]);

  return (
    <View style={{ gap: 12 }}>
      {/* Official Google Discovery Telemetry Strip */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={ui.heading}>Google Search Discovery</Text>
            <Text style={{ fontSize: 11, color: colors.muted }}>
              {discovery?.updatedAt
                ? `Synced ${new Date(discovery.updatedAt).toLocaleDateString()}`
                : 'Live impressions & search terms from Google Business'}
            </Text>
          </View>
          {data?.hasGoogleConnection ? (
            <Pressable
              disabled={nativeBusy}
              onPress={onRefreshNative}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: colors.soft,
              }}
            >
              {nativeBusy ? (
                <ActivityIndicator size="small" color={colors.brandDark} />
              ) : (
                <MaterialIcons name="sync" size={14} color={colors.brandDark} />
              )}
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.brandDark }}>Sync</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {[
            { k: 'Maps', v: discovery?.mapsImpressions },
            { k: 'Search', v: discovery?.searchImpressions },
            { k: 'Total Views', v: discovery?.totalViews },
            {
              k: 'Actions',
              v:
                discovery != null
                  ? (discovery.directionRequests || 0) + (discovery.callClicks || 0)
                  : undefined,
            },
          ].map((stat) => (
            <View
              key={stat.k}
              style={{
                flex: 1,
                backgroundColor: colors.background,
                borderRadius: 9,
                paddingVertical: 8,
                paddingHorizontal: 6,
                borderWidth: 1,
                borderColor: colors.line,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '900', color: colors.ink }}>
                {stat.v != null ? stat.v.toLocaleString() : '—'}
              </Text>
              <Text style={{ fontSize: 9.5, fontWeight: '700', color: colors.muted }}>{stat.k}</Text>
            </View>
          ))}
        </View>

        {quickChips.length > 0 ? (
          <View style={{ gap: 5 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.muted }}>
              TAP A SEARCH TERM TO TEST ON GRID:
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {quickChips.map((kw) => {
                const isSel = gridKeyword.trim().toLowerCase() === kw.toLowerCase();
                return (
                  <Pressable
                    key={kw}
                    onPress={() => setGridKeyword(kw)}
                    style={{
                      backgroundColor: isSel ? colors.brandSoft : colors.background,
                      borderWidth: 1,
                      borderColor: isSel ? colors.brand : colors.line,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 16,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: isSel ? colors.brandDark : colors.ink }}>
                      {kw}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </Card>

      {/* Scanner Form Card */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>Maps Area Grid &amp; Web SERP</Text>
          <View style={{ backgroundColor: colors.brandSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
            <Text style={{ fontSize: 10, fontWeight: '800', color: colors.brandDark }}>
              {!data
                ? 'Checking...'
                : data.placesConfigured
                  ? 'Google Places Grid'
                  : 'Scanner Offline'}
            </Text>
          </View>
        </View>

        {data && !data.configured ? (
          <View
            style={{
              backgroundColor: '#FEF2F2',
              borderRadius: 10,
              padding: 10,
              borderWidth: 1,
              borderColor: '#FECACA',
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#B91C1C' }}>
              Geo-Grid scanner unavailable: server Maps/Places env key is missing ({data.placesKeySource || 'none'}).
            </Text>
          </View>
        ) : !data ? null : missingGeoLocation ? (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderRadius: 10,
              padding: 10,
              borderWidth: 1,
              borderColor: '#FDE68A',
              gap: 6,
            }}
          >
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E', flex: 1 }}>
                Place ID / Coordinates missing — tap &ldquo;Run Geo-Grid&rdquo; to auto-detect or set manually
              </Text>
              <Pressable onPress={() => setShowLocationForm((p) => !p)}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.brandDark }}>
                  {showLocationForm ? 'Hide' : 'Set Manually'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable
            onPress={() => setShowLocationForm((p) => !p)}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text style={{ fontSize: 11.5, color: colors.ink, fontWeight: '600', flex: 1 }} numberOfLines={1}>
              {data?.businessSummary?.name || 'Your Business'}
              {data?.businessSummary?.address ? ` · ${data.businessSummary.address}` : ''}
            </Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.brandDark }}>
              {showLocationForm ? 'Hide Editor' : 'Edit Location'}
            </Text>
          </Pressable>
        )}

        {showLocationForm ? (
          <View
            style={{
              backgroundColor: colors.background,
              padding: 10,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.line,
              gap: 8,
            }}
          >
            <TextInput
              placeholder="Google Place ID (ChIJ...)"
              placeholderTextColor={colors.muted}
              value={placeInput}
              onChangeText={setPlaceInput}
              style={ui.input}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                placeholder="Latitude (e.g. 28.6139)"
                placeholderTextColor={colors.muted}
                value={latInput}
                onChangeText={setLatInput}
                keyboardType="numeric"
                style={[ui.input, { flex: 1 }]}
              />
              <TextInput
                placeholder="Longitude (e.g. 77.2090)"
                placeholderTextColor={colors.muted}
                value={lngInput}
                onChangeText={setLngInput}
                keyboardType="numeric"
                style={[ui.input, { flex: 1 }]}
              />
            </View>
            <Pressable
              disabled={savingLocation}
              onPress={() => void onSaveGeoConfig(placeInput.trim(), Number(latInput), Number(lngInput))}
              style={{
                backgroundColor: colors.ink,
                paddingVertical: 9,
                borderRadius: 8,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                {savingLocation ? 'Saving…' : 'Save Map Center & Place ID'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <TextInput
          placeholder="Enter target keyword (e.g. dental clinic near me)"
          placeholderTextColor={colors.muted}
          value={gridKeyword}
          onChangeText={setGridKeyword}
          style={ui.input}
        />

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {([3, 5] as const).map((sz) => (
            <Pressable
              key={sz}
              onPress={() => setGridSize(sz)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: gridSize === sz ? colors.brand : colors.line,
                backgroundColor: gridSize === sz ? colors.brandSoft : colors.surface,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: gridSize === sz ? colors.brandDark : colors.ink }}>
                {sz}×{sz} ({sz * sz} pins)
              </Text>
            </Pressable>
          ))}
          {([1.5, 3, 5] as const).map((r) => (
            <Pressable
              key={r}
              onPress={() => setRadiusKm(r)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: radiusKm === r ? colors.brand : colors.line,
                backgroundColor: radiusKm === r ? colors.brandSoft : colors.surface,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: radiusKm === r ? colors.brandDark : colors.ink }}>
                {r}km
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            disabled={scanningGrid || !data?.configured}
            onPress={() => onRunGridScan()}
            style={{
              flex: 1,
              backgroundColor: data?.configured ? colors.brand : '#94A3B8',
              paddingVertical: 11,
              borderRadius: 10,
              alignItems: 'center',
              flexDirection: 'row',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            {scanningGrid ? <ActivityIndicator size="small" color="#FFFFFF" /> : <MaterialIcons name="grid-on" size={16} color="#FFFFFF" />}
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
              {scanningGrid ? 'Scanning…' : 'Run Geo-Grid'}
            </Text>
          </Pressable>

          <Pressable
            disabled={scanningOrganic || !data || isNoWebsite || !data.geminiConfigured}
            onPress={onRunOrganicCheck}
            style={{
              flex: 1,
              backgroundColor:
                data && !isNoWebsite && data.geminiConfigured
                  ? colors.ink
                  : '#94A3B8',
              paddingVertical: 11,
              borderRadius: 10,
              alignItems: 'center',
              flexDirection: 'row',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            {scanningOrganic ? <ActivityIndicator size="small" color="#FFFFFF" /> : <MaterialIcons name="public" size={16} color="#FFFFFF" />}
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
              {scanningOrganic ? 'Checking…' : 'Check Web + AIO'}
            </Text>
          </Pressable>
        </View>

        {data && !isNoWebsite && !data.geminiConfigured ? (
          <Text style={{ fontSize: 10.5, color: colors.muted }}>
            Note: Web + AIO checks need GEMINI_API_KEY on server; Maps Geo-Grid works directly with Google Places.
          </Text>
        ) : null}

        {isNoWebsite ? (
          <Pressable
            onPress={onGoToAudit}
            style={{
              backgroundColor: '#FFFBEB',
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: '#FDE68A',
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
              Web + AIO check needs an active webpage URL — Tap here to activate your free SEO Mini-Site in 1 click →
            </Text>
          </Pressable>
        ) : null}
      </Card>

      {/* Geo-Grid Visualization Card + Keywords-with-Rank + Visibility + Competitors */}
      <Card style={{ gap: 10 }}>
        {(() => {
          const keywordEntriesMap = new Map<
            string,
            { keyword: string; avgRank: number | null; deepCenterRank?: number | null; hasGridScan: boolean; scanId: string | null }
          >();
          for (const item of data?.trackedKeywordsWithRanks || []) {
            const key = item.keyword.trim().toLowerCase();
            if (key && !keywordEntriesMap.has(key)) {
              keywordEntriesMap.set(key, {
                keyword: item.keyword,
                avgRank:
                  typeof item.avgRank === 'number' && item.avgRank > 0 && item.avgRank <= 60
                    ? item.avgRank
                    : null,
                deepCenterRank:
                  typeof item.deepCenterRank === 'number' && item.deepCenterRank > 0
                    ? item.deepCenterRank
                    : null,
                hasGridScan: item.hasGridScan,
                scanId: item.scanId,
              });
            }
          }
          for (const s of scans) {
            const key = s.keyword.trim().toLowerCase();
            if (!key) continue;
            const cleanAvg =
              typeof s.avgRank === 'number' && s.avgRank > 0 && s.avgRank <= 60 ? s.avgRank : null;
            const deepRank =
              typeof s.deepCenterRank === 'number' && s.deepCenterRank > 0 ? s.deepCenterRank : null;
            const existing = keywordEntriesMap.get(key);
            if (!existing) {
              keywordEntriesMap.set(key, {
                keyword: s.keyword,
                avgRank: cleanAvg,
                deepCenterRank: deepRank,
                hasGridScan: true,
                scanId: s.id,
              });
            } else if (existing.deepCenterRank == null && deepRank != null) {
              existing.deepCenterRank = deepRank;
            }
          }
          const keywordEntries = Array.from(keywordEntriesMap.values());
          if (keywordEntries.length === 0) return null;

          return (
            <View style={{ gap: 6 }}>
              <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, textTransform: 'uppercase' }}>
                  Keywords ({keywordEntries.length})
                </Text>
                <Text style={{ fontSize: 10, color: colors.muted }}>Tap to switch or scan</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {keywordEntries.map((entry) => {
                  const isSel =
                    activeGrid?.keyword?.trim().toLowerCase() === entry.keyword.trim().toLowerCase();
                  const rankLabel = entry.hasGridScan
                    ? entry.avgRank != null
                      ? `#${Number.isInteger(entry.avgRank) ? entry.avgRank : entry.avgRank.toFixed(1)}`
                      : entry.deepCenterRank != null
                        ? `#${entry.deepCenterRank}`
                        : '60+'
                    : entry.avgRank != null
                      ? `#${Number.isInteger(entry.avgRank) ? entry.avgRank : entry.avgRank.toFixed(1)}`
                      : entry.deepCenterRank != null
                        ? `#${entry.deepCenterRank}`
                        : 'Scan';
                  const badgeBg = !entry.hasGridScan && entry.avgRank == null
                    ? '#E2E8F0'
                    : entry.avgRank == null || entry.avgRank > 10
                      ? '#FEE2E2'
                      : entry.avgRank <= 3
                        ? '#DCFCE7'
                        : '#FEF3C7';
                  const badgeFg = !entry.hasGridScan && entry.avgRank == null
                    ? '#475569'
                    : entry.avgRank == null || entry.avgRank > 10
                      ? '#B91C1C'
                      : entry.avgRank <= 3
                        ? '#15803D'
                        : '#B45309';

                  return (
                    <Pressable
                      key={entry.keyword}
                      disabled={scanningGrid}
                      onPress={() => {
                        if (entry.hasGridScan && entry.scanId) {
                          setSelectedScanId(entry.scanId);
                        } else {
                          onRunGridScan(entry.keyword);
                        }
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingLeft: 10,
                        paddingRight: 6,
                        paddingVertical: 6,
                        borderRadius: 20,
                        borderWidth: 1,
                        borderColor: isSel ? '#2563EB' : colors.line,
                        backgroundColor: isSel ? '#2563EB' : colors.background,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '700',
                          color: isSel ? '#FFFFFF' : colors.ink,
                        }}
                      >
                        {entry.keyword}
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 10,
                          backgroundColor: isSel ? 'rgba(255,255,255,0.22)' : badgeBg,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color: isSel ? '#FFFFFF' : badgeFg,
                          }}
                        >
                          {rankLabel}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          );
        })()}

        <GeoGridMap
          keyword={activeGrid?.keyword}
          lastUpdated={activeGrid?.date ? new Date(activeGrid.date).toLocaleDateString() : null}
          avgRank={selectedCompetitor ? (selectedCompetitor.avgPinRank ?? null) : (activeGrid?.avgRank ?? null)}
          deepCenterRank={!selectedCompetitor ? (activeGrid?.deepCenterRank ?? null) : null}
          top3Pct={activeGrid?.top3Pct ?? null}
          gridSize={activeGrid?.gridSize || 3}
          radiusKm={activeGrid?.radiusKm}
          centerLat={activeGrid?.centerLat ?? data?.autoDefaults?.centerLat}
          centerLng={activeGrid?.centerLng ?? data?.autoDefaults?.centerLng}
          points={displayPoints}
          focusedBusinessName={selectedCompetitor?.name || null}
        />

        {activeGrid && (() => {
          const vis = selectedCompetitor
            ? displayPoints.length > 0
              ? Math.round(
                  displayPoints.reduce((acc, p) => {
                    const r = typeof p.rank === 'number' && p.rank > 0 ? p.rank : null;
                    if (r == null) return acc;
                    if (r <= 3) return acc + 100;
                    if (r <= 10) return acc + 60;
                    if (r <= 20) return acc + 25;
                    return acc + 10;
                  }, 0) / displayPoints.length,
                )
              : 0
            : activeGrid.visibilityPct ?? activeGrid.top3Pct ?? 0;
          const diff = activeGrid.areaDifficulty || 'LOW';
          const comps = activeGrid.competitors || [];
          const totalCompCount = activeGrid.totalCompetitorsCount ?? comps.length;
          const cleanAvg =
            selectedCompetitor
              ? typeof selectedCompetitor.avgPinRank === 'number' &&
                selectedCompetitor.avgPinRank > 0 &&
                selectedCompetitor.avgPinRank <= 60
                ? selectedCompetitor.avgPinRank
                : null
              : typeof activeGrid.avgRank === 'number' && activeGrid.avgRank > 0 && activeGrid.avgRank <= 60
                ? activeGrid.avgRank
                : null;
          const rankedPts =
            selectedCompetitor
              ? displayPoints.filter((p) => p.rank != null && p.rank > 0 && p.rank <= 60).length
              : activeGrid.rankedPoints ??
                activeGrid.points.filter((p) => p.rank != null && p.rank > 0 && p.rank <= 60).length;
          const totalPts = activeGrid.totalPoints ?? activeGrid.points.length;
          const activeTargetPid = selectedCompetitor
            ? selectedCompetitor.placeId
            : data?.businessSummary?.placeId || activeGrid.placeId || data?.autoDefaults?.placeId;
          const mapsUrl = selectedCompetitor
            ? activeTargetPid
              ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(activeTargetPid)}`
              : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${selectedCompetitor.name} ${selectedCompetitor.address || ''}`.trim(),
                )}`
            : data?.businessSummary?.mapsUrl ||
              (activeTargetPid
                ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(activeTargetPid)}`
                : null);
          const keywordHistory = scans.filter(
            (s) => s.keyword.trim().toLowerCase() === activeGrid.keyword.trim().toLowerCase(),
          );
          const histList = keywordHistory.length > 0 ? keywordHistory : scans;
          const activeIdx = histList.findIndex((s) => s.id === activeGrid.id);
          const hasOlder = activeIdx >= 0 && activeIdx < histList.length - 1;
          const hasNewer = activeIdx > 0;

          return (
            <View style={{ gap: 10, paddingTop: 4 }}>
              {histList.length > 1 && (
                <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.background }]}>
                  <Pressable
                    disabled={!hasOlder}
                    onPress={() => hasOlder && setSelectedScanId(histList[activeIdx + 1].id)}
                    style={{ opacity: hasOlder ? 1 : 0.3, padding: 4 }}
                  >
                    <MaterialIcons name="chevron-left" size={20} color={colors.ink} />
                  </Pressable>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.ink }}>
                    {new Date(activeGrid.date).toLocaleString()}
                  </Text>
                  <Pressable
                    disabled={!hasNewer}
                    onPress={() => hasNewer && setSelectedScanId(histList[activeIdx - 1].id)}
                    style={{ opacity: hasNewer ? 1 : 0.3, padding: 4 }}
                  >
                    <MaterialIcons name="chevron-right" size={20} color={colors.ink} />
                  </Pressable>
                </View>
              )}

              <View style={{ padding: 12, borderRadius: 12, backgroundColor: selectedCompetitor ? '#EFF6FF' : colors.background, gap: 8, borderWidth: 1, borderColor: selectedCompetitor ? '#93C5FD' : colors.line }}>
                {selectedCompetitor && (
                  <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }}>
                      Inspecting Competitor #{selectedCompetitor.rank}
                    </Text>
                    <Pressable onPress={() => setSelectedCompKey(null)}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.ink }}>Show Your Business</Text>
                    </Pressable>
                  </View>
                )}
                <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        backgroundColor:
                          cleanAvg == null || cleanAvg > 10
                            ? '#FEE2E2'
                            : cleanAvg <= 3
                              ? '#DCFCE7'
                              : '#FEF3C7',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '900',
                          color:
                            cleanAvg == null || cleanAvg > 10
                              ? '#B91C1C'
                              : cleanAvg <= 3
                                ? '#15803D'
                                : '#B45309',
                        }}
                      >
                        {selectedCompetitor
                          ? cleanAvg != null
                            ? `Avg #${cleanAvg}`
                            : 'Outside Top 60'
                          : cleanAvg != null
                            ? `Rank #${cleanAvg}`
                            : activeGrid.deepCenterRank != null
                              ? `Rank #${activeGrid.deepCenterRank}`
                              : 'Rank 60+'}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink, flex: 1 }} numberOfLines={1}>
                      {selectedCompetitor?.name || data?.businessSummary?.name || 'Your Business'}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>
                    {rankedPts}/{totalPts} pins
                  </Text>
                </View>

                {!selectedCompetitor && cleanAvg == null && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 11, color: colors.muted }}>
                      {activeGrid.deepCenterRank != null
                        ? `Center Maps rank #${activeGrid.deepCenterRank}${activeGrid.deepTotalScanned ? ` (of ${activeGrid.deepTotalScanned} scanned)` : ''}`
                        : activeGrid.local1kmRank != null
                          ? `Outside top 60 citywide · #${activeGrid.local1kmRank} within 1 km`
                          : totalCompCount > 0
                            ? `Outside top 60${activeGrid.local1kmRank === null ? ' (even within 1 km)' : ''} · behind ${totalCompCount} listings`
                            : 'Outside top 60'}
                    </Text>
                    {activeGrid.deepCenterRank == null &&
                    activeGrid.placeDiagnostics?.reasons &&
                    activeGrid.placeDiagnostics.reasons.length > 0 ? (
                      <View
                        style={{
                          backgroundColor: '#FFFBEB',
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: '#FDE68A',
                          padding: 8,
                          gap: 3,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400E' }}>Why 60+?</Text>
                        {activeGrid.placeDiagnostics.reasons.map((r, rIdx) => (
                          <Text key={rIdx} style={{ fontSize: 10.5, color: '#78350F', lineHeight: 15 }}>
                            • {r}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </View>
                )}

                <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.ink }}>Business Visibility</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.ink }}>{vis}%</Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' }}>
                  <View
                    style={{
                      height: '100%',
                      width: `${Math.max(4, Math.min(100, vis))}%`,
                      backgroundColor: vis >= 60 ? '#16A34A' : vis >= 25 ? '#F59E0B' : '#EF4444',
                      borderRadius: 3,
                    }}
                  />
                </View>
                <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.ink }}>Area Difficulty</Text>
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '800',
                        color: diff === 'HIGH' ? '#DC2626' : diff === 'MEDIUM' ? '#D97706' : '#16A34A',
                      }}
                    >
                      {diff}
                    </Text>
                  </View>
                  {mapsUrl ? (
                    <Pressable onPress={() => void Linking.openURL(mapsUrl)} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>Open in Google</Text>
                      <MaterialIcons name="open-in-new" size={13} color="#2563EB" />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {comps.length > 0 && (
                <View style={{ gap: 6 }}>
                  <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.ink }}>
                      Competitors ({totalCompCount})
                    </Text>
                    <Text style={{ fontSize: 10.5, color: colors.muted }}>Tap to view on map</Text>
                  </View>
                  {(showAllComps ? comps : comps.slice(0, 20)).map((c) => {
                    const cKey = compKeyOf(c);
                    const isSelComp = selectedCompKey === cKey;
                    return (
                      <Pressable
                        key={`${c.rank}-${c.placeId || c.name}`}
                        onPress={() => setSelectedCompKey((prev) => (prev === cKey ? null : cKey))}
                        style={{
                          paddingVertical: 9,
                          paddingHorizontal: 8,
                          borderRadius: 10,
                          borderWidth: isSelComp ? 1.5 : 0,
                          borderColor: isSelComp ? '#2563EB' : 'transparent',
                          backgroundColor: isSelComp ? '#EFF6FF' : 'transparent',
                          borderBottomWidth: isSelComp ? 1.5 : 1,
                          borderBottomColor: isSelComp ? '#2563EB' : colors.line,
                          gap: 2,
                        }}
                      >
                        <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                          <View style={[ui.row, { gap: 8, flex: 1, alignItems: 'center' }]}>
                            <View
                              style={{
                                backgroundColor: c.rank <= 3 ? '#DCFCE7' : '#F1F5F9',
                                paddingHorizontal: 6,
                                paddingVertical: 2,
                                borderRadius: 6,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: '800',
                                  color: c.rank <= 3 ? '#166534' : '#475569',
                                }}
                              >
                                Rank {c.rank}
                              </Text>
                            </View>
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink, flex: 1 }} numberOfLines={1}>
                              {c.name}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#D97706' }}>
                            {c.rating != null ? `${c.rating.toFixed(1)}★` : ''}
                            {c.reviewCount != null ? ` (${c.reviewCount})` : ''}
                          </Text>
                        </View>
                        {c.address ? (
                          <Text style={{ fontSize: 11, color: colors.muted }} numberOfLines={1}>
                            {c.address}
                          </Text>
                        ) : null}
                        <View style={[ui.row, { justifyContent: 'space-between' }]}>
                          <Text style={{ fontSize: 10.5, color: colors.muted }}>
                            {c.category || 'Local business'}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: colors.muted }}>
                            {c.appearances} pin{c.appearances === 1 ? '' : 's'}
                            {c.avgPinRank != null ? ` · avg #${c.avgPinRank}` : ''}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  {comps.length > 20 && (
                    <Pressable
                      onPress={() => setShowAllComps((prev) => !prev)}
                      style={{ paddingVertical: 8, alignItems: 'center' }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563EB' }}>
                        {showAllComps ? 'Show fewer competitors' : `Show all ${comps.length} competitors`}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          );
        })()}
      </Card>

      {/* Google Web & AI Overviews Card */}
      {(data?.organicScans?.length || 0) > 0 ? (
        <Card style={{ gap: 10 }}>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Text style={ui.heading}>Google Web &amp; AI Citations</Text>
            <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.muted }}>
              Gemini Grounded
            </Text>
          </View>
          {data!.organicScans!.map((o) => {
            const isGemini = o.providerMode === 'gemini_grounded_search' || o.organicRank != null;
            return (
              <View
                key={o.id}
                style={{
                  paddingVertical: 9,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.line,
                  gap: 6,
                }}
              >
                <View style={[ui.row, { justifyContent: 'space-between', gap: 8 }]}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.ink, flex: 1 }}>{o.keyword}</Text>
                  <View
                    style={{
                      backgroundColor: o.organicRank != null ? colors.brandSoft : '#F1F5F9',
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '800',
                        color: o.organicRank != null ? colors.brandDark : colors.muted,
                      }}
                    >
                      {o.organicRank != null
                        ? isGemini
                          ? `AI Source #${o.organicRank}`
                          : `Web #${o.organicRank}`
                        : 'Not Cited'}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <View
                    style={{
                      backgroundColor: o.aiOverviewCited ? '#DCFCE7' : o.aiOverviewPresent ? '#FEF3C7' : '#F1F5F9',
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 5,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '800',
                        color: o.aiOverviewCited ? '#15803D' : o.aiOverviewPresent ? '#B45309' : colors.muted,
                      }}
                    >
                      {o.aiOverviewCited ? 'Cited in AI Overview' : o.aiOverviewPresent ? 'AI Overview Present' : 'No AI Sources'}
                    </Text>
                  </View>
                  {(o.citedDomains || []).slice(0, 3).map((dom) => (
                    <Text key={dom} style={{ fontSize: 10.5, color: colors.muted }}>
                      {dom}
                    </Text>
                  ))}
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}
    </View>
  );
}
