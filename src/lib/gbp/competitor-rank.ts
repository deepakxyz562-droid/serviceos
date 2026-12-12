export type CompetitorRankSource =
  | 'places_live'
  | 'geo_grid_avg'
  | 'outside_top_20'
  | 'pending';

export interface SelfRankResolution {
  rankSource: CompetitorRankSource;
  effectiveRank: number | null;
  liveMapsRank: number | null;
  geoGridAvgRank: number | null;
  selfRankOutOfTop20: boolean;
}

/**
 * Resolve how the business owner's Maps rank was measured so clients never
 * confuse a live Top-20 Google Places position (#1-#20) with a multi-pin
 * Geo-Grid average (e.g. ~#58 across 9-25 pins).
 */
export function resolveSelfCompetitorRank(params: {
  livePlacesRank?: number | null;
  cachedLiveRank?: number | null;
  geoGridAvgRank?: number | null;
  keywordAvgRank?: number | null;
  placesChecked?: boolean;
}): SelfRankResolution {
  const rawLive =
    typeof params.livePlacesRank === 'number' && params.livePlacesRank > 0
      ? Math.round(params.livePlacesRank)
      : typeof params.cachedLiveRank === 'number' && params.cachedLiveRank > 0
        ? Math.round(params.cachedLiveRank)
        : null;

  const rawGrid =
    typeof params.geoGridAvgRank === 'number' && params.geoGridAvgRank > 0
      ? Number(params.geoGridAvgRank.toFixed(1))
      : typeof params.keywordAvgRank === 'number' && params.keywordAvgRank > 0
        ? Number(params.keywordAvgRank.toFixed(1))
        : null;

  if (rawLive != null) {
    return {
      rankSource: 'places_live',
      effectiveRank: rawLive,
      liveMapsRank: rawLive,
      geoGridAvgRank: rawGrid,
      selfRankOutOfTop20: rawLive > 20,
    };
  }

  if (rawGrid != null) {
    return {
      rankSource: 'geo_grid_avg',
      effectiveRank: rawGrid,
      liveMapsRank: null,
      geoGridAvgRank: rawGrid,
      selfRankOutOfTop20: rawGrid > 20,
    };
  }

  return {
    rankSource: params.placesChecked ? 'outside_top_20' : 'pending',
    effectiveRank: null,
    liveMapsRank: null,
    geoGridAvgRank: null,
    selfRankOutOfTop20: Boolean(params.placesChecked),
  };
}
