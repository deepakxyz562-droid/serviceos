'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { ChevronLeft, ChevronRight, Clock, ExternalLink, Loader2, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export interface WebGridPointCompetitor {
  rank: number;
  placeId?: string | null;
  name: string;
  rating: number | null;
  reviewCount?: number | null;
  category?: string | null;
  address?: string | null;
}

export interface WebGridPoint {
  row: number;
  col: number;
  lat: number;
  lng: number;
  coord: string;
  rank: number | null;
  topCompetitorName?: string | null;
  topCompetitorRating?: number | null;
  topCompetitors?: WebGridPointCompetitor[];
}

export interface WebGridCompetitor {
  rank: number;
  placeId?: string | null;
  name: string;
  rating: number | null;
  reviewCount?: number | null;
  category?: string | null;
  address?: string | null;
  appearances: number;
  avgPinRank?: number | null;
}

export interface WebGridPlaceDiagnostics {
  selfPrimaryType?: string | null;
  selfTypes?: string[];
  selfRating?: number | null;
  selfReviewCount?: number | null;
  topCompetitorPrimaryType?: string | null;
  top3AvgRating?: number | null;
  top3AvgReviews?: number | null;
  categoryMismatch?: boolean;
  reasons: string[];
}

export interface WebGridScan {
  id: string;
  date: string;
  keyword: string;
  placeId: string;
  gridSize: 3 | 5;
  radiusKm: number;
  centerLat: number;
  centerLng: number;
  avgRank: number | null;
  local1kmRank?: number | null;
  deepCenterRank?: number | null;
  deepTotalScanned?: number | null;
  deepScanStatus?: string | null;
  placeDiagnostics?: WebGridPlaceDiagnostics | null;
  top3Pct: number;
  rankedPoints?: number;
  totalPoints?: number;
  visibilityPct?: number;
  areaDifficulty?: 'LOW' | 'MEDIUM' | 'HIGH';
  totalCompetitorsCount?: number;
  competitors?: WebGridCompetitor[];
  providerMode?: string;
  points: WebGridPoint[];
}

export interface WebTrackedKeywordRank {
  keyword: string;
  avgRank: number | null;
  deepCenterRank?: number | null;
  hasGridScan: boolean;
  scanId: string | null;
  top3Pct?: number | null;
  visibilityPct?: number | null;
  lastScannedAt?: string | null;
}

export interface WebBusinessSummary {
  name: string;
  category?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  placeId?: string | null;
  mapsUrl?: string | null;
}

export function formatGridRankLabel(rank: number | null | undefined): string {
  if (typeof rank !== 'number' || !Number.isFinite(rank) || rank <= 0 || rank > 60) {
    return '60+';
  }
  return Number.isInteger(rank) ? `#${rank}` : `#${rank.toFixed(1)}`;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rankBadgeTone(rank: number | null | undefined, hasScan = true): string {
  if (!hasScan && rank == null) {
    return 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }
  if (typeof rank !== 'number' || rank <= 0 || rank > 60) {
    return 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300';
  }
  if (rank <= 3) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300';
  if (rank <= 10) return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
  return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';
}

function pinColors(rank: number | null): { bg: string; fg: string; halo: string; label: string } {
  if (typeof rank === 'number' && Number.isFinite(rank) && rank > 0 && rank <= 60) {
    if (rank <= 3) return { bg: '#16a34a', fg: '#ffffff', halo: '#16a34a', label: String(rank) };
    if (rank <= 10) return { bg: '#f59e0b', fg: '#111827', halo: '#f59e0b', label: String(rank) };
    return { bg: '#991b1b', fg: '#ffffff', halo: '#991b1b', label: String(rank) };
  }
  return { bg: '#7f1d1d', fg: '#ffffff', halo: '#991b1b', label: '60+' };
}

export function WebPositionMap({
  scans,
  activeScan,
  onSelectScanId,
  trackedKeywordsWithRanks,
  businessSummary,
  scanningKeyword,
  onScanKeyword,
  fallbackCenter,
}: {
  scans: WebGridScan[];
  activeScan?: WebGridScan | null;
  onSelectScanId: (id: string) => void;
  trackedKeywordsWithRanks?: WebTrackedKeywordRank[];
  businessSummary?: WebBusinessSummary | null;
  scanningKeyword?: string | null;
  onScanKeyword?: (keyword: string) => void;
  fallbackCenter?: { lat?: number | null; lng?: number | null } | null;
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const [selectedCompKey, setSelectedCompKey] = useState<string | null>(null);

  const compIdentity = (comp: { placeId?: string | null; name: string }) =>
    comp.placeId ? comp.placeId.replace(/^places\//, '').trim() : comp.name.trim().toLowerCase();

  const keywordEntries = useMemo<WebTrackedKeywordRank[]>(() => {
    const map = new Map<string, WebTrackedKeywordRank>();
    for (const item of trackedKeywordsWithRanks || []) {
      const key = item.keyword.trim().toLowerCase();
      if (!key || map.has(key)) continue;
      map.set(key, item);
    }
    for (const s of scans) {
      const key = s.keyword.trim().toLowerCase();
      if (!key) continue;
      const existing = map.get(key);
      const normRank = typeof s.avgRank === 'number' && s.avgRank > 0 && s.avgRank <= 60 ? s.avgRank : null;
      const deepRank = typeof s.deepCenterRank === 'number' && s.deepCenterRank > 0 ? s.deepCenterRank : null;
      if (!existing) {
        map.set(key, {
          keyword: s.keyword,
          avgRank: normRank,
          deepCenterRank: deepRank,
          hasGridScan: true,
          scanId: s.id,
          top3Pct: s.top3Pct,
          visibilityPct: s.visibilityPct ?? s.top3Pct,
          lastScannedAt: s.date,
        });
      } else if (!existing.hasGridScan) {
        existing.hasGridScan = true;
        existing.scanId = s.id;
        existing.avgRank = normRank;
        existing.deepCenterRank = deepRank;
        existing.visibilityPct = s.visibilityPct ?? s.top3Pct;
      } else if (existing.deepCenterRank == null && deepRank != null) {
        existing.deepCenterRank = deepRank;
      }
    }
    return Array.from(map.values());
  }, [trackedKeywordsWithRanks, scans]);

  const activeKwLower = (activeScan?.keyword || '').trim().toLowerCase();
  const keywordScans = useMemo(
    () => (activeKwLower ? scans.filter((s) => s.keyword.trim().toLowerCase() === activeKwLower) : []),
    [scans, activeKwLower],
  );
  const historyList = keywordScans.length > 0 ? keywordScans : scans;
  const activeIdx = activeScan ? historyList.findIndex((s) => s.id === activeScan.id) : -1;
  const hasPrev = activeIdx >= 0 && activeIdx < historyList.length - 1;
  const hasNext = activeIdx > 0;

  const difficulty = activeScan?.areaDifficulty || 'LOW';
  const competitors = useMemo(() => activeScan?.competitors || [], [activeScan?.competitors]);
  const totalCompCount = activeScan?.totalCompetitorsCount ?? competitors.length;
  const selectedCompetitor = useMemo(
    () => (selectedCompKey ? competitors.find((c) => compIdentity(c) === selectedCompKey) || null : null),
    [competitors, selectedCompKey],
  );

  useEffect(() => {
    setSelectedCompKey(null);
  }, [activeScan?.id]);

  const resolvePinRankForView = useCallback(
    (pt: WebGridPoint): number | null => {
      if (!selectedCompetitor) {
        return typeof pt.rank === 'number' && pt.rank > 0 && pt.rank <= 60 ? pt.rank : null;
      }
      const selPid = selectedCompetitor.placeId
        ? selectedCompetitor.placeId.replace(/^places\//, '').trim()
        : '';
      const selName = selectedCompetitor.name.trim().toLowerCase();
      const match = (pt.topCompetitors || []).find((c) => {
        const cPid = c.placeId ? c.placeId.replace(/^places\//, '').trim() : '';
        if (selPid && cPid) return selPid === cPid;
        return c.name.trim().toLowerCase() === selName;
      });
      return match && match.rank > 0 && match.rank <= 60 ? match.rank : null;
    },
    [selectedCompetitor],
  );

  const visibilityPct = useMemo(() => {
    if (!activeScan) return 0;
    if (!selectedCompetitor) {
      return activeScan.visibilityPct ?? activeScan.top3Pct ?? 0;
    }
    const pts = activeScan.points || [];
    if (pts.length === 0) return 0;
    let sum = 0;
    for (const pt of pts) {
      const r = resolvePinRankForView(pt);
      if (r == null) continue;
      if (r <= 3) sum += 100;
      else if (r <= 10) sum += 60;
      else if (r <= 20) sum += 25;
      else sum += 10;
    }
    return Math.round(sum / pts.length);
  }, [activeScan, selectedCompetitor, resolvePinRankForView]);

  const bestPinRank = useMemo(() => {
    if (!activeScan) return null;
    let best: number | null = null;
    for (const pt of activeScan.points || []) {
      const r = resolvePinRankForView(pt);
      if (r != null && (best == null || r < best)) {
        best = r;
      }
    }
    return best;
  }, [activeScan, resolvePinRankForView]);

  const normalizedAvg =
    selectedCompetitor
      ? selectedCompetitor.avgPinRank ?? null
      : activeScan && typeof activeScan.avgRank === 'number' && activeScan.avgRank > 0 && activeScan.avgRank <= 60
        ? activeScan.avgRank
        : null;
  const rankedPts = activeScan
    ? selectedCompetitor
      ? activeScan.points.filter((p) => resolvePinRankForView(p) != null).length
      : activeScan.rankedPoints ??
        activeScan.points.filter((p) => p.rank != null && p.rank > 0 && p.rank <= 60).length
    : 0;
  const totalPts = activeScan ? activeScan.totalPoints ?? activeScan.points.length : 0;

  const activePlaceId = selectedCompetitor ? selectedCompetitor.placeId : activeScan?.placeId || businessSummary?.placeId;
  const mapsUrl = selectedCompetitor
    ? activePlaceId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(activePlaceId)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${selectedCompetitor.name} ${selectedCompetitor.address || ''}`.trim(),
        )}`
    : businessSummary?.mapsUrl ||
      (activePlaceId
        ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(activePlaceId)}`
        : null);

  const centerLat = activeScan?.centerLat ?? fallbackCenter?.lat ?? 25.5941;
  const centerLng = activeScan?.centerLng ?? fallbackCenter?.lng ?? 85.1376;

  // Render local bundled Leaflet directly (no external unpkg.com CDN script blocked by CSP)
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || !Number.isFinite(centerLat) || !Number.isFinite(centerLng)) return;

    let cancelled = false;
    let mapInstance: import('leaflet').Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;

    const isMapAlive = (
      map: import('leaflet').Map | null,
      container: HTMLElement | null,
    ): map is import('leaflet').Map => {
      if (cancelled || !map || !container || !container.isConnected) return false;
      const internal = map as unknown as { _mapPane?: unknown; _loaded?: boolean };
      return Boolean(internal._mapPane && internal._loaded);
    };

    (async () => {
      const L = (await import('leaflet')).default;
      const container = mapContainerRef.current as (HTMLDivElement & { _leaflet_id?: number }) | null;
      if (cancelled || !container || !container.isConnected) return;

      if (container._leaflet_id) {
        container.innerHTML = '';
        delete container._leaflet_id;
      }

      mapInstance = L.map(container, {
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: true,
        zoomAnimation: false,
        fadeAnimation: false,
        markerZoomAnimation: false,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
      }).setView([centerLat, centerLng], 13);

      const osmTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      });
      let esriFallbackAdded = false;
      osmTiles.on('tileerror', () => {
        if (esriFallbackAdded || !isMapAlive(mapInstance, container)) return;
        esriFallbackAdded = true;
        try {
          L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 18,
            attribution: '&copy; Esri',
          }).addTo(mapInstance);
        } catch {
          // ignore if map disposed during async tile callback
        }
      });
      osmTiles.addTo(mapInstance);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (!isMapAlive(mapInstance, container)) return;
          try {
            mapInstance.invalidateSize({ animate: false });
          } catch {
            // guard Leaflet _leaflet_pos race during unmount
          }
        });
        resizeObserver.observe(container);
      }

      const bounds = L.latLngBounds([[centerLat, centerLng]]);
      if (activeScan && activeScan.points.length > 0) {
        const centerIdx = Math.floor(activeScan.gridSize / 2);
        const stepKm = activeScan.radiusKm / Math.max(1, centerIdx);
        const haloRadiusMeters = Math.max(260, Math.min(2200, Math.round(stepKm * 620)));

        for (const pt of activeScan.points) {
          if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
          bounds.extend([pt.lat, pt.lng]);

          const cleanRank = resolvePinRankForView(pt);
          const ownRank = typeof pt.rank === 'number' && pt.rank > 0 && pt.rank <= 60 ? pt.rank : null;
          const isCenter = pt.row === centerIdx && pt.col === centerIdx;
          const deepCenter =
            !selectedCompetitor && isCenter && cleanRank == null && activeScan.deepCenterRank != null
              ? activeScan.deepCenterRank
              : null;
          const effectiveCenterOrPinRank = deepCenter ?? cleanRank;
          const colors =
            selectedCompetitor && cleanRank == null
              ? { bg: '#64748B', fg: '#ffffff', halo: '#94A3B8', label: '—' }
              : deepCenter != null
                ? { bg: '#991B1B', fg: '#ffffff', halo: '#991B1B', label: String(deepCenter) }
                : pinColors(cleanRank);
          const centerPinCaption = selectedCompetitor
            ? 'Your Area Center'
            : 'Your Business';

          L.circle([pt.lat, pt.lng], {
            radius: haloRadiusMeters,
            color: colors.halo,
            weight: 0,
            fillColor: colors.halo,
            fillOpacity: selectedCompetitor && cleanRank == null ? 0.06 : 0.14,
          }).addTo(mapInstance);

          const pinHtml = `<div style="display:flex;flex-direction:column;align-items:center;text-align:center;">
            <div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:${colors.bg};color:${colors.fg};font-weight:800;font-size:11px;border:2px solid #fff;box-shadow:${
              isCenter
                ? '0 0 0 3px rgba(37,99,235,0.45), 0 3px 8px rgba(15,23,42,.35)'
                : '0 2px 6px rgba(15,23,42,.28)'
            };">${selectedCompetitor ? (cleanRank ? String(cleanRank) : '—') : colors.label}</div>
            ${
              isCenter
                ? `<div style="margin-top:2px;padding:1px 6px;border-radius:6px;background:rgba(15,23,42,.88);color:#fff;font-size:10px;font-weight:700;white-space:nowrap;">${escapeHtml(centerPinCaption)}</div>`
                : ''
            }
          </div>`;

          const icon = L.divIcon({
            className: '',
            html: pinHtml,
            iconSize: isCenter ? [116, 52] : [32, 32],
            iconAnchor: isCenter ? [58, 16] : [16, 16],
          });

          const popupLines = selectedCompetitor
            ? [
                `<b>${escapeHtml(selectedCompetitor.name)}: ${cleanRank ? `#${cleanRank}` : 'Outside Top 60 at pin'}</b>`,
                `<span style="color:#64748b;">Your Rank: ${ownRank ? `#${ownRank}` : activeScan.deepCenterRank ? `#${activeScan.deepCenterRank} center` : '60+'}</span>`,
              ]
            : [`<b>Your Rank: ${effectiveCenterOrPinRank ? `#${effectiveCenterOrPinRank}` : '60+'}</b>`];
          if (Array.isArray(pt.topCompetitors) && pt.topCompetitors.length > 0) {
            popupLines.push('<div style="margin-top:4px;font-weight:600;color:#475569;">Top Nearby:</div>');
            for (const c of pt.topCompetitors.slice(0, 5)) {
              popupLines.push(
                `#${c.rank} ${escapeHtml(c.name)}${c.rating != null ? ` (${c.rating.toFixed(1)}★)` : ''}`,
              );
            }
          } else if (pt.topCompetitorName) {
            popupLines.push(
              `Top #1: ${escapeHtml(pt.topCompetitorName)}${
                pt.topCompetitorRating != null ? ` (${pt.topCompetitorRating.toFixed(1)}★)` : ''
              }`,
            );
          }

          L.marker([pt.lat, pt.lng], { icon, zIndexOffset: isCenter ? 600 : 100 })
            .bindPopup(popupLines.join('<br/>'))
            .addTo(mapInstance);
        }

        if (bounds.isValid() && isMapAlive(mapInstance, container)) {
          try {
            mapInstance.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: false });
          } catch {
            // guard Leaflet pane transform during teardown
          }
        }
      } else {
        const icon = L.divIcon({
          className: '',
          html: `<div style="display:flex;flex-direction:column;align-items:center;text-align:center;">
            <div style="width:18px;height:18px;border-radius:9999px;background:#2563EB;border:3px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,.35);"></div>
            <div style="margin-top:3px;padding:2px 7px;border-radius:6px;background:rgba(15,23,42,.88);color:#fff;font-size:10px;font-weight:700;white-space:nowrap;">${escapeHtml(
              businessSummary?.name || 'Your Business',
            )}</div>
          </div>`,
          iconSize: [120, 44],
          iconAnchor: [60, 9],
        });
        L.marker([centerLat, centerLng], { icon }).addTo(mapInstance);
      }

      invalidateTimer = setTimeout(() => {
        if (!isMapAlive(mapInstance, container)) return;
        try {
          mapInstance.invalidateSize({ animate: false });
          if (activeScan && activeScan.points.length > 0 && bounds.isValid()) {
            mapInstance.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: false });
          }
        } catch {
          // ignore if container disposed
        }
      }, 150);
    })();

    return () => {
      cancelled = true;
      if (invalidateTimer) {
        clearTimeout(invalidateTimer);
        invalidateTimer = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (mapInstance) {
        try {
          mapInstance.stop();
          mapInstance.remove();
        } catch {
          // ignore if already removed
        }
        mapInstance = null;
      }
    };
  }, [activeScan, centerLat, centerLng, businessSummary?.name, selectedCompetitor, resolvePinRankForView]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border bg-card overflow-hidden shadow-sm">
      {/* Left Sidebar: Keywords with Rank + Target Business Visibility Card + Competitors */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r p-4 space-y-4 max-h-[590px] overflow-y-auto bg-background">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Keywords ({keywordEntries.length})
            </span>
            <span className="text-[10px] text-muted-foreground">Click to view or scan</span>
          </div>
          {keywordEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Enter a keyword above to run your first Geo-Grid scan.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {keywordEntries.map((entry) => {
                const selected = Boolean(activeScan && entry.keyword.toLowerCase() === activeScan.keyword.toLowerCase());
                const isScanningThis = scanningKeyword?.toLowerCase() === entry.keyword.toLowerCase();
                const badgeText = entry.hasGridScan
                  ? entry.avgRank != null
                    ? formatGridRankLabel(entry.avgRank)
                    : entry.deepCenterRank != null
                      ? `#${entry.deepCenterRank}`
                      : formatGridRankLabel(entry.avgRank)
                  : entry.avgRank != null
                    ? formatGridRankLabel(entry.avgRank)
                    : entry.deepCenterRank != null
                      ? `#${entry.deepCenterRank}`
                      : 'Scan';

                return (
                  <button
                    key={entry.keyword}
                    type="button"
                    disabled={isScanningThis}
                    onClick={() => {
                      if (entry.hasGridScan && entry.scanId) {
                        onSelectScanId(entry.scanId);
                      } else if (onScanKeyword) {
                        onScanKeyword(entry.keyword);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-card hover:bg-muted/70 text-foreground border-border'
                    }`}
                  >
                    <span className="truncate max-w-[165px]">{entry.keyword}</span>
                    {isScanningThis ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                          selected
                            ? 'bg-white/20 text-white'
                            : rankBadgeTone(entry.avgRank, entry.hasGridScan)
                        }`}
                      >
                        {badgeText}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Target Business or Selected Competitor Visibility Card */}
        <div className={`rounded-xl border p-3.5 space-y-3 ${selectedCompetitor ? 'border-[#2563EB] bg-blue-50/40 dark:bg-blue-950/20' : 'bg-muted/20'}`}>
          {selectedCompetitor && (
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-blue-200/70 dark:border-blue-800/50">
              <span className="text-[11px] font-bold text-[#2563EB]">
                Inspecting Competitor #{selectedCompetitor.rank} on Map
              </span>
              <button
                type="button"
                onClick={() => setSelectedCompKey(null)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground hover:text-[#2563EB]"
              >
                <RotateCcw className="size-3" />
                <span>Your Business</span>
              </button>
            </div>
          )}
          <div className="flex items-start gap-2.5">
            {!selectedCompetitor && businessSummary?.photoUrl ? (
              <img
                src={businessSummary.photoUrl}
                alt={businessSummary.name || 'Business'}
                className="size-10 rounded-lg object-cover border shrink-0"
              />
            ) : (
              <div className="size-10 rounded-lg bg-[#009F50]/10 text-[#009F50] font-extrabold text-sm flex items-center justify-center border shrink-0">
                {(selectedCompetitor?.name || businessSummary?.name || 'B').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold ${rankBadgeTone(
                    normalizedAvg,
                    Boolean(activeScan),
                  )}`}
                >
                  {selectedCompetitor
                    ? `Avg ${formatGridRankLabel(normalizedAvg)}`
                    : activeScan
                      ? normalizedAvg != null
                        ? `Rank ${formatGridRankLabel(normalizedAvg)}`
                        : activeScan.deepCenterRank != null
                          ? `Rank #${activeScan.deepCenterRank}`
                          : 'Rank 60+'
                      : 'Not Scanned'}
                </span>
                {activeScan && (
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {rankedPts}/{totalPts} pins
                  </span>
                )}
              </div>
              <p className="text-sm font-bold text-foreground truncate mt-1">
                {selectedCompetitor?.name || businessSummary?.name || 'Your Business'}
              </p>
              {selectedCompetitor?.address ? (
                <p className="text-[11px] text-muted-foreground truncate">{selectedCompetitor.address}</p>
              ) : (
                activeScan && (
                  <>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {normalizedAvg == null ? (
                        activeScan.deepCenterRank != null
                          ? `Center Maps rank #${activeScan.deepCenterRank}${activeScan.deepTotalScanned ? ` (of ${activeScan.deepTotalScanned} scanned)` : ''}`
                          : activeScan.local1kmRank != null
                            ? `Outside top 60 citywide · #${activeScan.local1kmRank} within 1 km`
                            : totalCompCount > 0
                              ? `Outside top 60${activeScan.local1kmRank === null ? ' (even within 1 km)' : ''} · behind ${totalCompCount} listings`
                              : 'Outside top 60'
                      ) : rankedPts > 0 && rankedPts < totalPts && bestPinRank != null ? (
                        `${activeScan.deepCenterRank != null ? `Center pin #${activeScan.deepCenterRank} · ` : ''}Best pin #${bestPinRank} (${rankedPts}/${totalPts} pins in Top 60; unranked pins weighted at 61)`
                      ) : (
                        `${activeScan.deepCenterRank != null ? `Center pin #${activeScan.deepCenterRank} · ` : ''}Ranked #${Math.round(normalizedAvg)} avg across ${rankedPts}/${totalPts} grid pins`
                      )}
                    </p>
                    {activeScan.deepCenterRank == null && activeScan.deepScanStatus && activeScan.deepScanStatus !== 'unavailable' && (
                      <p className="text-[10.5px] text-muted-foreground mt-0.5">
                        {activeScan.deepScanStatus === 'playwright_maps'
                          ? `Deep scan checked top ${activeScan.deepTotalScanned || 250} Maps listings — outside #${activeScan.deepTotalScanned || 250}.`
                          : activeScan.deepScanStatus === 'blocked'
                            ? 'Deep >#60 lookup was blocked by Google on the server IP.'
                            : activeScan.deepScanStatus === 'timeout'
                              ? `Deep >#60 check reached ${activeScan.deepTotalScanned || 0} listings before timeout — click Refresh to retry.`
                              : null}
                      </p>
                    )}
                    {normalizedAvg == null &&
                      activeScan.deepCenterRank == null &&
                      activeScan.placeDiagnostics &&
                      Array.isArray(activeScan.placeDiagnostics.reasons) &&
                      activeScan.placeDiagnostics.reasons.length > 0 && (
                        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 dark:border-amber-900/50 dark:bg-amber-950/30 p-2 space-y-1 text-[10.5px] text-amber-900 dark:text-amber-200">
                          <p className="font-bold">Why 60+?</p>
                          {activeScan.placeDiagnostics.reasons.map((reason, rIdx) => (
                            <p key={rIdx} className="leading-snug">
                              • {reason}
                            </p>
                          ))}
                        </div>
                      )}
                  </>
                )
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground font-medium">Business visibility</span>
              <span className="font-bold text-foreground">{visibilityPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  visibilityPct >= 60 ? 'bg-emerald-500' : visibilityPct >= 25 ? 'bg-amber-500' : 'bg-red-500'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, visibilityPct))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] pt-0.5">
            <div>
              <span className="text-muted-foreground font-medium">Area difficulty </span>
              <span
                className={`font-extrabold ${
                  difficulty === 'HIGH' ? 'text-red-600' : difficulty === 'MEDIUM' ? 'text-amber-600' : 'text-emerald-600'
                }`}
              >
                {difficulty}
              </span>
            </div>
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
              >
                <span>Open in Google</span>
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </div>

        {/* Competitors Leaderboard */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <Trophy className="size-3.5 text-amber-500" />
              Competitors ({totalCompCount})
            </span>
            {activeScan && onScanKeyword && (
              <button
                type="button"
                disabled={Boolean(scanningKeyword)}
                onClick={() => onScanKeyword(activeScan.keyword)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009F50] hover:underline disabled:opacity-50"
              >
                <Sparkles className="size-3" />
                <span>Refresh</span>
              </button>
            )}
          </div>

          {!activeScan ? (
            <p className="text-xs text-muted-foreground">
              Click any keyword pill above or tap Run Geo-Grid Scan to map local rank and competitors.
            </p>
          ) : competitors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Run a fresh Geo-Grid scan to populate top nearby competitors with addresses and ratings.
            </p>
          ) : (
            <div className="space-y-2">
              {competitors.map((comp) => {
                const cKey = compIdentity(comp);
                const isSelectedComp = selectedCompKey === cKey;
                return (
                  <button
                    key={`${comp.rank}-${comp.placeId || comp.name}`}
                    type="button"
                    onClick={() => setSelectedCompKey((prev) => (prev === cKey ? null : cKey))}
                    className={`w-full text-left rounded-lg border p-2.5 space-y-1 transition-colors ${
                      isSelectedComp
                        ? 'border-[#2563EB] bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-[#2563EB]'
                        : 'bg-card hover:border-[#2563EB]/50 hover:bg-muted/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 ${
                          comp.rank <= 3
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        Rank {comp.rank}
                      </span>
                      {comp.rating != null && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 font-semibold shrink-0">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {comp.rating.toFixed(1)}
                          {comp.reviewCount != null ? (
                            <span className="text-muted-foreground font-normal">({comp.reviewCount})</span>
                          ) : null}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-foreground truncate">{comp.name}</p>
                    {comp.address && (
                      <p className="text-[11px] text-muted-foreground truncate">{comp.address}</p>
                    )}
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="truncate">{comp.category || 'Local business'}</span>
                      <span className="shrink-0 ml-2">
                        {comp.appearances} pin{comp.appearances === 1 ? '' : 's'}
                        {comp.avgPinRank != null ? ` · avg #${comp.avgPinRank}` : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Panel: Local CSP-Safe Leaflet Street Map + Floating Date Scrubber */}
      <div className="lg:col-span-8 relative h-[560px] lg:h-[590px] bg-[#eef2f4]">
        {activeScan ? (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[500] flex items-center gap-2 rounded-full border bg-background/95 backdrop-blur px-3 py-1.5 shadow-sm text-xs font-semibold">
            {historyList.length > 1 && (
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && onSelectScanId(historyList[activeIdx + 1].id)}
                className="disabled:opacity-30 hover:text-primary"
                aria-label="Older scan"
              >
                <ChevronLeft className="size-4" />
              </button>
            )}
            <Clock className="size-3.5 text-muted-foreground" />
            <span>{new Date(activeScan.date).toLocaleString()}</span>
            <Badge variant="secondary" className="text-[10px] font-bold">
              {activeScan.gridSize}×{activeScan.gridSize} · {activeScan.radiusKm}km
            </Badge>
            {historyList.length > 1 && (
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && onSelectScanId(historyList[activeIdx - 1].id)}
                className="disabled:opacity-30 hover:text-primary"
                aria-label="Newer scan"
              >
                <ChevronRight className="size-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[500] rounded-full border bg-background/95 backdrop-blur px-3.5 py-1.5 shadow-sm text-xs font-semibold text-muted-foreground">
            Centered on your business · Click a keyword or Run Geo-Grid Scan
          </div>
        )}

        <div ref={mapContainerRef} style={{ height: '100%', width: '100%', minHeight: 560 }} className="w-full h-full" />
      </div>
    </div>
  );
}
