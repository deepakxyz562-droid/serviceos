'use client';

import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Clock, ExternalLink, Loader2, Sparkles, Star, Trophy } from 'lucide-react';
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
  if (typeof rank !== 'number' || !Number.isFinite(rank) || rank <= 0 || rank > 20) {
    return '20+';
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

function buildLeafletMapHtml(scan: WebGridScan): string {
  const centerIdx = Math.floor(scan.gridSize / 2);
  const stepKm = scan.radiusKm / Math.max(1, centerIdx);
  const haloRadiusMeters = Math.max(260, Math.min(2200, Math.round(stepKm * 620)));

  const ptsJson = JSON.stringify(
    scan.points.map((p) => ({
      lat: p.lat,
      lng: p.lng,
      rank: typeof p.rank === 'number' && p.rank > 0 && p.rank <= 20 ? p.rank : null,
      isCenter: p.row === centerIdx && p.col === centerIdx,
      comp: p.topCompetitorName ? escapeHtml(p.topCompetitorName) : '',
      rating: p.topCompetitorRating ?? null,
      topCompetitors: Array.isArray(p.topCompetitors)
        ? p.topCompetitors.slice(0, 3).map((c) => ({
            rank: c.rank,
            name: escapeHtml(c.name),
            rating: c.rating ?? null,
          }))
        : [],
    })),
  );

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#eef2f4;font-family:system-ui,-apple-system,sans-serif;}
  .pin-wrap{display:flex;flex-direction:column;align-items:center;text-align:center;}
  .rank-pin{display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;color:#fff;font-weight:800;font-size:11px;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.28);}
  .r-top{background:#16a34a;}
  .r-mid{background:#f59e0b;color:#111827;}
  .r-low{background:#991b1b;}
  .center-ring{box-shadow:0 0 0 3px rgba(37,99,235,0.45), 0 3px 8px rgba(15,23,42,.35);}
  .loc-tag{margin-top:2px;padding:1px 6px;border-radius:6px;background:rgba(15,23,42,.88);color:#fff;font-size:10px;font-weight:700;white-space:nowrap;}
  .leaflet-popup-content{font-size:12px;line-height:1.45;margin:8px 10px;}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var pts = ${ptsJson};
  var map = L.map('map', { zoomControl: true, attributionControl: true }).setView([${scan.centerLat}, ${scan.centerLng}], 13);
  var positron = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    maxZoom: 19,
    subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO'
  });
  var osmFallbackAdded = false;
  positron.on('tileerror', function() {
    if (osmFallbackAdded) return;
    osmFallbackAdded = true;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);
  });
  positron.addTo(map);

  var bounds = L.latLngBounds([[${scan.centerLat}, ${scan.centerLng}]]);
  pts.forEach(function(pt) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return;
    bounds.extend([pt.lat, pt.lng]);
    var label = pt.rank ? String(pt.rank) : '20+';
    var cls = !pt.rank || pt.rank > 10 ? 'r-low' : (pt.rank <= 3 ? 'r-top' : 'r-mid');
    var haloColor = !pt.rank || pt.rank > 10 ? '#991b1b' : (pt.rank <= 3 ? '#16a34a' : '#f59e0b');
    L.circle([pt.lat, pt.lng], {
      radius: ${haloRadiusMeters},
      color: haloColor,
      weight: 0,
      fillColor: haloColor,
      fillOpacity: 0.14
    }).addTo(map);

    var html = '<div class="pin-wrap"><div class="rank-pin ' + cls + (pt.isCenter ? ' center-ring' : '') + '">' + label + '</div>' +
      (pt.isCenter ? '<div class="loc-tag">Your Business</div>' : '') + '</div>';
    var icon = L.divIcon({
      className: '',
      html: html,
      iconSize: pt.isCenter ? [90, 50] : [30, 30],
      iconAnchor: pt.isCenter ? [45, 15] : [15, 15]
    });

    var popupLines = ['<b>Your Rank: ' + (pt.rank ? '#' + pt.rank : '20+') + '</b>'];
    if (pt.topCompetitors && pt.topCompetitors.length > 0) {
      popupLines.push('<div style="margin-top:4px;font-weight:600;color:#475569;">Top Nearby:</div>');
      pt.topCompetitors.forEach(function(c) {
        popupLines.push('#' + c.rank + ' ' + c.name + (c.rating ? ' (' + Number(c.rating).toFixed(1) + '★)' : ''));
      });
    } else if (pt.comp) {
      popupLines.push('<br/>Top #1: ' + pt.comp + (pt.rating ? ' (' + Number(pt.rating).toFixed(1) + '★)' : ''));
    }
    L.marker([pt.lat, pt.lng], { icon: icon, zIndexOffset: pt.isCenter ? 600 : 100 })
      .bindPopup(popupLines.join('<br/>'))
      .addTo(map);
  });
  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [36, 44], maxZoom: 14 });
  }
</script>
</body>
</html>`;
}

function rankBadgeTone(rank: number | null | undefined, hasScan = true): string {
  if (!hasScan && rank == null) {
    return 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }
  if (typeof rank !== 'number' || rank <= 0 || rank > 20) {
    return 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300';
  }
  if (rank <= 3) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300';
  if (rank <= 10) return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
  return 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300';
}

export function WebPositionMap({
  scans,
  activeScan,
  onSelectScanId,
  trackedKeywordsWithRanks,
  businessSummary,
  scanningKeyword,
  onScanKeyword,
}: {
  scans: WebGridScan[];
  activeScan: WebGridScan;
  onSelectScanId: (id: string) => void;
  trackedKeywordsWithRanks?: WebTrackedKeywordRank[];
  businessSummary?: WebBusinessSummary | null;
  scanningKeyword?: string | null;
  onScanKeyword?: (keyword: string) => void;
}) {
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
      const normRank = typeof s.avgRank === 'number' && s.avgRank > 0 && s.avgRank <= 20 ? s.avgRank : null;
      if (!existing) {
        map.set(key, {
          keyword: s.keyword,
          avgRank: normRank,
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
        existing.visibilityPct = s.visibilityPct ?? s.top3Pct;
      }
    }
    return Array.from(map.values());
  }, [trackedKeywordsWithRanks, scans]);

  const keywordScans = useMemo(
    () => scans.filter((s) => s.keyword.trim().toLowerCase() === activeScan.keyword.trim().toLowerCase()),
    [scans, activeScan.keyword],
  );
  const historyList = keywordScans.length > 0 ? keywordScans : scans;
  const activeIdx = historyList.findIndex((s) => s.id === activeScan.id);
  const hasPrev = activeIdx >= 0 && activeIdx < historyList.length - 1;
  const hasNext = activeIdx > 0;

  const visibilityPct = activeScan.visibilityPct ?? activeScan.top3Pct ?? 0;
  const difficulty = activeScan.areaDifficulty || 'LOW';
  const competitors = activeScan.competitors || [];
  const totalCompCount = activeScan.totalCompetitorsCount ?? competitors.length;
  const normalizedAvg =
    typeof activeScan.avgRank === 'number' && activeScan.avgRank > 0 && activeScan.avgRank <= 20
      ? activeScan.avgRank
      : null;
  const rankedPts = activeScan.rankedPoints ?? activeScan.points.filter((p) => p.rank != null && p.rank > 0 && p.rank <= 20).length;
  const totalPts = activeScan.totalPoints ?? activeScan.points.length;

  const mapsUrl =
    businessSummary?.mapsUrl ||
    (activeScan.placeId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(activeScan.placeId)}`
      : null);

  const mapHtml = useMemo(() => buildLeafletMapHtml(activeScan), [activeScan]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border bg-card overflow-hidden shadow-sm">
      {/* Left Sidebar: Keywords with Rank + Target Business Visibility Card + Competitors */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r p-4 space-y-4 max-h-[580px] overflow-y-auto bg-background">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Keywords ({keywordEntries.length})
            </span>
            <span className="text-[10px] text-muted-foreground">Click to view or scan</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {keywordEntries.map((entry) => {
              const selected = entry.keyword.toLowerCase() === activeScan.keyword.toLowerCase();
              const isScanningThis = scanningKeyword?.toLowerCase() === entry.keyword.toLowerCase();
              const badgeText = entry.hasGridScan
                ? formatGridRankLabel(entry.avgRank)
                : entry.avgRank != null
                  ? formatGridRankLabel(entry.avgRank)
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
        </div>

        {/* Target Business Visibility & Rank Card (Localo-style) */}
        <div className="rounded-xl border bg-muted/20 p-3.5 space-y-3">
          <div className="flex items-start gap-2.5">
            {businessSummary?.photoUrl ? (
              <img
                src={businessSummary.photoUrl}
                alt={businessSummary.name || 'Business'}
                className="size-10 rounded-lg object-cover border shrink-0"
              />
            ) : (
              <div className="size-10 rounded-lg bg-[#009F50]/10 text-[#009F50] font-extrabold text-sm flex items-center justify-center border shrink-0">
                {(businessSummary?.name || 'B').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold ${rankBadgeTone(normalizedAvg, true)}`}
                >
                  Rank {formatGridRankLabel(normalizedAvg)}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {rankedPts}/{totalPts} pins
                </span>
              </div>
              <p className="text-sm font-bold text-foreground truncate mt-1">
                {businessSummary?.name || 'Your Business'}
              </p>
              {normalizedAvg == null && totalCompCount > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  Outside top 20 (behind {totalCompCount} local listings)
                </p>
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
            {onScanKeyword && (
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

          {competitors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Run a fresh Geo-Grid scan to populate top nearby competitors with addresses and ratings.
            </p>
          ) : (
            <div className="space-y-2">
              {competitors.map((comp) => (
                <div
                  key={`${comp.rank}-${comp.placeId || comp.name}`}
                  className="rounded-lg border bg-card p-2.5 space-y-1 hover:border-border/80"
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
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Panel: Light Vector-Style Street Map + Floating Date Scrubber */}
      <div className="lg:col-span-8 relative min-h-[540px] bg-[#eef2f4]">
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full border bg-background/95 backdrop-blur px-3 py-1.5 shadow-sm text-xs font-semibold">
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

        <iframe
          title={`Position Map - ${activeScan.keyword}`}
          srcDoc={mapHtml}
          className="w-full h-full min-h-[540px] border-0"
          sandbox="allow-scripts"
        />
      </div>
    </div>
  );
}
