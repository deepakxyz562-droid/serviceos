import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, Share, Switch, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Action, Card, Empty, Field, colors, ui } from '../ui';
import { apiRequest, ApiError } from '../../lib/api';
import { useResource } from '../../hooks/use-resource';
import { SectionHeader } from './bits';
import { GeoGridMap, type GeoGridPointItem } from './geo-grid-map';
import type { AiAction, AnalyticsResult } from './types';

interface CompetitorItem {
  id: string;
  name: string;
  rating: number | null;
  reviewCount: number | null;
  distanceKm: number | null;
  rank?: number | null;
  mapsRank?: number | null;
  selfRankOutOfTop20?: boolean;
  rankSource?: 'places_live' | 'geo_grid_avg' | 'outside_top_20' | 'pending';
  liveMapsRank?: number | null;
  geoGridAvgRank?: number | null;
  address?: string | null;
  mapsUrl?: string | null;
  primaryCategoryLabel?: string | null;
  secondaryCategories?: string[];
  attributesList?: string[];
  photoCount?: number;
  isSelf?: boolean;
}

interface KeywordRankItem {
  keyword: string;
  rank: number | null;
  rankChange?: number | null;
}

interface GeoGridData {
  hasScans?: boolean;
  keyword: string;
  lastUpdated: string | null;
  avgRank: number | null;
  deepCenterRank?: number | null;
  top3Pct?: number | null;
  gridSize?: 3 | 5;
  radiusKm?: number;
  centerLat?: number | null;
  centerLng?: number | null;
  placeDiagnostics?: {
    reasons?: string[];
    categoryMismatch?: boolean;
  } | null;
  points: GeoGridPointItem[];
}

/**
 * 6-Month Interactive Trend Line Chart (real connecting segments + tappable points)
 */
function SixMonthTrendLineChart({
  months = ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'],
  data = [0, 0, 0, 0, 0, 0],
  metricLabel = 'Views',
  height = 116,
}: {
  months?: string[];
  data?: number[];
  metricLabel?: string;
  height?: number;
}) {
  const safeData = data.length > 0 ? data : [0, 0, 0, 0, 0, 0];
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, safeData.length - 1));
  const [plotWidth, setPlotWidth] = useState<number>(0);

  useEffect(() => {
    setSelectedIdx((prev) => (prev >= 0 && prev < safeData.length ? prev : Math.max(0, safeData.length - 1)));
  }, [safeData.length, metricLabel]);

  const maxVal = Math.max(...safeData, 2);
  const activeIdx = Math.min(Math.max(0, selectedIdx), Math.max(0, safeData.length - 1));
  const activeVal = safeData[activeIdx] ?? 0;
  const activeMonth = months[activeIdx] || '';
  const prevVal = activeIdx > 0 ? safeData[activeIdx - 1] : null;
  const momDeltaPct =
    prevVal != null && prevVal > 0 ? Math.round(((activeVal - prevVal) / prevVal) * 100) : null;

  const plotHeight = height - 8;
  const usableHeight = Math.max(24, plotHeight - 16);

  const coords = useMemo(() => {
    const count = safeData.length;
    if (plotWidth <= 0 || count === 0) return [];
    const colWidth = plotWidth / count;
    return safeData.map((val, idx) => {
      const cx = colWidth * idx + colWidth / 2;
      const ratio = maxVal > 0 ? Math.max(0, Math.min(1, val / maxVal)) : 0;
      const cy = 8 + (1 - ratio) * usableHeight;
      return { cx, cy, val };
    });
  }, [plotWidth, safeData, maxVal, usableHeight]);

  return (
    <View style={{ gap: 8, paddingVertical: 4 }}>
      {/* Tapped / Active Month Callout Banner */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#F8FAFC',
          borderRadius: 10,
          borderWidth: 1,
          borderColor: '#E2E8F0',
          paddingHorizontal: 10,
          paddingVertical: 7,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB' }} />
          <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
            {activeMonth ? `${activeMonth}: ` : ''}
            {activeVal.toLocaleString()} {metricLabel}
          </Text>
          {momDeltaPct !== null ? (
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                color: momDeltaPct >= 0 ? '#16A34A' : '#DC2626',
              }}
            >
              ({momDeltaPct >= 0 ? `+${momDeltaPct}%` : `${momDeltaPct}%`} vs {months[activeIdx - 1]})
            </Text>
          ) : null}
        </View>
        <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '600' }}>Tap a point</Text>
      </View>

      <View style={{ height, justifyContent: 'space-between', position: 'relative' }}>
        {/* Subtle grid guidelines */}
        {[maxVal, Math.round(maxVal * 0.5), 0].map((tickVal, idx) => (
          <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 9.5, color: '#94A3B8', width: 24, textAlign: 'right' }}>
              {tickVal}
            </Text>
            <View style={{ flex: 1, height: 1, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', borderStyle: 'dashed' }} />
          </View>
        ))}

        {/* Interactive Plot Area */}
        <View
          onLayout={(e) => setPlotWidth(e.nativeEvent.layout.width)}
          style={{
            position: 'absolute',
            left: 30,
            right: 8,
            top: 4,
            bottom: 4,
          }}
        >
          {/* Real point-to-point connecting segments */}
          {coords.length >= 2 &&
            coords.slice(0, -1).map((p1, idx) => {
              const p2 = coords[idx + 1];
              const dx = p2.cx - p1.cx;
              const dy = p2.cy - p1.cy;
              const length = Math.hypot(dx, dy);
              const angle = Math.atan2(dy, dx);
              const midX = (p1.cx + p2.cx) / 2;
              const midY = (p1.cy + p2.cy) / 2;
              return (
                <View
                  key={`seg-${idx}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: midX - length / 2,
                    top: midY - 1.25,
                    width: length,
                    height: 2.5,
                    backgroundColor: '#3B82F6',
                    borderRadius: 2,
                    transform: [{ rotate: `${angle}rad` }],
                  }}
                />
              );
            })}

          {/* Tappable monthly columns & data dots */}
          <View style={{ flex: 1, flexDirection: 'row' }}>
            {safeData.map((val, idx) => {
              const pt = coords[idx];
              const isSelected = idx === activeIdx;
              const ratio = maxVal > 0 ? Math.max(0, Math.min(1, val / maxVal)) : 0;
              const fallbackTop = 8 + (1 - ratio) * usableHeight;
              const dotTop = pt ? pt.cy : fallbackTop;

              return (
                <Pressable
                  key={`pt-${idx}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${months[idx] || `Month ${idx + 1}`}: ${val} ${metricLabel}`}
                  onPress={() => setSelectedIdx(idx)}
                  style={{ flex: 1, height: '100%', alignItems: 'center' }}
                >
                  {isSelected ? (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        top: 4,
                        bottom: 4,
                        width: 2,
                        backgroundColor: 'rgba(37, 99, 235, 0.16)',
                      }}
                    />
                  ) : null}
                  <View
                    style={{
                      position: 'absolute',
                      top: dotTop - (isSelected ? 7 : 5),
                      width: isSelected ? 14 : 10,
                      height: isSelected ? 14 : 10,
                      borderRadius: 7,
                      backgroundColor: isSelected ? '#1D4ED8' : '#2563EB',
                      borderWidth: isSelected ? 2.5 : 2,
                      borderColor: '#FFFFFF',
                      shadowColor: '#2563EB',
                      shadowOffset: { width: 0, height: 1 },
                      shadowOpacity: isSelected ? 0.5 : 0.3,
                      shadowRadius: isSelected ? 3 : 1,
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Tappable Month Labels */}
      <View style={{ flexDirection: 'row', paddingLeft: 30, paddingRight: 8 }}>
        {months.map((m, idx) => {
          const isSelected = idx === activeIdx;
          return (
            <Pressable
              key={idx}
              accessibilityRole="button"
              onPress={() => setSelectedIdx(idx)}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 2 }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: isSelected ? '800' : '600',
                  color: isSelected ? '#1D4ED8' : '#64748B',
                }}
              >
                {m}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * 8-Week Review Velocity Bar Chart matching Screenshot 1
 */
function ReviewTrendsBarChart({
  weeks = [
    { label: 'W1', count: 0 },
    { label: 'W2', count: 0 },
    { label: 'W3', count: 0 },
    { label: 'W4', count: 0 },
    { label: 'W5', count: 0 },
    { label: 'W6', count: 0 },
    { label: 'W7', count: 0 },
    { label: 'This Week', count: 0 },
  ],
  industryAvg = 12,
  height = 140,
}: {
  weeks?: Array<{ label: string; count: number }>;
  industryAvg?: number;
  height?: number;
}) {
  const maxRaw = Math.max(20, industryAvg + 4, ...weeks.map((w) => w.count));
  const step = Math.max(5, Math.ceil(maxRaw / 4 / 5) * 5);
  const maxVal = step * 4;
  const ticks = [step * 4, step * 3, step * 2, step, 0];

  // Compute position of industry benchmark dotted line
  const benchmarkTopPct = Math.max(5, Math.min(95, 100 - (industryAvg / maxVal) * 100));

  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      <View style={{ height, justifyContent: 'space-between', position: 'relative' }}>
        {/* Dynamic Y-axis ticks */}
        {ticks.map((num) => (
          <View key={num} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 10, color: '#94A3B8', width: 18, textAlign: 'right' }}>
              {num}
            </Text>
            <View style={{ flex: 1, height: 1, borderBottomWidth: 1, borderBottomColor: '#F8FAFC' }} />
          </View>
        ))}

        {/* Dotted Industry Average Line */}
        <View
          style={{
            position: 'absolute',
            left: 28,
            right: 8,
            top: `${benchmarkTopPct}%`,
            zIndex: 4,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                flex: 1,
                borderBottomWidth: 1.5,
                borderBottomColor: '#D97706',
                borderStyle: 'dashed',
              }}
            />
          </View>
          <Text
            style={{
              position: 'absolute',
              top: -16,
              left: 4,
              fontSize: 11,
              fontWeight: '800',
              color: '#B45309',
            }}
          >
            Industry Avg : {industryAvg}
          </Text>
        </View>

        {/* 8 Weekly Bars */}
        <View
          style={{
            position: 'absolute',
            left: 32,
            right: 8,
            bottom: 4,
            top: 10,
            flexDirection: 'row',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            zIndex: 3,
          }}
        >
          {weeks.map((w, idx) => {
            const barH = Math.max(4, Math.round((w.count / maxVal) * (height - 24)));
            return (
              <View key={idx} style={{ flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                <View
                  style={{
                    width: 14,
                    height: barH,
                    backgroundColor: '#2563EB',
                    borderRadius: 4,
                  }}
                />
              </View>
            );
          })}
        </View>
      </View>

      {/* X-axis labels */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 32, paddingRight: 8 }}>
        {weeks.map((w, idx) => (
          <View key={idx} style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: 10, fontWeight: '600', color: '#64748B' }} numberOfLines={1}>
              {w.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Main Performance Panel matching Screenshots 1, 2, 3, 4
 */
export function PerformancePanel({
  analytics,
  analyticsLoading,
  isConnected,
  connecting,
  onConnect,
  aiActions,
  onOpenPosts,
  userEmail,
}: {
  analytics?: AnalyticsResult | null;
  analyticsLoading?: boolean;
  isConnected: boolean;
  connecting?: boolean;
  onConnect?: () => void;
  aiActions: AiAction[];
  onOpenPosts?: () => void;
  userEmail?: string;
}) {
  const router = useRouter();
  const metrics = analytics?.metrics;
  const live = Boolean(analytics?.trendsAvailable && analytics?.isLiveGoogleApi);

  // Tab for 6-Month Trends: 'views' | 'calls' | 'directions'
  const [trendTab, setTrendTab] = useState<'views' | 'calls' | 'directions'>('views');

  // Expand toggles + active Geo-Grid scan keyword
  const [showAllCompetitors, setShowAllCompetitors] = useState(false);
  const [showCompetitorHelp, setShowCompetitorHelp] = useState(false);
  const [expandedCompetitorId, setExpandedCompetitorId] = useState<string | null>(null);
  const [showAllKeywords, setShowAllKeywords] = useState(false);
  const [selectedGridKeyword, setSelectedGridKeyword] = useState<string | null>(null);
  const [scanningGrid, setScanningGrid] = useState(false);
  const [scanningRanks, setScanningRanks] = useState(false);
  const [rankScanError, setRankScanError] = useState<string | null>(null);
  const autoBatchScanTriggeredRef = useRef(false);

  // Fetch competitors and keyword rankings
  const competitorsRes = useResource<{
    competitors: CompetitorItem[];
    selfBusiness?: CompetitorItem;
    rankMeta?: {
      searchQuery?: string;
      selfRankSource?: 'places_live' | 'geo_grid_avg' | 'outside_top_20' | 'pending';
      selfLiveMapsRank?: number | null;
      selfGeoGridAvgRank?: number | null;
    };
  }>('/api/gbp/competitors');
  const rankingsRes = useResource<any>('/api/gbp/rankings');

  // Email summary state
  const [summaryEnabled, setSummaryEnabled] = useState(false);
  const [summaryEmail, setSummaryEmail] = useState('');
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);

  useEffect(() => {
    setSummaryEmail(userEmail || '');
  }, [userEmail]);

  async function toggleSummary(enabled: boolean) {
    setSummaryNotice(null);
    if (!enabled) {
      setSummaryEnabled(false);
      try {
        await apiRequest('/api/gbp/summary-settings', { method: 'POST', body: { enabled: false, email: summaryEmail } });
      } catch {}
      return;
    }
    Alert.alert(
      'Enable weekly email summary?',
      'Every week we will email your GBP performance summary (views, calls, directions, reviews)' +
        (summaryEmail ? ` to ${summaryEmail}` : '') +
        '.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Enable',
          style: 'default',
          onPress: async () => {
            setSummaryBusy(true);
            try {
              await apiRequest('/api/gbp/summary-settings', {
                method: 'POST',
                body: { enabled: true, email: summaryEmail },
              });
              setSummaryEnabled(true);
              setSummaryNotice('Weekly GBP email summary enabled.');
            } catch (e: unknown) {
              setSummaryEnabled(false);
              setSummaryNotice(e instanceof Error ? e.message : 'Could not save the weekly summary setting.');
            } finally {
              setSummaryBusy(false);
            }
          },
        },
      ],
    );
  }

  // 6-Month Trends Data
  const sixMonths = analytics?.sixMonthTrends?.months || ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'];
  const active6MonthData =
    trendTab === 'calls'
      ? analytics?.sixMonthTrends?.calls || [0, 0, 0, 0, 0, metrics?.callClicks || 0]
      : trendTab === 'directions'
      ? analytics?.sixMonthTrends?.directions || [0, 0, 0, 0, 0, metrics?.directionRequests || 0]
      : analytics?.sixMonthTrends?.views || [0, 0, 0, 0, 0, metrics?.totalViews || 0];

  // 8-Week Review Trends
  const reviewTrends = analytics?.reviewTrends || {
    avgReviewsPerWeek: 0.0,
    industryAvg: 12,
    weeks: [
      { label: 'W1', count: 0 },
      { label: 'W2', count: 0 },
      { label: 'W3', count: 0 },
      { label: 'W4', count: 0 },
      { label: 'W5', count: 0 },
      { label: 'W6', count: 0 },
      { label: 'W7', count: 0 },
      { label: 'This Week', count: 0 },
    ],
    deltaPct8Weeks: null as unknown as number,
  };

  // Competitors List (ensure user business row is included and always visible when collapsed)
  const rawCompetitorsList: CompetitorItem[] = competitorsRes.data?.competitors || [];
  const hasSelfInList = rawCompetitorsList.some((c) => c.isSelf);
  const competitorsList: CompetitorItem[] = useMemo(() => {
    if (hasSelfInList || !competitorsRes.data?.selfBusiness) {
      return rawCompetitorsList;
    }
    const merged = [...rawCompetitorsList, { ...competitorsRes.data.selfBusiness, isSelf: true }];
    merged.sort((a, b) => (a.mapsRank ?? a.rank ?? 999) - (b.mapsRank ?? b.rank ?? 999));
    return merged;
  }, [rawCompetitorsList, hasSelfInList, competitorsRes.data?.selfBusiness]);

  const selfCompEntry = useMemo(
    () => competitorsList.find((c) => c.isSelf) || competitorsRes.data?.selfBusiness || null,
    [competitorsList, competitorsRes.data?.selfBusiness],
  );
  const selfCompIndex = competitorsList.findIndex((c) => c.isSelf);

  const displayedCompetitors = useMemo(() => {
    if (showAllCompetitors) return competitorsList;
    const top3 = competitorsList.slice(0, 3);
    if (selfCompIndex >= 3 && competitorsList[selfCompIndex]) {
      return [...top3, competitorsList[selfCompIndex]];
    }
    if (selfCompIndex < 0 && competitorsRes.data?.selfBusiness) {
      return [...top3, { ...competitorsRes.data.selfBusiness, isSelf: true }];
    }
    return top3;
  }, [showAllCompetitors, competitorsList, selfCompIndex, competitorsRes.data?.selfBusiness]);

  // Targeted Keywords List (real API rows only)
  const keywordsList: KeywordRankItem[] = Array.isArray(rankingsRes.data?.rankedKeywords)
    ? rankingsRes.data.rankedKeywords
    : [];
  const displayedKeywords = showAllKeywords ? keywordsList.slice(0, 10) : keywordsList.slice(0, 5);

  // GeoGrid Data (supports switching among scanned keywords)
  const availableGridScans: Array<any> = Array.isArray(rankingsRes.data?.gridScans)
    ? rankingsRes.data.gridScans
    : [];
  const activeGridScan = useMemo(() => {
    if (availableGridScans.length === 0) return null;
    if (selectedGridKeyword) {
      const found = availableGridScans.find((s) => s.keyword === selectedGridKeyword);
      if (found) return found;
    }
    return availableGridScans[0];
  }, [availableGridScans, selectedGridKeyword]);

  const geoGridData: GeoGridData = activeGridScan
    ? {
        keyword: activeGridScan.keyword,
        lastUpdated: activeGridScan.date || rankingsRes.data?.geoGrid?.lastUpdated || '',
        avgRank: typeof activeGridScan.avgRank === 'number' && activeGridScan.avgRank > 0 ? activeGridScan.avgRank : null,
        deepCenterRank: typeof activeGridScan.deepCenterRank === 'number' && activeGridScan.deepCenterRank > 0 ? activeGridScan.deepCenterRank : null,
        top3Pct: activeGridScan.top3Pct ?? 0,
        gridSize: activeGridScan.gridSize || 5,
        radiusKm: activeGridScan.radiusKm,
        centerLat: activeGridScan.centerLat ?? rankingsRes.data?.autoDefaults?.centerLat ?? null,
        centerLng: activeGridScan.centerLng ?? rankingsRes.data?.autoDefaults?.centerLng ?? null,
        placeDiagnostics: activeGridScan.placeDiagnostics ?? rankingsRes.data?.geoGrid?.placeDiagnostics ?? null,
        points: Array.isArray(activeGridScan.points) ? activeGridScan.points : [],
      }
    : rankingsRes.data?.geoGrid || {
        keyword: keywordsList[0]?.keyword || '',
        lastUpdated: '',
        avgRank: null,
        deepCenterRank: null,
        placeDiagnostics: null,
        points: [],
      };
  const availableGridKeywords = useMemo(
    () => Array.from(new Set(availableGridScans.map((s) => String(s.keyword || '')).filter(Boolean))),
    [availableGridScans],
  );

  const runBatchKeywordScan = useCallback(async (force = false) => {
    if (scanningRanks) return;
    setScanningRanks(true);
    setRankScanError(null);
    try {
      await apiRequest('/api/gbp/rankings', {
        method: 'POST',
        body: { mode: 'batch_keywords', force },
      });
      await rankingsRes.refresh();
    } catch (err) {
      const msg = err instanceof ApiError || err instanceof Error ? err.message : 'Could not measure keyword ranks right now.';
      setRankScanError(msg);
    } finally {
      setScanningRanks(false);
    }
  }, [scanningRanks, rankingsRes]);

  // Auto-trigger initial batch rank scan only for un-scanned keywords (prevents re-scanning 60+ keywords repeatedly)
  const scannedStatusMap: Record<
    string,
    { scanned: boolean; local1kmRank?: number | null; deepCenterRank?: number | null }
  > = rankingsRes.data?.scannedKeywordStatus || {};
  useEffect(() => {
    if (autoBatchScanTriggeredRef.current || scanningRanks || rankingsRes.loading) return;
    if (
      keywordsList.length > 0 &&
      keywordsList.some((k) => k.rank == null && !scannedStatusMap[k.keyword.trim().toLowerCase()]?.scanned) &&
      Boolean(rankingsRes.data?.placesConfigured)
    ) {
      autoBatchScanTriggeredRef.current = true;
      void runBatchKeywordScan(false);
    }
  }, [keywordsList, scannedStatusMap, rankingsRes.loading, rankingsRes.data?.placesConfigured, scanningRanks, runBatchKeywordScan]);

  async function runQuickGridScan() {
    const kw = (
      geoGridData.keyword ||
      rankingsRes.data?.autoDefaults?.suggestedKeywords?.[0] ||
      keywordsList[0]?.keyword ||
      ''
    ).trim();
    if (!kw) {
      router.push('/seo-growth?tab=grid');
      return;
    }
    setScanningGrid(true);
    try {
      await apiRequest('/api/gbp/rankings', {
        method: 'POST',
        body: {
          mode: 'maps_grid',
          keyword: kw,
          placeId: rankingsRes.data?.autoDefaults?.placeId,
          centerLat: rankingsRes.data?.autoDefaults?.centerLat,
          centerLng: rankingsRes.data?.autoDefaults?.centerLng,
          gridSize: 5,
          radiusKm: 3,
        },
      });
      await rankingsRes.refresh();
    } catch {
      router.push('/seo-growth?tab=grid');
    } finally {
      setScanningGrid(false);
    }
  }

  return (
    <View style={{ gap: 20 }}>
      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 1: GBP PERFORMANCE (Screenshot 4)
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 13, fontWeight: '900', color: '#2563EB' }}>G</Text>
          </View>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#0F172A' }}>GBP Performance</Text>
          <MaterialIcons name="info-outline" size={17} color="#94A3B8" />
        </View>

        {/* Growth Proof Card: Earliest vs Latest Month + 3 AI Agents Coverage */}
        {(() => {
          const callsSeries = analytics?.sixMonthTrends?.calls || [];
          const viewsSeries = analytics?.sixMonthTrends?.views || [];
          const monthLabels = analytics?.sixMonthTrends?.months || [];
          const hasCallsTrend = callsSeries.length >= 2 && (callsSeries[0] > 0 || callsSeries[callsSeries.length - 1] > 0);
          const hasViewsTrend = viewsSeries.length >= 2 && (viewsSeries[0] > 0 || viewsSeries[viewsSeries.length - 1] > 0);
          const startCalls = hasCallsTrend ? callsSeries[0] : null;
          const endCalls = hasCallsTrend ? callsSeries[callsSeries.length - 1] : null;
          const startViews = hasViewsTrend ? viewsSeries[0] : null;
          const endViews = hasViewsTrend ? viewsSeries[viewsSeries.length - 1] : null;
          const primaryMetricLabel = hasCallsTrend ? 'Monthly Google Calls' : hasViewsTrend ? 'Monthly Profile Views' : 'Total GBP Reach';
          const fromVal = hasCallsTrend ? startCalls! : hasViewsTrend ? startViews! : 0;
          const toVal = hasCallsTrend ? endCalls! : hasViewsTrend ? endViews! : (metrics?.totalViews ?? 0);
          const liftPct = fromVal > 0 ? Math.round(((toVal - fromVal) / fromVal) * 100) : null;
          const periodSpan =
            monthLabels.length >= 2
              ? `${monthLabels[0]} → ${monthLabels[monthLabels.length - 1]}`
              : 'Latest synced period';

          return (
            <View
              style={{
                backgroundColor: '#0F172A',
                borderRadius: 16,
                padding: 15,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ backgroundColor: '#16A34A', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>AI GROWTH PROOF</Text>
                  </View>
                  <Text style={{ fontSize: 11, fontWeight: '600', color: '#94A3B8' }}>{periodSpan}</Text>
                </View>
                <Pressable
                  onPress={() => {
                    const summaryText =
                      hasCallsTrend || hasViewsTrend
                        ? `${primaryMetricLabel}: ${fromVal.toLocaleString()} → ${toVal.toLocaleString()}${liftPct != null && liftPct > 0 ? ` (+${liftPct}%)` : ''} (${periodSpan}) · Powered by BGOS AI Growth Team`
                        : `GBP Performance: ${(metrics?.totalViews ?? 0).toLocaleString()} views · ${(metrics?.callClicks ?? 0).toLocaleString()} calls · ${(metrics?.totalReviews ?? 0).toLocaleString()} reviews`;
                    void Share.share({ message: summaryText });
                  }}
                  hitSlop={8}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <MaterialIcons name="share" size={14} color="#34D399" />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#34D399' }}>Share</Text>
                </Pressable>
              </View>

              {hasCallsTrend || hasViewsTrend ? (
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ gap: 2 }}>
                    <Text style={{ fontSize: 11.5, color: '#CBD5E1', fontWeight: '600' }}>{primaryMetricLabel}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 20, fontWeight: '700', color: '#94A3B8' }}>{fromVal.toLocaleString()}</Text>
                      <MaterialIcons name="arrow-forward" size={18} color="#34D399" />
                      <Text style={{ fontSize: 26, fontWeight: '900', color: '#FFFFFF' }}>{toVal.toLocaleString()}</Text>
                    </View>
                  </View>
                  {liftPct != null ? (
                    <View
                      style={{
                        backgroundColor: liftPct >= 0 ? 'rgba(34,197,94,0.2)' : 'rgba(248,113,113,0.2)',
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 8,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: liftPct >= 0 ? '#4ADE80' : '#FCA5A5' }}>
                        {liftPct >= 0 ? `+${liftPct}%` : `${liftPct}%`}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <Text style={{ fontSize: 12.5, color: '#E2E8F0', fontWeight: '600' }}>
                  {(metrics?.callClicks ?? 0).toLocaleString()} calls · {(metrics?.directionRequests ?? 0).toLocaleString()} directions · {(metrics?.totalReviews ?? 0).toLocaleString()} reviews tracked across your active GBP Agent.
                </Text>
              )}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
                {['GBP Visibility Agent', 'WhatsApp Chat Agent', 'Repeat Marketing Agent'].map((tag) => (
                  <View
                    key={tag}
                    style={{
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <MaterialIcons name="check-circle" size={12} color="#34D399" />
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#E2E8F0' }}>{tag}</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })()}

        {/* 3 Top Stat Tiles (Views, Calls, Directions) */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#64748B' }}>Views</Text>
            <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A' }}>
              {(metrics?.totalViews ?? 0).toLocaleString()}
            </Text>
          </View>

          <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#64748B' }}>Calls</Text>
            <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A' }}>
              {(metrics?.callClicks ?? 0).toLocaleString()}
            </Text>
          </View>

          <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#64748B' }}>Directions</Text>
            <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A' }}>
              {(metrics?.directionRequests ?? 0).toLocaleString()}
            </Text>
          </View>
        </View>

        {/* Last 6 Months Trends Card */}
        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', gap: 14 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>Last 6 Months Trends</Text>

          {/* Segmented Controls: [Views] [Calls] [Directions] */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['views', 'calls', 'directions'] as const).map((tab) => {
              const isActive = trendTab === tab;
              const label = tab === 'views' ? 'Views' : tab === 'calls' ? 'Calls' : 'Directions';
              return (
                <Pressable
                  key={tab}
                  onPress={() => setTrendTab(tab)}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 7,
                    borderRadius: 20,
                    borderWidth: 1,
                    borderColor: isActive ? '#2563EB' : '#E2E8F0',
                    backgroundColor: isActive ? '#EFF6FF' : '#FFFFFF',
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: isActive ? '#2563EB' : '#64748B' }}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Line Chart */}
          <SixMonthTrendLineChart
            months={sixMonths}
            data={active6MonthData}
            metricLabel={trendTab === 'views' ? 'Views' : trendTab === 'calls' ? 'Calls' : 'Directions'}
          />
        </View>

        {/* 2 Bottom Rating & Reviews Cards with honest % delta */}
        {(() => {
          const totalRev = metrics?.totalReviews ?? 0;
          const avgRatingVal = typeof metrics?.avgRating === 'number' && metrics.avgRating > 0 && totalRev > 0
            ? metrics.avgRating.toFixed(1)
            : '—';
          const rawRevDelta: number | null =
            typeof (reviewTrends as any)?.deltaPct8Weeks === 'number'
              ? (reviewTrends as any).deltaPct8Weeks
              : typeof (metrics as any)?.reviewsDeltaPct8Wks === 'number'
                ? (metrics as any).reviewsDeltaPct8Wks
                : null;
          const revDeltaBadge =
            rawRevDelta == null
              ? { bg: '#F1F5F9', fg: '#64748B', label: 'No prior 8-wk baseline' }
              : rawRevDelta > 0
                ? { bg: '#DCFCE7', fg: '#16A34A', label: `▲ ${rawRevDelta}% last 8 wks` }
                : rawRevDelta < 0
                  ? { bg: '#FEE2E2', fg: '#DC2626', label: `▼ ${Math.abs(rawRevDelta)}% last 8 wks` }
                  : { bg: '#F1F5F9', fg: '#64748B', label: '0% last 8 wks' };

          return (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#64748B' }}>Rating</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A' }}>
                    {avgRatingVal}
                  </Text>
                  <MaterialIcons name="star" size={20} color="#F59E0B" />
                </View>
                <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start', marginTop: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                    {totalRev > 0 ? `${metrics?.responseRate ?? 0}% reply rate` : 'No reviews yet'}
                  </Text>
                </View>
              </View>

              {/* Reviews count */}
              <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#64748B' }}>Reviews</Text>
                <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A' }}>
                  {totalRev.toLocaleString()}
                </Text>
                <View style={{ backgroundColor: revDeltaBadge.bg, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start', marginTop: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: revDeltaBadge.fg }}>
                    {revDeltaBadge.label}
                  </Text>
                </View>
              </View>
            </View>
          );
        })()}
      </View>

      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 2: REVIEW TRENDS - LAST 8 WEEKS (Screenshot 1)
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 12 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: '#0F172A' }}>
          Review Trends - last 8 weeks
        </Text>

        {/* Avg Reviews Top Card */}
        <View
          style={{
            backgroundColor: '#F8FAFC',
            borderRadius: 14,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: '#1E293B' }}>
            Your Avg. Reviews
          </Text>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#0F172A' }}>
            {reviewTrends.avgReviewsPerWeek.toFixed(1)} / Week
          </Text>
        </View>

        {/* Bar Chart Container */}
        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E2E8F0' }}>
          <ReviewTrendsBarChart weeks={reviewTrends.weeks} industryAvg={reviewTrends.industryAvg} />
        </View>
      </View>

      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 3: COMPETITORS AHEAD OF YOU (ALWAYS SHOWS YOUR BUSINESS RANK)
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: '#0F172A', flexShrink: 1 }}>
              Competitors Ahead of You
            </Text>
            {selfCompEntry ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Explain how Competitor Ahead Rank works"
                onPress={() => setShowCompetitorHelp((prev) => !prev)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: '#EFF6FF',
                  borderWidth: 1,
                  borderColor: '#BFDBFE',
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 12,
                  flexShrink: 0,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }}>
                  {(() => {
                    const src = selfCompEntry.rankSource || competitorsRes.data?.rankMeta?.selfRankSource;
                    const live = selfCompEntry.liveMapsRank ?? competitorsRes.data?.rankMeta?.selfLiveMapsRank ?? null;
                    const grid =
                      selfCompEntry.geoGridAvgRank ??
                      competitorsRes.data?.rankMeta?.selfGeoGridAvgRank ??
                      (src === 'geo_grid_avg' ? selfCompEntry.mapsRank ?? selfCompEntry.rank ?? null : null);
                    if (src === 'places_live' && live != null && live <= 20) {
                      return `Your Rank: #${Math.round(live)}`;
                    }
                    if (src === 'geo_grid_avg' && grid != null) {
                      return grid > 20 ? 'Your Rank: 20+' : `Your Rank: ~#${Math.round(grid)}`;
                    }
                    const val = selfCompEntry.mapsRank ?? selfCompEntry.rank;
                    if (val != null && Number(val) > 0 && Number(val) <= 20) {
                      return `Your Rank: #${Math.round(Number(val))}`;
                    }
                    if (selfCompEntry.selfRankOutOfTop20 || (val != null && Number(val) > 20)) {
                      return 'Your Rank: 20+';
                    }
                    return 'Rank: Pending';
                  })()}
                </Text>
                <MaterialIcons name="help-outline" size={13} color="#1D4ED8" />
              </Pressable>
            ) : null}
          </View>
          {competitorsRes.data?.rankMeta?.searchQuery ||
          (selfCompEntry &&
            (selfCompEntry.rankSource === 'geo_grid_avg' ||
              competitorsRes.data?.rankMeta?.selfRankSource === 'geo_grid_avg') &&
            (selfCompEntry.geoGridAvgRank ?? competitorsRes.data?.rankMeta?.selfGeoGridAvgRank) != null) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              {competitorsRes.data?.rankMeta?.searchQuery ? (
                <Text style={{ fontSize: 12, color: '#64748B' }}>
                  Searched: “{competitorsRes.data.rankMeta.searchQuery}”
                </Text>
              ) : null}
              {(() => {
                const grid =
                  selfCompEntry?.geoGridAvgRank ??
                  competitorsRes.data?.rankMeta?.selfGeoGridAvgRank ??
                  null;
                if (grid == null) return null;
                return (
                  <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#475569' }}>
                      Citywide Grid avg ~#{Math.round(grid)}
                    </Text>
                  </View>
                );
              })()}
            </View>
          ) : null}
        </View>

        {showCompetitorHelp ? (
          <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 11, gap: 4 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A' }}>
              Why lower-review businesses can outrank you here
            </Text>
            <Text style={{ fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
              This table reflects Google’s live results around the city search center ({competitorsRes.data?.rankMeta?.searchQuery || 'primary category'}). Google weighs proximity to the search pin and exact primary category match (e.g. Educational Institution vs Education Centre) heavily — not review count alone. Targeted Keywords below show multi-pin neighborhood averages.
            </Text>
          </View>
        ) : null}

        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden' }}>
          {/* Table Header */}
          <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#64748B' }}>Competitor</Text>
            <Text style={{ width: 80, fontSize: 12, fontWeight: '700', color: '#64748B', textAlign: 'center' }}>Overall Reviews</Text>
            <Text style={{ width: 56, fontSize: 12, fontWeight: '700', color: '#64748B', textAlign: 'right' }}>Rank</Text>
          </View>

          {/* Table Rows */}
          {displayedCompetitors.length === 0 ? (
            <View style={{ padding: 16 }}>
              <Text style={{ fontSize: 12.5, color: '#64748B' }}>
                {competitorsRes.loading ? 'Scanning nearby competitors…' : 'No local competitor rows loaded yet.'}
              </Text>
            </View>
          ) : (
            displayedCompetitors.map((comp, idx) => {
              const isSelf = Boolean(comp.isSelf);
              const rowKey = String(comp.id || idx);
              const isExpanded = expandedCompetitorId === rowKey;
              const rawRank = comp.mapsRank ?? comp.rank;
              const rankNum = rawRank != null && Number.isFinite(Number(rawRank)) ? Number(rawRank) : null;
              const isPinnedSelfAfterGap = isSelf && !showAllCompetitors && selfCompIndex >= 3;
              const topAheadCats = competitorsList
                .filter((c) => !c.isSelf && c.primaryCategoryLabel)
                .slice(0, 3)
                .map((c) => String(c.primaryCategoryLabel));
              const dominantTopCat = topAheadCats[0] || null;
              const hasCatGap = Boolean(
                isSelf &&
                  dominantTopCat &&
                  comp.primaryCategoryLabel &&
                  dominantTopCat.toLowerCase() !== comp.primaryCategoryLabel.toLowerCase(),
              );
              return (
                <View
                  key={rowKey}
                  style={{
                    backgroundColor: isSelf ? '#EFF6FF' : '#FFFFFF',
                    borderTopWidth: isPinnedSelfAfterGap ? 1.5 : 0,
                    borderTopColor: isPinnedSelfAfterGap ? '#93C5FD' : 'transparent',
                    borderBottomWidth: idx < displayedCompetitors.length - 1 ? 1 : 0,
                    borderBottomColor: isSelf ? '#DBEAFE' : '#F1F5F9',
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isExpanded }}
                    onPress={() => setExpandedCompetitorId(isExpanded ? null : rowKey)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 16,
                      paddingVertical: 14,
                    }}
                  >
                    {/* Business Name, YOU Badge, Categories & Star Rating */}
                    <View style={{ flex: 1, gap: 3, paddingRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: isSelf ? '#1E3A8A' : '#0F172A', flexShrink: 1 }} numberOfLines={1}>
                          {comp.name}
                        </Text>
                        {isSelf ? (
                          <View style={{ backgroundColor: '#2563EB', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6 }}>
                            <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#FFFFFF' }}>YOU</Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 2, columnGap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                          <MaterialIcons name="star" size={13} color="#F59E0B" />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: '#64748B' }}>
                            {comp.rating != null && comp.rating > 0 ? comp.rating.toFixed(1) : 'No rating'}
                          </Text>
                        </View>
                        {!isSelf && comp.distanceKm != null ? (
                          <Text style={{ fontSize: 11, color: '#64748B' }}>
                            · {comp.distanceKm} km
                          </Text>
                        ) : null}
                        {comp.primaryCategoryLabel ? (
                          <Text style={{ fontSize: 11, color: '#64748B', flexShrink: 1 }}>
                            · {comp.primaryCategoryLabel}
                            {(comp.secondaryCategories?.length || 0) > 0 ? ` (+${comp.secondaryCategories!.length})` : ''}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {/* Overall Reviews */}
                    <View style={{ width: 76, alignItems: 'center' }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: isSelf ? '#1D4ED8' : '#059669' }}>
                        {comp.reviewCount != null ? comp.reviewCount : 'N/A'}
                      </Text>
                    </View>

                    {/* Rank + Chevron */}
                    <View style={{ width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
                      <View
                        style={{
                          backgroundColor: isSelf
                            ? '#2563EB'
                            : rankNum != null && rankNum <= 3
                              ? '#DCFCE7'
                              : '#F1F5F9',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: '800',
                            color: isSelf
                              ? '#FFFFFF'
                              : rankNum != null && rankNum <= 3
                                ? '#15803D'
                                : '#0F172A',
                          }}
                        >
                          {isSelf && comp.rankSource === 'geo_grid_avg' && rankNum != null && rankNum > 20
                            ? '20+'
                            : rankNum != null && rankNum > 0 && rankNum <= 60
                              ? `#${Math.round(rankNum)}`
                              : rankNum != null && rankNum > 60
                                ? '60+'
                                : isSelf && comp.selfRankOutOfTop20
                                  ? '20+'
                                  : '—'}
                        </Text>
                      </View>
                      <MaterialIcons
                        name={isExpanded ? 'expand-less' : 'expand-more'}
                        size={16}
                        color={isSelf ? '#1D4ED8' : '#64748B'}
                      />
                    </View>
                  </Pressable>

                  {isExpanded ? (
                    <View
                      style={{
                        marginHorizontal: 14,
                        marginBottom: 12,
                        padding: 10,
                        borderRadius: 10,
                        backgroundColor: isSelf ? '#FFFFFF' : '#F8FAFC',
                        borderWidth: 1,
                        borderColor: isSelf ? '#BFDBFE' : '#E2E8F0',
                        gap: 5,
                      }}
                    >
                      {isSelf ? (
                        <Text style={{ fontSize: 11.5, color: '#334155', lineHeight: 16 }}>
                          {hasCatGap
                            ? `Top-ranked competitors use "${dominantTopCat}" as their primary Google category vs your "${comp.primaryCategoryLabel}". Adding matching categories & proximity keywords helps convert your ${comp.reviewCount ?? 0} reviews into Top-3 placement.`
                            : `Google ranks this list by proximity to the area center + category relevance + reviews (${comp.reviewCount ?? 0} reviews at ${comp.rating?.toFixed(1) ?? '—'}★).`}
                        </Text>
                      ) : (
                        <>
                          {comp.primaryCategoryLabel ? (
                            <Text style={{ fontSize: 11.5, color: '#334155' }}>
                              Category: {comp.primaryCategoryLabel}
                              {comp.distanceKm != null ? ` · ${comp.distanceKm} km from you` : ''}
                            </Text>
                          ) : null}
                          {comp.address ? (
                            <Text style={{ fontSize: 11, color: '#64748B' }}>{comp.address}</Text>
                          ) : null}
                        </>
                      )}
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 2 }}>
                        {isSelf ? (
                          <Pressable onPress={() => router.push('/manage-profile')}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
                              Optimize Category &amp; Profile →
                            </Text>
                          </Pressable>
                        ) : null}
                        {comp.mapsUrl ? (
                          <Pressable onPress={() => void Linking.openURL(comp.mapsUrl!)}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#059669' }}>
                              View on Google Maps ↗
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}

          {/* Expand / Collapse Button */}
          {(competitorsList.length > displayedCompetitors.length || showAllCompetitors) && competitorsList.length > 3 && (
            <Pressable
              onPress={() => setShowAllCompetitors(!showAllCompetitors)}
              style={{
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
                borderTopWidth: 1,
                borderTopColor: '#F1F5F9',
                flexDirection: 'row',
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#2563EB' }}>
                {showAllCompetitors ? 'Show less' : 'Show more'}
              </Text>
              <MaterialIcons name={showAllCompetitors ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={18} color="#2563EB" />
            </Pressable>
          )}
        </View>

      </View>

      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 4: RANK FOR TARGETED KEYWORDS (Screenshots 2 & 3)
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              Alert.alert(
                'Rank for Targeted Keywords',
                'Shows your average Google Maps rank (1.0 is top). Green ▲ means your rank improved compared to the previous scan; red ▼ means it dropped or held flat; ~ means no prior scan baseline.',
              )
            }
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text style={{ fontSize: 16.5, fontWeight: '800', color: '#0F172A', flexShrink: 1 }}>
                  Rank for Targeted Keywords
                </Text>
                <MaterialIcons name="info-outline" size={16} color="#64748B" />
              </View>
              <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 1 }}>
                Multi-pin neighborhood average across your city
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void runBatchKeywordScan(true)}
            disabled={scanningRanks}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 16,
              backgroundColor: '#EFF6FF',
              borderWidth: 1,
              borderColor: '#BFDBFE',
              opacity: scanningRanks ? 0.6 : 1,
            }}
          >
            {scanningRanks ? (
              <ActivityIndicator size="small" color="#2563EB" />
            ) : (
              <MaterialIcons name="refresh" size={14} color="#2563EB" />
            )}
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
              {scanningRanks ? 'Scanning...' : 'Refresh Ranks'}
            </Text>
          </Pressable>
        </View>

        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden' }}>
          {/* Table Header */}
          <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#64748B' }}>Keywords</Text>
            <Text style={{ width: 60, fontSize: 12, fontWeight: '700', color: '#64748B', textAlign: 'center' }}>Rank</Text>
            <Text style={{ width: 70, fontSize: 12, fontWeight: '700', color: '#64748B', textAlign: 'right' }}>(Change)</Text>
          </View>

          {/* Actionable Scan Notice if auto/manual rank measurement was blocked */}
          {rankScanError ? (
            <View style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#FFFBEB', borderBottomWidth: 1, borderBottomColor: '#FDE68A', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '600', color: '#92400E' }}>
                {rankScanError}
              </Text>
              <Pressable onPress={() => router.push('/manage-profile')} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: '#FEF3C7' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400E' }}>Profile</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Table Rows */}
          {displayedKeywords.length === 0 ? (
            <View style={{ padding: 18, alignItems: 'center' }}>
              <Text style={{ fontSize: 12.5, color: '#64748B', textAlign: 'center' }}>
                No keyword rankings recorded yet. Run AI Growth Autopilot to track your target search terms.
              </Text>
            </View>
          ) : (
            displayedKeywords.map((kw, idx) => {
              const statusMeta = scannedStatusMap[kw.keyword.trim().toLowerCase()];
              const deepRank = statusMeta?.deepCenterRank ?? null;
              const hasDelta = typeof kw.rankChange === 'number' && Number.isFinite(kw.rankChange);
              const rankChange = hasDelta ? Number(kw.rankChange) : null;
              const isUnbaselined = rankChange === null;
              const isImproved = rankChange !== null && rankChange > 0;
              return (
                <View
                  key={kw.keyword + idx}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderBottomWidth: idx < displayedKeywords.length - 1 ? 1 : 0,
                    borderBottomColor: '#F1F5F9',
                  }}
                >
                  {/* Numbered Keyword */}
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '600', color: '#0F172A' }} numberOfLines={1}>
                      {idx + 1} {kw.keyword}
                    </Text>
                    {kw.rank == null && deepRank == null && statusMeta?.local1kmRank != null ? (
                      <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#D97706', marginTop: 2 }}>
                        #{statusMeta.local1kmRank} within 1 km
                      </Text>
                    ) : null}
                  </View>

                  {/* Rank */}
                  <View style={{ width: 60, alignItems: 'center' }}>
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: '700',
                        color:
                          kw.rank != null && kw.rank > 0 && kw.rank <= 60
                            ? '#0F172A'
                            : deepRank != null
                              ? '#D97706'
                              : statusMeta?.scanned
                                ? '#DC2626'
                                : '#64748B',
                      }}
                    >
                      {typeof kw.rank === 'number' && kw.rank > 0 && kw.rank <= 60
                        ? `#${kw.rank.toFixed(1)}`
                        : typeof deepRank === 'number' && deepRank > 0
                          ? `#${deepRank}`
                          : statusMeta?.scanned || (typeof kw.rank === 'number' && kw.rank > 60)
                            ? '60+'
                            : '—'}
                    </Text>
                  </View>

                  {/* Change Pill */}
                  <View style={{ width: 70, alignItems: 'flex-end' }}>
                    {isUnbaselined ? (
                      <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>~</Text>
                      </View>
                    ) : (
                      <View
                        style={{
                          backgroundColor: isImproved ? '#DCFCE7' : '#FEE2E2',
                          paddingHorizontal: 6,
                          paddingVertical: 3,
                          borderRadius: 6,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 2,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '800', color: isImproved ? '#16A34A' : '#DC2626' }}>
                          {isImproved ? '▲' : '▼'} {Math.abs(rankChange!).toFixed(1)}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })
          )}

          {/* Expand / Collapse Button */}
          {keywordsList.length > 5 && (
            <Pressable
              onPress={() => setShowAllKeywords(!showAllKeywords)}
              style={{
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
                borderTopWidth: 1,
                borderTopColor: '#F1F5F9',
                flexDirection: 'row',
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#2563EB' }}>
                {showAllKeywords ? 'Show less' : 'Show more'}
              </Text>
              <MaterialIcons name={showAllKeywords ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={18} color="#2563EB" />
            </Pressable>
          )}
        </View>
      </View>

      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 5: RANK BY LOCATION (GEO-GRID HEATMAP)
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: '#0F172A' }}>
            Rank by Location
          </Text>
          <Pressable onPress={() => router.push('/seo-growth?tab=grid')}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>Full Scanner →</Text>
          </Pressable>
        </View>

        <GeoGridMap
          keyword={geoGridData.keyword}
          lastUpdated={geoGridData.lastUpdated}
          avgRank={geoGridData.avgRank}
          deepCenterRank={geoGridData.deepCenterRank}
          top3Pct={geoGridData.top3Pct}
          gridSize={geoGridData.gridSize}
          radiusKm={geoGridData.radiusKm}
          centerLat={geoGridData.centerLat}
          centerLng={geoGridData.centerLng}
          points={geoGridData.points}
          availableKeywords={availableGridKeywords}
          onSelectKeyword={(kw) => setSelectedGridKeyword(kw)}
          compact
          onPressEmpty={() => void runQuickGridScan()}
          scanningEmpty={scanningGrid}
        />

        {geoGridData.avgRank == null &&
        geoGridData.placeDiagnostics?.reasons &&
        geoGridData.placeDiagnostics.reasons.length > 0 ? (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderRadius: 12,
              borderWidth: 1,
              borderColor: '#FDE68A',
              padding: 12,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>
                Why you rank 60+ here
              </Text>
              <Pressable onPress={() => router.push('/manage-profile')}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
                  Fix Profile →
                </Text>
              </Pressable>
            </View>
            {geoGridData.placeDiagnostics.reasons.map((r, i) => (
              <Text key={i} style={{ fontSize: 11.5, color: '#78350F', lineHeight: 16 }}>
                • {r}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {/* ════════════════════════════════════════════════════════════════════════
          SECTION 6: WEEKLY EMAIL SUMMARY
      ════════════════════════════════════════════════════════════════════════ */}
      <View style={{ gap: 14 }}>
        {/* Weekly Email Summary Switch */}
        <Card style={{ gap: 10 }}>
          <SectionHeader title="Weekly email summary" icon="mail-outline" />
          <Field
            label="Send summaries to"
            placeholder="you@business.com"
            value={summaryEmail}
            onChangeText={setSummaryEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>Email me every Monday</Text>
              <Text style={ui.caption}>A weekly digest of views, calls, directions and new reviews.</Text>
            </View>
            <Switch
              accessibilityLabel="Enable weekly email summary"
              value={summaryEnabled}
              onValueChange={(v) => void toggleSummary(v)}
              disabled={summaryBusy}
              trackColor={{ true: colors.brand, false: colors.line }}
              thumbColor="#FFFFFF"
            />
          </View>
          {summaryBusy ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={colors.brand} />
              <Text style={ui.caption}>Saving…</Text>
            </View>
          ) : null}
          {summaryNotice ? <Text style={{ fontSize: 12, fontWeight: '600', color: colors.brand }}>{summaryNotice}</Text> : null}
        </Card>
      </View>
    </View>
  );
}
