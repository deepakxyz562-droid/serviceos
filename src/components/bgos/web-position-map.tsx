'use client';

import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Clock, Star, Trophy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export interface WebGridPoint {
  row: number;
  col: number;
  lat: number;
  lng: number;
  coord: string;
  rank: number | null;
  topCompetitorName?: string | null;
  topCompetitorRating?: number | null;
}

export interface WebGridCompetitor {
  rank: number;
  name: string;
  rating: number | null;
  appearances: number;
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
  visibilityPct?: number;
  areaDifficulty?: 'LOW' | 'MEDIUM' | 'HIGH';
  competitors?: WebGridCompetitor[];
  providerMode?: string;
  points: WebGridPoint[];
}

function buildLeafletMapHtml(scan: WebGridScan): string {
  const ptsJson = JSON.stringify(
    scan.points.map((p) => ({
      lat: p.lat,
      lng: p.lng,
      rank: p.rank,
      comp: p.topCompetitorName || '',
      rating: p.topCompetitorRating ?? null,
    })),
  );
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;font-family:system-ui,-apple-system,sans-serif;}
  .rank-pin{display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;color:#fff;font-weight:800;font-size:11px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.28);}
  .r-top{background:#16a34a;}
  .r-mid{background:#f59e0b;}
  .r-low{background:#b91c1c;}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var pts = ${ptsJson};
  var map = L.map('map', { zoomControl: true }).setView([${scan.centerLat}, ${scan.centerLng}], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);
  var bounds = [];
  pts.forEach(function(pt) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return;
    bounds.push([pt.lat, pt.lng]);
    var label = pt.rank && pt.rank <= 20 ? String(pt.rank) : '20+';
    var cls = !pt.rank || pt.rank > 10 ? 'r-low' : (pt.rank <= 3 ? 'r-top' : 'r-mid');
    var haloColor = !pt.rank || pt.rank > 10 ? '#ef4444' : (pt.rank <= 3 ? '#22c55e' : '#f59e0b');
    L.circle([pt.lat, pt.lng], { radius: 900, color: haloColor, weight: 1, fillColor: haloColor, fillOpacity: 0.14 }).addTo(map);
    var icon = L.divIcon({ className: '', html: '<div class="rank-pin ' + cls + '">' + label + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
    var popup = '<b>Rank: ' + label + '</b>' + (pt.comp ? '<br/>Top: ' + pt.comp + (pt.rating ? ' (' + pt.rating + '★)' : '') : '');
    L.marker([pt.lat, pt.lng], { icon: icon }).bindPopup(popup).addTo(map);
  });
  if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [28, 28] });
  }
</script>
</body>
</html>`;
}

export function WebPositionMap({
  scans,
  activeScan,
  onSelectScanId,
}: {
  scans: WebGridScan[];
  activeScan: WebGridScan;
  onSelectScanId: (id: string) => void;
}) {
  const uniqueKeywordScans = useMemo(() => {
    const seen = new Map<string, WebGridScan>();
    for (const s of scans) {
      const k = s.keyword.toLowerCase();
      if (!seen.has(k)) seen.set(k, s);
    }
    return Array.from(seen.values());
  }, [scans]);

  const activeIdx = scans.findIndex((s) => s.id === activeScan.id);
  const hasPrev = activeIdx >= 0 && activeIdx < scans.length - 1;
  const hasNext = activeIdx > 0;

  const visibilityPct = activeScan.visibilityPct ?? activeScan.top3Pct ?? 0;
  const difficulty = activeScan.areaDifficulty || 'LOW';
  const competitors = activeScan.competitors || [];
  const mapHtml = useMemo(() => buildLeafletMapHtml(activeScan), [activeScan]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border bg-card overflow-hidden">
      {/* Left Sidebar: Keywords + Visibility/Difficulty + Ranked Competitors */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r p-4 space-y-4 max-h-[540px] overflow-y-auto">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
            Keywords ({uniqueKeywordScans.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {uniqueKeywordScans.map((ks) => {
              const selected = ks.keyword.toLowerCase() === activeScan.keyword.toLowerCase();
              return (
                <button
                  key={ks.id}
                  type="button"
                  onClick={() => onSelectScanId(ks.id)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                    selected
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-muted hover:bg-muted/80 text-foreground'
                  }`}
                >
                  {ks.keyword}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border bg-muted/20 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">
              Avg Rank: {activeScan.avgRank ?? '20+'}
            </span>
            <Badge variant="outline" className="text-[10px]">
              Top-3: {activeScan.top3Pct}%
            </Badge>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground font-medium">Business visibility</span>
              <span className="font-bold text-foreground">{visibilityPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  visibilityPct >= 60 ? 'bg-emerald-500' : visibilityPct >= 25 ? 'bg-amber-500' : 'bg-red-500'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, visibilityPct))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground font-medium">Area difficulty</span>
            <span
              className={`font-extrabold ${
                difficulty === 'HIGH' ? 'text-red-600' : difficulty === 'MEDIUM' ? 'text-amber-600' : 'text-emerald-600'
              }`}
            >
              {difficulty}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <Trophy className="size-3.5 text-amber-500" />
              Competitors ({competitors.length})
            </span>
          </div>
          {competitors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Run a fresh Geo-Grid scan to populate local map competitors.
            </p>
          ) : (
            <div className="space-y-2">
              {competitors.map((comp) => (
                <div
                  key={`${comp.rank}-${comp.name}`}
                  className="rounded-lg border bg-background p-2.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[10px] font-bold">
                        Rank {comp.rank}
                      </span>
                      <span className="text-xs font-semibold truncate">{comp.name}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      {comp.rating != null && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-semibold">
                          <Star className="size-3 fill-amber-400 text-amber-400" />
                          {comp.rating.toFixed(1)}
                        </span>
                      )}
                      <span>Top at {comp.appearances} grid pin{comp.appearances === 1 ? '' : 's'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Panel: Interactive OpenStreetMap + Floating Date Scrubber */}
      <div className="lg:col-span-8 relative min-h-[440px] bg-muted/20">
        {scans.length > 0 && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full border bg-background/95 backdrop-blur px-3 py-1.5 shadow-sm text-xs font-semibold">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => hasPrev && onSelectScanId(scans[activeIdx + 1].id)}
              className="disabled:opacity-30 hover:text-primary"
              aria-label="Older scan"
            >
              <ChevronLeft className="size-4" />
            </button>
            <Clock className="size-3.5 text-muted-foreground" />
            <span>{new Date(activeScan.date).toLocaleString()}</span>
            <button
              type="button"
              disabled={!hasNext}
              onClick={() => hasNext && onSelectScanId(scans[activeIdx - 1].id)}
              className="disabled:opacity-30 hover:text-primary"
              aria-label="Newer scan"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
        <iframe
          title={`Position Map - ${activeScan.keyword}`}
          srcDoc={mapHtml}
          className="w-full h-full min-h-[440px] border-0"
          sandbox="allow-scripts"
        />
      </div>
    </div>
  );
}
